/**
 * Timelines as a panel:
 *
 *   timeline roadmap "Roadmap" {
 *     2025 Q1: Private beta
 *       - 40 design partners
 *     2025 Q2 [green]: **Launch**
 *     2025 Q4 [amber]: EU region
 *   }
 *
 * `when [color]: title`, then indented `- detail` lines. A colon only splits
 * when a space follows it, so times like `12:30: deploy` work. Add
 * `[direction: down]` to the header to run top to bottom.
 *
 * Draggable parts (`layout { roadmap:e3 40 }`): an event, by its `when` when
 * that is one word and unique, else `e<n>`, adds room before it along the axis.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, PanelHandle } from '../plugin.ts';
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
  onlyColor,
  parseProps,
  setLineProp,
  splitTrailingProps,
} from '../plugin.ts';

interface Event {
  when: string;
  title: string;
  tone?: string;
  details: string[];
}

/** largest of `init` and every value; a loop, since spreading 100k+ values overflows the stack */
function maxOf(values: number[], init: number): number {
  let m = init;
  for (const v of values) {
    if (v > m) {
      m = v;
    }
  }
  return m;
}

const EVENT_RE = /^(.+?)(?:\s*\[([^\]]+)\])?:\s+(.*)$/;
const HEAD_RE = /^(\s*.+?)(?:\s*\[([^\]]*)\])?(:\s+.*)$/;

function parseTimeline(body: string[], _props: unknown, warn: (i: number, msg: string) => void): Event[] {
  const out: Event[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    const det = line.match(/^[-*]\s+(.*)$/);
    if (det) {
      if (out.length) {
        out[out.length - 1].details.push(det[1]);
      } else {
        warn(i, 'timeline: a "- detail" line needs an event above it');
      }
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const m = core.match(EVENT_RE);
    if (m) {
      out.push({ when: m[1].trim(), tone: tail.color ?? parseProps(m[2]).color, title: m[3], details: [] });
    } else {
      warn(i, `timeline: cannot read "${line}" (expected "when: title" or "- detail")`);
    }
  });
  return out;
}

function eventParts(ev: Event[]): string[] {
  const seen = new Set<string>();
  return ev.map((e, i) => {
    const k = !/\s/.test(e.when) && !seen.has(e.when) && !/^e\d+$/.test(e.when) ? e.when : `e${i + 1}`;
    seen.add(k);
    return k;
  });
}

/** body index of each event's `when: title` line */
function eventLines(body: string[]): number[] {
  const out: number[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    // match the parser: trailing `[props]` come off before the event pattern
    if (line && !/^(\/\/|#|[-*]\s)/.test(line) && EVENT_RE.test(splitTrailingProps(line, onlyColor)[0])) {
      out.push(i);
    }
  });
  return out;
}

const geometry = perPass(function geometry(ev: Event[], ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.9;
  const vertical = props.direction === 'down';
  const tw = (t: string, size = fs, weight = 400) => segsW(parseInline(t), size, theme.mono, measure, weight);
  const whenW = ev.map((e) => measure(e.when, fs * 0.9, 600, theme.mono));
  const bodyW = ev.map((e) =>
    maxOf(
      e.details.map((d) => tw(d, fs * 0.92)),
      tw(e.title, fs, 600),
    ),
  );
  const lines = ev.map((e) => 1 + e.details.length);
  const parts = eventParts(ev);
  // each event's step along the axis, plus the room a drag added before it
  const steps = vertical
    ? ev.map((_, i) => lines[i] * fs * 1.45 + fs * 1.2)
    : ev.map((_, i) => Math.max(whenW[i], bodyW[i], fs * 7) + fs * 1.6);
  const gap = fs * (vertical ? 1.2 : 1.6);
  const at: number[] = [];
  steps.forEach((_, i) => {
    const e = i ? Math.max(-gap * 0.75, ctx.offsets[parts[i]]?.x ?? 0) : 0;
    at.push(i ? at[i - 1] + steps[i - 1] + e : 0);
  });
  const end = ev.length ? at[at.length - 1] + steps[steps.length - 1] - gap : 0;
  if (vertical) {
    const left = maxOf(whenW, 0) + 18;
    return { fs, vertical, left, at, parts, w: left + 22 + maxOf(bodyW, 0), h: end + fs * 0.6 };
  }
  return { fs, vertical, left: 0, at, parts, w: end, h: fs * 3.4 + maxOf(lines, 1) * fs * 1.45 };
});

