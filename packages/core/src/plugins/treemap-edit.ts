/** Treemap edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../plugin.ts';
import { onlyColor, setLineProp, splitTrailingProps } from '../plugin.ts';
import { HEAD_RE, LINE_RE, parseTreemap, type TNode, type Treemap } from './treemap.ts';

const VALUE_RE = /^\d*\.?\d+(?:e[+-]?\d+)?$/i;
const padOf = (line: string) => line.match(/^\s*/)![0];
const quoted = (s: string) => `"${s.replace(/"/g, "'")}"`;

/** the body line index just past `n` and everything nested under it */
const blockEnd = (n: TNode): number => (n.children.length ? blockEnd(n.children.at(-1)!) : n.line + 1);

/** the siblings `n` sits among */
const siblingsOf = (t: Treemap, n: TNode): TNode[] => t.all.find((p) => p.children.includes(n))?.children ?? t.roots;

/** every node: a branch takes a name and children, a leaf a name and a value */
export function treemapParts(t: Treemap): PanelPart[] {
  return t.all.map((n): PanelPart => {
    const branch = n.children.length > 0;
    const list = siblingsOf(t, n);
    const k = list.indexOf(n);
    return {
      id: n.id,
      label: n.name,
      kind: branch ? 'branch' : 'leaf',
      depth: n.depth,
      tone: n.tone,
      fields: branch ? { text: 'text' } : { text: 'text', value: 'number' },
      values: branch ? { text: n.name } : { text: n.name, value: String(n.value) },
      actions: [
        ...(k > 0 ? ['up' as const] : []),
        ...(k < list.length - 1 ? ['down' as const] : []),
        'remove',
        ...(branch ? ['add' as const] : []),
      ],
      ...(branch ? { adds: 'item' } : {}),
    };
  });
}

/**
 * line `raw` with match groups of LINE_RE replaced (1 name, 3 value), matched
 * on its text before any trailing `[color]`; a missing value is appended
 */
function rewrite(raw: string, subs: { 1?: string; 3?: string }): string | null {
  const t = raw.trim();
  const [core] = splitTrailingProps(t, onlyColor);
  const m = new RegExp(LINE_RE.source, `${LINE_RE.flags}d`).exec(core);
  if (!m?.indices) {
    return null;
  }
  let out = core;
  if (subs[3] !== undefined) {
    const g = m.indices[3];
    out = g ? out.slice(0, g[0]) + subs[3] + out.slice(g[1]) : `${out}: ${subs[3]}`;
  }
  if (subs[1] !== undefined) {
    const [a, b] = m.indices[1]!;
    out = out.slice(0, a) + subs[1] + out.slice(b);
  }
  return padOf(raw) + out + t.slice(core.length);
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
  const n = now.all.find((x) => x.line === line);
  return n ? { body, id: n.id } : null;
}

const withLine = (body: string[], i: number, line: string) => body.map((l, k) => (k === i ? line : l));

function setField(body: string[], t: Treemap, n: TNode, key: string, raw: string | null): PartChange | null {
  const value = raw?.trim() || null;
  const at = t.all.indexOf(n);
  if (key === 'color') {
    return done(withLine(body, n.line, setLineProp(body[n.line], HEAD_RE, 'color', value, onlyColor)), n.line);
  }
  if (key === 'text') {
    if (!value) {
      return null;
    }
    // the bare name first; quoted when it would read back as something else
    for (const tok of [value, quoted(value)]) {
      const line = rewrite(body[n.line], { 1: tok });
      const r = line === null ? null : done(withLine(body, n.line, line), n.line, (now) => now.all[at]?.name === value);
      if (r) {
        return r;
      }
    }
    return null;
  }
  if (key !== 'value' || n.children.length || !value || !VALUE_RE.test(value) || !(Number(value) <= 1e300)) {
    return null;
  }
  const line = rewrite(body[n.line], { 3: value });
  return line === null
    ? null
    : done(withLine(body, n.line, line), n.line, (now) => now.all[at]?.value === Number(value));
}

/** a new name not yet in the map */
function freshName(t: Treemap): string {
  const taken = new Set(t.all.map((n) => n.name));
  let name = 'New item';
  for (let k = 2; taken.has(name); k++) {
    name = `New item ${k}`;
  }
  return name;
}

export function editTreemap(body: string[], edit: PartEdit, t: Treemap): PartChange | null {
  const n = edit.id === undefined ? undefined : t.all.find((x) => x.id === edit.id);
  if (edit.id !== undefined && !n) {
    return null;
  }
  switch (edit.op) {
    case 'set':
      return setField(body, t, n!, edit.key, edit.value);
    case 'up':
    case 'down': {
      const list = siblingsOf(t, n!);
      const i = list.indexOf(n!);
      const up = edit.op === 'up';
      const other = list[up ? i - 1 : i + 1];
      if (!other) {
        return null;
      }
      const [a, b] = up ? [other, n!] : [n!, other];
      // swap the two neighbouring blocks: [a..b) and [b..end of b)
      const first = body.slice(a.line, b.line);
      const second = body.slice(b.line, blockEnd(b));
      const out = [...body];
      out.splice(a.line, first.length + second.length, ...second, ...first);
      return done(out, up ? a.line : a.line + second.length);
    }
    case 'remove': {
      const out = [...body];
      out.splice(n!.line, blockEnd(n!) - n!.line);
      return done(out);
    }
    case 'add': {
      if (n && !n.children.length) {
        return null;
      }
      const last = n ? n.children.at(-1) : t.roots.at(-1);
      const where = n || last ? blockEnd((n ?? last)!) : body.length;
      const first = n ? n.children[0] : t.roots[0];
      const pad = first ? padOf(body[first.line]) : '';
      const out = [...body];
      out.splice(where, 0, `${pad}${freshName(t)}: 10`);
      return done(out, where);
    }
  }
}
