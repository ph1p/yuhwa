/**
 * Sequence diagrams as a panel:
 *
 *   sequence login "Sign in" [numbered] {
 *     participant user "Customer" [purple]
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
 * A message takes edge props at its end: `a -> b: ok [green, width: 2,
 * style: dotted, head: open]`. Header props: `lifeline: <colour>`,
 * `lifeline-style: dashed|dotted|solid`, and the frame's `edge-color` /
 * `edge-width` for every message.
 *
 * Draggable parts (`layout { login:api 40 }`): a participant by its id moves
 * its lifeline and every one after it sideways; `m3` (the third message),
 * `note2` and `d1` (the first `---` divider) add room above that row. A
 * participant whose id looks like a row (`m1`, `note2`, `d3`) is `p-m1`, so
 * the two never share a name.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, PanelHandle, Props } from '../plugin.ts';
import {
  dashFor,
  lineStyle,
  perPass,
  recolor,
  esc,
  f,
  inkColor,
  nodeInk,
  parseInline,
  ASCII_GLYPHS as ASCII,
  UNICODE_GLYPHS as UNICODE,
  JOIN_N as N,
  JOIN_E as E,
  JOIN_S as S,
  JOIN_W as W,
  plainText as text,
  segsW,
  tspans,
  parseProps,
  serializeProps,
  setTrailingProp,
  splitTrailingProps,
  isColor,
  resolveColor,
  bool,
  num,
  renderHead,
} from '../plugin.ts';

interface Part {
  id: string;
  /** its part name for layout and edits: the id, or `p-<id>` when the id looks like a row's */
  key: string;
  label: string;
  tone?: string;
  actor: boolean;
  /** body index of its `participant` line, of a `participant a, b` list, of its first use */
  decl?: number;
  list?: number;
  first: number;
}

type Step =
  | {
      kind: 'msg';
      from: string;
      to: string;
      text: string;
      line: 'solid' | 'dashed' | 'dotted' | 'thick';
      n: number;
      tone?: string;
      /** `width`, `style`, `head` and the other props written after it */
      props: Props;
      at: number;
    }
  | { kind: 'note'; over: string[]; text: string; tone?: string; at: number }
  | { kind: 'divider'; text: string };

interface Seq {
  parts: Part[];
  steps: Step[];
}

/** an id never ends in `-`, so `a-->b` reads as `a --> b` */
const ID = String.raw`[\p{L}_](?:[\p{L}\p{N}_-]*[\p{L}\p{N}_])?`;
/** the part names rows take, see stepParts */
const ROW_ID = /^(?:m|note|d)\d+$/;
const MSG_RE = new RegExp(String.raw`^(${ID})\s*(-->|->|\.\.>|=>)\s*(${ID})\s*(?::\s*(.*))?$`, 'u');
/** `a -> b [red]: hi`: props before the colon, which messages do not take */
const MSG_PROPS_RE = new RegExp(
  String.raw`^(${ID}\s*(?:-->|->|\.\.>|=>)\s*${ID})\s*\[([^\]]*)\]\s*(?::\s*(.*))?$`,
  'u',
);
/** one entry of `participant a "A" [red], b "B"` */
const ITEM = String.raw`${ID}(?:\s+"[^"]*")?(?:\s*\[[^\]]*\])?`;
/** `participant a "A"` declares one; `participant a, b, c` lists several and fixes the order */
const PART_RE = new RegExp(String.raw`^(participant|actor)\s+(${ITEM}(?:\s*,\s*${ITEM})*)$`, 'u');
const ITEM_RE = new RegExp(String.raw`(${ID})(?:\s+"([^"]*)")?(?:\s*\[([^\]]*)\])?`, 'gu');
const NOTE_RE = new RegExp(String.raw`^note\s+(${ID}(?:\s*,\s*${ID})*)\s*:\s*(.*)$`, 'u');
const DIV_RE = /^(?:-{3,}|={2,})\s*(.*?)\s*(?:-{3,}|={2,})?$/;

