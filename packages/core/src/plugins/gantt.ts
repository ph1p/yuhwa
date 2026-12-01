/**
 * Gantt charts as a panel:
 *
 *   gantt plan "Q1 plan" [today: 2025-01-20] {
 *     --- Design ---
 *     research "User research": 2025-01-06, 5d
 *     wireframes [blue, done]: after research, 4d
 *     review [milestone]: after wireframes
 *     --- Build ---
 *     api "Build API" [green, active]: 2025-01-15, 2w
 *     ui [crit]: after wireframes api, 10d
 *     launch [milestone]: 2025-02-14
 *   }
 *
 * A task is `id "Label"? [props]?: start, length`. The start is a date
 * (`2025-01-06`, `2025-01-06 14:00`) or `after a b` (the latest end of those
 * tasks); left out, the task starts where the one above ends. The length is
 * `3h`, `5d`, `2w` or an end date. Props: a color, `done`, `active`, `crit`,
 * `milestone` (a diamond, no length), `progress: 60%` (fills that much of the
 * bar) and `owner: ana` (a note after the bar). `--- Section ---` (or
 * `section Name`) starts a group of rows; `--- Build [blue] ---` colours the
 * section and every task in it without a colour of its own. Each section gets
 * a thin summary bar over its tasks.
 *
 * Header props: `today: <date>` (or `now`) draws a marker line,
 * `scale: day|week|month` sets the zoom, `bars: soft|solid|outline|thin`
 * the bar look, `labels: bar` puts task names on the bars instead of a
 * column, `notes: length|dates|none` what a bar says, `density:
 * compact|normal|loose` the row height, `arrows: elbow|curved|hide` the
 * dependency lines, `rows: plain` drops the row stripes, `grid: none` the
 * tick lines, `summary: hide` the section bars, `weekends: show` shades
 * Saturdays and Sundays. An `active` task stripes the work still open.
 *
 * Draggable parts (`layout { plan:api 20 }`): a task, by its id, adds room
 * above its row.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, PanelHandle, Props } from '../plugin.ts';
import {
  perPass,
  recolor,
  esc,
  f,
  inkColor,
  nodeInk,
  parseInline,
  segsW,
  tspans,
  parseProps,
  setLineProp,
  splitTrailingProps,
  renderHead,
  cssHex,
} from '../plugin.ts';

const DAY = 86_400_000;
/** the largest |ms| a JS Date can hold */
const MAX_TIME = 8.64e15;
/** at most this many axis ticks, however wide the chart */
const MAX_TICKS = 2000;
/** the widest plot, in font sizes: about 12000px at the default size */
const MAX_PLOT = 1000;
/** weekends are shaded only over spans up to this many days */
const MAX_WEEKEND_DAYS = 3660;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Task {
  id: string;
  label: string;
  tone?: string;
  done: boolean;
  active: boolean;
  crit: boolean;
  milestone: boolean;
  /** 0..1, NaN when not given */
  progress: number;
  owner?: string;
  start: number;
  end: number;
  after: string[];
  section: number;
}

interface Gantt {
  tasks: Task[];
  sections: string[];
  /** colour of each section, by index */
  sectionTones: (string | undefined)[];
  min: number;
  max: number;
}

