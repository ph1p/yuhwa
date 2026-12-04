/** Packet edits: the parts an editor lists, the body changes it asks for and field-end drags. */
import type { PanelPart, PartChange, PartEdit, Point } from '../plugin.ts';
import { onlyColor, setLineProp, splitTrailingProps } from '../plugin.ts';
import { FIELD_RE, HEAD_RE, MAX_BITS, parsePacket, type Field, type Packet } from './packet.ts';

const padOf = (line: string) => line.match(/^\s*/)![0];

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]): string[] {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

/** a field's bits as written: `+N` when it may follow on, else `start-end` or `start` */
function headFor(start: number, end: number, implied: number, plus: boolean): string {
  if (plus && start === implied) {
    return `+${end - start + 1}`;
  }
  return start === end ? `${start}` : `${start}-${end}`;
}

/** the line with its bit range replaced, keeping everything after it */
function withHead(line: string, head: string): string | null {
  const m = line.match(/^(\s*)(\d+(?:\s*-\s*\d+)?|\+\s*\d+)/);
  return m ? m[1] + head + line.slice(m[0].length) : null;
}

/** the first bit a field written as `+N` at index `k` would start at */
const impliedAt = (p: Packet, k: number) => (k > 0 ? p.fields[k - 1].end + 1 : 0);

/** a label as written: quoted when it would lose a quote, blanks or a trailing `[...]` */
const labelTok = (v: string) => (/^["']|\[[^\]]*\]\s*$|^\s|\s$/.test(v) ? `"${v}"` : v);

/** the warnings the body gives, to refuse an edit that makes new ones */
function warnings(body: string[], bits: number): number {
  let n = 0;
  parsePacket(body, { bits: `${bits}` }, () => n++);
  return n;
}

/** the id of the field on body line `line` once `body` is read again */
const idAt = (body: string[], bits: number, line: number) =>
  parsePacket(body, { bits: `${bits}` }, () => {}).fields.find((f) => f.line === line)?.id;

/**
 * how far field `k`'s last bit can move right: up to the next field written
 * with fixed bits, counting the `+N` fields after it, which move along
 */
function room(p: Packet, k: number): number {
  let last = p.fields[k].end;
  for (let j = k + 1; j < p.fields.length; j++) {
    if (p.fields[j].form !== 'plus') {
      return p.fields[j].start - 1 - last;
    }
    last = p.fields[j].end;
  }
  return MAX_BITS - 1 - last;
}

/** field `k`'s last bit after moving it by `d` bits, kept inside its start and the room after it */
export function dragEnd(p: Packet, k: number, d: number): number {
  const fd = p.fields[k];
  return Math.max(fd.start, Math.min(fd.end + room(p, k), fd.end + d));
}

/** the fields with field `k` ending at `end` and the `+N` fields after it moved along */
function resized(fields: Field[], k: number, end: number): Field[] {
  const d = end - fields[k].end;
  // the `+N` fields right after it follow; the first field with fixed bits stops them
  let stop = fields.findIndex((fd, j) => j > k && fd.form !== 'plus');
  stop = stop < 0 ? fields.length : stop;
  return fields.map((fd, j) =>
    j === k ? { ...fd, end } : j > k && j < stop ? { ...fd, start: fd.start + d, end: fd.end + d } : fd,
  );
}

/** the packet as the field-end drags in `offsets` (px along a row) leave it, for previews */
export function dragged(p: Packet, offsets: Record<string, Point>, bw: number, descending: boolean): Packet {
  let out = p;
  p.fields.forEach((fd, k) => {
    const dx = offsets[fd.id]?.x;
    if (!dx) {
      return;
    }
    const end = dragEnd(out, k, Math.round((descending ? -dx : dx) / bw));
    if (end !== out.fields[k].end) {
      out = { ...out, fields: resized(out.fields, k, end) };
    }
  });
  return out;
}

/** write field `k`'s new last bit into its line; null when nothing changes */
export function writeEnd(body: string[], p: Packet, k: number, end: number): string[] | null {
  const fd = p.fields[k];
  const line = body[fd.line];
  if (end === fd.end || line === undefined) {
    return null;
  }
  const out = withHead(line, headFor(fd.start, end, impliedAt(p, k), fd.form === 'plus'));
  return out === null ? null : spliced(body, fd.line, 1, out);
}

/** the packet's fields, each with its label, bits and colour */
export function packetParts(p: Packet): PanelPart[] {
  const n = p.fields.length;
  return p.fields.map((fd, k) => ({
    id: fd.id,
    label: fd.label || `${fd.start}-${fd.end}`,
    kind: 'field',
    tone: fd.tone,
    fields: { text: 'text', start: 'number', end: 'number', bits: 'number' },
    values: { text: fd.label, start: `${fd.start}`, end: `${fd.end}`, bits: `${fd.end - fd.start + 1}` },
    actions: [...(k > 0 ? ['up' as const] : []), ...(k < n - 1 ? ['down' as const] : []), 'remove'],
  }));
}

/** a label no field has yet: `New field`, `New field 2`, … */
function freshLabel(p: Packet): string {
  const labels = new Set(p.fields.map((f) => f.label));
  let label = 'New field';
  for (let k = 2; labels.has(label); k++) {
    label = `New field ${k}`;
  }
  return label;
}

/**
 * swap field `k` with the one above: each takes the other's bits, the gap
 * between them stays; the id is the one of field `k` or, with `down`, the field above
 */
function swapUp(body: string[], p: Packet, k: number, down = false): PartChange | null {
  const a = p.fields[k - 1];
  const b = p.fields[k];
  if (!a || !b) {
    return null;
  }
  const s1 = a.start;
  const e1 = s1 + (b.end - b.start);
  const s2 = e1 + 1 + (b.start - a.end - 1);
  const e2 = s2 + (a.end - a.start);
  const first = withHead(body[b.line], headFor(s1, e1, impliedAt(p, k - 1), b.form === 'plus'));
  const second = withHead(body[a.line], headFor(s2, e2, e1 + 1, a.form === 'plus'));
  if (first === null || second === null) {
    return null;
  }
  const out = [...body];
  out[a.line] = first;
  out[b.line] = second;
  return { body: out, id: idAt(out, p.bits, down ? b.line : a.line) };
}

/** a field's line with new bits; `start` keeps a range's end, else (or when it would pass it) the width */
function setBits(body: string[], p: Packet, k: number, key: string, v: number): string[] | null {
  const fd = p.fields[k];
  const len = fd.end - fd.start + 1;
  let { start, end } = fd;
  if (key === 'start') {
    start = v;
    end = fd.form !== 'range' || v > fd.end ? v + len - 1 : fd.end;
  } else if (key === 'end') {
    end = v;
  } else if (key === 'bits') {
    if (v < 1) {
      return null;
    }
    end = start + v - 1;
  }
  if (end < start || end >= MAX_BITS) {
    return null;
  }
  const out = withHead(body[fd.line], headFor(start, end, impliedAt(p, k), fd.form === 'plus'));
  return out === null ? null : spliced(body, fd.line, 1, out);
}

/** an edit to one field */
function editField(body: string[], edit: PartEdit, p: Packet, k: number): PartChange | null {
  const fd = p.fields[k];
  const line = body[fd.line];
  if (line === undefined) {
    return null;
  }
  if (edit.op === 'remove') {
    // the field after keeps its bits, even when written as `+N`
    const after = p.fields[k + 1];
    let out = body;
    if (after?.form === 'plus') {
      const head = withHead(body[after.line], headFor(after.start, after.end, -1, false));
      if (head === null) {
        return null;
      }
      out = spliced(body, after.line, 1, head);
    }
    return { body: spliced(out, fd.line, 1) };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    return edit.op === 'up' ? swapUp(body, p, k) : swapUp(body, p, k + 1, true);
  }
  if (edit.op !== 'set') {
    return null;
  }
  const v = edit.value?.trim() ?? '';
  let next: string[] | null = null;
  if (edit.key === 'color') {
    next = spliced(body, fd.line, 1, setLineProp(line, HEAD_RE, 'color', v || null, onlyColor));
  } else if (edit.key === 'text') {
    if (v.includes('"') && labelTok(v) !== v) {
      return null;
    }
    const pad = padOf(line);
    const t = line.trim();
    const [core] = splitTrailingProps(t, onlyColor);
    const m = core.match(FIELD_RE);
    const at = m?.indices?.[5];
    if (!at) {
      return null;
    }
    const label = labelTok(v);
    next = spliced(body, fd.line, 1, pad + (core.slice(0, at[0]) + label).trimEnd() + t.slice(core.length));
  } else if (edit.key === 'start' || edit.key === 'end' || edit.key === 'bits') {
    if (!/^\d+$/.test(v)) {
      return null;
    }
    next = setBits(body, p, k, edit.key, Number(v));
  }
  if (!next || next[fd.line] === line || warnings(next, p.bits) > warnings(body, p.bits)) {
    return null;
  }
  return { body: next, id: idAt(next, p.bits, fd.line) };
}

/**
 * One edit to the packet body:
 * - a field: its label, first bit, last bit, width and colour; up and down
 *   swap it with its neighbour (the bits stay where they are); remove keeps
 *   the bits of the field after it;
 * - `add` with no part: a field after the last one, up to 8 bits, to the end
 *   of its row at most.
 * An edit that would make fields overlap is refused.
 */
export function editPacket(body: string[], edit: PartEdit, p: Packet): PartChange | null {
  if (edit.op === 'add' && edit.id === undefined) {
    const last = p.fields[p.fields.length - 1];
    const start = last ? last.end + 1 : 0;
    if (start >= MAX_BITS) {
      return null;
    }
    const end = Math.min(MAX_BITS - 1, start + Math.min(8, p.bits - (start % p.bits)) - 1);
    const head = headFor(start, end, start, last?.form === 'plus');
    const at = last ? last.line + 1 : body.length;
    const pad = last ? padOf(body[last.line]) : '';
    const next = spliced(body, at, 0, `${pad}${head}: ${freshLabel(p)}`);
    return { body: next, id: idAt(next, p.bits, at) };
  }
  const k = p.fields.findIndex((f) => f.id === edit.id);
  return k >= 0 ? editField(body, edit, p, k) : null;
}
