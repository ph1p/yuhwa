/**
 * Sequence diagrams as a panel:
 *
 *   sequence login "Sign in" {
 *     numbered: true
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
 * A message takes edge props at its end: `a -> b: ok [green, stroke-width: 2,
 * style: dotted, head: open]`. Header props: `lifeline: <color>`,
 * `lifeline-style: dashed|dotted|solid`, and the frame's `edge-color` /
 * `edge-width` for every message.
 *
 * Draggable parts (`layout { login api by 40 }`): a participant by its id moves
 * its lifeline and every one after it sideways; `m3` (the third message),
 * `note2` and `d1` (the first `---` divider) add room above that row. A
 * participant whose id looks like a row (`m1`, `note2`, `d3`) is `p-m1`, so
 * the two never share a name.
 */
import type { YuhwaPlugin, PanelCtx, PanelEditing, PanelKind, Box, PanelHandle } from '../plugin.ts';
import { editSeq, seqParts } from './sequence/edit.ts';
import { parseSeq, stepParts, type Part, type Seq, type Step } from './sequence/parse.ts';
import {
  dashFor,
  lineStyle,
  perPass,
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
  resolveColor,
  bool,
  num,
  renderHead,
} from '../plugin.ts';
import { paper } from './shared.ts';

/** everything measured once, shared by measure, render and handles */
const geometry = perPass(function geometry(seq: Seq, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.88;
  const numbered = props.numbered !== undefined && props.numbered !== 'false';
  const textW = (text: string) => segsW(parseInline(text), fs, theme.mono, measure);
  const boxH = ctx.fs * 2.5;
  const widths = seq.parts.map((part) => Math.max(measure(part.label, ctx.fs, 600, theme.mono) + 28, ctx.fs * 6));
  // gaps between neighbouring lifelines, widened until every label fits
  const gaps = widths.slice(1).map((width, i) => (widths[i] + width) / 2 + 24);
  const idx = (id: string) => seq.parts.findIndex((part) => part.id === id);
  const num = (step: Step & { kind: 'msg' }) => (numbered ? `${step.n}. ` : '');
  let tail = 0; // room right of the last lifeline for self loops
  const need = (from: number, to: number, width: number) => {
    const have = gaps.slice(from, to).reduce((sum, gap) => sum + gap, 0);
    if (have < width) {
      gaps[to - 1] += width - have;
    }
  };
  for (const step of seq.steps) {
    if (step.kind === 'msg') {
      const fromIdx = idx(step.from);
      const toIdx = idx(step.to);
      const width = textW(num(step) + step.text) + 28;
      if (fromIdx === toIdx) {
        if (fromIdx < gaps.length) {
          need(fromIdx, fromIdx + 1, width + 30);
        } else {
          tail = Math.max(tail, width + 30 - widths[fromIdx] / 2);
        }
      } else {
        need(Math.min(fromIdx, toIdx), Math.max(fromIdx, toIdx), width);
      }
    } else if (step.kind === 'note') {
      const over = step.over.map(idx).sort((a, b) => a - b);
      const width = textW(step.text) + 24;
      if (over[0] !== over[over.length - 1]) {
        need(over[0], over[over.length - 1], width - 40);
      }
    }
  }
  // a dragged lifeline adds room before it, never less than its box needs
  const nudge = (key: string) => ctx.offsets[key]?.x ?? 0;
  gaps.forEach((gap, i) => {
    gaps[i] = Math.max((widths[i] + widths[i + 1]) / 2 + 8, gap + nudge(seq.parts[i + 1].key));
  });
  const xs = [widths[0] / 2];
  gaps.forEach((gap, i) => xs.push(xs[i] + gap));
  /** left edge of a note relative to the box (reads `xs`, so it includes the shift below): centred over one participant, 20px out over several */
  const noteX = (step: Step & { kind: 'note' }) => {
    const x = xs[Math.min(...step.over.map(idx))];
    return step.over.length > 1 ? x - 20 : Math.min(x - (textW(step.text) + 24) / 2, x - 20);
  };
  // notes may stick out left of the first box: shift everything right so nothing starts below 0
  let shift = 0;
  for (const step of seq.steps) {
    if (step.kind === 'note') {
      shift = Math.max(shift, -noteX(step));
    }
  }
  for (let i = 0; i < xs.length; i++) {
    xs[i] += shift;
  }
  let width = seq.parts.length ? xs[xs.length - 1] + widths[widths.length - 1] / 2 + Math.max(0, tail) : 0;
  // notes may stick out on the right
  for (const step of seq.steps) {
    if (step.kind === 'note') {
      const over = step.over.map(idx);
      const noteLeft = noteX(step);
      const noteWidth = textW(step.text) + 24;
      width = Math.max(width, noteLeft + noteWidth, step.over.length > 1 ? xs[Math.max(...over)] + 20 : 0);
    }
  }
  const rowH = (step: Step) =>
    step.kind === 'msg' ? (step.from === step.to ? fs * 3.6 : fs * 2.6) : step.kind === 'note' ? fs * 2.6 : fs * 2.4;
  const parts = stepParts(seq);
  // room a drag added above each row; a row can give back a little of its own
  const extra = seq.steps.map((step, i) => Math.max(-rowH(step) * 0.3, nudge(parts[i])));
  const height = boxH * 2 + fs * 1.4 + seq.steps.reduce((sum, step, i) => sum + rowH(step) + extra[i], 0);
  return { fs, boxH, widths, xs, w: width, h: height, rowH, extra, parts, idx, num, textW, noteX };
});

