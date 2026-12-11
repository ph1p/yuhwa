/** Packet edits: the parts an editor lists, the body changes it asks for and field-end drags. */
import type { PanelPart, PartChange, PartEdit, Point } from '../plugin.ts';
import { onlyColor, setLineProp, splitTrailingProps } from '../plugin.ts';
import { FIELD_RE, HEAD_RE, MAX_BITS, parsePacket, type Field, type Packet } from './packet.ts';
import { moveActions, padOf } from './shared.ts';

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]) {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

/** a field's bits as written: `+N` when it may follow on, else `start-end` or `start` */
function headFor(start: number, end: number, implied: number, plus: boolean) {
  if (plus && start === implied) {
    return `+${end - start + 1}`;
  }
  return start === end ? `${start}` : `${start}..${end}`;
}

/** the line with its bit range replaced, keeping everything after it */
function withHead(line: string, head: string) {
  const match = line.match(/^(\s*)(\d+(?:\s*\.\.\s*\d+)?|\+\s*\d+)/);
  return match ? match[1] + head + line.slice(match[0].length) : null;
}

/** the first bit a field written as `+N` at index `k` would start at */
const impliedAt = (packet: Packet, k: number) => (k > 0 ? packet.fields[k - 1].end + 1 : 0);

/** a label as written: quoted when it would lose a quote, blanks or a trailing `[...]` */
const labelTok = (label: string) => (/^["']|\[[^\]]*\]\s*$|^\s|\s$/.test(label) ? `"${label}"` : label);

/** the warnings the body gives, to refuse an edit that makes new ones */
function warnings(body: string[], bits: number) {
  let count = 0;
  parsePacket(body, { bits: `${bits}` }, () => count++);
  return count;
}

/** the id of the field on body line `line` once `body` is read again */
const idAt = (body: string[], bits: number, line: number) =>
  parsePacket(body, { bits: `${bits}` }, () => {}).fields.find((candidate) => candidate.line === line)?.id;

/**
 * how far field `k`'s last bit can move right: up to the next field written
 * with fixed bits, counting the `+N` fields after it, which move along
 */
function room(packet: Packet, k: number) {
  let last = packet.fields[k].end;
  for (let j = k + 1; j < packet.fields.length; j++) {
    if (packet.fields[j].form !== 'plus') {
      return packet.fields[j].start - 1 - last;
    }
    last = packet.fields[j].end;
  }
  return MAX_BITS - 1 - last;
}

/** field `k`'s last bit after moving it by `delta` bits, kept inside its start and the room after it */
export function dragEnd(packet: Packet, k: number, delta: number): number {
  const field = packet.fields[k];
  return Math.max(field.start, Math.min(field.end + room(packet, k), field.end + delta));
}

/** the fields with field `k` ending at `end` and the `+N` fields after it moved along */
function resized(fields: Field[], k: number, end: number): Field[] {
  const delta = end - fields[k].end;
  // the `+N` fields right after it follow; the first field with fixed bits stops them
  let stop = fields.findIndex((field, j) => j > k && field.form !== 'plus');
  stop = stop < 0 ? fields.length : stop;
  return fields.map((field, j) =>
    j === k
      ? { ...field, end }
      : j > k && j < stop
        ? { ...field, start: field.start + delta, end: field.end + delta }
        : field,
  );
}

/** the packet as the field-end drags in `offsets` (px along a row) leave it, for previews */
export function dragged(packet: Packet, offsets: Record<string, Point>, bitWidth: number, descending: boolean): Packet {
  let out = packet;
  packet.fields.forEach((field, k) => {
    const dx = offsets[field.id]?.x;
    if (!dx) {
      return;
    }
    const end = dragEnd(out, k, Math.round((descending ? -dx : dx) / bitWidth));
    if (end !== out.fields[k].end) {
      out = { ...out, fields: resized(out.fields, k, end) };
    }
  });
  return out;
}

/** write field `k`'s new last bit into its line; null when nothing changes */
export function writeEnd(body: string[], packet: Packet, k: number, end: number): string[] | null {
  const field = packet.fields[k];
  const line = body[field.line];
  if (end === field.end || line === undefined) {
    return null;
  }
  const out = withHead(line, headFor(field.start, end, impliedAt(packet, k), field.form === 'plus'));
  return out === null ? null : spliced(body, field.line, 1, out);
}

/** the packet's fields, each with its label, bits and color */
export function packetParts(packet: Packet): PanelPart[] {
  const count = packet.fields.length;
  return packet.fields.map((field, k) => ({
    id: field.id,
    label: field.label || `${field.start}..${field.end}`,
    kind: 'field',
    tone: field.tone,
    fields: { text: 'text', start: 'number', end: 'number', bits: 'number' },
    values: { text: field.label, start: `${field.start}`, end: `${field.end}`, bits: `${field.end - field.start + 1}` },
    actions: [...moveActions(k, count), 'remove'],
  }));
}

/** a label no field has yet: `New field`, `New field 2`, … */
function freshLabel(packet: Packet) {
  const labels = new Set(packet.fields.map((candidate) => candidate.label));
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
function swapUp(body: string[], packet: Packet, k: number, down = false): PartChange | null {
  const above = packet.fields[k - 1];
  const below = packet.fields[k];
  if (!above || !below) {
    return null;
  }
  const firstStart = above.start;
  const firstEnd = firstStart + (below.end - below.start);
  const secondStart = firstEnd + 1 + (below.start - above.end - 1);
  const secondEnd = secondStart + (above.end - above.start);
  const first = withHead(
    body[below.line],
    headFor(firstStart, firstEnd, impliedAt(packet, k - 1), below.form === 'plus'),
  );
  const second = withHead(body[above.line], headFor(secondStart, secondEnd, firstEnd + 1, above.form === 'plus'));
  if (first === null || second === null) {
    return null;
  }
  const out = [...body];
  out[above.line] = first;
  out[below.line] = second;
  return { body: out, id: idAt(out, packet.bits, down ? below.line : above.line) };
}

/** a field's line with new bits; `start` keeps a range's end, else (or when it would pass it) the width */
function setBits(body: string[], packet: Packet, k: number, key: string, value: number) {
  const field = packet.fields[k];
  const width = field.end - field.start + 1;
  let { start, end } = field;
  if (key === 'start') {
    start = value;
    end = field.form !== 'range' || value > field.end ? value + width - 1 : field.end;
  } else if (key === 'end') {
    end = value;
  } else if (key === 'bits') {
    if (value < 1) {
      return null;
    }
    end = start + value - 1;
  }
  if (end < start || end >= MAX_BITS) {
    return null;
  }
  const out = withHead(body[field.line], headFor(start, end, impliedAt(packet, k), field.form === 'plus'));
  return out === null ? null : spliced(body, field.line, 1, out);
}

/** an edit to one field */
function editField(body: string[], edit: PartEdit, packet: Packet, k: number): PartChange | null {
  const field = packet.fields[k];
  const line = body[field.line];
  if (line === undefined) {
    return null;
  }
  if (edit.op === 'remove') {
    // the field after keeps its bits, even when written as `+N`
    const after = packet.fields[k + 1];
    let out = body;
    if (after?.form === 'plus') {
      const head = withHead(body[after.line], headFor(after.start, after.end, -1, false));
      if (head === null) {
        return null;
      }
      out = spliced(body, after.line, 1, head);
    }
    return { body: spliced(out, field.line, 1) };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    return edit.op === 'up' ? swapUp(body, packet, k) : swapUp(body, packet, k + 1, true);
  }
  if (edit.op !== 'set') {
    return null;
  }
  const value = edit.value?.trim() ?? '';
  let next: string[] | null = null;
  if (edit.key === 'color') {
    next = spliced(body, field.line, 1, setLineProp(line, HEAD_RE, 'color', value || null, onlyColor));
  } else if (edit.key === 'text') {
    if (value.includes('"') && labelTok(value) !== value) {
      return null;
    }
    const pad = padOf(line);
    const trimmed = line.trim();
    const [core] = splitTrailingProps(trimmed, onlyColor);
    const match = core.match(FIELD_RE);
    const at = match?.indices?.[5];
    if (!at) {
      return null;
    }
    const label = labelTok(value);
    next = spliced(body, field.line, 1, pad + (core.slice(0, at[0]) + label).trimEnd() + trimmed.slice(core.length));
  } else if (edit.key === 'start' || edit.key === 'end' || edit.key === 'bits') {
    if (!/^\d+$/.test(value)) {
      return null;
    }
    next = setBits(body, packet, k, edit.key, Number(value));
  }
  if (!next || next[field.line] === line || warnings(next, packet.bits) > warnings(body, packet.bits)) {
    return null;
  }
  return { body: next, id: idAt(next, packet.bits, field.line) };
}

/**
 * One edit to the packet body:
 * - a field: its label, first bit, last bit, width and color; up and down
 *   swap it with its neighbour (the bits stay where they are); remove keeps
 *   the bits of the field after it;
 * - `add` with no part: a field after the last one, up to 8 bits, to the end
 *   of its row at most.
 * An edit that would make fields overlap is refused.
 */
export function editPacket(body: string[], edit: PartEdit, packet: Packet): PartChange | null {
  if (edit.op === 'add' && edit.id === undefined) {
    const last = packet.fields[packet.fields.length - 1];
    const start = last ? last.end + 1 : 0;
    if (start >= MAX_BITS) {
      return null;
    }
    const end = Math.min(MAX_BITS - 1, start + Math.min(8, packet.bits - (start % packet.bits)) - 1);
    const head = headFor(start, end, start, last?.form === 'plus');
    const at = last ? last.line + 1 : body.length;
    const pad = last ? padOf(body[last.line]) : '';
    const next = spliced(body, at, 0, `${pad}${head}: ${freshLabel(packet)}`);
    return { body: next, id: idAt(next, packet.bits, at) };
  }
  const index = packet.fields.findIndex((candidate) => candidate.id === edit.id);
  return index >= 0 ? editField(body, edit, packet, index) : null;
}
