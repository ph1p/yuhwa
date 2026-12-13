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
 * Editors list the fields (label, bits, color, order) and give each one a
 * handle at its last bit that drags its end; see `packet-edit.ts`.
 */
import type { YuhwaPlugin, PanelCtx, PanelEditing, PanelKind, Box, Props } from '../plugin.ts';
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
    const match = core.match(FIELD_RE);
    if (!match) {
      return warn(i, `packet: cannot read "${line}" (expected "0..15: label", "16: label" or "+8: label")`);
    }
    let start: number;
    let end: number;
    if (match[3] !== undefined) {
      const count = Number(match[3]);
      if (count < 1) {
        return warn(i, `packet: "+${match[3]}" needs at least one bit`);
      }
      start = next;
      end = next + count - 1;
    } else {
      start = Number(match[1]);
      end = match[2] === undefined ? start : Number(match[2]);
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
    const label = unquote(match[5]);
    const id = partId(label, seen, `f${fields.length + 1}`, /^f\d+$/);
    const form = match[3] !== undefined ? 'plus' : match[2] === undefined ? 'bit' : 'range';
    fields.push({ label, id, start, end, tone: tail.color ?? parseProps(match[4]).color, line: i, form });
    next = end + 1;
  });
  return { fields, bits };
}

/** fields and gaps cut at row ends */
function cells(data: Packet) {
  const out: Cell[] = [];
  const push = (from: number, to: number, field?: number) => {
    for (let bit = from; bit <= to;) {
      const row = Math.floor(bit / data.bits);
      const rowEnd = Math.min(to, (row + 1) * data.bits - 1);
      out.push({ row, from: bit, to: rowEnd, field });
      bit = rowEnd + 1;
    }
  };
  let next = 0;
  data.fields.forEach((field, k) => {
    if (field.start > next) {
      push(next, field.start - 1);
    }
    push(field.start, field.end, k);
    next = field.end + 1;
  });
  return out;
}

const EXAMPLE = `packet udp "UDP header" {
  bits: 32
  0..15: Source port
  16..31: Destination port
  +16: Length
  +16 [#f59e0b]: Checksum
  64..95: Data
}`;

function packetText(data: Packet, opts: { ascii: boolean }): string[] {
  const bar = opts.ascii ? '|' : '│';
  const gap = 'unused';
  const rows: string[][] = [];
  for (const cell of cells(data)) {
    const label = cell.field === undefined ? gap : plainText(data.fields[cell.field].label) || gap;
    const span = cell.from === cell.to ? `${cell.from}` : `${cell.from}-${cell.to}`;
    (rows[cell.row] ??= []).push(`${span} ${label}`);
  }
  return rows.filter(Boolean).map((row) => `${bar} ${row.join(` ${bar} `)} ${bar}`);
}

const geometry = perPass(function geometry(data: Packet, ctx: PanelCtx) {
  const fs = ctx.fs * 0.88;
  const bitWidth = Math.max(6, Number(ctx.props['bit-width']) || Math.round(fs * 1.55));
  // a field end being dragged shows the field at its new width
  const shown = dragged(data, ctx.offsets, bitWidth, ctx.props.order === 'descending');
  const numbers = pick(ctx.props.numbers, NUMBERS);
  const numH = numbers === 'none' ? 0 : fs * 1.15;
  const rowH = fs * 2.7;
  const pitch = numH + rowH + fs * 0.35;
  const all = cells(shown);
  const rows = all.length ? all[all.length - 1].row + 1 : 0;
  return {
    shown,
    fs,
    bitWidth,
    numbers,
    numH,
    rowH,
    pitch,
    cells: all,
    rows,
    w: bitWidth * shown.bits,
    h: rows ? rows * pitch - fs * 0.35 : 0,
  };
});

/** the label in `maxWidth` px: shrunk down to 70%, then cut with an ellipsis */
function fitLabel(label: string, maxWidth: number, fs: number, ctx: PanelCtx) {
  const { measure, theme } = ctx;
  const width = (size: number) => segsW(parseInline(label), size, theme.mono, measure);
  const full = width(fs);
  if (full <= maxWidth) {
    return { text: label, size: fs, cut: false };
  }
  const size = Math.max(fs * 0.7, (fs * maxWidth) / full);
  if (width(size) <= maxWidth) {
    return { text: label, size, cut: false };
  }
  const text = ellipsize(plainText(label), (candidate) => measure(candidate, size, 400, theme.mono) <= maxWidth);
  return { text, size, cut: true };
}