const TASK_RE = /^([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?(?:\s*\[([^\]]*)\])?\s*:\s*(.*)$/;
const HEAD_RE = /^(\s*[\w.-]+(?:\s+"(?:[^"\\]|\\.)*")?)(?:\s*\[([^\]]*)\])?(\s*:.*)$/;
const SECTION_RE = /^(?:-{3,}\s*(.*?)\s*-{3,}|section\s+(.+))$/;

/** UTC ms of `2025-01-06` or `2025-01-06 14:00`, NaN when invalid */
export function parseDate(s: string): number {
  const m = s.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (!m) {
    return NaN;
  }
  const [y, mo, d, h = '0', mi = '0'] = m.slice(1);
  // setUTCFullYear, not Date.UTC: that one maps years 0-99 to 1900-1999
  const back = new Date(0);
  back.setUTCFullYear(+y, +mo - 1, +d);
  back.setUTCHours(+h, +mi, 0, 0);
  return back.getUTCFullYear() === +y && back.getUTCMonth() === +mo - 1 && back.getUTCDate() === +d
    ? back.getTime()
    : NaN;
}

/** ms of `3h`, `5d`, `2w`, NaN when not a length */
function parseLength(s: string): number {
  const m = s.trim().match(/^(\d+(?:\.\d+)?)\s*(h|d|w)$/i);
  if (!m) {
    return NaN;
  }
  return +m[1] * { h: 3_600_000, d: DAY, w: 7 * DAY }[m[2].toLowerCase() as 'h' | 'd' | 'w'];
}

interface Spec {
  line: number;
  date: number;
  after: string[];
  len: number;
  endDate: number;
}

function parseGantt(body: string[], _props: Props, warn: (i: number, msg: string) => void): Gantt {
  const tasks: Task[] = [];
  const specs: Spec[] = [];
  const sections: string[] = [];
  const sectionTones: (string | undefined)[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    const sec = line.match(SECTION_RE);
    if (sec) {
      const name = (sec[1] ?? sec[2]).trim();
      const pm = name.match(/^(.*?)\s*\[([^\]]*)\]$/);
      sections.push(pm ? pm[1] : name);
      sectionTones.push(pm ? parseProps(pm[2]).color : undefined);
      return;
    }
    const [core, tail] = splitTrailingProps(line);
    const m = core.match(TASK_RE);
    if (!m) {
      return warn(i, `gantt: cannot read "${line}" (expected "id: 2025-01-06, 5d" or "--- Section ---")`);
    }
    const [, id, label, rawProps, rest] = m;
    if (tasks.some((t) => t.id === id)) {
      warn(i, `gantt: task "${id}" is defined twice`);
    }
    const p = { ...parseProps(rawProps), ...tail };
    const milestone = p.milestone === 'true';
    const spec: Spec = { line: i, date: NaN, after: [], len: NaN, endDate: NaN };
    const parts = rest
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    let k = 0;
    const first = parts[0] ?? '';
    const date = parseDate(first);
    if (/^after\s/i.test(first)) {
      spec.after = first.slice(6).trim().split(/\s+/);
      k = 1;
    } else if (!Number.isNaN(date)) {
      spec.date = date;
      k = 1;
    } else if (first && Number.isNaN(parseLength(first))) {
      warn(i, `gantt: "${first}" is not a date (YYYY-MM-DD), "after id" or a length`);
    }
    const second = parts[k];
    if (second !== undefined) {
      spec.len = parseLength(second);
      if (Number.isNaN(spec.len)) {
        spec.endDate = parseDate(second);
        if (Number.isNaN(spec.endDate)) {
          warn(i, `gantt: "${second}" is not a length (3h, 5d, 2w) or an end date`);
        }
      }
    } else if (!milestone && first) {
      warn(i, `gantt: task "${id}" needs a length, e.g. "${first}, 3d"`);
    }
    const progress = p.progress === undefined ? NaN : parseFloat(p.progress) / (p.progress.endsWith('%') ? 100 : 1);
    if (p.progress !== undefined && !(progress >= 0 && progress <= 1)) {
      warn(i, `gantt: progress "${p.progress}" must be 0% to 100%`);
    }
    tasks.push({
      id,
      label: label?.replace(/\\(.)/g, '$1') ?? id,
      tone: p.color,
      progress: Math.min(1, Math.max(0, progress)),
      owner: p.owner,
      done: p.done === 'true',
      active: p.active === 'true',
      crit: p.crit === 'true',
      milestone,
      start: NaN,
      end: NaN,
      after: spec.after,
      section: sections.length - 1,
    });
    specs.push(spec);
  });

  // resolve starts: `after` chains may point down the list, so walk them
  const byId = new Map(tasks.map((t, i) => [t.id, i]));
  const state: number[] = tasks.map(() => 0); // 0 new, 1 visiting, 2 done
  const known = specs.map((s) => s.date).filter((x) => !Number.isNaN(x));
  const fallback = known.length ? known.reduce((a, b) => Math.min(a, b)) : Date.UTC(2025, 0, 1);
  // what a task waits for: its `after` ids, or the task above when it has no date
  const depsOf = (i: number): (string | number)[] => {
    const s = specs[i];
    if (s.after.length) {
      return s.after;
    }
    return Number.isNaN(s.date) && i > 0 ? [i - 1] : [];
  };
  const finish = (i: number, ends: number[]): number => {
    const t = tasks[i];
    const s = specs[i];
    let start = s.date;
    if (s.after.length) {
      start = ends.length ? ends.reduce((a, b) => Math.max(a, b)) : fallback;
    } else if (Number.isNaN(start)) {
      if (i > 0) {
        start = ends[0];
      } else {
        warn(s.line, `gantt: the first task needs a start date`);
        start = fallback;
      }
    }
    t.start = start;
    t.end = t.milestone
      ? start
      : !Number.isNaN(s.len)
        ? start + s.len
        : !Number.isNaN(s.endDate)
          ? Math.max(start, s.endDate)
          : start + DAY;
    if (!(Math.abs(t.end) <= MAX_TIME)) {
      warn(s.line, `gantt: task "${t.id}" ends past the last date a chart can show`);
      t.end = start;
    }
    state[i] = 2;
    return t.end;
  };
  // an explicit stack, not recursion: a long `after` chain must not overflow
  interface Frame {
    i: number;
    deps: (string | number)[];
    k: number;
    ends: number[];
  }
  const resolve = (root: number) => {
    if (state[root] !== 0) {
      return;
    }
    state[root] = 1;
    const stack: Frame[] = [{ i: root, deps: depsOf(root), k: 0, ends: [] }];
    while (stack.length) {
      const fr = stack[stack.length - 1];
      if (fr.k < fr.deps.length) {
        const d = fr.deps[fr.k++];
        const j = typeof d === 'number' ? d : byId.get(d);
        if (j === undefined) {
          warn(specs[fr.i].line, `gantt: "after ${d}": no task "${d}"`);
        } else if (state[j] === 2) {
          fr.ends.push(tasks[j].end);
        } else if (state[j] === 1) {
          warn(specs[j].line, `gantt: "${tasks[j].id}" depends on itself through "after"`);
          fr.ends.push(fallback);
        } else {
          state[j] = 1;
          stack.push({ i: j, deps: depsOf(j), k: 0, ends: [] });
        }
        continue;
      }
      stack.pop();
      const end = finish(fr.i, fr.ends);
      if (stack.length) {
        stack[stack.length - 1].ends.push(end);
      }
    }
  };
  tasks.forEach((_, i) => resolve(i));
  let min = tasks.length ? Infinity : 0;
  let max = tasks.length ? -Infinity : 0;
  for (const t of tasks) {
    min = Math.min(min, t.start);
    max = Math.max(max, t.end);
  }
  return { tasks, sections, sectionTones, min, max };
}

