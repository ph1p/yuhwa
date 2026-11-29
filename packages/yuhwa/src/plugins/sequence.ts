/**
 * Sequence diagrams as a panel:
 *
 *   sequence login "Sign in" [numbered] {
 *     participant user "Customer" [tone: purple]
 *     user -> api: POST /login
 *     api -> db: find user
 *     db --> api: row
 *     note api: checks the password hash
 *     --- session ---
 *     api --> user: 200 + cookie
 *   }
 *
 * Participants appear in order of first use unless declared;
 * `participant a, b, c` fixes the order in one line. Arrows: `->`
 * solid, `-->` dashed reply, `..>` dotted, `=>` thick. `a -> a` loops back.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind } from '../core/plugin.ts';
import type { Box } from '../core/types.ts';
import { esc, f, parseInline, segsW, tspans } from '../core/inline.ts';

interface Part {
  id: string;
  label: string;
  tone?: string;
  actor: boolean;
}

type Step =
  | { kind: 'msg'; from: string; to: string; text: string; line: 'solid' | 'dashed' | 'dotted' | 'thick'; n: number }
  | { kind: 'note'; over: string[]; text: string }
  | { kind: 'divider'; text: string };

interface Seq {
  parts: Part[];
  steps: Step[];
}

const ID = String.raw`[\p{L}_][\p{L}\p{N}_-]*`;
const PART_RE = new RegExp(String.raw`^(participant|actor)\s+(${ID})(?:\s+"([^"]*)")?(?:\s*\[([^\]]*)\])?$`, 'u');
const MSG_RE = new RegExp(String.raw`^(${ID})\s*(-->|->|\.\.>|=>)\s*(${ID})\s*(?::\s*(.*))?$`, 'u');
const LIST_RE = new RegExp(String.raw`^(participant|actor)\s+(${ID}(?:\s*,\s*${ID})+)$`, 'u');
const NOTE_RE = new RegExp(String.raw`^note\s+(${ID}(?:\s*,\s*${ID})*)\s*:\s*(.*)$`, 'u');
const DIV_RE = /^(?:-{3,}|={2,})\s*(.*?)\s*(?:-{3,}|={2,})?$/;

const LINES = { '->': 'solid', '-->': 'dashed', '..>': 'dotted', '=>': 'thick' } as const;

function parseSeq(body: string[], _props: unknown, warn: (i: number, msg: string) => void): Seq {
  const parts: Part[] = [];
  const steps: Step[] = [];
  const part = (id: string) => {
    let p = parts.find((x) => x.id === id);
    if (!p) parts.push((p = { id, label: id, actor: false }));
    return p;
  };
  let n = 0;
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) return;
    let m: RegExpMatchArray | null;
    if ((m = line.match(PART_RE))) {
      const p = part(m[2]);
      p.actor = m[1] === 'actor';
      if (m[3] !== undefined) p.label = m[3];
      const tone = m[4]?.match(/tone\s*:\s*([#\w-]+)/)?.[1];
      if (tone) p.tone = tone;
    } else if ((m = line.match(LIST_RE))) {
      // `participant a, b, c` fixes the order without labels
      for (const id of m[2].split(',')) part(id.trim()).actor = m[1] === 'actor';
    } else if ((m = line.match(NOTE_RE))) {
      const over = m[1].split(',').map((s) => s.trim());
      over.forEach(part);
      steps.push({ kind: 'note', over, text: m[2] });
    } else if ((m = line.match(MSG_RE))) {
      part(m[1]);
      part(m[3]);
      steps.push({
        kind: 'msg',
        from: m[1],
        to: m[3],
        text: (m[4] ?? '').replace(/^"(.*)"$/, '$1'),
        line: LINES[m[2] as keyof typeof LINES],
        n: ++n,
      });
    } else if ((m = line.match(DIV_RE))) steps.push({ kind: 'divider', text: m[1] });
    else
      warn(
        i,
        `sequence: cannot read "${line}" (expected "a -> b: message", "note a: text", "participant a \\"Label\\"" or "--- section ---")`,
      );
  });
  return { parts, steps };
}

/** everything measured once, shared by measure and render */
function geometry(s: Seq, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.88;
  const numbered = props.numbered !== undefined && props.numbered !== 'false';
  const textW = (t: string) => segsW(parseInline(t), fs, theme.mono, measure);
  const boxH = ctx.fs * 2.5;
  const widths = s.parts.map((p) => Math.max(measure(p.label, ctx.fs, 600, theme.mono) + 28, ctx.fs * 6));
  // gaps between neighbouring lifelines, widened until every label fits
  const gaps = widths.slice(1).map((w, i) => (widths[i] + w) / 2 + 24);
  const idx = (id: string) => s.parts.findIndex((p) => p.id === id);
  const num = (st: Step & { kind: 'msg' }) => (numbered ? `${st.n}. ` : '');
  let tail = 0; // room right of the last lifeline for self loops
  const need = (a: number, b: number, w: number) => {
    const have = gaps.slice(a, b).reduce((x, y) => x + y, 0);
    if (have < w) gaps[b - 1] += w - have;
  };
  for (const st of s.steps) {
    if (st.kind === 'msg') {
      const a = idx(st.from);
      const b = idx(st.to);
      const w = textW(num(st) + st.text) + 28;
      if (a === b) {
        if (a < gaps.length) need(a, a + 1, w + 30);
        else tail = Math.max(tail, w + 30 - widths[a] / 2);
      } else need(Math.min(a, b), Math.max(a, b), w);
    } else if (st.kind === 'note') {
      const ii = st.over.map(idx).sort((x, y) => x - y);
      const w = textW(st.text) + 24;
      if (ii[0] !== ii[ii.length - 1]) need(ii[0], ii[ii.length - 1], w - 40);
    }
  }
  const xs: number[] = [widths[0] / 2];
  gaps.forEach((g, i) => xs.push(xs[i] + g));
  let w = s.parts.length ? xs[xs.length - 1] + widths[widths.length - 1] / 2 + Math.max(0, tail) : 0;
  // notes over one participant may stick out on the sides
  for (const st of s.steps)
    if (st.kind === 'note' && st.over.length === 1) w = Math.max(w, xs[idx(st.over[0])] + (textW(st.text) + 24) / 2);
  const rowH = (st: Step) =>
    st.kind === 'msg' ? (st.from === st.to ? fs * 3.6 : fs * 2.6) : st.kind === 'note' ? fs * 2.6 : fs * 2.4;
  const h = boxH * 2 + fs * 1.4 + s.steps.reduce((a, st) => a + rowH(st), 0);
  return { fs, boxH, widths, xs, w, h, rowH, idx, num, textW };
}

