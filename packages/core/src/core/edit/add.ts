import type { Diagram } from '../types.ts';
import { parse } from '../parse.ts';
import { lex } from '../lex.ts';
import { declare, innerIndent, joinLines, quote, splitLines } from './text.ts';

/** Add an edge `from -> to` among the top-level statements, unless one is already there. */
export function addEdge(source: string, edge: { from: string; to: string }, diagram: Diagram = parse(source)): string {
  const { from, to } = edge;
  if (diagram.edges.some((existing) => existing.from === from && existing.to === to)) {
    return source;
  }
  return declare(source, splitLines(source), diagram, [`${from} -> ${to}`]);
}

/**
 * Add a node: `id "label"`, at the end of `group`'s block when there is one,
 * and with an edge `from -> id` when `from` is given. The edge goes inside
 * the group only when `from` is in the same group, so it pulls no node in.
 */
export function addNode(
  source: string,
  node: { id: string; label?: string; from?: string; group?: string },
  diagram: Diagram = parse(source),
): string {
  const { id, label, from, group } = node;
  const decl = id + (label ? ' ' + quote(label) : '');
  const edge = from ? `${from} -> ${id}` : null;
  const lines = splitLines(source);
  const ref = group ? diagram.groups.get(group)?.ref : undefined;
  if (ref && !ref.generated && ref.end !== undefined) {
    if (ref.end === ref.line) {
      const line = lines[ref.line];
      const { tokens } = lex(line);
      const open = tokens.findIndex((token) => token.kind === 'punct' && token.value === '{');
      const close = tokens.findIndex((token, index) => index > open && token.kind === 'punct' && token.value === '}');
      if (open >= 0 && close > open) {
        const at = tokens[close].start;
        const separator = close === open + 1 ? ' ' : ', ';
        lines[ref.line] = line.slice(0, at).trimEnd() + separator + id + ' ' + line.slice(at);
      }
      return declare(source, lines, diagram, edge ? [decl, edge] : [decl]);
    }
    const pad = innerIndent(lines, ref.line, ref.end);
    const inside = edge && diagram.nodes.get(from!)?.group === group;
    lines.splice(ref.end, 0, pad + decl, ...(inside ? [pad + edge] : []));
    const out = joinLines(lines, source);
    return from && !inside ? addEdge(out, { from, to: id }) : out;
  }
  return declare(source, lines, diagram, edge ? [decl, edge] : [decl]);
}

/** Group existing nodes without moving their declarations, props or edges. */
export function groupNodes(
  source: string,
  id: string,
  ids: Iterable<string>,
  diagram: Diagram = parse(source),
): string {
  const members = [...new Set(ids)].filter((key) => diagram.nodes.has(key));
  if (
    members.length < 2 ||
    diagram.groups.has(id) ||
    diagram.nodes.has(id) ||
    diagram.panels.some((panel) => panel.id === id)
  ) {
    return source;
  }
  const group = `group ${id} "Group" { ${members.join(', ')} }`;
  const lines = splitLines(source);
  const parent = diagram.nodes.get(members[0])?.group;
  if (parent && members.every((key) => diagram.nodes.get(key)?.group === parent)) {
    const ref = diagram.groups.get(parent)?.ref;
    if (ref && !ref.generated && ref.end !== undefined && ref.end > ref.line) {
      lines.splice(ref.end, 0, innerIndent(lines, ref.line, ref.end) + group);
      return joinLines(lines, source);
    }
  }
  lines.splice(lines.length - Number(lines.at(-1) === ''), 0, group);
  return joinLines(lines, source);
}
