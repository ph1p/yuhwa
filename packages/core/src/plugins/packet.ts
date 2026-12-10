/**
 * Packet diagrams (bit-field layouts) as a panel:
 *
 *   packet udp "UDP header" {
 *     bits: 32
 *     0..15: Source port
 *     16..31: Destination port
 *     +16: Length
 *     +16 [#f59e0b]: Checksum
 *     64..95: Data
 *   }
 *
 * A field is `start..end: label`, `bit: label` for one bit, or `+N: label` for
 * N bits after the field above. `bits` sets the bits per row (32 by default);
 * a field that runs past the end of a row continues on the next one. Bits no
 * field covers show as an empty dashed cell. `[color]` tints a field.
 *
 * Editors list the fields (label, bits, colour, order) and give each one a
 * handle at its last bit that drags its end; see `packet-edit.ts`.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, Props } from '../plugin.ts';
import {
  perPass,
  esc,
  f,
  inkColor,
  ramp,
  nodeInk,
  parseInline,
  plainText,
  segsW,
  tspans,
  onlyColor,
  parseProps,
  splitTrailingProps,
} from '../plugin.ts';
import { dragEnd, dragged, editPacket, packetParts, writeEnd } from './packet-edit.ts';
import { ellipsize, partId, unquote, isComment, pick } from './shared.ts';

export interface Field {
  label: string;
  id: string;
  start: number;
  end: number;
  tone?: string;
  line: number;
  /** how its bits are written: `0..15`, `16` or `+8` */
  form: 'range' | 'bit' | 'plus';
}

export interface Packet {
  fields: Field[];
  bits: number;
}

/** a stretch of one row: part of a field, or a gap no field covers */
interface Cell {
  row: number;
  from: number;
  to: number;
  field?: number;
}

/** a field line; the `d` flag gives editors each part's place */
export const FIELD_RE: RegExp = /^(?:(\d+)(?:\s*\.\.\s*(\d+))?|\+\s*(\d+))(?:\s*\[([^\]]*)\])?\s*:\s*(.*)$/d;
export const HEAD_RE: RegExp = /^(\s*(?:\d+(?:\s*\.\.\s*\d+)?|\+\s*\d+))(?:\s*\[([^\]]*)\])?(\s*:.*)$/;
/** more bits than this would draw thousands of rows */
export const MAX_BITS: number = 1 << 16;
const NUMBERS = ['fields', 'all', 'none'] as const;
const ORDERS = ['ascending', 'descending'] as const;
const COLORS = ['plain', 'cycle'] as const;

export function parsePacket(body: string[], props: Props, warn: (i: number, msg: string) => void): Packet {
  let bits = Number(props.bits ?? 32);
  if (!Number.isInteger(bits) || bits < 1 || bits > 256) {
    warn(-1, `packet: "bits: ${props.bits}" must be a whole number from 1 to 256; using 32`);
    bits = 32;
  }
  const fields: Field[] = [];
  const seen = new Set<string>();
  let next = 0;
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const m = core.match(FIELD_RE);
    if (!m) {
      return warn(i, `packet: cannot read "${line}" (expected "0..15: label", "16: label" or "+8: label")`);
    }
    let start: number;
    let end: number;
    if (m[3] !== undefined) {
      const n = Number(m[3]);
      if (n < 1) {
        return warn(i, `packet: "+${m[3]}" needs at least one bit`);
      }
      start = next;
      end = next + n - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === undefined ? start : Number(m[2]);
    }
    if (end < start) {
      return warn(i, `packet: the range ${start}..${end} runs backwards; write the lower bit first`);
    }
    if (end >= MAX_BITS) {
      return warn(i, `packet: bit ${end} is past the last bit a packet can show (${MAX_BITS - 1})`);
    }
    if (start < next) {
      return warn(i, `packet: bits ${start}..${end} overlap the field above, which ends at bit ${next - 1}`);
    }
    const label = unquote(m[5]);
    const id = partId(label, seen, `f${fields.length + 1}`, /^f\d+$/);
    const form = m[3] !== undefined ? 'plus' : m[2] === undefined ? 'bit' : 'range';
    fields.push({ label, id, start, end, tone: tail.color ?? parseProps(m[4]).color, line: i, form });
    next = end + 1;
  });
  return { fields, bits };
}