/**
 * Trailing props on a message or note: `[red]`, `[#f80]`, `[color: red,
 * width: 2, dotted, head: open]`. A bracket with any other key stays text.
 */
const TAIL_KEYS = ['color', 'width', 'style', 'dashed', 'dotted', 'thick', 'head'];
const isTail = (p: Props): boolean => {
  const keys = Object.keys(p);
  return keys.length > 0 && keys.every((k) => TAIL_KEYS.includes(k)) && (!p.color || isColor(p.color));
};
const splitTail = (text: string): [string, Props] => splitTrailingProps(text, isTail);

const LINES = { '->': 'solid', '-->': 'dashed', '..>': 'dotted', '=>': 'thick' } as const;

function parseSeq(body: string[], _props: unknown, warn: (i: number, msg: string) => void): Seq {
  const parts: Part[] = [];
  const steps: Step[] = [];
  let i = 0;
  const part = (id: string) => {
    let p = parts.find((x) => x.id === id);
    if (!p) {
      parts.push((p = { id, key: id, label: id, actor: false, first: i }));
    }
    return p;
  };
  let n = 0;
  body.forEach((raw, at) => {
    i = at;
    const line = raw.trim();
    if (!line) {
      return;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(PART_RE))) {
      const items = [...m[2].matchAll(ITEM_RE)];
      for (const [, id, label, props] of items) {
        const p = part(id);
        p.actor = m[1] === 'actor';
        if (items.length === 1) {
          p.decl = i;
        } else {
          p.list ??= i;
        }
        if (label !== undefined) {
          p.label = label;
        }
        const color = props && parseProps(props).color;
        if (color) {
          p.tone = color;
        }
      }
    } else if ((m = line.match(NOTE_RE))) {
      const over = m[1].split(',').map((s) => s.trim());
      over.forEach(part);
      const [text, p] = splitTail(m[2]);
      steps.push({ kind: 'note', over, text, tone: p.color, at: i });
    } else if ((m = line.match(MSG_RE))) {
      part(m[1]);
      part(m[3]);
      const [text, props] = splitTail(m[4] ?? '');
      const { color: tone, ...rest } = props;
      steps.push({
        kind: 'msg',
        from: m[1],
        to: m[3],
        text: text.trim().replace(/^"(.*)"$/, '$1'),
        line: LINES[m[2] as keyof typeof LINES],
        n: ++n,
        tone,
        props: rest,
        at: i,
      });
    } else if ((m = line.match(DIV_RE))) {
      steps.push({ kind: 'divider', text: m[1] });
    } else if ((m = line.match(MSG_PROPS_RE))) {
      warn(i, `sequence: props go at the end of a message: "${m[1]}${m[3] ? `: ${m[3]}` : ''} [${m[2]}]"`);
    } else {
      warn(
        i,
        `sequence: cannot read "${line}" (expected "a -> b: message", "note a: text", "participant a \\"Label\\"" or "--- section ---")`,
      );
    }
  });
  // participants and rows share the part namespace: a participant named like a row gets a prefix
  const taken = new Set(parts.map((p) => p.id));
  for (const p of parts) {
    if (!ROW_ID.test(p.id)) {
      continue;
    }
    let key = `p-${p.id}`;
    while (taken.has(key)) {
      key = `p-${key}`;
    }
    taken.add(key);
    p.key = key;
  }
  return { parts, steps };
}

/** part names of the rows: `m<n>` for message n, `note<n>`, `d<n>` for dividers */
function stepParts(s: Seq): string[] {
  const count = { note: 0, divider: 0 };
  return s.steps.map((st) =>
    st.kind === 'msg' ? `m${st.n}` : st.kind === 'note' ? `note${++count.note}` : `d${++count.divider}`,
  );
}

