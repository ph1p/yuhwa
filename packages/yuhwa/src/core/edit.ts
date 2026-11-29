/**
 * Helpers that rewrite yuhwa source text in place. Editors use them so that
 * drags and inspector changes end up as small, readable diffs in the source.
 */
import type { Diagram, LayoutOverrides, Props, SourceRef } from './types.ts';
import { parse, parseProps, serializeProps } from './parse.ts';

const r = (n: number) => Math.round(n);

/** Serialise layout overrides as a `layout { ... }` block (without trailing newline). */
export function formatLayout(o: LayoutOverrides): string {
  const lines: string[] = [];
  for (const [id, n] of Object.entries(o.nodes)) {
    const parts = [id];
    if (n.x !== undefined && n.y !== undefined) parts.push(`at ${r(n.x)} ${r(n.y)}`);
    if (n.w !== undefined && n.h !== undefined) parts.push(`size ${r(n.w)} ${r(n.h)}`);
    if (parts.length > 1) lines.push('  ' + parts.join(' '));
  }
  for (const set of o.ranks ?? []) lines.push(`  rank ${set.join(' ')}`);
  for (const [key, e] of Object.entries(o.edges)) {
    const parts = [key];
    if (e.via?.length) parts.push('via ' + e.via.map((p) => `${r(p.x)} ${r(p.y)}`).join('  '));
    if (e.ports && (e.ports[0] !== 'auto' || e.ports[1] !== 'auto')) parts.push(`ports ${e.ports[0]} ${e.ports[1]}`);
    if (e.label && (r(e.label.x) || r(e.label.y))) parts.push(`label ${r(e.label.x)} ${r(e.label.y)}`);
    if (parts.length > 1) lines.push('  ' + parts.join(' '));
  }
  for (const [panel, p] of Object.entries(o.panels ?? {})) {
    if (p.at) lines.push(`  ${panel} at ${r(p.at.x)} ${r(p.at.y)}`);
    for (const [part, v] of Object.entries(p.parts ?? {}))
      if (r(v.x) || r(v.y)) lines.push(`  ${panel}:${part} ${r(v.x)}${r(v.y) ? ` ${r(v.y)}` : ''}`);
  }
  if (!lines.length) return '';
  return `layout {\n${lines.join('\n')}\n}`;
}

/** Replace (or append, or remove) the layout block. */
export function writeLayout(source: string, o: LayoutOverrides, d: Diagram = parse(source)): string {
  const block = formatLayout(o);
  const lines = source.split('\n');
  if (d.layoutBlock) {
    const [a, b] = d.layoutBlock;
    // also swallow one blank line before the block when removing it
    const start = !block && a > 0 && lines[a - 1].trim() === '' ? a - 1 : a;
    lines.splice(start, b - start + 1, ...(block ? block.split('\n') : []));
    return lines.join('\n');
  }
  if (!block) return source;
  const trimmed = source.replace(/\s*$/, '');
  return `${trimmed}\n\n${block}\n`;
}

export type Target = { kind: 'node' | 'edge' | 'group' | 'panel'; id: string };

const serializeValue = (v: string) => serializeProps({ v }).replace(/^v: /, '');

/** set or remove one key in the `[...]` block on the statement's own line */
function editInline(lines: string[], ref: SourceRef, kind: Target['kind'], key: string, value: string | null) {
  const text = lines[ref.line];
  let props: Props = {};
  let start = ref.insertAt;
  let end = ref.insertAt;
  if (ref.props) {
    [start, end] = ref.props;
    props = parseProps(text.slice(start + 1, end - 1));
  }
  if (value === null) delete props[key];
  else props[key] = value;
  const body = serializeProps(props);
  const block = body ? `[${body}]` : '';
  const before = text.slice(0, start);
  const after = text.slice(end);
  lines[ref.line] = ref.props
    ? before + block + after
    : before + (block ? (ref.prefix ?? '') + ' ' + block : '') + after;
  if (!body && ref.props) {
    let head = before.replace(/\s+$/, '');
    // an edge whose colon only introduced props: drop the colon too
    if (kind === 'edge' && head.endsWith(':') && !after.trim()) head = head.slice(0, -1).replace(/\s+$/, '');
    lines[ref.line] = (head + after).replace(/\s+$/, '');
  }
}

const findDecl = (d: Diagram, target: Target) =>
  target.kind === 'node'
    ? d.nodes.get(target.id)
    : target.kind === 'group'
      ? d.groups.get(target.id)
      : target.kind === 'panel'
        ? d.panels.find((p) => p.id === target.id)
        : d.edges.find((e) => e.key === target.id);

/** implicit node: declare it near the top-level statements */
function declare(lines: string[], d: Diagram, line: string): string {
  const at = d.layoutBlock ? d.layoutBlock[0] : lines.length;
  const insert = at > 0 && lines[at - 1].trim() !== '' && d.layoutBlock ? [line, ''] : [line];
  if (!d.layoutBlock && lines[lines.length - 1] === '') lines.splice(lines.length - 1, 0, ...insert);
  else lines.splice(at, 0, ...insert);
  return lines.join('\n');
}

