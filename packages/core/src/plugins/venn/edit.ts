/** Venn edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit, Props } from '../../plugin.ts';
import { serializeProps, setLineProp } from '../../plugin.ts';
import { padOf, unquote } from '../shared.ts';
import {
  HEAD_RE,
  LINE_RE,
  MAX_SETS,
  parseVenn,
  regionId,
  setName,
  SPLIT_RE,
  type VRegion,
  type Venn,
} from './parse.ts';

const LINE_D = new RegExp(LINE_RE.source, 'd');
const never = () => false;

/** a region's texts as one field: `;` ends a line in a panel body, so it joins them */
const itemsOf = (region: VRegion | undefined): Props =>
  region?.texts.length ? { items: region.texts.join('; ') } : {};

/** the region a set's own lines (`Set: text`) make, if it has any */
const ownRegion = (data: Venn, k: number) =>
  data.regions.find((region) => region.sets.length === 1 && region.sets[0] === k);

/** a line read as the parser reads it, with group offsets into its trimmed text */
function readLine(line: string) {
  const trimmed = line.trim();
  const match = LINE_D.exec(trimmed);
  return match?.indices?.[1] ? { pad: padOf(line), trimmed, match, names: match.indices[1] } : null;
}

/** the line with its text after `:` set; empty drops the colon */
function withText(line: string, text: string): string | null {
  const read = readLine(line);
  if (!read) {
    return null;
  }
  const end = read.match.indices![2] ? read.match.indices![2][1] + 1 : read.names[1];
  return `${read.pad}${read.trimmed.slice(0, end)}${text ? `: ${text}` : ''}`;
}

/** sets, then overlaps */
export function vennParts(data: Venn): PanelPart[] {
  const size = (value: number | undefined): Props => (value === undefined ? {} : { size: `${value}` });
  return [
    ...data.sets.map((set, k): PanelPart => ({
      id: set.id,
      label: set.name,
      kind: 'set',
      tone: set.tone,
      fields: { text: 'text', items: 'text', size: 'number' },
      values: { text: set.name, ...itemsOf(ownRegion(data, k)), ...size(set.size) },
      actions: ['remove'],
    })),
    ...data.regions
      .filter((region) => region.sets.length > 1)
      .map((region): PanelPart => ({
        id: regionId(data, region),
        label: region.sets.map((k) => data.sets[k].name).join(' & '),
        kind: 'overlap',
        tone: region.tone,
        fields: { items: 'text', size: 'number' },
        values: { ...itemsOf(region), ...size(region.size) },
        actions: ['remove'],
      })),
  ];
}

/** rename set `k` on every line that names it, keeping the other names as written */
function renameSet(body: string[], data: Venn, k: number, name: string): PartChange | null {
  const old = data.sets[k].name;
  if (!name || name === old || data.sets.some((set) => set.name === name)) {
    return null;
  }
  const next = body.map((line) => {
    const read = readLine(line);
    if (!read) {
      return line;
    }
    const tokens = read.trimmed.slice(0, read.names[1]).split(SPLIT_RE);
    const swapped = tokens.map((token, i) => (i % 2 === 0 && unquote(token) === old ? setName(name) : token));
    return swapped.every((token, i) => token === tokens[i])
      ? line
      : `${read.pad}${swapped.join('')}${read.trimmed.slice(read.names[1])}`;
  });
  const id = parseVenn(next, {}, () => {}).sets[k]?.id;
  return { body: next, id };
}

/**
 * set a region's text lines from `a; b; c`: its lines take the texts in order,
 * extra texts get new lines after them, lines left over lose their text (or
 * go, when they carry nothing else). The first line stays, so the region does.
 */