/** fields and gaps cut at row ends */
function cells(p: Packet): Cell[] {
  const out: Cell[] = [];
  const push = (from: number, to: number, field?: number) => {
    for (let a = from; a <= to;) {
      const row = Math.floor(a / p.bits);
      const b = Math.min(to, (row + 1) * p.bits - 1);
      out.push({ row, from: a, to: b, field });
      a = b + 1;
    }
  };
  let next = 0;
  p.fields.forEach((fd, k) => {
    if (fd.start > next) {
      push(next, fd.start - 1);
    }
    push(fd.start, fd.end, k);
    next = fd.end + 1;
  });
  return out;
}

const geometry = perPass(function geometry(data: Packet, ctx: PanelCtx) {
  const fs = ctx.fs * 0.88;
  const bw = Math.max(6, Number(ctx.props['bit-width']) || Math.round(fs * 1.55));
  // a field end being dragged shows the field at its new width
  const p = dragged(data, ctx.offsets, bw, ctx.props.order === 'descending');
  const numbers = pick(ctx.props.numbers, NUMBERS);
  const numH = numbers === 'none' ? 0 : fs * 1.15;
  const rowH = fs * 2.7;
  const pitch = numH + rowH + fs * 0.35;
  const all = cells(p);
  const rows = all.length ? all[all.length - 1].row + 1 : 0;
  return {
    p,
    fs,
    bw,
    numbers,
    numH,
    rowH,
    pitch,
    cells: all,
    rows,
    w: bw * p.bits,
    h: rows ? rows * pitch - fs * 0.35 : 0,
  };
});

/** the label in `w` px: shrunk down to 70%, then cut with an ellipsis */
function fitLabel(s: string, w: number, fs: number, ctx: PanelCtx): { text: string; size: number; cut: boolean } {
  const { measure, theme } = ctx;
  const width = (size: number) => segsW(parseInline(s), size, theme.mono, measure);
  const full = width(fs);
  if (full <= w) {
    return { text: s, size: fs, cut: false };
  }
  const size = Math.max(fs * 0.7, (fs * w) / full);
  if (width(size) <= w) {
    return { text: s, size, cut: false };
  }
  const text = ellipsize(plainText(s), (t) => measure(t, size, 400, theme.mono) <= w);
  return { text, size, cut: true };
}