/** ` stroke-dasharray` for a line style at a stroke width, or "" */
function dashArray(style: string | undefined, width: number): string {
  const dash = dashFor(style, width);
  return dash ? ` stroke-dasharray="${dash}"${style === 'dotted' ? ' stroke-linecap="round"' : ''}` : '';
}

function renderSeq(seq: Seq, box: Box, ctx: PanelCtx): string {
  if (!seq.parts.length) {
    return '';
  }
  const theme = ctx.theme;
  const geo = geometry(seq, ctx);
  const { fs, boxH, xs } = geo;
  const lifelineX = (i: number) => box.x + xs[i];
  // messages carry their own text, so they take the label ink, not the
  // lighter graph-edge grey, unless `edge-color` set one
  const edgeStroke = theme.edge.ink;
  const inkBase = nodeInk(theme);
  const panelProps = ctx.props;
  const lifeStroke = resolveColor(panelProps.lifeline, theme, theme.dark ? 600 : 300) ?? theme.node.stroke;
  const lifeDash = dashArray(lineStyle(panelProps, 'lifeline-style') ?? 'dashed', 1);
  const out: string[] = [];
  const top = box.y;
  const bottom = box.y + geo.h - boxH;
  seq.parts.forEach((_, i) =>
    out.push(
      `<path d="M${f(lifelineX(i))},${f(top + boxH)}V${f(bottom)}" stroke="${lifeStroke}" stroke-width="1"${lifeDash}/>`,
    ),
  );
  // participant boxes, top and bottom
  const participantBoxes = (y: number) =>
    seq.parts
      .map((part, i) => {
        const tone = part.tone ? theme.tone(part.tone) : undefined;
        const width = geo.widths[i];
        const rx = part.actor ? boxH / 2 : Math.min(10, theme.radius + 2);
        return (
          `<rect x="${f(lifelineX(i) - width / 2)}" y="${f(y)}" width="${f(width)}" height="${f(boxH)}" rx="${f(rx)}" fill="${tone?.fill ?? theme.node.fill}" stroke="${tone?.stroke ?? theme.node.stroke}" stroke-width="${f(theme.strokeWidth)}"/>` +
          `<text x="${f(lifelineX(i))}" y="${f(y + boxH / 2)}" dominant-baseline="central" text-anchor="middle" font-size="${f(ctx.fs)}" font-weight="600" fill="${tone?.text ?? theme.node.text}">${esc(part.label)}</text>`
        );
      })
      .join('');
  out.push(participantBoxes(top), participantBoxes(bottom));
  let y = top + boxH + fs * 0.7;
  for (const [i, step] of seq.steps.entries()) {
    y += geo.extra[i];
    const rowHeight = geo.rowH(step);
    if (step.kind === 'msg') {
      const fromIdx = geo.idx(step.from);
      const toIdx = geo.idx(step.to);
      const msgProps = step.props;
      const style = lineStyle(msgProps, 'style') ?? (step.line === 'thick' ? 'solid' : step.line);
      const strokeWidth = num(
        msgProps['stroke-width'],
        step.line === 'thick' || bool(msgProps.thick, false) ? theme.edgeWidth * 2 : theme.edgeWidth,
      );
      const dash = dashArray(style, strokeWidth);
      const head = msgProps.head ?? (step.line === 'dashed' ? 'open' : 'arrow');
      const label = parseInline(geo.num(step) + step.text);
      const stroke = inkColor(step.tone, theme, edgeStroke);
      const ink = step.tone ? { ...inkBase, text: stroke } : inkBase;
      if (fromIdx === toIdx) {
        const x = lifelineX(fromIdx);
        const y0 = y + fs * 1.6;
        const y1 = y0 + fs * 1.3;
        const radius = 8;
        out.push(
          `<path d="M${f(x)},${f(y0)}H${f(x + 26 - radius)}Q${f(x + 26)},${f(y0)} ${f(x + 26)},${f(y0 + radius)}V${f(y1 - radius)}Q${f(x + 26)},${f(y1)} ${f(x + 26 - radius)},${f(y1)}H${f(x + 2)}" fill="none" stroke="${stroke}" stroke-width="${f(strokeWidth)}"${dash}/>`,
        );
        out.push(renderHead({ x: x + 1, y: y1 }, Math.PI, head, stroke, strokeWidth, 5 + strokeWidth * 1.4));
        out.push(
          `<text x="${f(x + 34)}" y="${f((y0 + y1) / 2)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(label, ink, theme)}</text>`,
        );
      } else {
        const dir = Math.sign(toIdx - fromIdx);
        const lineY = y + fs * 1.85;
        out.push(
          `<path d="M${f(lifelineX(fromIdx))},${f(lineY)}H${f(lifelineX(toIdx) - dir * 2)}" stroke="${stroke}" stroke-width="${f(strokeWidth)}"${dash}/>`,
        );
        out.push(
          renderHead(
            { x: lifelineX(toIdx) - dir, y: lineY },
            dir > 0 ? 0 : Math.PI,
            head,
            stroke,
            strokeWidth,
            5 + strokeWidth * 1.4,
          ),
        );
        if (step.text || geo.num(step)) {
          out.push(
            `<text x="${f((lifelineX(fromIdx) + lifelineX(toIdx)) / 2)}" y="${f(lineY - fs * 0.85)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" xml:space="preserve">${tspans(label, ink, theme)}</text>`,
          );
        }
      }
    } else if (step.kind === 'note') {
      const over = step.over.map(geo.idx).sort((a, b) => a - b);
      const noteWidth = geo.textW(step.text) + 24;
      const x0 = box.x + geo.noteX(step);
      const x1 = over.length > 1 ? Math.max(lifelineX(over[over.length - 1]) + 20, x0 + noteWidth) : x0 + noteWidth;
      const tone = (step.tone && theme.tone(step.tone)) || theme.tone('amber')!;
      const noteHeight = fs * 1.9;
      const noteY = y + (rowHeight - noteHeight) / 2;
      out.push(
        `<rect x="${f(x0)}" y="${f(noteY)}" width="${f(x1 - x0)}" height="${f(noteHeight)}" rx="4" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1"/>`,
      );
      out.push(
        `<text x="${f((x0 + x1) / 2)}" y="${f(noteY + noteHeight / 2)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(step.text), { text: tone.text, sub: tone.text, stroke: tone.stroke }, theme)}</text>`,
      );
    } else {
      const cy = y + rowHeight / 2;
      const pillWidth = step.text ? geo.textW(step.text) + 20 : 0;
      const cx = box.x + box.w / 2;
      out.push(
        `<path d="M${f(box.x)},${f(cy)}H${f(box.x + box.w)}" stroke="${theme.group.stroke}" stroke-width="1" stroke-dasharray="4 4"/>`,
      );
      if (pillWidth) {
        out.push(
          `<rect x="${f(cx - pillWidth / 2)}" y="${f(cy - fs * 0.85)}" width="${f(pillWidth)}" height="${f(fs * 1.7)}" rx="${f(fs * 0.85)}" fill="${paper(theme)}" stroke="${theme.group.stroke}" stroke-width="1"/>`,
        );
        out.push(
          `<text x="${f(cx)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.92)}" font-weight="600" fill="${theme.node.sub}">${esc(step.text)}</text>`,
        );
      }
    }
    y += rowHeight;
  }
  return out.join('');
}