function renderTimeline(ev: Event[], box: Box, ctx: PanelCtx): string {
  if (!ev.length) {
    return '';
  }
  const T = ctx.theme;
  const g = geometry(ev, ctx);
  const { fs } = g;
  const ink = nodeInk(T);
  const axis = T.group.stroke;
  const out: string[] = [];
  const dot = (x: number, y: number, e: Event) => {
    const c = inkColor(e.tone, T, T.accent);
    return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(fs * 0.42)}" fill="${T.background === 'none' ? T.node.fill : T.background}" stroke="${c}" stroke-width="2.5"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(fs * 0.18)}" fill="${c}"/>`;
  };
  const text = (x: number, y: number, s: string, size: number, weight: number, anchor: string, muted: boolean) =>
    `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} xml:space="preserve">${tspans(parseInline(s), ink, T, muted)}</text>`;
  if (g.vertical) {
    const ax = box.x + g.left;
    out.push(
      `<path d="M${f(ax)},${f(box.y + fs * 0.5)}V${f(box.y + g.h - fs * 0.5)}" stroke="${axis}" stroke-width="2" stroke-linecap="round"/>`,
    );
    ev.forEach((e, i) => {
      const y = box.y + fs * 0.5 + g.at[i];
      out.push(
        `<text x="${f(ax - 16)}" y="${f(y)}" dominant-baseline="central" text-anchor="end" font-size="${f(fs * 0.9)}" font-weight="600" fill="${inkColor(e.tone, T, T.node.sub)}">${esc(e.when)}</text>`,
      );
      out.push(dot(ax, y, e));
      out.push(text(ax + 20, y, e.title, fs, 600, 'start', false));
      e.details.forEach((d, k) => out.push(text(ax + 20, y + (k + 1) * fs * 1.45, d, fs * 0.92, 400, 'start', true)));
    });
    return out.join('');
  }
  const ay = box.y + fs * 1.9;
  out.push(
    `<path d="M${f(box.x)},${f(ay)}H${f(box.x + box.w)}" stroke="${axis}" stroke-width="2" stroke-linecap="round"/>`,
  );
  ev.forEach((e, i) => {
    const x = box.x + g.at[i];
    out.push(
      `<text x="${f(x)}" y="${f(box.y + fs * 0.5)}" dominant-baseline="central" font-size="${f(fs * 0.9)}" font-weight="600" fill="${inkColor(e.tone, T, T.node.sub)}">${esc(e.when)}</text>`,
    );
    out.push(dot(x + fs * 0.42, ay, e));
    out.push(text(x, ay + fs * 1.55, e.title, fs, 600, 'start', false));
    e.details.forEach((d, k) =>
      out.push(text(x, ay + fs * 1.55 + (k + 1) * fs * 1.45, d, fs * 0.92, 400, 'start', true)),
    );
  });
  return out.join('');
}

export const timelineKind: PanelKind<Event[]> = {
  name: 'timeline',
  guide:
    '`when [color]: title`, then indented `- detail` lines. The colon needs a space after it, so `12:30: deploy` works.',
  layoutParts: 'an event by its one-word `when`, else `e<n>`, adds room before it',
  syntax: 'timeline id "Title" [direction: down] { 2025 Q1: Launch }',
  options: { direction: ['right', 'down'] },
  parse: parseTimeline,
  measure(ev, ctx) {
    if (!ev.length) {
      return { w: 0, h: 0 };
    }
    const g = geometry(ev, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderTimeline,
  parts: (ev) =>
    eventParts(ev).map((id, i) => ({ id, label: `${ev[i].when}: ${ev[i].title}`, kind: 'event', tone: ev[i].tone })),
  editPart: recolor((body, id, tone, ev) => {
    const i = eventLines(body)[eventParts(ev).indexOf(id)];
    if (i === undefined) {
      return null;
    }
    const out = [...body];
    out[i] = setLineProp(body[i], HEAD_RE, 'color', tone, onlyColor);
    return out;
  }),
  handles(ev, box, ctx) {
    if (!ev.length) {
      return [];
    }
    const g = geometry(ev, ctx);
    return ev.slice(1).map((e, k): PanelHandle =>
      g.vertical
        ? {
            part: g.parts[k + 1],
            x: box.x + g.left,
            y: box.y + ctx.fs * 0.45 + g.at[k + 1],
            axis: 'y',
            title: `move ${e.when}`,
          }
        : {
            part: g.parts[k + 1],
            x: box.x + g.at[k + 1] + g.fs * 0.42,
            y: box.y + g.fs * 1.9,
            axis: 'x',
            title: `move ${e.when}`,
          },
    );
  },
};

export const timeline: YuhwaPlugin = {
  name: 'timeline',
  panels: [timelineKind],
};