function setItems(body: string[], lines: number[], head: string, value: string): string[] | null {
  const items = value
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean);
  const out = [...body];
  const drop = new Set<number>();
  for (const [j, i] of lines.entries()) {
    if (j < items.length || j === 0 || readLine(body[i])?.match[2] !== undefined) {
      const line = withText(body[i], items[j] ?? '');
      if (line === null) {
        return null;
      }
      out[i] = line;
    } else {
      drop.add(i);
    }
  }
  const extra = items.slice(lines.length);
  if (extra.length) {
    const last = lines.length ? lines[lines.length - 1] : -1;
    const pad = last >= 0 ? padOf(body[last]) : '';
    const add = extra.map((item) => `${pad}${head}: ${item}`);
    out.splice(last >= 0 ? last + 1 : out.length, 0, ...add);
  }
  const next = out.filter((_, i) => !drop.has(i));
  return next.length === body.length && next.every((line, i) => line === body[i]) ? null : next;
}

/** set one line prop of a region: on its first line, dropped from the others; a new line when it has none */
function setProp(body: string[], lines: number[], head: string, key: string, value: string | null): string[] | null {
  if (!lines.length) {
    return value === null ? null : [...body, `${head} [${serializeProps({ [key]: value })}]`];
  }
  const out = [...body];
  lines.forEach((i, j) => (out[i] = setLineProp(out[i], HEAD_RE, key, j === 0 ? value : null, never)));
  return out.every((line, i) => line === body[i]) ? null : out;
}

/** `New set`, `New set 2`, … */
function freshName(data: Venn): string {
  const names = new Set(data.sets.map((set) => set.name));
  let name = 'New set';
  for (let k = 2; names.has(name); k++) {
    name = `New set ${k}`;
  }
  return name;
}

/**
 * One edit to the venn body:
 * - a set: rename it (every line naming it follows), its texts (`items`, one
 *   line each, joined by `;`), `size`, color; remove drops it with every
 *   overlap it is in;
 * - an overlap: its texts, `size`, color; remove drops its lines;
 * - `add` with no part: a new set, while there are fewer than four.
 */
export function editVenn(body: string[], edit: PartEdit, data: Venn): PartChange | null {
  if (edit.op === 'add') {
    if (edit.id !== undefined || data.sets.length >= MAX_SETS) {
      return null;
    }
    const name = freshName(data);
    const own = data.regions.filter((region) => region.sets.length === 1).flatMap((region) => region.lines);
    const at = own.length ? Math.max(...own) + 1 : body.length;
    const pad = own.length ? padOf(body[at - 1]) : '';
    const next = [...body];
    next.splice(at, 0, `${pad}${setName(name)}`);
    return { body: next, id: parseVenn(next, {}, () => {}).sets.find((set) => set.name === name)?.id };
  }
  const k = data.sets.findIndex((set) => set.id === edit.id);
  const region =
    k >= 0
      ? ownRegion(data, k)
      : data.regions.find((candidate) => candidate.sets.length > 1 && regionId(data, candidate) === edit.id);
  if (k < 0 && !region) {
    return null;
  }
  const id = edit.id;
  if (edit.op === 'remove') {
    const drop = new Set(
      k >= 0
        ? data.regions.filter((other) => other.sets.includes(k)).flatMap((other) => other.lines)
        : (region?.lines ?? []),
    );
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const lines = region?.lines ?? [];
  const head = (region ? region.sets : [k]).map((setIndex) => setName(data.sets[setIndex].name)).join(', ');
  // new lines repeat the head as the region's first line writes it
  const first = lines.length ? readLine(body[lines[0]]) : null;
  const written = first ? first.trimmed.slice(0, first.names[1]) : head;
  const value = edit.value?.trim() || null;
  const keep = (next: string[] | null): PartChange | null => next && { body: next, id };
  switch (edit.key) {
    case 'text':
      return k >= 0 && value ? renameSet(body, data, k, value) : null;
    case 'items':
      return keep(setItems(body, lines, written, value ?? ''));
    case 'size':
      if (value !== null && !/^\d*\.?\d+$/.test(value)) {
        return null;
      }
      return keep(setProp(body, lines, written, 'size', value));
    case 'color':
      return keep(setProp(body, lines, written, 'color', value));
    default:
      return null;
  }
}