function seqHandles(seq: Seq, box: Box, ctx: PanelCtx): PanelHandle[] {
  if (!seq.parts.length) {
    return [];
  }
  const geo = geometry(seq, ctx);
  const lifelineX = (i: number) => box.x + geo.xs[i];
  const out: PanelHandle[] = seq.parts.slice(1).map((part, i) => ({
    part: part.key,
    x: lifelineX(i + 1),
    y: box.y + geo.boxH,
    axis: 'x',
    title: `move lifeline ${part.id}`,
  }));
  // the same row positions render uses
  let y = box.y + geo.boxH + geo.fs * 0.7;
  seq.steps.forEach((step, i) => {
    y += geo.extra[i];
    const rowHeight = geo.rowH(step);
    const at =
      step.kind === 'msg'
        ? { x: lifelineX(geo.idx(step.from)), y: y + geo.fs * (step.from === step.to ? 1.6 : 1.85) }
        : step.kind === 'note'
          ? { x: box.x + geo.noteX(step) - 9, y: y + rowHeight / 2 }
          : { x: box.x, y: y + rowHeight / 2 };
    const what = step.kind === 'msg' ? `message ${step.n}` : step.kind === 'note' ? 'note' : 'divider';
    out.push({ part: geo.parts[i], ...at, axis: 'y', title: `move ${what} down` });
    y += rowHeight;
  });
  return out;
}

