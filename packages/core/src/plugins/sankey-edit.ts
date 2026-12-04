/** Sankey edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../plugin.ts';
import { onlyColor, setLineProp, setTrailingProp, splitTrailingProps } from '../plugin.ts';
import { FLOW_RE, MAX_VALUE, NODE_HEAD_RE, parseSankey, readRow, type Sankey, type SLink } from './sankey.ts';

const padOf = (line: string) => line.match(/^\s*/)![0];

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]): string[] {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

/** the name as written on a node line: quoted when it would read as a flow or CSV row */
export const nodeName = (name: string): string => (/[,[\]"]|->|^\s|\s$/.test(name) ? JSON.stringify(name) : name);

/** a CSV cell: quoted when it holds a comma or a quote */
const csvCell = (name: string) => (/[,"]|^\s|\s$/.test(name) ? `"${name.replace(/"/g, '""')}"` : name);

/** a name a flow line can hold and read back as written */
const okName = (v: string) => !!v && !/["[\]\r\n]|->|^'.*'$|^(\/\/|#|%%)/.test(v);

/** a flow line for a new link: the arrow form unless a name needs the CSV row */
const flowLine = (pad: string, src: string, dst: string, value: string) =>
  okName(src) && okName(dst) && !src.includes(':')
    ? `${pad}${src} -> ${dst}: ${value}`
    : `${pad}${csvCell(src)},${csvCell(dst)},${value}`;

/** a link's part id: `Source -> Target` (a pair is one link, so ids do not repeat) */
export const linkId = (s: Sankey, l: SLink): string => `${s.nodes[l.s].name} -> ${s.nodes[l.t].name}`;

/** the sankey's parts: its nodes, then its links */
export function sankeyParts(s: Sankey): PanelPart[] {
  const names = s.nodes.map((n) => n.name);
  return [
    ...s.nodes.map((nd): PanelPart => ({
      id: nd.id,
      label: nd.name,
      kind: 'node',
      tone: nd.tone,
      fields: { text: 'text' },
      values: { text: nd.name },
      actions: ['add', 'remove'],
      adds: 'link',
    })),
    ...s.links.map((l, k): PanelPart => ({
      id: linkId(s, l),
      label: `${names[l.s]} → ${names[l.t]}`,
      kind: 'link',
      tone: l.tone,
      fields: { from: names, to: names, value: 'number' },
      values: { from: names[l.s], to: names[l.t], value: `${l.value}` },
      actions: [...(k > 0 ? ['up' as const] : []), ...(k < s.links.length - 1 ? ['down' as const] : []), 'remove'],
    })),
  ];
}

/**
 * a flow line with new parts, keeping its form (arrow or CSV row), its
 * indentation and its trailing colour; unchanged parts stay as written
 */
function writeFlow(line: string, src: string | null, dst: string | null, value: string | null): string | null {
  const t = line.trim();
  const row = readRow(t);
  if (row?.kind !== 'flow') {
    return null;
  }
  const [core] = splitTrailingProps(t, onlyColor);
  const tail = t.slice(core.length);
  if (!row.csv) {
    const m = core.match(FLOW_RE);
    if (!m?.indices) {
      return null;
    }
    const subs = (
      [
        [1, src],
        [2, dst],
        [3, value],
      ] as const
    )
      .filter((x): x is readonly [1 | 2 | 3, string] => x[1] !== null)
      .map(([g, v]) => [m.indices![g]!, v] as const)
      .sort((a, b) => b[0][0] - a[0][0]);
    let out = core;
    for (const [[a, b], v] of subs) {
      out = out.slice(0, a) + v + out.slice(b);
    }
    return padOf(line) + out + tail;
  }
  const cells = [src ?? row.src, dst ?? row.dst].map(csvCell);
  return `${padOf(line)}${cells[0]},${cells[1]},${value ?? row.raw}${tail}`;
}

/** every line naming `from` as a node or flow end renamed to `to` */
function rename(body: string[], from: string, to: string): string[] | null {
  const out = [...body];
  for (let i = 0; i < body.length; i++) {
    const t = body[i].trim();
    const row = readRow(t);
    if (row?.kind === 'flow' && (row.src === from || row.dst === from)) {
      const next = writeFlow(body[i], row.src === from ? to : null, row.dst === from ? to : null, null);
      if (next === null) {
        return null;
      }
      out[i] = next;
    } else if (row?.kind === 'node' && row.name === from) {
      const [core] = splitTrailingProps(t, onlyColor);
      out[i] = padOf(body[i]) + nodeName(to) + t.slice(core.length);
    }
  }
  return out;
}

/** the warnings the body gives, to refuse an edit that makes new ones */
function read(body: string[]): { s: Sankey; warns: number } {
  let warns = 0;
  const s = parseSankey(body, {}, () => warns++);
  return { s, warns };
}

/** a name no node has yet: `New node`, `New node 2`, … */
function freshName(s: Sankey): string {
  const names = new Set(s.nodes.map((n) => n.name));
  let name = 'New node';
  for (let k = 2; names.has(name); k++) {
    name = `New node ${k}`;
  }
  return name;
}

/** where a new flow line goes: after the last one (from `src`, when it has any), and its indentation */
function flowSlot(body: string[], s: Sankey, src?: number): [number, string] {
  const own = s.links.filter((l) => src === undefined || l.s === src);
  const pool = own.length ? own : s.links;
  if (!pool.length) {
    return [body.length, ''];
  }
  const last = Math.max(...pool.flatMap((l) => l.lines));
  return [last + 1, padOf(body[last])];
}

/** move link `k`'s lines up to just before link `k - 1`'s first line */
function raise(body: string[], s: Sankey, k: number): string[] | null {
  const own = s.links[k];
  const prev = s.links[k - 1];
  if (!own || !prev) {
    return null;
  }
  const lines = new Set(own.lines);
  const moved = own.lines.map((i) => body[i]);
  const rest = body.filter((_, i) => !lines.has(i));
  // every line of a link comes after the first line of the link before it
  return spliced(rest, prev.lines[0], 0, ...moved);
}

/** an edit to a node: rename, colour, remove with its flows, or a new flow from it */
function editNode(body: string[], edit: PartEdit, s: Sankey, k: number): PartChange | null {
  const nd = s.nodes[k];
  if (edit.op === 'remove') {
    const drop = new Set(s.links.filter((l) => l.s === k || l.t === k).flatMap((l) => l.lines));
    body.forEach((line, i) => {
      const row = readRow(line.trim());
      if (row?.kind === 'node' && row.name === nd.name) {
        drop.add(i);
      }
    });
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op === 'add') {
    const to = freshName(s);
    const [at, pad] = flowSlot(body, s, k);
    return { body: spliced(body, at, 0, flowLine(pad, nd.name, to, '1')), id: `${nd.name} -> ${to}` };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const v = edit.value?.trim() || null;
  if (edit.key === 'color') {
    if (nd.line === undefined) {
      return v ? { body: [...body, `${nodeName(nd.name)} [${v}]`], id: nd.id } : null;
    }
    const line = setLineProp(body[nd.line], NODE_HEAD_RE, 'color', v, onlyColor);
    return line === body[nd.line] ? null : { body: spliced(body, nd.line, 1, line), id: nd.id };
  }
  if (edit.key !== 'text' || !v || !okName(v) || v === nd.name || s.nodes.some((n) => n.name === v)) {
    return null;
  }
  const next = rename(body, nd.name, v);
  if (!next) {
    return null;
  }
  const id = read(next).s.nodes.find((n) => n.name === v)?.id;
  return { body: next, id };
}

/** an edit to a link: its ends, value or colour, its place in the list, or removing it */
function editLink(body: string[], edit: PartEdit, s: Sankey, k: number): PartChange | null {
  const l = s.links[k];
  const [first, ...more] = l.lines;
  if (edit.op === 'remove') {
    const drop = new Set(l.lines);
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const j = edit.op === 'up' ? k : k + 1;
    const next = raise(body, s, j);
    return next && { body: next, id: linkId(s, l) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const v = edit.value?.trim() || null;
  const others = (out: string[], fn: (line: string) => string | null) => {
    for (const i of more) {
      const line = fn(out[i]);
      if (line === null) {
        return null;
      }
      out[i] = line;
    }
    return out;
  };
  let next: string[] | null = null;
  let id = linkId(s, l);
  if (edit.key === 'color') {
    // the colour lives on the first line; a colour on a later one would win over it
    const out = spliced(body, first, 1, setTrailingProp(body[first], 'color', v, onlyColor));
    next = others(out, (line) => setTrailingProp(line, 'color', null, onlyColor));
  } else if (edit.key === 'value') {
    const n = v === null ? NaN : Number(v);
    if (!(n > 0) || n > MAX_VALUE) {
      return null;
    }
    // the whole value goes on the first line; the lines that added to it go
    let line = writeFlow(body[first], null, null, `${n}`);
    if (line !== null && more.length && l.tone) {
      line = setTrailingProp(line, 'color', l.tone, onlyColor);
    }
    const drop = new Set(more);
    next = line === null ? null : spliced(body, first, 1, line).filter((_, i) => !drop.has(i));
  } else if (edit.key === 'from' || edit.key === 'to') {
    const names = s.nodes.map((n) => n.name);
    const src = edit.key === 'from' ? v : names[l.s];
    const dst = edit.key === 'to' ? v : names[l.t];
    if (!v || !names.includes(v) || src === dst) {
      return null;
    }
    const write = (line: string) => writeFlow(line, edit.key === 'from' ? v : null, edit.key === 'to' ? v : null, null);
    const line = write(body[first]);
    next = line === null ? null : others(spliced(body, first, 1, line), write);
    id = `${src} -> ${dst}`;
    // a flow that would close a loop is dropped by the parser: refuse it
    if (next && read(next).warns > read(body).warns) {
      return null;
    }
  } else {
    return null;
  }
  if (!next || next.every((line, i) => line === body[i])) {
    return null;
  }
  return { body: next, id };
}

/**
 * One edit to the sankey body:
 * - a node: rename it (every flow follows), colour, remove it with its flows,
 *   or `add` a flow from it to a new node;
 * - a link: its source, target, value and colour, up, down or remove; a link
 *   written on several lines keeps its first line;
 * - `add` with no part: a new flow to a new node.
 */
export function editSankey(body: string[], edit: PartEdit, s: Sankey): PartChange | null {
  if (edit.op === 'add' && edit.id === undefined) {
    const last = s.links[s.links.length - 1];
    const from = last ? s.nodes[last.t].name : s.nodes.length ? s.nodes[0].name : 'Source';
    const to = freshName(s);
    const [at, pad] = flowSlot(body, s);
    return { body: spliced(body, at, 0, flowLine(pad, from, to, '1')), id: `${from} -> ${to}` };
  }
  const n = s.nodes.findIndex((x) => x.id === edit.id);
  if (n >= 0) {
    return editNode(body, edit, s, n);
  }
  const k = s.links.findIndex((l) => linkId(s, l) === edit.id);
  return k >= 0 ? editLink(body, edit, s, k) : null;
}
