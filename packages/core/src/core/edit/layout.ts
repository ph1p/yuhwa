import type { Diagram, LayoutOverrides } from '../types.ts';
import { parse } from '../parse.ts';
import { layoutEdgeName } from '../merge.ts';
import { eol, joinLines, splitLines } from './text.ts';

const round = (value: number) => Math.round(value);

/** Serialise layout overrides as a `layout { ... }` block (without trailing newline). */
export function formatLayout(overrides: LayoutOverrides): string {
  const lines: string[] = [];
  for (const [id, node] of Object.entries(overrides.nodes)) {
    const parts = [id];
    if (node.x !== undefined && node.y !== undefined) {
      parts.push(`at ${round(node.x)} ${round(node.y)}`);
    }
    if (node.w !== undefined && node.h !== undefined) {
      parts.push(`size ${round(node.w)} ${round(node.h)}`);
    }
    if (parts.length > 1) {
      lines.push('  ' + parts.join(' '));
    }
  }
  for (const set of overrides.ranks ?? []) {
    lines.push(`  rank: ${set.join(', ')}`);
  }
  for (const align of overrides.aligns ?? []) {
    lines.push(`  align${align.side === 'center' ? '' : ' ' + align.side}: ${align.ids.join(', ')}`);
  }
  for (const [key, edge] of Object.entries(overrides.edges)) {
    // `a->b#2` is the second edge from a to b: `a -> b edge 2`
    const parts = [layoutEdgeName(key)];
    if (edge.via?.length) {
      parts.push('via ' + edge.via.map((point) => `${round(point.x)} ${round(point.y)}`).join('  '));
    }
    if (edge.ports?.[0] && edge.ports[0] !== 'auto') {
      parts.push(`exit ${edge.ports[0]}`);
    }
    if (edge.ports?.[1] && edge.ports[1] !== 'auto') {
      parts.push(`enter ${edge.ports[1]}`);
    }
    if (edge.label && (round(edge.label.x) || round(edge.label.y))) {
      parts.push(`label ${round(edge.label.x)} ${round(edge.label.y)}`);
    }
    if (parts.length > 1) {
      lines.push('  ' + parts.join(' '));
    }
  }
  for (const [panel, panelLayout] of Object.entries(overrides.panels ?? {})) {
    if (panelLayout.at) {
      lines.push(`  ${panel} at ${round(panelLayout.at.x)} ${round(panelLayout.at.y)}`);
    }
    for (const [part, offset] of Object.entries(panelLayout.parts ?? {})) {
      if (round(offset.x) || round(offset.y)) {
        lines.push(`  ${panel} ${part} by ${round(offset.x)}${round(offset.y) ? ` ${round(offset.y)}` : ''}`);
      }
    }
  }
  if (!lines.length) {
    return '';
  }
  return `layout {\n${lines.join('\n')}\n}`;
}

/** Replace (or append, or remove) the layout block. */
export function writeLayout(source: string, overrides: LayoutOverrides, diagram: Diagram = parse(source)): string {
  const block = formatLayout(overrides);
  const lines = splitLines(source);
  if (diagram.layoutBlock) {
    const [blockStart, blockEnd] = diagram.layoutBlock;
    // also swallow one blank line before the block when removing it
    const start = !block && blockStart > 0 && lines[blockStart - 1].trim() === '' ? blockStart - 1 : blockStart;
    lines.splice(start, blockEnd - start + 1, ...(block ? block.split('\n') : []));
    return joinLines(lines, source);
  }
  if (!block) {
    return source;
  }
  const trimmed = source.replace(/\s*$/, '');
  const newline = eol(source);
  return trimmed + newline + newline + block.split('\n').join(newline) + newline;
}