/** the sequence as text: participants in columns, one message per two rows */
function seqText(seq: Seq, opts: { ascii: boolean }): string[] {
  const glyphs = opts.ascii ? ASCII : UNICODE;
  const join = (bits: number) => glyphs.join[bits] ?? '+';
  const len = (str: string) => [...str].length;
  const label = (part: Part) => text(part.label);
  const idx = new Map(seq.parts.map((part, i) => [part.id, i]));
  // column centres: wide enough for each header and for the messages between them
  const halfs = seq.parts.map((part) => Math.ceil((len(label(part)) + 4) / 2));
  const centre: number[] = [];
  seq.parts.forEach((_, i) => {
    centre[i] = i ? centre[i - 1] + halfs[i - 1] + halfs[i] + 2 : halfs[0];
  });
  for (let pass = 0; pass < 2; pass++) {
    for (const step of seq.steps) {
      if (step.kind !== 'msg') {
        continue;
      }
      const fromIdx = idx.get(step.from)!;
      const toIdx = idx.get(step.to)!;
      const lo = Math.min(fromIdx, toIdx);
      const hi = Math.max(fromIdx, toIdx);
      const textLen = len(text(step.text));
      const need = lo === hi ? (hi + 1 < centre.length ? hi + 1 : -1) : hi;
      if (need < 0) {
        continue;
      }
      const gap = lo === hi ? textLen + 6 : textLen + 4;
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
    const row = blank();
    centre.forEach((x) => (row[x] = glyphs.v));
    return row;
  };
  const put = (row: string[], x: number, str: string) => [...str].forEach((ch, i) => (row[x + i] = ch));
  const rows: string[][] = [];
  const [tl, tr, bl, br] = [...glyphs.round];
  const head = [blank(), blank(), blank()];
  seq.parts.forEach((part, i) => {
    const name = label(part);
    const x0 = centre[i] - halfs[i];
    const x1 = centre[i] + halfs[i];
    put(head[0], x0, tl + glyphs.h.repeat(x1 - x0 - 1) + tr);
    put(head[1], x0, glyphs.v);
    put(head[1], x1, glyphs.v);
    put(head[1], centre[i] - Math.floor(len(name) / 2), name);
    put(head[2], x0, bl + glyphs.h.repeat(x1 - x0 - 1) + br);
    head[2][centre[i]] = join(E | S | W);
  });
  rows.push(...head);
  for (const step of seq.steps) {
    if (step.kind === 'divider') {
      const row = blank();
      const title = ` ${text(step.text)} `;
      const span = centre[centre.length - 1] + halfs[halfs.length - 1];
      put(row, 0, glyphs.dashH.repeat(span + 1));
      put(row, Math.max(0, Math.floor((span - len(title)) / 2)), title);
      rows.push(row);
      continue;
    }
    if (step.kind === 'note') {
      const row = lifelines();
      const at = step.over.map((id) => centre[idx.get(id) ?? 0]);
      const note = `[ ${text(step.text)} ]`;
      const mid = Math.round((Math.min(...at) + Math.max(...at)) / 2);
      put(row, Math.max(0, mid - Math.floor(len(note) / 2)), note);
      rows.push(row);
      continue;
    }
    const fromIdx = idx.get(step.from)!;
    const toIdx = idx.get(step.to)!;
    const message = text(step.text);
    const line = step.line === 'thick' ? glyphs.thickH : step.line === 'solid' ? glyphs.h : glyphs.dashH;
    const labelRow = lifelines();
    const arrowRow = lifelines();
    if (fromIdx === toIdx) {
      const x = centre[fromIdx];
      put(labelRow, x + 1, line.repeat(2) + join(W | S) + ' ' + message);
      put(arrowRow, x + 1, glyphs.head.right + line + join(N | W));
      rows.push(labelRow, arrowRow);
      continue;
    }
    const lo = centre[Math.min(fromIdx, toIdx)];
    const hi = centre[Math.max(fromIdx, toIdx)];
    put(labelRow, Math.round((lo + hi) / 2) - Math.floor(len(message) / 2), message);
    const arrow =
      fromIdx < toIdx ? line.repeat(hi - lo - 2) + glyphs.head.left : glyphs.head.right + line.repeat(hi - lo - 2);
    put(arrowRow, lo + 1, arrow);
    rows.push(labelRow, arrowRow);
  }
  rows.push(lifelines());
  return rows.map((row) => row.join('').replace(/\s+$/, ''));
}

const SEQUENCE_EXAMPLE = `sequence login "Sign in" {
  numbered: true
  actor user "Customer" [purple]
  participant web, api, db
  user -> web: open /login
  web -> api: POST /login
  api -> db: find user
  db --> api: row
  note api: compares the **bcrypt** hash
  --- session ---
  api --> web: 200 + cookie
  web -> web: store token
}`;

export const sequenceKind: PanelKind<Seq> = {
  name: 'sequence',
  title: 'Sequence diagram',
  description: 'Messages between participants over time.',
  aliases: { sequenceDiagram: '' },
  guide:
    '`participant|actor id "Label" [color]` (`participant a "A", b, c` lists several and fixes the order), `a -> b: msg` (`-->` reply, `..>` dotted, `=>` thick, `a -> a` self call), `note a, b: text`, `--- section ---`. A message takes edge props at its end: `a -> b: retry [red, style: dotted]`; any other `[...]` stays text. There are no `alt`, `loop`, `opt` or `activate` blocks: mark a phase with `--- section ---`.',
  layoutParts:
    'a participant id (`p-<id>` when the id looks like a row) moves its lifeline and the ones after it; `m<n>` (message), `note<n>`, `d<n>` (divider) add room above that row',
  syntax: 'sequence id "Title" { numbered: true; a -> b: message }',
  parse: parseSeq,
  measure(seq, ctx) {
    const geo = geometry(seq, ctx);
    return { w: geo.w, h: seq.parts.length ? geo.h : 0 };
  },
  render: renderSeq,
  options: { numbered: 'flag', lifeline: 'color', 'lifeline-style': ['dashed', 'dotted', 'solid'] },
  help: {
    numbered: 'number every message',
    lifeline: 'color of the lifelines',
    'lifeline-style': 'line style of the lifelines',
  },
  text: seqText,
  example: SEQUENCE_EXAMPLE,
};

/** The editor's half of {@link sequenceKind}: drag handles and part edits. */
export const sequenceEditing: PanelEditing<Seq> = {
  handles: seqHandles,
  parts: seqParts,
  editPart: editSeq,
  adds: 'participant',
};

export const sequence: YuhwaPlugin = {
  name: 'sequence',
  description: 'Adds the sequence diagram panel.',
  panels: [sequenceKind],
};
