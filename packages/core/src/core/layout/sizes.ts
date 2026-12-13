import type { Diagram, LaidNode } from '../types.ts';
import type { Theme } from '../theme.ts';
import type { Measure } from '../measure.ts';
import { normalizeShape, sizeForShape } from '../shapes.ts';
import { effectiveProps, resolveNodeStyle, size } from '../style.ts';
import { cardBlock } from '../card.ts';
import { type TextBlock, textBlock, even } from '../metrics.ts';

/** every node's laid-out box (size from its text, shape and `width`/`height`, or a layout override) and its text block */
export function sizeNodes(
  diagram: Diagram,
  theme: Theme,
  measure: Measure,
): { nodes: Map<string, LaidNode>; blocks: Map<string, TextBlock> } {
  const defaultShape = diagram.settings.shape;
  const nodes = new Map<string, LaidNode>();
  const blocks = new Map<string, TextBlock>();
  for (const node of diagram.nodes.values()) {
    const props = effectiveProps(diagram, node);
    const style = resolveNodeStyle(props, theme);
    const shape = normalizeShape(props.shape ?? defaultShape);
    const caps = props.caps !== undefined && props.caps !== 'false';
    const wrap = size(props['max-width'], size(diagram.settings.wrap, 0));
    const block = textBlock(
      node.label,
      props.sub,
      props.icon,
      style.fontSize,
      style.fontWeight,
      theme,
      measure,
      caps,
      wrap,
      style.mono,
    );
    let shapeSize: { w: number; h: number };
    if (node.body?.length || props.meta || props.frame) {
      block.card = cardBlock(
        {
          label: node.label,
          sub: props.sub,
          icon: props.icon,
          meta: props.meta,
          caps,
          italic: style.italic,
          body: node.body,
          mono: props.mono !== 'false',
          frameless: shape === 'plain',
          fontSize: style.fontSize,
          weight: style.fontWeight,
          frame: props.frame,
          bodySize: style.bodySize,
          bodyWeight: style.bodyWeight,
          lineHeight: style.lineHeight,
        },
        theme,
        measure,
      );
      shapeSize = { w: block.card.w, h: block.card.h };
    } else {
      shapeSize = sizeForShape(shape, block.w, block.h);
    }
    blocks.set(node.id, block);
    const override = diagram.layout.nodes[node.id];
    // even sizes keep centres (and so edge ports) on whole pixels
    const width = override?.w ?? even(size(props.width, shapeSize.w));
    const height = override?.h ?? even(size(props.height, shapeSize.h));
    nodes.set(node.id, { id: node.id, decl: node, shape, style, x: 0, y: 0, w: width, h: height, pinned: false });
  }
  return { nodes, blocks };
}
