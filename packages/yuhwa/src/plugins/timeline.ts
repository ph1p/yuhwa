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
 * `when [tone]: title`, then indented `- detail` lines. A colon only splits
 * when a space follows it, so times like `12:30: deploy` work. Add
 * `[direction: down]` to the header to run top to bottom.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind } from '../core/plugin.ts';
import type { Box } from '../core/types.ts';
import { esc, f, inkColor, parseInline, segsW, tspans } from '../core/inline.ts';

interface Event {
  when: string;
  title: string;
  tone?: string;
  details: string[];
}

const EVENT_RE = /^(.+?)(?:\s*\[([#\w-]+)\])?:\s+(.*)$/;

function parseTimeline(body: string[], _props: unknown, warn: (i: number, msg: string) => void): Event[] {
  const out: Event[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) return;
    const det = line.match(/^[-*]\s+(.*)$/);
    if (det) {
      if (out.length) out[out.length - 1].details.push(det[1]);
      else warn(i, 'timeline: a "- detail" line needs an event above it');
      return;
    }
    const m = line.match(EVENT_RE);
    if (m) out.push({ when: m[1].trim(), tone: m[2], title: m[3], details: [] });
    else warn(i, `timeline: cannot read "${line}" (expected "when: title" or "- detail")`);
  });
  return out;
}

function geometry(ev: Event[], ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.9;
  const vertical = props.direction === 'down';
  const tw = (t: string, size = fs, weight = 400) => segsW(parseInline(t), size, theme.mono, measure, weight);
  const whenW = ev.map((e) => measure(e.when, fs * 0.9, 600, theme.mono));
  const bodyW = ev.map((e) => Math.max(tw(e.title, fs, 600), ...e.details.map((d) => tw(d, fs * 0.92))));
  const lines = ev.map((e) => 1 + e.details.length);
  if (vertical) {
    const left = Math.max(0, ...whenW) + 18;
    const rows = ev.map((_, i) => lines[i] * fs * 1.45 + fs * 1.2);
    return {
      fs,
      vertical,
      left,
      rows,
      cols: [] as number[],
      w: left + 22 + Math.max(0, ...bodyW),
      h: rows.reduce((a, b) => a + b, 0) - fs * 0.6,
    };
  }
  const cols = ev.map((_, i) => Math.max(whenW[i], bodyW[i], fs * 7) + fs * 1.6);
  const h = fs * 3.4 + Math.max(1, ...lines) * fs * 1.45;
  return { fs, vertical, left: 0, rows: [] as number[], cols, w: cols.reduce((a, b) => a + b, 0) - fs * 1.6, h };
}

function renderTimeline(ev: Event[], box: Box, ctx: PanelCtx): string {
  if (!ev.length) return '';
  const T = ctx.theme;
  const g = geometry(ev, ctx);
  const { fs } = g;
  const ink = { text: T.node.text, sub: T.node.sub, stroke: T.node.stroke };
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
    let y = box.y + fs * 0.5;
    out.push(
      `<path d="M${f(ax)},${f(y)}V${f(box.y + g.h - fs * 0.5)}" stroke="${axis}" stroke-width="2" stroke-linecap="round"/>`,
    );
    ev.forEach((e, i) => {
      out.push(
        `<text x="${f(ax - 16)}" y="${f(y)}" dominant-baseline="central" text-anchor="end" font-size="${f(fs * 0.9)}" font-weight="600" fill="${inkColor(e.tone, T, T.node.sub)}">${esc(e.when)}</text>`,
      );
      out.push(dot(ax, y, e));
      out.push(text(ax + 20, y, e.title, fs, 600, 'start', false));
      e.details.forEach((d, k) => out.push(text(ax + 20, y + (k + 1) * fs * 1.45, d, fs * 0.92, 400, 'start', true)));
      y += g.rows[i];
    });
    return out.join('');
  }
  const ay = box.y + fs * 1.9;
  out.push(
    `<path d="M${f(box.x)},${f(ay)}H${f(box.x + box.w)}" stroke="${axis}" stroke-width="2" stroke-linecap="round"/>`,
  );
  let x = box.x;
  ev.forEach((e, i) => {
    out.push(
      `<text x="${f(x)}" y="${f(box.y + fs * 0.5)}" dominant-baseline="central" font-size="${f(fs * 0.9)}" font-weight="600" fill="${inkColor(e.tone, T, T.node.sub)}">${esc(e.when)}</text>`,
    );
    out.push(dot(x + fs * 0.42, ay, e));
    out.push(text(x, ay + fs * 1.55, e.title, fs, 600, 'start', false));
    e.details.forEach((d, k) =>
      out.push(text(x, ay + fs * 1.55 + (k + 1) * fs * 1.45, d, fs * 0.92, 400, 'start', true)),
    );
    x += g.cols[i];
  });
  return out.join('');
}

export const timelineKind: PanelKind<Event[]> = {
  name: 'timeline',
  syntax: 'timeline id "Title" [direction: down] { 2025 Q1: Launch }',
  options: { direction: ['right', 'down'] },
  parse: parseTimeline,
  measure(ev, ctx) {
    if (!ev.length) return { w: 0, h: 0 };
    const g = geometry(ev, ctx);
    return { w: g.w, h: g.h };
  },
  render: renderTimeline,
};

export const timeline: YuhwaPlugin = {
  name: 'timeline',
  panels: [timelineKind],
};