/** body index of each task line, in task order */
function taskLines(body: string[]): number[] {
  const out: number[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (line && !/^(\/\/|#)/.test(line) && !SECTION_RE.test(line) && TASK_RE.test(splitTrailingProps(line)[0])) {
      out.push(i);
    }
  });
  return out;
}

/** black or white, whichever reads better on `c` */
function contrast(c: string): string {
  const h = cssHex(c);
  if (!h) {
    return '#fff';
  }
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111827' : '#fff';
}

const dateLabel = (t: number) => {
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

const lengthLabel = (ms: number) => {
  const d = ms / DAY;
  if (d < 1) {
    return `${Math.round((ms / 3_600_000) * 10) / 10}h`;
  }
  return d >= 14 && d % 7 === 0 ? `${d / 7}w` : `${Math.round(d * 10) / 10}d`;
};

interface Tick {
  t: number;
  label: string;
}

/** axis ticks at least `minGap` px apart: days, weeks, months or years */
function ticks(min: number, max: number, dayW: number, minGap: number): Tick[] {
  const out: Tick[] = [];
  for (const step of [1, 2, 7, 14]) {
    if (step * dayW < minGap) {
      continue;
    }
    let t = Math.ceil(min / DAY) * DAY;
    // weeks start on Monday
    if (step >= 7) {
      for (let k = 0; k < 7 && new Date(t).getUTCDay() !== 1; k++) {
        t += DAY;
      }
    }
    for (; t <= max && out.length < MAX_TICKS; t += step * DAY) {
      if (!Number.isFinite(new Date(t).getTime())) {
        break;
      }
      out.push({ t, label: dateLabel(t) });
    }
    return out;
  }
  for (const months of [1, 2, 3, 6, 12, 24, 60]) {
    if (months * 30.4 * dayW < minGap) {
      continue;
    }
    const d0 = new Date(min);
    let y = d0.getUTCFullYear();
    let m = d0.getUTCMonth() + (d0.getUTCDate() > 1 || d0.getUTCHours() ? 1 : 0);
    m = Math.ceil(m / months) * months;
    let first = true;
    for (;;) {
      y += Math.floor(m / 12);
      m %= 12;
      const t = Date.UTC(y, m, 1);
      if (!Number.isFinite(t) || t > max || out.length >= MAX_TICKS) {
        break;
      }
      out.push({ t, label: months >= 12 ? `${y}` : m === 0 || first ? `${MONTHS[m]} ${y}` : MONTHS[m] });
      first = false;
      m += months;
    }
    return out;
  }
  return out;
}

/** a text after or inside a bar; x is relative to the panel box */
interface Txt {
  x: number;
  s: string;
  kind: 'label' | 'note';
  /** right-aligned at x */
  end?: boolean;
  w: number;
}

const DENSITY: Record<string, number> = { compact: 1.6, normal: 2.1, loose: 2.7 };

const geometry = perPass(function geometry(g: Gantt, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.88;
  const rowH = fs * (DENSITY[props.density ?? ''] ?? DENSITY.normal);
  const secH = fs * 1.9;
  const axisH = fs * 2.2;
  const inBar = props.labels === 'bar';
  const thin = props.bars === 'thin';
  const tw = (s: string, weight = 400) => segsW(parseInline(s), fs, theme.mono, measure, weight);
  const nw = (s: string) => measure(s, fs * 0.82, 500, theme.mono);
  const name = (t: Task) => (t.done ? `${t.label} ✓` : t.label);
  // the label column holds task names, or only section names when labels sit on the bars
  const colW = Math.max(
    inBar ? 0 : fs * 4,
    ...(inBar ? [] : g.tasks.map((t) => tw(name(t)))),
    ...g.sections.map((s) => tw(s, 700)),
  );
  const labelW = colW ? colW + fs * 1.4 : fs * 0.5;
  const min = Math.floor(g.min / DAY) * DAY;
  const max = Math.max(min + DAY, Math.ceil(g.max / DAY) * DAY);
  const days = (max - min) / DAY;
  const zoom = { day: fs * 2.4, week: fs * 0.8, month: fs * 0.22 }[props.scale ?? ''];
  // however long the span or fine the scale, the plot stays at most MAX_PLOT font sizes wide
  const dayW = Math.min(zoom ?? Math.min(fs * 3, Math.max(fs * 0.35, (fs * 38) / days)), (fs * MAX_PLOT) / days);
  const x = (t: number) => labelW + ((t - min) / DAY) * dayW;
  const plotW = days * dayW;
  // rows, top to bottom, with dragged room before tasks
  const rows: { y: number; task?: number; section?: number }[] = [];
  let y = axisH;
  let sec = -1;
  g.tasks.forEach((t, i) => {
    while (sec < t.section) {
      sec++;
      rows.push({ y, section: sec });
      y += secH;
    }
    y += Math.max(-rowH * 0.4, ctx.offsets[t.id]?.x ?? 0);
    rows.push({ y, task: i });
    y += rowH;
  });
  // sections with no tasks after the last task
  while (sec < g.sections.length - 1) {
    rows.push({ y, section: ++sec });
    y += secH;
  }
  const barH = Math.max(fs * 1.25, rowH * 0.62);
  const ms = Math.min(barH, fs * 1.3) * 0.5;
  const pad = fs * 0.5;
  // what each task says: inside the bar when it fits, else after it
  let right = labelW + plotW;
  const texts = g.tasks.map((t) => {
    const pct = Number.isNaN(t.progress) || t.milestone ? '' : `${Math.round(t.progress * 100)}%`;
    const info =
      props.notes === 'none'
        ? ''
        : props.notes === 'dates' && !t.milestone
          ? `${dateLabel(t.start)} – ${dateLabel(t.end)}`
          : t.milestone
            ? dateLabel(t.start)
            : lengthLabel(t.end - t.start);
    const note = [info, pct].filter(Boolean).join(' · ');
    const x0 = x(t.start);
    const x1 = t.milestone ? x0 + ms : x(t.end);
    const room = t.milestone || thin ? 0 : x1 - x0 - pad * 2;
    // on a solid bar with progress the colour changes mid-bar: the note goes after it
    const noteRoom = props.bars === 'solid' && pct ? -1 : room;
    const inner: Txt[] = [];
    const trail: Omit<Txt, 'x' | 'w'>[] = [];
    const label = inBar ? name(t) : '';
    const lw = label ? tw(label, 500) : 0;
    if (label && lw <= room) {
      inner.push({ x: x0 + pad, s: label, kind: 'label', w: lw });
      if (note && nw(note) <= noteRoom - lw - pad) {
        inner.push({ x: x1 - pad, s: note, kind: 'note', end: true, w: nw(note) });
      } else if (note) {
        trail.push({ s: note, kind: 'note' });
      }
    } else {
      if (label) {
        trail.push({ s: label, kind: 'label' });
      }
      if (note && !label && nw(note) <= noteRoom) {
        inner.push({ x: x0 + pad, s: note, kind: 'note', w: nw(note) });
      } else if (note) {
        trail.push({ s: note, kind: 'note' });
      }
    }
    if (t.owner) {
      trail.push({ s: t.owner, kind: 'note' });
    }
    // room after the bar for a dependency line to turn down
    let cx = x1 + fs * 0.9;
    const after: Txt[] = trail.map((tr) => {
      const w = tr.kind === 'label' ? tw(tr.s) : nw(tr.s);
      const at = { ...tr, x: cx, w };
      cx += w + fs * 0.7;
      return at;
    });
    if (after.length) {
      right = Math.max(right, cx - fs * 0.7);
    }
    return { inner, after };
  });
  return { fs, rowH, secH, axisH, labelW, min, max, dayW, x, plotW, rows, barH, ms, texts, name, w: right, h: y };
});

/** a polyline with rounded corners */
function rounded(pts: [number, number][], r: number): string {
  const p = pts.filter((q, i) => !i || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.5);
  let d = `M${f(p[0][0])},${f(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const s: [number, number] = [b[0] - ((b[0] - a[0]) / l1) * rr, b[1] - ((b[1] - a[1]) / l1) * rr];
    const e: [number, number] = [b[0] + ((c[0] - b[0]) / l2) * rr, b[1] + ((c[1] - b[1]) / l2) * rr];
    d += `L${f(s[0])},${f(s[1])}Q${f(b[0])},${f(b[1])} ${f(e[0])},${f(e[1])}`;
  }
  const z = p[p.length - 1];
  return `${d}L${f(z[0])},${f(z[1])}`;
}

function renderGantt(g: Gantt, box: Box, ctx: PanelCtx): string {
  if (!g.tasks.length) {
    return '';
  }
  const T = ctx.theme;
  const P = ctx.props;
  const G = geometry(g, ctx);
  const { fs, x } = G;
  const X = (t: number) => box.x + x(t);
  const bottom = box.y + G.h;
  const grid = T.group.stroke;
  const out: string[] = [];
  const ink = nodeInk(T);
  const text = (tx: number, ty: number, s: string, weight: number, fill?: string, end = false) =>
    `<text x="${f(tx)}" y="${f(ty)}" dominant-baseline="central"${end ? ' text-anchor="end"' : ''} font-size="${f(fs)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} xml:space="preserve">${tspans(parseInline(s), fill ? { ...ink, text: fill } : ink, T)}</text>`;

  const note = (tx: number, ty: number, s: string, fill: string, end = false) =>
    `<text x="${f(tx)}" y="${f(ty)}" dominant-baseline="central"${end ? ' text-anchor="end"' : ''} font-size="${f(fs * 0.82)}" font-weight="500" fill="${fill}">${esc(s)}</text>`;

  // weekends, then the tick grid and the axis labels
  // one rect per weekend day: skipped over very long spans
  if (P.weekends === 'show' && G.dayW >= fs * 0.3 && (G.max - G.min) / DAY <= MAX_WEEKEND_DAYS) {
    for (let t = G.min; t < G.max; t += DAY) {
      const wd = new Date(t).getUTCDay();
      if (wd === 0 || wd === 6) {
        out.push(
          `<rect x="${f(X(t))}" y="${f(box.y + G.axisH * 0.8)}" width="${f(G.dayW)}" height="${f(G.h - G.axisH * 0.8)}" fill="${grid}" opacity="0.14"/>`,
        );
      }
    }
  }
  const today = P.today === 'now' ? Math.floor(Date.now() / DAY) * DAY : parseDate(P.today ?? '');
  const showToday = today >= G.min && today <= G.max;
  const tag = showToday ? `today · ${dateLabel(today)}` : '';
  const tagW = tag ? ctx.measure(tag, fs * 0.72, 650, T.mono) + fs * 0.8 : 0;
  const plotR = box.x + G.labelW + G.plotW;
  // the today tag sits in the axis row, kept inside the plot
  const tagX = Math.max(box.x + G.labelW, Math.min(X(today) - tagW / 2, plotR - tagW));
  for (const tk of ticks(G.min, G.max, G.dayW, fs * 5.5)) {
    const tx = X(tk.t);
    const lw = ctx.measure(tk.label, fs * 0.82, 400, T.mono);
    // labels near the ends are pinned inside; those under the today tag drop out
    const lx = Math.max(box.x + G.labelW + lw / 2, Math.min(tx, plotR - lw / 2));
    const hidden = tag && lx + lw / 2 > tagX - fs * 0.4 && lx - lw / 2 < tagX + tagW + fs * 0.4;
    if (P.grid !== 'none') {
      out.push(
        `<path d="M${f(tx)},${f(box.y + G.axisH * 0.75)}V${f(bottom)}" stroke="${grid}" stroke-width="1" opacity="0.45"/>`,
      );
    }
    if (!hidden) {
      out.push(
        `<text x="${f(lx)}" y="${f(box.y + G.axisH * 0.35)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.82)}" fill="${T.node.sub}">${esc(tk.label)}</text>`,
      );
    }
  }
  out.push(
    `<path d="M${f(box.x + G.labelW)},${f(box.y + G.axisH * 0.75)}H${f(box.x + G.labelW + G.plotW)}" stroke="${grid}" stroke-width="1.5"/>`,
  );

  // where each task's row sits
  const rowOf = new Map<number, number>();
  for (const r of G.rows) {
    if (r.task !== undefined) {
      rowOf.set(r.task, r.y);
    }
  }
  const top = (i: number) => box.y + rowOf.get(i)!;
  const cy = (i: number) => top(i) + G.rowH / 2;

  const toneOf = (t: Task) => t.tone ?? g.sectionTones[t.section] ?? (t.crit ? 'red' : undefined);
  const rowW = G.labelW + G.plotW;
  // zebra rows, so a label lines up with its bar
  if (P.rows !== 'plain') {
    let k = 0;
    for (const r of G.rows) {
      if (r.section !== undefined) {
        k = 0;
      } else if (k++ % 2) {
        out.push(
          `<rect x="${f(box.x - fs * 0.4)}" y="${f(box.y + r.y)}" width="${f(rowW + fs * 0.4)}" height="${f(G.rowH)}" rx="3" fill="${grid}" opacity="0.16"/>`,
        );
      }
    }
  }
  for (const r of G.rows) {
    if (r.section !== undefined) {
      const sy = box.y + r.y + G.secH / 2;
      const st = g.sectionTones[r.section];
      const sc = inkColor(st, T, T.node.sub);
      out.push(
        `<path d="M${f(box.x)},${f(box.y + r.y + 1)}H${f(box.x + rowW)}" stroke="${grid}" stroke-width="1" opacity="0.6"/>`,
        text(box.x, sy, g.sections[r.section], 700, sc),
      );
      // summary bar over the section's tasks
      const own = g.tasks.filter((t) => t.section === r.section);
      if (own.length && P.summary !== 'hide') {
        const a = X(Math.min(...own.map((t) => t.start)));
        const b = Math.max(a + 2, X(Math.max(...own.map((t) => t.end))));
        const h = fs * 0.32;
        out.push(
          `<path d="M${f(a)},${f(sy + h * 1.6)}V${f(sy - h / 2)}H${f(b)}V${f(sy + h * 1.6)}" fill="none" stroke="${sc}" stroke-width="1.2" opacity="0.7"/>`,
          `<rect x="${f(a)}" y="${f(sy - h / 2)}" width="${f(b - a)}" height="${f(h)}" fill="${sc}" opacity="0.55"/>`,
        );
      }
    }
  }

  // the today line runs under the bars and labels; its tag goes on top last
  if (showToday) {
    out.push(
      `<path d="M${f(X(today))},${f(box.y + G.axisH * 0.35)}V${f(bottom)}" stroke="${inkColor('red', T, T.accent)}" stroke-width="1.5" stroke-dasharray="4 3"/>`,
    );
  }

  // dependency arrows, under the bars, in the diagram's edge ink. A target
  // that starts right of its source gets an L: out, down, straight in. One
  // that starts earlier runs along the gap above its row, so the line never
  // sits on a row's centre. The line stops where the head starts.
  if (P.arrows !== 'hide') {
    const ids = new Map(g.tasks.map((t, i) => [t.id, i]));
    const stub = fs * 0.6;
    const ac = T.edge.stroke;
    const sw = Math.min(T.edgeWidth, 1.5);
    const hl = 4 + sw * 2;
    g.tasks.forEach((t, i) => {
      for (const a of t.after) {
        const j = ids.get(a);
        if (j === undefined || j === i) {
          continue;
        }
        const from = g.tasks[j];
        const sx = from.milestone ? X(from.start) + G.ms : X(from.end);
        const sy = cy(j);
        const tx = t.milestone ? X(t.start) - G.ms : X(t.start);
        const ty = cy(i);
        const end = tx - hl * 0.78;
        let d: string;
        if (P.arrows === 'curved') {
          const k = Math.max(fs * 0.9, Math.abs(end - sx) / 2);
          d = `M${f(sx)},${f(sy)}C${f(sx + k)},${f(sy)} ${f(end - k)},${f(ty)} ${f(end)},${f(ty)}`;
        } else if (end - sx >= stub * 1.5) {
          const x = Math.min(sx + stub, end - stub * 0.75);
          d = rounded(
            [
              [sx, sy],
              [x, sy],
              [x, ty],
              [end, ty],
            ],
            fs * 0.35,
          );
        } else {
          const lane = ty > sy ? top(i) : top(i) + G.rowH;
          d = rounded(
            [
              [sx, sy],
              [sx + stub, sy],
              [sx + stub, lane],
              [end - stub, lane],
              [end - stub, ty],
              [end, ty],
            ],
            fs * 0.35,
          );
        }
        out.push(
          `<path d="${d}" fill="none" stroke="${ac}" stroke-width="${f(sw)}" stroke-linejoin="round"/>`,
          renderHead({ x: tx, y: ty }, 0, 'arrow', ac, sw, hl),
        );
      }
    });
  }

  const style = P.bars === 'solid' || P.bars === 'outline' || P.bars === 'thin' ? P.bars : 'soft';
  const hatches = new Map<string, string>();
  const hatch = (c: string) => {
    const key = `${c}|${style}`;
    let id = hatches.get(key);
    if (!id) {
      id = `${ctx.idPrefix ?? 'mg'}-hatch-${Math.round(box.x)}-${Math.round(box.y)}-${hatches.size}`;
      hatches.set(key, id);
      const sc = style === 'solid' ? contrast(c) : c;
      out.push(
        `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)"><rect width="3" height="7" fill="${sc}" opacity="${style === 'solid' ? 0.28 : 0.22}"/></pattern></defs>`,
      );
    }
    return id;
  };
  g.tasks.forEach((t, i) => {
    const y = cy(i);
    const base = toneOf(t);
    const tc = base ? T.tone(base) : undefined;
    const solid = inkColor(base, T, T.accent);
    if (P.labels !== 'bar') {
      out.push(text(box.x, y, G.name(t), 400, t.done ? T.node.sub : undefined));
    }
    const op = t.done ? ' opacity="0.55"' : '';
    const { inner, after } = G.texts[i];
    for (const a of after) {
      out.push(
        a.kind === 'label'
          ? text(box.x + a.x, y, a.s, 400, t.done ? T.node.sub : undefined)
          : note(box.x + a.x, y, a.s, T.node.sub),
      );
    }
    if (t.milestone) {
      const mx = X(t.start);
      out.push(
        `<path d="M${f(mx)},${f(y - G.ms)}L${f(mx + G.ms)},${f(y)}L${f(mx)},${f(y + G.ms)}L${f(mx - G.ms)},${f(y)}Z" fill="${solid}" stroke="${T.background === 'none' ? T.node.fill : T.background}" stroke-width="1.5"${op}/>`,
      );
      return;
    }
    const x0 = X(t.start);
    const w = Math.max(2, X(t.end) - x0);
    const bh = style === 'thin' ? Math.max(4, fs * 0.38) : G.barH;
    const bt = y - bh / 2;
    const rx = style === 'thin' ? bh / 2 : Math.min(bh / 3, w / 2);
    const stroke = t.crit ? inkColor('red', T, solid) : solid;
    const hasProgress = !Number.isNaN(t.progress);
    const rect = (rw: number, attrs: string) =>
      `<rect x="${f(x0)}" y="${f(bt)}" width="${f(rw)}" height="${f(bh)}" rx="${f(rx)}" ${attrs}${op}/>`;
    // the track: soft tint, full colour, outline or a slim line
    const sw = style === 'outline' ? 1.6 : t.crit || t.active ? 1.8 : style === 'soft' ? 1.2 : 0;
    const fill = style === 'soft' ? (tc?.fill ?? T.node.fill) : style === 'outline' ? 'none' : solid;
    const faint = (style === 'solid' || style === 'thin') && hasProgress ? ' fill-opacity="0.3"' : '';
    out.push(rect(w, `fill="${fill}"${faint}${sw ? ` stroke="${stroke}" stroke-width="${sw}"` : ''}`));
    // progress: the done share in the full colour
    const pw = hasProgress && t.progress > 0 ? Math.min(w, Math.max(rx * 2, w * t.progress)) : 0;
    if (pw) {
      out.push(rect(pw, `fill="${solid}"${style === 'soft' || style === 'outline' ? ' opacity="0.3"' : ''}`));
    }
    // active: the work still open is striped
    if (t.active && style !== 'thin' && w - pw > 2) {
      out.push(
        `<rect x="${f(x0 + pw)}" y="${f(bt)}" width="${f(w - pw)}" height="${f(bh)}" rx="${f(rx)}" fill="url(#${hatch(solid)})"/>`,
      );
    }
    for (const a of inner) {
      // on a solid bar, text over the full colour gets the contrast ink
      const right = box.x + a.x + (a.end ? 0 : a.w);
      const on =
        style === 'solid' && (!hasProgress || right <= x0 + pw - fs * 0.2)
          ? contrast(solid)
          : (tc?.text ?? T.node.text);
      out.push(a.kind === 'label' ? text(box.x + a.x, y, a.s, 500, on, a.end) : note(box.x + a.x, y, a.s, on, a.end));
    }
  });

  if (showToday) {
    const c = inkColor('red', T, T.accent);
    const ty = box.y + G.axisH * 0.35;
    out.push(
      `<rect x="${f(tagX)}" y="${f(ty - fs * 0.55)}" width="${f(tagW)}" height="${f(fs * 1.1)}" rx="${f(fs * 0.55)}" fill="${c}"/>`,
      `<text x="${f(tagX + tagW / 2)}" y="${f(ty)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.72)}" font-weight="650" fill="${contrast(c)}">${esc(tag)}</text>`,
    );
  }
  return out.join('');
}

export const ganttKind: PanelKind<Gantt> = {
  name: 'gantt',
  guide:
    '`id "Label" [color, done, active, crit, milestone, progress: 60%, owner: ana]: start, length`. start: a date or `after a b` (empty: after the task above); length: 3h, 5d, 2w or an end date. `--- Section [color] ---` groups rows.',
  layoutParts: 'a task id adds room above its row',
  syntax: 'gantt id "Title" [today: 2025-01-20] { api "Build API": 2025-01-06, 2w }',
  options: {
    today: 'text',
    scale: ['day', 'week', 'month'],
    bars: ['soft', 'solid', 'outline', 'thin'],
    labels: ['left', 'bar'],
    notes: ['length', 'dates', 'none'],
    density: ['compact', 'normal', 'loose'],
    rows: ['striped', 'plain'],
    grid: ['show', 'none'],
    summary: ['show', 'hide'],
    weekends: ['hide', 'show'],
    arrows: ['elbow', 'curved', 'hide'],
  },
  parse: parseGantt,
  measure(g, ctx) {
    if (!g.tasks.length) {
      return { w: 0, h: 0 };
    }
    const G = geometry(g, ctx);
    return { w: G.w, h: G.h };
  },
  render: renderGantt,
  parts: (g) =>
    g.tasks.map((t) => ({
      id: t.id,
      label: t.label === t.id ? t.id : `${t.id}: ${t.label}`,
      kind: t.milestone ? 'milestone' : 'task',
      tone: t.tone,
    })),
  editPart: recolor((body, id, tone, g) => {
    const i = taskLines(body)[g.tasks.findIndex((t) => t.id === id)];
    if (i === undefined) {
      return null;
    }
    const out = [...body];
    out[i] = setLineProp(body[i], HEAD_RE, 'color', tone);
    return out;
  }),
  handles(g, box, ctx) {
    if (!g.tasks.length) {
      return [];
    }
    const G = geometry(g, ctx);
    return G.rows.flatMap((r): PanelHandle[] =>
      r.task === undefined
        ? []
        : [
            {
              part: g.tasks[r.task].id,
              x: box.x + G.labelW - G.fs * 0.5,
              y: box.y + r.y + 2,
              axis: 'y',
              title: `move ${g.tasks[r.task].id}`,
            },
          ],
    );
  },
};

export const gantt: YuhwaPlugin = {
  name: 'gantt',
  panels: [ganttKind],
};
