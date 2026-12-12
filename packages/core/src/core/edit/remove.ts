import type { Diagram, EdgeDecl, GroupDecl, LayoutOverrides, NodeDecl, SourceRef } from '../types.ts';
import { parse } from '../parse.ts';
import { writeLayout } from './layout.ts';
import { indentOf, innerIndent, joinLines, splitLines, type Target } from './text.ts';

/** `lines` without the inclusive ranges, and without a blank line the cut leaves doubled */
function cutLines(lines: string[], ranges: [number, number][], replace = new Map<number, string[]>()) {
  const drop = new Set<number>();
  for (const [first, last] of ranges) {
    for (let i = first; i <= last; i++) {
      drop.add(i);
    }
  }
  const out: string[] = [];
  lines.forEach((line, i) => {
    const replacement = replace.get(i);
    if (replacement) {
      return void out.push(...replacement);
    }
    if (drop.has(i)) {
      return;
    }
    if (!line.trim() && drop.has(i - 1) && (!out.length || !out[out.length - 1].trim())) {
      return;
    }
    out.push(line);
  });
  return out;
}

/** takes a removed node or group out of the `align` lines; true when one changed */
function dropAlign(overrides: LayoutOverrides, id: string) {
  if (!overrides.aligns?.some((align) => align.ids.includes(id))) {
    return false;
  }
  overrides.aligns = overrides.aligns
    .map((align) => ({ ...align, ids: align.ids.filter((member) => member !== id) }))
    .filter((align) => align.ids.length > 1);
  return true;
}

/**
 * Delete an element from the source:
 *
 * - an edge: its line, when no other edge is written on it;
 * - a node: its declaration and every edge to or from it; a node only those
 *   edges declared stays, on its own line;
 * - a group: its `{ }` lines, with the members kept and dedented;
 * - a panel: its whole block.
 *
 * Layout entries for it go too. The source comes back unchanged when the
 * element cannot be cut out on its own (a chain `a -> b -> c`, a line that
 * declares other nodes as well, a declaration from a component).
 */