function renderPacket(data: Packet, box: Box, ctx: PanelCtx) {
  const theme = ctx.theme;
  const layout = geometry(data, ctx);
  const { shown, fs, bitWidth } = layout;
  const descending = ctx.props.order === 'descending';
  const cycle = ctx.props.colors === 'cycle';
  const ink = nodeInk(theme);
  const out: string[] = [];
  const num = (x: number, y: number, value: number, anchor: string) =>
    `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(fs * 0.62)}" fill="${theme.node.sub}">${value}</text>`;
  /** x of a bit's left edge in its row */
  const xAt = (bit: number) => {
    const col = bit % shown.bits;
    return box.x + (descending ? shown.bits - 1 - col : col) * bitWidth;
  };
  const gap = Math.min(1.5, bitWidth * 0.08);
  const radius = Math.min(4, theme.radius);
  for (const cell of layout.cells) {
    const y = box.y + cell.row * layout.pitch + layout.numH;
    const x0 = Math.min(xAt(cell.from), xAt(cell.to));
    const x = x0 + gap;
    const width = (cell.to - cell.from + 1) * bitWidth - gap * 2;
    if (cell.field === undefined) {
      out.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(width)}" height="${f(layout.rowH)}" rx="${f(radius)}" fill="none" stroke="${theme.group.stroke}" stroke-width="1" stroke-dasharray="3 3"/>`,
      );
    } else {
      const field = shown.fields[cell.field];
      const tone = cycle ? ctx.series(cell.field, field.tone) : field.tone;
      const toneStyle = tone ? theme.tone(tone) : undefined;
      const fill = tone
        ? (toneStyle?.fill ?? ramp(tone, theme.dark ? 900 : 50) ?? inkColor(tone, theme, theme.node.fill))
        : theme.node.fill;
      const stroke = tone ? (toneStyle?.stroke ?? inkColor(tone, theme, theme.node.stroke)) : theme.node.stroke;
      const text = toneStyle?.text ?? theme.node.text;
      out.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(width)}" height="${f(layout.rowH)}" rx="${f(radius)}" fill="${fill}" stroke="${stroke}" stroke-width="${f(theme.strokeWidth)}"/>`,
      );
      let fit = fitLabel(field.label, width - fs * 0.5, fs, ctx);
      let turn = false;
      if (fit.cut && width < layout.rowH) {
        // a narrow field: the label stands on its side when that shows more of it
        const side = fitLabel(field.label, layout.rowH - fs * 0.5, Math.min(fs * 0.8, width * 0.75), ctx);
        if (side.text.length > fit.text.length) {
          [fit, turn] = [side, true];
        }
      }
      if (fit.text) {
        const body = fit.cut ? esc(fit.text) : tspans(parseInline(fit.text), { ...ink, text }, theme);
        const centerX = x + width / 2;
        const centerY = y + layout.rowH / 2;
        const rotate = turn ? ` transform="rotate(-90 ${f(centerX)} ${f(centerY)})"` : '';
        out.push(
          `<text x="${f(centerX)}" y="${f(centerY)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fit.size)}" fill="${text}" xml:space="preserve"${rotate}>${body}</text>`,
        );
      }
    }
    if (layout.numbers === 'fields' && cell.field !== undefined) {
      const numberY = y - layout.numH / 2;
      if (cell.from === cell.to) {
        out.push(num(x0 + bitWidth / 2, numberY, cell.from, 'middle'));
      } else {
        const [left, right] = descending ? [cell.to, cell.from] : [cell.from, cell.to];
        out.push(
          num(x0 + gap + 1, numberY, left, 'start'),
          num(x0 + (cell.to - cell.from + 1) * bitWidth - gap - 1, numberY, right, 'end'),
        );
      }
    }
  }
  if (layout.numbers === 'all') {
    for (let row = 0; row < layout.rows; row++) {
      const numberY = box.y + row * layout.pitch + layout.numH / 2;
      for (let col = 0; col < shown.bits; col++) {
        const bit = row * shown.bits + col;
        out.push(num(xAt(bit) + bitWidth / 2, numberY, bit, 'middle'));
      }
    }
  }
  return out.join('');
}

export const packetKind: PanelKind<Packet> = {
  name: 'packet',
  title: 'Packet diagram',
  description: 'The bit fields of a network packet or binary format.',
  guide:
    'one field per line: `start..end: label`, `bit: label` for a single bit, or `+N: label` for N bits after the field above; a trailing `[color]` tints a field. Fields wrap at `bits` per row (32 by default); uncovered bits show as an empty dashed cell.',
  syntax: 'packet id "Title" { bits: 32; 0..15: Source port; +16: Destination port; 32 [red]: Flag }',
  example: EXAMPLE,
  parse: parsePacket,
  text: packetText,
  measure(data, ctx) {
    const layout = geometry(data, ctx);
    return { w: layout.w, h: layout.h };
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
    colors: 'plain fields, or each field in the next series color',
  },
  layoutParts: 'a field id with `DX` drags the end of that field: whole bits, written back into its range',
};

/** The editor's half of {@link packetKind}: drag handles and part edits. */
export const packetEditing: PanelEditing<Packet> = {
  parts: packetParts,
  editPart: editPacket,
  adds: 'field',
  handles(data, box, ctx) {
    const layout = geometry(data, ctx);
    const { shown, bitWidth } = layout;
    const descending = ctx.props.order === 'descending';
    return data.fields.map((field, k) => {
      const end = shown.fields[k].end;
      const row = Math.floor(end / shown.bits);
      const col = end % shown.bits;
      return {
        part: field.id,
        x: box.x + (descending ? shown.bits - 1 - col : col + 1) * bitWidth,
        y: box.y + row * layout.pitch + layout.numH + layout.rowH / 2,
        axis: 'x',
        title: `resize ${field.label || 'field'}`,
        editPosition: (body, offset) =>
          writeEnd(body, data, k, dragEnd(data, k, Math.round((descending ? -offset.x : offset.x) / bitWidth))),
      };
    });
  },
};

export const packet: YuhwaPlugin = {
  name: 'packet',
  description: 'Adds the packet diagram panel.',
  panels: [packetKind],
};