/** everything measured once, shared by measure, render and handles */
const geometry = perPass(function geometry(s: Seq, ctx: PanelCtx) {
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
    if (have < w) {
      gaps[b - 1] += w - have;
    }
  };
  for (const st of s.steps) {
    if (st.kind === 'msg') {
      const a = idx(st.from);
      const b = idx(st.to);
      const w = textW(num(st) + st.text) + 28;
      if (a === b) {
        if (a < gaps.length) {
          need(a, a + 1, w + 30);
        } else {
          tail = Math.max(tail, w + 30 - widths[a] / 2);
        }
      } else {
        need(Math.min(a, b), Math.max(a, b), w);
      }
    } else if (st.kind === 'note') {
      const ii = st.over.map(idx).sort((x, y) => x - y);
      const w = textW(st.text) + 24;
      if (ii[0] !== ii[ii.length - 1]) {
        need(ii[0], ii[ii.length - 1], w - 40);
      }
    }
  }
  // a dragged lifeline adds room before it, never less than its box needs
  const nudge = (k: string) => ctx.offsets[k]?.x ?? 0;
  gaps.forEach((gap, i) => {
    gaps[i] = Math.max((widths[i] + widths[i + 1]) / 2 + 8, gap + nudge(s.parts[i + 1].key));
  });
  const xs: number[] = [widths[0] / 2];
  gaps.forEach((g, i) => xs.push(xs[i] + g));
  /** left edge of a note relative to the box (reads `xs`, so it includes the shift below): centred over one participant, 20px out over several */
  const noteX = (st: Step & { kind: 'note' }) => {
    const x = xs[Math.min(...st.over.map(idx))];
    return st.over.length > 1 ? x - 20 : Math.min(x - (textW(st.text) + 24) / 2, x - 20);
  };
  // notes may stick out left of the first box: shift everything right so nothing starts below 0
  let shift = 0;
  for (const st of s.steps) {
    if (st.kind === 'note') {
      shift = Math.max(shift, -noteX(st));
    }
  }
  for (let i = 0; i < xs.length; i++) {
    xs[i] += shift;
  }
  let w = s.parts.length ? xs[xs.length - 1] + widths[widths.length - 1] / 2 + Math.max(0, tail) : 0;
  // notes may stick out on the right
  for (const st of s.steps) {
    if (st.kind === 'note') {
      const ii = st.over.map(idx);
      const x0 = noteX(st);
      const tw = textW(st.text) + 24;
      w = Math.max(w, x0 + tw, st.over.length > 1 ? xs[Math.max(...ii)] + 20 : 0);
    }
  }
  const rowH = (st: Step) =>
    st.kind === 'msg' ? (st.from === st.to ? fs * 3.6 : fs * 2.6) : st.kind === 'note' ? fs * 2.6 : fs * 2.4;
  const parts = stepParts(s);
  // room a drag added above each row; a row can give back a little of its own
  const extra = s.steps.map((st, i) => Math.max(-rowH(st) * 0.3, nudge(parts[i])));
  const h = boxH * 2 + fs * 1.4 + s.steps.reduce((a, st, i) => a + rowH(st) + extra[i], 0);
  return { fs, boxH, widths, xs, w, h, rowH, extra, parts, idx, num, textW, noteX };
});

/** ` stroke-dasharray` for a line style at a stroke width, or "" */
function dashArray(style: string | undefined, w: number): string {
  const dash = dashFor(style, w);
  return dash ? ` stroke-dasharray="${dash}"${style === 'dotted' ? ' stroke-linecap="round"' : ''}` : '';
}