export function removeElement(source: string, target: Target, diagram: Diagram = parse(source)): string {
  const lines = splitLines(source);
  const ranges: [number, number][] = [];
  const replace = new Map<number, string[]>();
  const props = (ref: SourceRef) => {
    for (const line of Object.values(ref.propLines ?? {})) {
      ranges.push([line, line]);
    }
  };
  const othersOn = (line: number, skip: (edge: EdgeDecl) => boolean) =>
    diagram.edges.some((edge) => edge.ref?.line === line && !skip(edge));
  /** something other than `self` is declared on `line`: cutting the line would lose it */
  const occupied = (line: number, self: NodeDecl | GroupDecl | EdgeDecl) =>
    [...diagram.nodes.values(), ...diagram.groups.values(), ...diagram.edges].some(
      (element) => element !== self && element.ref?.line === line,
    );
  const finish = (cleanLayout: (overrides: LayoutOverrides) => boolean) => {
    let out = joinLines(cutLines(lines, ranges, replace), source);
    const nextDiagram = parse(out);
    const overrides = structuredClone(nextDiagram.layout);
    if (cleanLayout(overrides)) {
      out = writeLayout(out, overrides, nextDiagram);
    }
    return out;
  };
  switch (target.kind) {
    case 'edge': {
      const edge = diagram.edges.find((candidate) => candidate.key === target.id);
      // `a "A" -> b` also declares a: cutting the line would lose its label
      if (!edge?.ref || edge.ref.generated || occupied(edge.ref.line, edge)) {
        return source;
      }
      ranges.push([edge.ref.line, edge.ref.line]);
      props(edge.ref);
      return finish((overrides) => !!overrides.edges[edge.key] && delete overrides.edges[edge.key]);
    }
    case 'node': {
      const node = diagram.nodes.get(target.id);
      if (!node) {
        return source;
      }
      const touches = (edge: EdgeDecl) => edge.from === node.id || edge.to === node.id;
      const edgeLines = new Set<number>();
      for (const edge of diagram.edges.filter(touches)) {
        if (!edge.ref || edge.ref.generated) {
          return source;
        }
        edgeLines.add(edge.ref.line);
        props(edge.ref);
      }
      for (const edgeLine of edgeLines) {
        if (othersOn(edgeLine, touches)) {
          return source;
        }
        ranges.push([edgeLine, edgeLine]);
      }
      if (node.ref && !edgeLines.has(node.ref.line)) {
        const line = node.ref.line;
        if (node.ref.generated || occupied(line, node)) {
          return source;
        }
        ranges.push(node.bodyLines ? [line, Math.max(line, node.bodyLines[1])] : [line, line]);
        props(node.ref);
      }
      const probe = parse(joinLines(cutLines(lines, ranges), source));
      // declared somewhere else too (`a` and later `a [red]`): not something one cut removes
      if (probe.nodes.has(node.id)) {
        return source;
      }
      // the other ends those edges alone declared keep a line of their own, where the edge was
      for (const edgeLine of edgeLines) {
        const keep = diagram.edges
          .filter((edge) => edge.ref?.line === edgeLine)
          .flatMap((edge) => [edge.from, edge.to])
          .filter((end, index, all) => end !== node.id && !probe.nodes.has(end) && all.indexOf(end) === index);
        if (keep.length) {
          replace.set(
            edgeLine,
            keep.map((end) => indentOf(lines[edgeLine]) + end),
          );
        }
      }
      return finish((overrides) => {
        let changed = node.id in overrides.nodes;
        delete overrides.nodes[node.id];
        for (const edge of diagram.edges) {
          if (touches(edge) && overrides.edges[edge.key]) {
            changed = delete overrides.edges[edge.key];
          }
        }
        if (overrides.ranks?.some((rank) => rank.includes(node.id))) {
          overrides.ranks = overrides.ranks
            .map((rank) => rank.filter((member) => member !== node.id))
            .filter((rank) => rank.length > 1);
          changed = true;
        }
        return dropAlign(overrides, node.id) || changed;
      });
    }
    case 'group': {
      const group = diagram.groups.get(target.id);
      const ref = group?.ref;
      if (!ref || ref.generated || ref.end === undefined || occupied(ref.line, group)) {
        return source;
      }
      if (ref.end === ref.line) {
        const probe = parse(joinLines(cutLines(lines, [[ref.line, ref.line]]), source));
        const keep = [...diagram.nodes.values()]
          .filter((node) => node.group === group.id && (group.parent || !probe.nodes.has(node.id)))
          .map((node) => node.id);
        if (keep.length) {
          replace.set(ref.line, [indentOf(lines[ref.line]) + keep.join(', ')]);
        }
        ranges.push([ref.line, ref.line]);
        props(ref);
        return finish((output) => dropAlign(output, group.id));
      }
      const inner = lines.slice(ref.line + 1, ref.end);
      const dedent = Math.max(0, innerIndent(lines, ref.line, ref.end).length - indentOf(lines[ref.line]).length);
      inner.forEach((line, i) => {
        const cut = Math.min(dedent, indentOf(line).length);
        if (cut) {
          replace.set(ref.line + 1 + i, [line.slice(cut)]);
        }
      });
      ranges.push([ref.line, ref.line], [ref.end, ref.end]);
      props(ref);
      return finish((overrides) => dropAlign(overrides, group.id));
    }
    case 'panel': {
      const panel = diagram.panels.find((candidate) => candidate.id === target.id);
      if (!panel?.lines || panel.ref?.generated) {
        return source;
      }
      ranges.push(panel.lines);
      return finish((overrides) => !!overrides.panels?.[panel.id] && delete overrides.panels[panel.id]);
    }
  }
}
