/** Venn edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit, Props } from '../../plugin.ts';
import { serializeProps, setLineProp } from '../../plugin.ts';
import { unquote } from '../shared.ts';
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
const padOf = (line: string) => line.match(/^\s*/)![0];

/** a region's texts as one field: `;` ends a line in a panel body, so it joins them */
const itemsOf = (g: VRegion | undefined): Props => (g?.texts.length ? { items: g.texts.join('; ') } : {});

/** the region a set's own lines (`Set: text`) make, if it has any */
const ownRegion = (v: Venn, k: number) => v.regions.find((g) => g.sets.length === 1 && g.sets[0] === k);

/** a line read as the parser reads it, with group offsets into its trimmed text */
function readLine(line: string) {
  const t = line.trim();
  const m = LINE_D.exec(t);
  return m?.indices?.[1] ? { pad: padOf(line), t, m, names: m.indices[1] } : null;
}

/** the line with its text after `:` set; empty drops the colon */
function withText(line: string, text: string): string | null {
  const r = readLine(line);
  if (!r) {
    return null;
  }
  const end = r.m.indices![2] ? r.m.indices![2][1] + 1 : r.names[1];
  return `${r.pad}${r.t.slice(0, end)}${text ? `: ${text}` : ''}`;
}

/** sets, then overlaps */
export function vennParts(v: Venn): PanelPart[] {
  const size = (n: number | undefined): Props => (n === undefined ? {} : { size: `${n}` });
  return [
    ...v.sets.map((s, k): PanelPart => ({
      id: s.id,
      label: s.name,
      kind: 'set',
      tone: s.tone,
      fields: { text: 'text', items: 'text', size: 'number' },
      values: { text: s.name, ...itemsOf(ownRegion(v, k)), ...size(s.size) },
      actions: ['remove'],
    })),
    ...v.regions
      .filter((g) => g.sets.length > 1)
      .map((g): PanelPart => ({
        id: regionId(v, g),
        label: g.sets.map((k) => v.sets[k].name).join(' & '),
        kind: 'overlap',
        tone: g.tone,
        fields: { items: 'text', size: 'number' },
        values: { ...itemsOf(g), ...size(g.size) },
        actions: ['remove'],
      })),
  ];
}

/** rename set `k` on every line that names it, keeping the other names as written */
function renameSet(body: string[], v: Venn, k: number, name: string): PartChange | null {
  const old = v.sets[k].name;
  if (!name || name === old || v.sets.some((s) => s.name === name)) {
    return null;
  }
  const next = body.map((line) => {
    const r = readLine(line);
    if (!r) {
      return line;
    }
    const tokens = r.t.slice(0, r.names[1]).split(SPLIT_RE);
    const swapped = tokens.map((tok, i) => (i % 2 === 0 && unquote(tok) === old ? setName(name) : tok));
    return swapped.every((tok, i) => tok === tokens[i]) ? line : `${r.pad}${swapped.join('')}${r.t.slice(r.names[1])}`;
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
    .map((s) => s.trim())
    .filter(Boolean);
  const out = [...body];
  const drop = new Set<number>();
  for (const [j, i] of lines.entries()) {
    if (j < items.length || j === 0 || readLine(body[i])?.m[2] !== undefined) {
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
    const add = extra.map((it) => `${pad}${head}: ${it}`);
    out.splice(last >= 0 ? last + 1 : out.length, 0, ...add);
  }
  const next = out.filter((_, i) => !drop.has(i));
  return next.length === body.length && next.every((l, i) => l === body[i]) ? null : next;
}

/** set one line prop of a region: on its first line, dropped from the others; a new line when it has none */
function setProp(body: string[], lines: number[], head: string, key: string, value: string | null): string[] | null {
  if (!lines.length) {
    return value === null ? null : [...body, `${head} [${serializeProps({ [key]: value })}]`];
  }
  const out = [...body];
  lines.forEach((i, j) => (out[i] = setLineProp(out[i], HEAD_RE, key, j === 0 ? value : null, never)));
  return out.every((l, i) => l === body[i]) ? null : out;
}

/** `New set`, `New set 2`, … */
function freshName(v: Venn): string {
  const names = new Set(v.sets.map((s) => s.name));
  let name = 'New set';
  for (let k = 2; names.has(name); k++) {
    name = `New set ${k}`;
  }
  return name;
}

/**
 * One edit to the venn body:
 * - a set: rename it (every line naming it follows), its texts (`items`, one
 *   line each, joined by `;`), `size`, colour; remove drops it with every
 *   overlap it is in;
 * - an overlap: its texts, `size`, colour; remove drops its lines;
 * - `add` with no part: a new set, while there are fewer than four.
 */
export function editVenn(body: string[], edit: PartEdit, v: Venn): PartChange | null {
  if (edit.op === 'add') {
    if (edit.id !== undefined || v.sets.length >= MAX_SETS) {
      return null;
    }
    const name = freshName(v);
    const own = v.regions.filter((g) => g.sets.length === 1).flatMap((g) => g.lines);
    const at = own.length ? Math.max(...own) + 1 : body.length;
    const pad = own.length ? padOf(body[at - 1]) : '';
    const next = [...body];
    next.splice(at, 0, `${pad}${setName(name)}`);
    return { body: next, id: parseVenn(next, {}, () => {}).sets.find((s) => s.name === name)?.id };
  }
  const k = v.sets.findIndex((s) => s.id === edit.id);
  const region = k >= 0 ? ownRegion(v, k) : v.regions.find((g) => g.sets.length > 1 && regionId(v, g) === edit.id);
  if (k < 0 && !region) {
    return null;
  }
  const id = edit.id;
  if (edit.op === 'remove') {
    const drop = new Set(
      k >= 0 ? v.regions.filter((g) => g.sets.includes(k)).flatMap((g) => g.lines) : (region?.lines ?? []),
    );
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const lines = region?.lines ?? [];
  const head = (region ? region.sets : [k]).map((s) => setName(v.sets[s].name)).join(' & ');
  // new lines repeat the head as the region's first line writes it
  const first = lines.length ? readLine(body[lines[0]]) : null;
  const written = first ? first.t.slice(0, first.names[1]) : head;
  const value = edit.value?.trim() || null;
  const keep = (next: string[] | null): PartChange | null => next && { body: next, id };
  switch (edit.key) {
    case 'text':
      return k >= 0 && value ? renameSet(body, v, k, value) : null;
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