const quote = (s: string) =>
  `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;

/** an edge label stays bare unless the lexer would read part of it as something else */
const bareEdgeLabel = (s: string) => s === s.trim() && !/["'[\]{}\n\t]|(^|\s)\/\/|(^|\s)\.[\p{L}_]|^#/u.test(s);

/**
 * Set or remove (text = '') the label of a node, edge, group or panel.
 * Node, group and panel labels are written quoted; edge labels stay bare when
 * they can. Every edge of one statement (`a -> b, c: label`) shares the label.
 */
export function setLabel(source: string, target: Target, text: string, d: Diagram = parse(source)): string {
  const decl = findDecl(d, target);
  if (!decl) return source;
  const lines = source.split('\n');
  const lr = decl.labelRef;
  if (!lr)
    return target.kind === 'node' && text && !decl.ref ? declare(lines, d, `${target.id} ${quote(text)}`) : source;
  if (lr.generated) return source;
  const line = lines[lr.line];
  const edge = target.kind === 'edge';
  if (!text) {
    if (!lr.range) return source;
    let head = line.slice(0, lr.range[0]).replace(/\s+$/, '');
    const after = line.slice(lr.range[1]);
    if (lr.id) head += ' ' + lr.id;
    // the colon only introduced the label: drop it too
    if (edge && head.endsWith(':') && !after.trim()) head = head.slice(0, -1).replace(/\s+$/, '');
    lines[lr.line] = (head + after).replace(/\s+$/, '');
    return lines.join('\n');
  }
  const wasQuoted = !!lr.range && /^["']/.test(line.slice(lr.range[0]));
  const value = (lr.id ? lr.id + ' ' : '') + (edge && !wasQuoted && bareEdgeLabel(text) ? text : quote(text));
  lines[lr.line] = lr.range
    ? line.slice(0, lr.range[0]) + value + line.slice(lr.range[1])
    : line.slice(0, lr.at) + (lr.colon === false ? ':' : '') + ' ' + value + line.slice(lr.at);
  return lines.join('\n');
}

/**
 * Set (value = string) or remove (value = null) one prop on a node, edge, group
 * or panel header.
 * Implicit nodes (only mentioned in edges) get a declaration line appended.
 */
export function setProp(
  source: string,
  target: Target,
  key: string,
  value: string | null,
  d: Diagram = parse(source),
): string {
  const decl = findDecl(d, target);
  if (!decl) return source;
  const lines = source.split('\n');
  const ref = decl.ref?.generated ? undefined : decl.ref;
  if (!ref) {
    if (value === null || target.kind === 'panel') return source;
    return declare(lines, d, `${target.id} [${serializeProps({ [key]: value })}]`);
  }
  // props written one per line below the statement: edit them there
  const pl = ref.propLines;
  if (pl) {
    const inline = ref.props ? parseProps(lines[ref.line].slice(ref.props[0] + 1, ref.props[1] - 1)) : {};
    if (key in pl) {
      if (value === null) lines.splice(pl[key], 1);
      else lines[pl[key]] = `${lines[pl[key]].match(/^\s*/)![0]}${key}: ${serializeValue(value)}`;
      // an inline copy of the key would now be stale: drop it
      if (key in inline) editInline(lines, ref, target.kind, key, null);
      return lines.join('\n');
    }
    if (value !== null && !(key in inline)) {
      const at = Math.max(...Object.values(pl));
      lines.splice(at + 1, 0, `${lines[at].match(/^\s*/)![0]}${key}: ${serializeValue(value)}`);
      return lines.join('\n');
    }
  }
  editInline(lines, ref, target.kind, key, value);
  return lines.join('\n');
}

/** Set or remove a top-level `key: value` setting. */
export function setSetting(source: string, key: string, value: string | null): string {
  const lines = source.split('\n');
  // top level only: an indented `key: value` line is a prop, not a setting
  const re = new RegExp(`^(export\\s+)?${key.replace(/[-]/g, '\\-')}\\s*:`);
  const idx = lines.findIndex((l) => re.test(l));
  if (idx >= 0) {
    if (value === null) lines.splice(idx, 1);
    else lines[idx] = `${lines[idx].match(re)![1] ?? ''}${key}: ${value}`;
    return lines.join('\n');
  }
  if (value === null) return source;
  // insert after the last leading setting / comment line
  let at = 0;
  while (
    (at < lines.length && /^(export\s+)?[\w-]+\s*:(?!:)/.test(lines[at]) && !lines[at].includes('->')) ||
    /^\s*(\/\/|#)/.test(lines[at] ?? '')
  )
    at++;
  lines.splice(at, 0, `${key}: ${value}`);
  return lines.join('\n');
}
