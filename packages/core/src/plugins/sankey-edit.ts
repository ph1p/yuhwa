/** Sankey edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../plugin.ts';
import { onlyColor, setLineProp, setTrailingProp, splitTrailingProps } from '../plugin.ts';
import { FLOW_RE, MAX_VALUE, NODE_HEAD_RE, parseSankey, readRow, type Sankey, type SLink } from './sankey/parse.ts';
import { moveActions, padOf } from './shared.ts';

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]) {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

/** the name as written on a node line: quoted when it would read as a flow or CSV row */
export const nodeName = (name: string): string => (/[,[\]"]|->|^\s|\s$/.test(name) ? JSON.stringify(name) : name);

/** a CSV cell: quoted when it holds a comma or a quote */
const csvCell = (name: string) => (/[,"]|^\s|\s$/.test(name) ? `"${name.replace(/"/g, '""')}"` : name);

/** a name a flow line can hold and read back as written */
const okName = (name: string) => !!name && !/["[\]\r\n]|->|^'.*'$|^(\/\/|#|%%)/.test(name);

/** a flow line for a new link: the arrow form unless a name needs the CSV row */
const flowLine = (pad: string, src: string, dst: string, value: string) =>
  okName(src) && okName(dst) && !src.includes(':')
    ? `${pad}${src} -> ${dst}: ${value}`
    : `${pad}${csvCell(src)},${csvCell(dst)},${value}`;

/** a link's part id: `Source -> Target` (a pair is one link, so ids do not repeat) */
export const linkId = (chart: Sankey, link: SLink): string =>
  `${chart.nodes[link.s].name} -> ${chart.nodes[link.t].name}`;

/** the sankey's parts: its nodes, then its links */
export function sankeyParts(chart: Sankey): PanelPart[] {
  const names = chart.nodes.map((node) => node.name);
  return [
    ...chart.nodes.map((node): PanelPart => ({
      id: node.id,
      label: node.name,
      kind: 'node',
      tone: node.tone,
      fields: { text: 'text' },
      values: { text: node.name },
      actions: ['add', 'remove'],
      adds: 'link',
    })),
    ...chart.links.map((link, k): PanelPart => ({
      id: linkId(chart, link),
      label: `${names[link.s]} → ${names[link.t]}`,
      kind: 'link',
      tone: link.tone,
      fields: { from: names, to: names, value: 'number' },
      values: { from: names[link.s], to: names[link.t], value: `${link.value}` },
      actions: [...moveActions(k, chart.links.length), 'remove'],
    })),
  ];
}

/**
 * a flow line with new parts, keeping its form (arrow or CSV row), its
 * indentation and its trailing color; unchanged parts stay as written
 */
function writeFlow(line: string, src: string | null, dst: string | null, value: string | null) {
  const trimmed = line.trim();
  const row = readRow(trimmed);
  if (row?.kind !== 'flow') {
    return null;
  }
  const [core] = splitTrailingProps(trimmed, onlyColor);
  const tail = trimmed.slice(core.length);
  if (!row.csv) {
    const match = core.match(FLOW_RE);
    if (!match?.indices) {
      return null;
    }
    const subs = (
      [
        [1, src],
        [2, dst],
        [3, value],
      ] as const
    )
      .filter((sub): sub is readonly [1 | 2 | 3, string] => sub[1] !== null)
      .map(([group, text]) => [match.indices![group]!, text] as const)
      .sort((a, b) => b[0][0] - a[0][0]);
    let out = core;
    for (const [[start, end], text] of subs) {
      out = out.slice(0, start) + text + out.slice(end);
    }
    return padOf(line) + out + tail;
  }
  const cells = [src ?? row.src, dst ?? row.dst].map(csvCell);
  return `${padOf(line)}${cells[0]},${cells[1]},${value ?? row.raw}${tail}`;
}

/** every line naming `from` as a node or flow end renamed to `to` */
function rename(body: string[], from: string, to: string) {
  const out = [...body];
  for (let i = 0; i < body.length; i++) {
    const trimmed = body[i].trim();
    const row = readRow(trimmed);
    if (row?.kind === 'flow' && (row.src === from || row.dst === from)) {
      const next = writeFlow(body[i], row.src === from ? to : null, row.dst === from ? to : null, null);
      if (next === null) {
        return null;
      }
      out[i] = next;
    } else if (row?.kind === 'node' && row.name === from) {
      const [core] = splitTrailingProps(trimmed, onlyColor);
      out[i] = padOf(body[i]) + nodeName(to) + trimmed.slice(core.length);
    }
  }
  return out;
}

/** the warnings the body gives, to refuse an edit that makes new ones */
function read(body: string[]) {
  let warns = 0;
  const chart = parseSankey(body, {}, () => warns++);
  return { chart, warns };
}

/** a name no node has yet: `New node`, `New node 2`, … */
function freshName(chart: Sankey) {
  const names = new Set(chart.nodes.map((node) => node.name));
  let name = 'New node';
  for (let k = 2; names.has(name); k++) {
    name = `New node ${k}`;
  }
  return name;
}

/** where a new flow line goes: after the last one (from `src`, when it has any), and its indentation */
function flowSlot(body: string[], chart: Sankey, src?: number): [number, string] {
  const own = chart.links.filter((link) => src === undefined || link.s === src);
  const pool = own.length ? own : chart.links;
  if (!pool.length) {
    return [body.length, ''];
  }
  const last = Math.max(...pool.flatMap((link) => link.lines));
  return [last + 1, padOf(body[last])];
}

/** move link `k`'s lines up to just before link `k - 1`'s first line */
function raise(body: string[], chart: Sankey, k: number) {
  const own = chart.links[k];
  const prev = chart.links[k - 1];
  if (!own || !prev) {
    return null;
  }
  const lines = new Set(own.lines);
  const moved = own.lines.map((i) => body[i]);
  const rest = body.filter((_, i) => !lines.has(i));
  // every line of a link comes after the first line of the link before it
  return spliced(rest, prev.lines[0], 0, ...moved);
}

/** an edit to a node: rename, color, remove with its flows, or a new flow from it */
function editNode(body: string[], edit: PartEdit, chart: Sankey, k: number): PartChange | null {
  const node = chart.nodes[k];
  if (edit.op === 'remove') {
    const drop = new Set(chart.links.filter((link) => link.s === k || link.t === k).flatMap((link) => link.lines));
    body.forEach((line, i) => {
      const row = readRow(line.trim());
      if (row?.kind === 'node' && row.name === node.name) {
        drop.add(i);
      }
    });
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op === 'add') {
    const to = freshName(chart);
    const [at, pad] = flowSlot(body, chart, k);
    return { body: spliced(body, at, 0, flowLine(pad, node.name, to, '1')), id: `${node.name} -> ${to}` };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const value = edit.value?.trim() || null;
  if (edit.key === 'color') {
    if (node.line === undefined) {
      return value ? { body: [...body, `${nodeName(node.name)} [${value}]`], id: node.id } : null;
    }
    const line = setLineProp(body[node.line], NODE_HEAD_RE, 'color', value, onlyColor);
    return line === body[node.line] ? null : { body: spliced(body, node.line, 1, line), id: node.id };
  }
  if (
    edit.key !== 'text' ||
    !value ||
    !okName(value) ||
    value === node.name ||
    chart.nodes.some((other) => other.name === value)
  ) {
    return null;
  }
  const next = rename(body, node.name, value);
  if (!next) {
    return null;
  }
  const id = read(next).chart.nodes.find((renamed) => renamed.name === value)?.id;
  return { body: next, id };
}

/** whether a written line reads back as the flow `src -> dst` */
const readsAs = (line: string, src: string | null, dst: string | null) => {
  const row = readRow(line.trim());
  return row?.kind === 'flow' && row.src === src && row.dst === dst;
};

/** an edit to a link: its ends, value or color, its place in the list, or removing it */
function editLink(body: string[], edit: PartEdit, chart: Sankey, k: number): PartChange | null {
  const link = chart.links[k];
  const [first, ...more] = link.lines;
  if (edit.op === 'remove') {
    const drop = new Set(link.lines);
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const j = edit.op === 'up' ? k : k + 1;
    const next = raise(body, chart, j);
    return next && { body: next, id: linkId(chart, link) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const value = edit.value?.trim() || null;
  const others = (out: string[], rewrite: (line: string) => string | null) => {
    for (const i of more) {
      const line = rewrite(out[i]);
      if (line === null) {
        return null;
      }
      out[i] = line;
    }
    return out;
  };
  let next: string[] | null = null;
  let id = linkId(chart, link);
  if (edit.key === 'color') {
    // the color lives on the first line; a color on a later one would win over it
    const out = spliced(body, first, 1, setTrailingProp(body[first], 'color', value, onlyColor));
    next = others(out, (line) => setTrailingProp(line, 'color', null, onlyColor));
  } else if (edit.key === 'value') {
    const amount = value === null ? NaN : Number(value);
    if (!(amount > 0) || amount > MAX_VALUE) {
      return null;
    }
    // the whole value goes on the first line; the lines that added to it go
    let line = writeFlow(body[first], null, null, `${amount}`);
    if (line !== null && more.length && link.tone) {
      line = setTrailingProp(line, 'color', link.tone, onlyColor);
    }
    const drop = new Set(more);
    next = line === null ? null : spliced(body, first, 1, line).filter((_, i) => !drop.has(i));
  } else if (edit.key === 'from' || edit.key === 'to') {
    const names = chart.nodes.map((node) => node.name);
    const src = edit.key === 'from' ? value : names[link.s];
    const dst = edit.key === 'to' ? value : names[link.t];
    if (!value || !names.includes(value) || src === dst) {
      return null;
    }
    const write = (line: string) =>
      writeFlow(line, edit.key === 'from' ? value : null, edit.key === 'to' ? value : null, null);
    const line = write(body[first]);
    next = line === null ? null : others(spliced(body, first, 1, line), write);
    id = `${src} -> ${dst}`;
    // a flow that would close a loop is dropped by the parser: refuse it
    if (next && read(next).warns > read(body).warns) {
      return null;
    }
    // an arrow line splits at its first arrow, so an arrow in the source end reads back as another link
    const moved = next;
    if (moved && !link.lines.every((index) => readsAs(moved[index], src, dst))) {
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
 * - a node: rename it (every flow follows), color, remove it with its flows,
 *   or `add` a flow from it to a new node;
 * - a link: its source, target, value and color, up, down or remove; a link
 *   written on several lines keeps its first line;
 * - `add` with no part: a new flow to a new node.
 */
export function editSankey(body: string[], edit: PartEdit, chart: Sankey): PartChange | null {
  if (edit.op === 'add' && edit.id === undefined) {
    const last = chart.links[chart.links.length - 1];
    const from = last ? chart.nodes[last.t].name : chart.nodes.length ? chart.nodes[0].name : 'Source';
    const to = freshName(chart);
    const [at, pad] = flowSlot(body, chart);
    return { body: spliced(body, at, 0, flowLine(pad, from, to, '1')), id: `${from} -> ${to}` };
  }
  const nodeIndex = chart.nodes.findIndex((node) => node.id === edit.id);
  if (nodeIndex >= 0) {
    return editNode(body, edit, chart, nodeIndex);
  }
  const linkIndex = chart.links.findIndex((link) => linkId(chart, link) === edit.id);
  return linkIndex >= 0 ? editLink(body, edit, chart, linkIndex) : null;
}
