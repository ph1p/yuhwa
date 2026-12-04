/** Gantt geometry and SVG: rows, bars, labels, dependencies. */
import type { PanelCtx, Box, PanelHandle } from '../../plugin.ts';
import { perPass, esc, f, inkColor, nodeInk, parseInline, segsW, tspans, renderHead, cssHex } from '../../plugin.ts';
import { DAY, type Gantt, MAX_PLOT, MAX_WEEKEND_DAYS, type Task, todayOf } from './parse.ts';
import { dateLabel, lengthLabel, ticks } from './axis.ts';

/** black or white, whichever reads better on `c` */
function contrast(c: string): string {
  const h = cssHex(c);
  if (!h) {
    return '#fff';
  }
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111827' : '#fff';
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
  const zoom = { day: fs * 2.4, week: fs * 0.8, month: fs * 0.22, quarter: fs * 0.075, year: fs * 0.024 }[
    props.scale ?? ''
  ];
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
            : (t.span ?? lengthLabel(t.end - t.start));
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

export function renderGantt(g: Gantt, box: Box, ctx: PanelCtx): string {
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
  const today = todayOf(P.today);
  const showToday = today >= G.min && today <= G.max;
  const tag = showToday ? `today · ${dateLabel(today)}` : '';
  const tagW = tag ? ctx.measure(tag, fs * 0.72, 650, T.mono) + fs * 0.8 : 0;
  const plotR = box.x + G.labelW + G.plotW;
  // the today tag sits in the axis row, kept inside the plot
  const tagX = Math.max(box.x + G.labelW, Math.min(X(today) - tagW / 2, plotR - tagW));
  for (const tk of ticks(G.min, G.max, G.dayW, fs * 5.5, P.scale)) {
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
      if (P.summary === 'show' ? own.length : P.summary !== 'hide' && own.length > 1) {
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
  // `after` deps draw unless the header or the task hides them; `a -> b`
  // lines always draw.
  const ids = new Map(g.tasks.map((t, i) => [t.id, i]));
  const pairs: [number, number][] = [];
  const seen = new Set<string>();
  const pair = (a: string, i: number) => {
    const j = ids.get(a);
    if (j !== undefined && j !== i && !seen.has(`${j}>${i}`)) {
      seen.add(`${j}>${i}`);
      pairs.push([j, i]);
    }
  };
  if (P.arrows !== 'hide') {
    g.tasks.forEach((t, i) => {
      if (!t.noArrows) {
        t.after.forEach((a) => pair(a, i));
      }
    });
  }
  for (const l of g.links) {
    const i = ids.get(l.to);
    if (i !== undefined) {
      pair(l.from, i);
    }
  }
  if (pairs.length) {
    const stub = fs * 0.6;
    const ac = T.edge.stroke;
    const sw = Math.min(T.edgeWidth, 1.5);
    const hl = 4 + sw * 2;
    for (const [j, i] of pairs) {
      const t = g.tasks[i];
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

/** the panel size: what `measure` reports */
export function measureGantt(g: Gantt, ctx: PanelCtx): { w: number; h: number } {
  if (!g.tasks.length) {
    return { w: 0, h: 0 };
  }
  const G = geometry(g, ctx);
  return { w: G.w, h: G.h };
}

/** a drag handle per task row, for the editor */
export function ganttHandles(g: Gantt, box: Box, ctx: PanelCtx): PanelHandle[] {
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
}