function renderPacket(data: Packet, box: Box, ctx: PanelCtx): string {
  const T = ctx.theme;
  const G = geometry(data, ctx);
  const p = G.p;
  const { fs, bw } = G;
  const descending = ctx.props.order === 'descending';
  const cycle = ctx.props.colors === 'cycle';
  const ink = nodeInk(T);
  const out: string[] = [];
  const num = (x: number, y: number, n: number, anchor: string) =>
    `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(fs * 0.62)}" fill="${T.node.sub}">${n}</text>`;
  /** x of a bit's left edge in its row */
  const xAt = (bit: number) => {
    const col = bit % p.bits;
    return box.x + (descending ? p.bits - 1 - col : col) * bw;
  };
  const gap = Math.min(1.5, bw * 0.08);
  const r = Math.min(4, T.radius);
  for (const c of G.cells) {
    const y = box.y + c.row * G.pitch + G.numH;
    const x0 = Math.min(xAt(c.from), xAt(c.to));
    const x = x0 + gap;
    const w = (c.to - c.from + 1) * bw - gap * 2;
    if (c.field === undefined) {
      out.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(G.rowH)}" rx="${f(r)}" fill="none" stroke="${T.group.stroke}" stroke-width="1" stroke-dasharray="3 3"/>`,
      );
    } else {
      const fd = p.fields[c.field];
      const tone = cycle ? ctx.series(c.field, fd.tone) : fd.tone;
      const tc = tone ? T.tone(tone) : undefined;
      const fill = tone ? (tc?.fill ?? ramp(tone, T.dark ? 900 : 50) ?? inkColor(tone, T, T.node.fill)) : T.node.fill;
      const stroke = tone ? (tc?.stroke ?? inkColor(tone, T, T.node.stroke)) : T.node.stroke;
      const text = tc?.text ?? T.node.text;
      out.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(G.rowH)}" rx="${f(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${f(T.strokeWidth)}"/>`,
      );
      let fit = fitLabel(fd.label, w - fs * 0.5, fs, ctx);
      let turn = false;
      if (fit.cut && w < G.rowH) {
        // a narrow field: the label stands on its side when that shows more of it
        const side = fitLabel(fd.label, G.rowH - fs * 0.5, Math.min(fs * 0.8, w * 0.75), ctx);
        if (side.text.length > fit.text.length) {
          [fit, turn] = [side, true];
        }
      }
      if (fit.text) {
        const body = fit.cut ? esc(fit.text) : tspans(parseInline(fit.text), { ...ink, text }, T);
        const cx = x + w / 2;
        const cy = y + G.rowH / 2;
        const rot = turn ? ` transform="rotate(-90 ${f(cx)} ${f(cy)})"` : '';
        out.push(
          `<text x="${f(cx)}" y="${f(cy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fit.size)}" fill="${text}" xml:space="preserve"${rot}>${body}</text>`,
        );
      }
    }
    if (G.numbers === 'fields' && c.field !== undefined) {
      const ny = y - G.numH / 2;
      if (c.from === c.to) {
        out.push(num(x0 + bw / 2, ny, c.from, 'middle'));
      } else {
        const [lo, hi] = descending ? [c.to, c.from] : [c.from, c.to];
        out.push(num(x0 + gap + 1, ny, lo, 'start'), num(x0 + (c.to - c.from + 1) * bw - gap - 1, ny, hi, 'end'));
      }
    }
  }
  if (G.numbers === 'all') {
    for (let row = 0; row < G.rows; row++) {
      const ny = box.y + row * G.pitch + G.numH / 2;
      for (let col = 0; col < p.bits; col++) {
        const bit = row * p.bits + col;
        out.push(num(xAt(bit) + bw / 2, ny, bit, 'middle'));
      }
    }
  }
  return out.join('');
}

export const packetKind: PanelKind<Packet> = {
  name: 'packet',
  guide:
    'one field per line: `start..end: label`, `bit: label` for a single bit, or `+N: label` for N bits after the field above; a trailing `[color]` tints a field. Fields wrap at `bits` per row (32 by default); uncovered bits show as an empty dashed cell.',
  syntax: 'packet id "Title" { bits: 32; 0..15: Source port; +16: Destination port; 32 [red]: Flag }',
  parse: parsePacket,
  measure(p, ctx) {
    const G = geometry(p, ctx);
    return { w: G.w, h: G.h };
  },
  render: renderPacket,
  options: {
    bits: 'number',
    'bit-width': 'number',
    numbers: [...NUMBERS],
    order: [...ORDERS],
    colors: [...COLORS],
  },
  help: {
    bits: 'bits per row (32 by default)',
    'bit-width': 'the width of one bit in px',
    numbers: 'bit numbers above the rows: at the edges of each field, over every bit, or none',
    order: 'ascending puts bit 0 on the left; descending mirrors each row',
    colors: 'plain fields, or each field in the next series colour',
  },
  parts: packetParts,
  editPart: editPacket,
  adds: 'field',
  layoutParts: 'a field id with `DX` drags the end of that field: whole bits, written back into its range',
  handles(data, box, ctx) {
    const G = geometry(data, ctx);
    const { p, bw } = G;
    const descending = ctx.props.order === 'descending';
    return data.fields.map((fd, k) => {
      const end = p.fields[k].end;
      const row = Math.floor(end / p.bits);
      const col = end % p.bits;
      return {
        part: fd.id,
        x: box.x + (descending ? p.bits - 1 - col : col + 1) * bw,
        y: box.y + row * G.pitch + G.numH + G.rowH / 2,
        axis: 'x',
        title: `resize ${fd.label || 'field'}`,
        editPosition: (body, o) =>
          writeEnd(body, data, k, dragEnd(data, k, Math.round((descending ? -o.x : o.x) / bw))),
      };
    });
  },
};

export const packet: YuhwaPlugin = {
  name: 'packet',
  panels: [packetKind],
};