function renderSeq(s: Seq, box: Box, ctx: PanelCtx): string {
  if (!s.parts.length) {
    return '';
  }
  const T = ctx.theme;
  const g = geometry(s, ctx);
  const { fs, boxH, xs } = g;
  const X = (i: number) => box.x + xs[i];
  // messages carry their own text, so they take the label ink, not the
  // lighter graph-edge grey, unless `edge-color` set one
  const edgeStroke = T.edge.ink;
  const inkBase = nodeInk(T);
  const P = ctx.props;
  const lifeStroke = resolveColor(P.lifeline, T, T.dark ? 600 : 300) ?? T.node.stroke;
  const lifeDash = dashArray(lineStyle(P, 'lifeline-style') ?? 'dashed', 1);
  const out: string[] = [];
  const top = box.y;
  const bottom = box.y + g.h - boxH;
  s.parts.forEach((_, i) =>
    out.push(
      `<path d="M${f(X(i))},${f(top + boxH)}V${f(bottom)}" stroke="${lifeStroke}" stroke-width="1"${lifeDash}/>`,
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
  for (const [i, st] of s.steps.entries()) {
    y += g.extra[i];
    const rh = g.rowH(st);
    if (st.kind === 'msg') {
      const a = g.idx(st.from);
      const b = g.idx(st.to);
      const p = st.props;
      const style = lineStyle(p, 'style') ?? (st.line === 'thick' ? 'solid' : st.line);
      const sw = num(p.width, st.line === 'thick' || bool(p.thick, false) ? T.edgeWidth * 2 : T.edgeWidth);
      const dash = dashArray(style, sw);
      const head = p.head ?? (st.line === 'dashed' ? 'open' : 'arrow');
      const label = parseInline(g.num(st) + st.text);
      const stroke = inkColor(st.tone, T, edgeStroke);
      const ink = st.tone ? { ...inkBase, text: stroke } : inkBase;
      if (a === b) {
        const x = X(a);
        const y0 = y + fs * 1.6;
        const y1 = y0 + fs * 1.3;
        const r = 8;
        out.push(
          `<path d="M${f(x)},${f(y0)}H${f(x + 26 - r)}Q${f(x + 26)},${f(y0)} ${f(x + 26)},${f(y0 + r)}V${f(y1 - r)}Q${f(x + 26)},${f(y1)} ${f(x + 26 - r)},${f(y1)}H${f(x + 2)}" fill="none" stroke="${stroke}" stroke-width="${f(sw)}"${dash}/>`,
        );
        out.push(renderHead({ x: x + 1, y: y1 }, Math.PI, head, stroke, sw, 5 + sw * 1.4));
        out.push(
          `<text x="${f(x + 34)}" y="${f((y0 + y1) / 2)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(label, ink, T)}</text>`,
        );
      } else {
        const dir = Math.sign(b - a);
        const ly = y + fs * 1.85;
        out.push(
          `<path d="M${f(X(a))},${f(ly)}H${f(X(b) - dir * 2)}" stroke="${stroke}" stroke-width="${f(sw)}"${dash}/>`,
        );
        out.push(renderHead({ x: X(b) - dir, y: ly }, dir > 0 ? 0 : Math.PI, head, stroke, sw, 5 + sw * 1.4));
        if (st.text || g.num(st)) {
          out.push(
            `<text x="${f((X(a) + X(b)) / 2)}" y="${f(ly - fs * 0.85)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" xml:space="preserve">${tspans(label, ink, T)}</text>`,
          );
        }
      }
    } else if (st.kind === 'note') {
      const ii = st.over.map(g.idx).sort((p, q) => p - q);
      const tw = g.textW(st.text) + 24;
      const x0 = box.x + g.noteX(st);
      const x1 = ii.length > 1 ? Math.max(X(ii[ii.length - 1]) + 20, x0 + tw) : x0 + tw;
      const tone = (st.tone && T.tone(st.tone)) || T.tone('amber')!;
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

function seqHandles(s: Seq, box: Box, ctx: PanelCtx): PanelHandle[] {
  if (!s.parts.length) {
    return [];
  }
  const g = geometry(s, ctx);
  const X = (i: number) => box.x + g.xs[i];
  const out: PanelHandle[] = s.parts.slice(1).map((p, i) => ({
    part: p.key,
    x: X(i + 1),
    y: box.y + g.boxH,
    axis: 'x',
    title: `move lifeline ${p.id}`,
  }));
  // the same row positions render uses
  let y = box.y + g.boxH + g.fs * 0.7;
  s.steps.forEach((st, i) => {
    y += g.extra[i];
    const rh = g.rowH(st);
    const at =
      st.kind === 'msg'
        ? { x: X(g.idx(st.from)), y: y + g.fs * (st.from === st.to ? 1.6 : 1.85) }
        : st.kind === 'note'
          ? { x: box.x + g.noteX(st) - 9, y: y + rh / 2 }
          : { x: box.x, y: y + rh / 2 };
    const what = st.kind === 'msg' ? `message ${st.n}` : st.kind === 'note' ? 'note' : 'divider';
    out.push({ part: g.parts[i], ...at, axis: 'y', title: `move ${what} down` });
    y += rh;
  });
  return out;
}

/** the sequence as text: participants in columns, one message per two rows */
function seqText(seq: Seq, opts: { ascii: boolean }): string[] {
  const g = opts.ascii ? ASCII : UNICODE;
  const join = (bits: number) => g.join[bits] ?? '+';
  const len = (t: string) => [...t].length;
  const label = (p: Part) => text(p.label);
  const idx = new Map(seq.parts.map((p, i) => [p.id, i]));
  // column centres: wide enough for each header and for the messages between them
  const halfs = seq.parts.map((p) => Math.ceil((len(label(p)) + 4) / 2));
  const centre: number[] = [];
  seq.parts.forEach((_, i) => {
    centre[i] = i ? centre[i - 1] + halfs[i - 1] + halfs[i] + 2 : halfs[0];
  });
  for (let pass = 0; pass < 2; pass++) {
    for (const st of seq.steps) {
      if (st.kind !== 'msg') {
        continue;
      }
      const a = idx.get(st.from)!;
      const b = idx.get(st.to)!;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const t = len(text(st.text));
      const need = lo === hi ? (hi + 1 < centre.length ? hi + 1 : -1) : hi;
      if (need < 0) {
        continue;
      }
      const gap = lo === hi ? t + 6 : t + 4;
      const short = centre[lo] + gap - centre[need];
      if (short > 0) {
        for (let k = need; k < centre.length; k++) {
          centre[k] += short;
        }
      }
    }
  }
  const width = centre[centre.length - 1] + halfs[halfs.length - 1] + 40;
  const blank = () => Array<string>(width).fill(' ');
  const lifelines = () => {
    const r = blank();
    centre.forEach((c) => (r[c] = g.v));
    return r;
  };
  const put = (r: string[], x: number, t: string) => [...t].forEach((ch, i) => (r[x + i] = ch));
  const rows: string[][] = [];
  const [tl, tr, bl, br] = [...g.round];
  const head = [blank(), blank(), blank()];
  seq.parts.forEach((p, i) => {
    const t = label(p);
    const x0 = centre[i] - halfs[i];
    const x1 = centre[i] + halfs[i];
    put(head[0], x0, tl + g.h.repeat(x1 - x0 - 1) + tr);
    put(head[1], x0, g.v);
    put(head[1], x1, g.v);
    put(head[1], centre[i] - Math.floor(len(t) / 2), t);
    put(head[2], x0, bl + g.h.repeat(x1 - x0 - 1) + br);
    head[2][centre[i]] = join(E | S | W);
  });
  rows.push(...head);
  for (const st of seq.steps) {
    if (st.kind === 'divider') {
      const r = blank();
      const t = ` ${text(st.text)} `;
      const span = centre[centre.length - 1] + halfs[halfs.length - 1];
      put(r, 0, g.dashH.repeat(span + 1));
      put(r, Math.max(0, Math.floor((span - len(t)) / 2)), t);
      rows.push(r);
      continue;
    }
    if (st.kind === 'note') {
      const r = lifelines();
      const at = st.over.map((o) => centre[idx.get(o) ?? 0]);
      const t = `[ ${text(st.text)} ]`;
      const mid = Math.round((Math.min(...at) + Math.max(...at)) / 2);
      put(r, Math.max(0, mid - Math.floor(len(t) / 2)), t);
      rows.push(r);
      continue;
    }
    const a = idx.get(st.from)!;
    const b = idx.get(st.to)!;
    const t = text(st.text);
    const line = st.line === 'thick' ? g.thickH : st.line === 'solid' ? g.h : g.dashH;
    const r1 = lifelines();
    const r2 = lifelines();
    if (a === b) {
      const c = centre[a];
      put(r1, c + 1, line.repeat(2) + join(W | S) + ' ' + t);
      put(r2, c + 1, g.head.right + line + join(N | W));
      rows.push(r1, r2);
      continue;
    }
    const lo = centre[Math.min(a, b)];
    const hi = centre[Math.max(a, b)];
    put(r1, Math.round((lo + hi) / 2) - Math.floor(len(t) / 2), t);
    const arrow = a < b ? line.repeat(hi - lo - 2) + g.head.left : g.head.right + line.repeat(hi - lo - 2);
    put(r2, lo + 1, arrow);
    rows.push(r1, r2);
  }
  rows.push(lifelines());
  return rows.map((r) => r.join('').replace(/\s+$/, ''));
}

export const sequenceKind: PanelKind<Seq> = {
  name: 'sequence',
  aliases: { sequenceDiagram: '' },
  guide:
    '`participant|actor id "Label" [color]` (`participant a "A", b, c` lists several and fixes the order), `a -> b: msg` (`-->` reply, `..>` dotted, `=>` thick, `a -> a` self call), `note a, b: text`, `--- section ---`. A message takes edge props at its end: `a -> b: retry [red, style: dotted]`.',
  layoutParts:
    'a participant id (`p-<id>` when the id looks like a row) moves its lifeline and the ones after it; `m<n>` (message), `note<n>`, `d<n>` (divider) add room above that row',
  syntax: 'sequence id "Title" [numbered] { a -> b: message }',
  parse: parseSeq,
  measure(s, ctx) {
    const g = geometry(s, ctx);
    return { w: g.w, h: s.parts.length ? g.h : 0 };
  },
  render: renderSeq,
  handles: seqHandles,
  options: { numbered: 'flag', lifeline: 'color', 'lifeline-style': ['dashed', 'dotted', 'solid'] },
  parts(s) {
    const ids = stepParts(s);
    return [
      ...s.parts.map((p) => ({ id: p.key, label: p.label, kind: p.actor ? 'actor' : 'participant', tone: p.tone })),
      ...s.steps.flatMap((st, i) =>
        st.kind === 'divider'
          ? []
          : [
              {
                id: ids[i],
                label: st.kind === 'msg' ? `${st.from} → ${st.to}${st.text ? `: ${st.text}` : ''}` : `note: ${st.text}`,
                kind: st.kind === 'msg' ? 'message' : 'note',
                tone: st.tone,
              },
            ],
      ),
    ];
  },
  editPart: recolor((body, id, tone, s) => {
    const out = [...body];
    const p = s.parts.find((x) => x.key === id);
    if (p) {
      if (p.decl !== undefined) {
        out[p.decl] = setTrailingProp(body[p.decl], 'color', tone);
        return out;
      }
      if (tone === null) {
        return out;
      }
      // undeclared: declare it right after its list line, or before its first use
      const decl = `${p.actor ? 'actor' : 'participant'} ${p.id} [${serializeProps({ color: tone })}]`;
      if (p.list !== undefined) {
        out.splice(p.list + 1, 0, decl);
      } else {
        out.splice(p.first, 0, decl);
      }
      return out;
    }
    const k = stepParts(s).indexOf(id);
    const st = s.steps[k];
    if (!st || st.kind === 'divider') {
      return null;
    }
    // keep the other props of the tail, swap its colour
    const [head, rest] = splitTail(body[st.at]);
    let line = head;
    delete rest.color;
    const tail = serializeProps(tone ? { color: tone, ...rest } : rest);
    if (tail) {
      line =
        /:/.test(line.replace(/^.*?(-->|->|\.\.>|=>)/, '')) || st.kind === 'note'
          ? `${line} [${tail}]`
          : `${line}: [${tail}]`;
    } else {
      line = line.replace(/\s*:\s*$/, '');
    }
    out[st.at] = line;
    return out;
  }),
  text: seqText,
};

export const sequence: YuhwaPlugin = {
  name: 'sequence',
  panels: [sequenceKind],
};