function arrowHead(x: number, y: number, dir: number, size: number, color: string, open: boolean): string {
  const d = `M${f(x - dir * size)},${f(y - size * 0.55)}L${f(x)},${f(y)}L${f(x - dir * size)},${f(y + size * 0.55)}`;
  return open
    ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.4"/>`
    : `<path d="${d}Z" fill="${color}"/>`;
}

function renderSeq(s: Seq, box: Box, ctx: PanelCtx): string {
  if (!s.parts.length) return '';
  const T = ctx.theme;
  const g = geometry(s, ctx);
  const { fs, boxH, xs } = g;
  const X = (i: number) => box.x + xs[i];
  const stroke = T.edge.stroke;
  const ink = { text: T.edge.text, sub: T.node.sub, stroke: T.node.stroke };
  const out: string[] = [];
  const top = box.y;
  const bottom = box.y + g.h - boxH;
  // lifelines
  s.parts.forEach((_, i) =>
    out.push(
      `<path d="M${f(X(i))},${f(top + boxH)}V${f(bottom)}" stroke="${T.node.stroke}" stroke-width="1" stroke-dasharray="3 4" opacity="0.7"/>`,
    ),
  );
  // participant boxes, top and bottom
  const head = (y: number) =>
    s.parts
      .map((p, i) => {
        const tone = p.tone ? T.tone(p.tone) : undefined;
        const w = g.widths[i];
        const rx = p.actor ? boxH / 2 : Math.min(10, T.radius + 2);
        return (
          `<rect x="${f(X(i) - w / 2)}" y="${f(y)}" width="${f(w)}" height="${f(boxH)}" rx="${f(rx)}" fill="${tone?.fill ?? T.node.fill}" stroke="${tone?.stroke ?? T.node.stroke}" stroke-width="${f(T.strokeWidth)}"/>` +
          `<text x="${f(X(i))}" y="${f(y + boxH / 2)}" dominant-baseline="central" text-anchor="middle" font-size="${f(ctx.fs)}" font-weight="600" fill="${tone?.text ?? T.node.text}">${esc(p.label)}</text>`
        );
      })
      .join('');
  out.push(head(top), head(bottom));
  let y = top + boxH + fs * 0.7;
  for (const st of s.steps) {
    const rh = g.rowH(st);
    if (st.kind === 'msg') {
      const a = g.idx(st.from);
      const b = g.idx(st.to);
      const dash =
        st.line === 'dashed'
          ? ' stroke-dasharray="6 4"'
          : st.line === 'dotted'
            ? ' stroke-dasharray="1.5 3.5" stroke-linecap="round"'
            : '';
      const sw = st.line === 'thick' ? T.edgeWidth * 2 : T.edgeWidth;
      const label = parseInline(g.num(st) + st.text);
      if (a === b) {
        const x = X(a);
        const y0 = y + fs * 1.6;
        const y1 = y0 + fs * 1.3;
        const r = 8;
        out.push(
          `<path d="M${f(x)},${f(y0)}H${f(x + 26 - r)}Q${f(x + 26)},${f(y0)} ${f(x + 26)},${f(y0 + r)}V${f(y1 - r)}Q${f(x + 26)},${f(y1)} ${f(x + 26 - r)},${f(y1)}H${f(x + 2)}" fill="none" stroke="${stroke}" stroke-width="${f(sw)}"${dash}/>`,
        );
        out.push(arrowHead(x + 1, y1, -1, 7, stroke, st.line === 'dashed'));
        out.push(
          `<text x="${f(x + 34)}" y="${f((y0 + y1) / 2)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(label, ink, T)}</text>`,
        );
      } else {
        const dir = Math.sign(b - a);
        const ly = y + fs * 1.85;
        out.push(
          `<path d="M${f(X(a))},${f(ly)}H${f(X(b) - dir * 2)}" stroke="${stroke}" stroke-width="${f(sw)}"${dash}/>`,
        );
        out.push(arrowHead(X(b) - dir, ly, dir, 7, stroke, st.line === 'dashed'));
        if (st.text || g.num(st))
          out.push(
            `<text x="${f((X(a) + X(b)) / 2)}" y="${f(ly - fs * 0.85)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" xml:space="preserve">${tspans(label, ink, T)}</text>`,
          );
      }
    } else if (st.kind === 'note') {
      const ii = st.over.map(g.idx).sort((p, q) => p - q);
      const tw = g.textW(st.text) + 24;
      const x0 = Math.min(X(ii[0]) - tw / 2, X(ii[0]) - 20);
      const x1 = ii.length > 1 ? Math.max(X(ii[ii.length - 1]) + 20, x0 + tw) : x0 + tw;
      const tone = T.tone('amber')!;
      const nh = fs * 1.9;
      const ny = y + (rh - nh) / 2;
      out.push(
        `<rect x="${f(x0)}" y="${f(ny)}" width="${f(x1 - x0)}" height="${f(nh)}" rx="4" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1"/>`,
      );
      out.push(
        `<text x="${f((x0 + x1) / 2)}" y="${f(ny + nh / 2)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(st.text), { text: tone.text, sub: tone.text, stroke: tone.stroke }, T)}</text>`,
      );
    } else {
      const cy = y + rh / 2;
      const tw = st.text ? g.textW(st.text) + 20 : 0;
      const cx = box.x + box.w / 2;
      out.push(
        `<path d="M${f(box.x)},${f(cy)}H${f(box.x + box.w)}" stroke="${T.group.stroke}" stroke-width="1" stroke-dasharray="4 4"/>`,
      );
      if (tw) {
        out.push(
          `<rect x="${f(cx - tw / 2)}" y="${f(cy - fs * 0.85)}" width="${f(tw)}" height="${f(fs * 1.7)}" rx="${f(fs * 0.85)}" fill="${T.background === 'none' ? T.node.fill : T.background}" stroke="${T.group.stroke}" stroke-width="1"/>`,
        );
        out.push(
          `<text x="${f(cx)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.92)}" font-weight="600" fill="${T.node.sub}">${esc(st.text)}</text>`,
        );
      }
    }
    y += rh;
  }
  return out.join('');
}

export const sequenceKind: PanelKind<Seq> = {
  name: 'sequence',
  syntax: 'sequence id "Title" [numbered] { a -> b: message }',
  parse: parseSeq,
  measure(s, ctx) {
    const g = geometry(s, ctx);
    return { w: g.w, h: s.parts.length ? g.h : 0 };
  },
  render: renderSeq,
};

export const sequence: YuhwaPlugin = {
  name: 'sequence',
  panels: [sequenceKind],
};
