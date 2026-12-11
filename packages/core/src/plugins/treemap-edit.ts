/** Treemap edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../plugin.ts';
import { onlyColor, setLineProp, splitTrailingProps } from '../plugin.ts';
import { HEAD_RE, LINE_RE, parseTreemap, type TNode, type Treemap } from './treemap.ts';
import { moveActions, padOf } from './shared.ts';

const VALUE_RE = /^\d*\.?\d+(?:e[+-]?\d+)?$/i;
const quoted = (text: string) => `"${text.replace(/"/g, "'")}"`;

/** the body line index just past `node` and everything nested under it */
const blockEnd = (node: TNode): number => (node.children.length ? blockEnd(node.children.at(-1)!) : node.line + 1);

/** the siblings `node` sits among */
const siblingsOf = (map: Treemap, node: TNode): TNode[] =>
  map.all.find((parent) => parent.children.includes(node))?.children ?? map.roots;

/** every node: a branch takes a name and children, a leaf a name and a value */
export function treemapParts(map: Treemap): PanelPart[] {
  return map.all.map((node): PanelPart => {
    const branch = node.children.length > 0;
    const list = siblingsOf(map, node);
    const index = list.indexOf(node);
    return {
      id: node.id,
      label: node.name,
      kind: branch ? 'branch' : 'leaf',
      depth: node.depth,
      tone: node.tone,
      fields: branch ? { text: 'text' } : { text: 'text', value: 'number' },
      values: branch ? { text: node.name } : { text: node.name, value: String(node.value) },
      actions: [...moveActions(index, list.length), 'remove', ...(branch ? ['add' as const] : [])],
      ...(branch ? { adds: 'item' } : {}),
    };
  });
}

/**
 * line `raw` with match groups of LINE_RE replaced (1 name, 3 value), matched
 * on its text before any trailing `[color]`; a missing value is appended
 */
function rewrite(raw: string, subs: { 1?: string; 3?: string }): string | null {
  const trimmed = raw.trim();
  const [core] = splitTrailingProps(trimmed, onlyColor);
  const match = new RegExp(LINE_RE.source, `${LINE_RE.flags}d`).exec(core);
  if (!match?.indices) {
    return null;
  }
  let out = core;
  if (subs[3] !== undefined) {
    const span = match.indices[3];
    out = span ? out.slice(0, span[0]) + subs[3] + out.slice(span[1]) : `${out}: ${subs[3]}`;
  }
  if (subs[1] !== undefined) {
    const [start, end] = match.indices[1]!;
    out = out.slice(0, start) + subs[1] + out.slice(end);
  }
  return padOf(raw) + out + trimmed.slice(core.length);
}

const reparse = (body: string[]): Treemap => parseTreemap(body, {}, () => {});

/** the change, with the id of the node now on body line `line`; null when it reads back wrong */
function done(body: string[], line?: number, check?: (now: Treemap) => boolean): PartChange | null {
  const now = reparse(body);
  if (check && !check(now)) {
    return null;
  }
  if (line === undefined) {
    return { body };
  }
  const node = now.all.find((candidate) => candidate.line === line);
  return node ? { body, id: node.id } : null;
}

const withLine = (body: string[], i: number, line: string) => body.map((existing, k) => (k === i ? line : existing));

function setField(body: string[], map: Treemap, node: TNode, key: string, raw: string | null): PartChange | null {
  const value = raw?.trim() || null;
  const at = map.all.indexOf(node);
  if (key === 'color') {
    return done(withLine(body, node.line, setLineProp(body[node.line], HEAD_RE, 'color', value, onlyColor)), node.line);
  }
  if (key === 'text') {
    if (!value) {
      return null;
    }
    // the bare name first; quoted when it would read back as something else
    for (const token of [value, quoted(value)]) {
      const line = rewrite(body[node.line], { 1: token });
      const change =
        line === null ? null : done(withLine(body, node.line, line), node.line, (now) => now.all[at]?.name === value);
      if (change) {
        return change;
      }
    }
    return null;
  }
  if (key !== 'value' || node.children.length || !value || !VALUE_RE.test(value) || !(Number(value) <= 1e300)) {
    return null;
  }
  const line = rewrite(body[node.line], { 3: value });
  return line === null
    ? null
    : done(withLine(body, node.line, line), node.line, (now) => now.all[at]?.value === Number(value));
}

/** a new name not yet in the map */
function freshName(map: Treemap): string {
  const taken = new Set(map.all.map((node) => node.name));
  let name = 'New item';
  for (let k = 2; taken.has(name); k++) {
    name = `New item ${k}`;
  }
  return name;
}

export function editTreemap(body: string[], edit: PartEdit, map: Treemap): PartChange | null {
  const node = edit.id === undefined ? undefined : map.all.find((candidate) => candidate.id === edit.id);
  if (edit.id !== undefined && !node) {
    return null;
  }
  switch (edit.op) {
    case 'set':
      return setField(body, map, node!, edit.key, edit.value);
    case 'up':
    case 'down': {
      const list = siblingsOf(map, node!);
      const i = list.indexOf(node!);
      const up = edit.op === 'up';
      const other = list[up ? i - 1 : i + 1];
      if (!other) {
        return null;
      }
      const [a, b] = up ? [other, node!] : [node!, other];
      // swap the two neighbouring blocks: [a..b) and [b..end of b)
      const first = body.slice(a.line, b.line);
      const second = body.slice(b.line, blockEnd(b));
      const out = [...body];
      out.splice(a.line, first.length + second.length, ...second, ...first);
      return done(out, up ? a.line : a.line + second.length);
    }
    case 'remove': {
      const out = [...body];
      out.splice(node!.line, blockEnd(node!) - node!.line);
      return done(out);
    }
    case 'add': {
      if (node && !node.children.length) {
        return null;
      }
      const last = node ? node.children.at(-1) : map.roots.at(-1);
      const where = node || last ? blockEnd((node ?? last)!) : body.length;
      const first = node ? node.children[0] : map.roots[0];
      const pad = first ? padOf(body[first.line]) : '';
      const out = [...body];
      out.splice(where, 0, `${pad}${freshName(map)}: 10`);
      return done(out, where);
    }
  }
}
