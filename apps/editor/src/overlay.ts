/** The canvas overlay: selection outline, handles and tips drawn over the svg. */
import { panelHandles } from 'yuhwa';
import { midHandles } from './drag.ts';
import { spacingPaths, type Spacing } from './spacing.ts';
import { laidPanel, S } from './state.ts';

const NS = 'http://www.w3.org/2000/svg';
function el(tag: string, attrs: Record<string, string | number>) {
  const element = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, String(value));
  }
  return element;
}

let accentColor = '';
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => (accentColor = ''));

export function drawOverlay(svg: SVGSVGElement): void {
  const marquee = S.drag?.marquee;
  if (!S.selection && !S.selectedNodes.size && !S.spacing && !marquee) {
    return;
  }
  const layer = el('g', { class: 'overlay' });
  // handles keep their on-screen size at any zoom
  const viewWidth = svg.viewBox.baseVal.width;
  const perPixel = viewWidth / (svg.width.baseVal.value || viewWidth);
  const accent = (accentColor ||=
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2563eb');
  const feedback = S.drag?.feedback;
  if (feedback && !feedback.atOrigin) {
    const { x, y, w: width, h: height } = feedback.origin;
    layer.append(
      el('rect', {
        class: 'drag-origin',
        x,
        y,
        width,
        height,
        fill: 'none',
        stroke: accent,
        opacity: 0.55,
        'stroke-width': 1,
        'stroke-dasharray': `${4 * perPixel} ${3 * perPixel}`,
        'vector-effect': 'non-scaling-stroke',
        'pointer-events': 'none',
      }),
    );
    for (const { from, to } of feedback.guides) {
      layer.append(
        el('line', {
          class: 'alignment-guide',
          x1: from.x,
          y1: from.y,
          x2: to.x,
          y2: to.y,
          stroke: accent,
          'stroke-width': 1,
          'vector-effect': 'non-scaling-stroke',
          'pointer-events': 'none',
        }),
      );
    }
  }
  if (marquee) {
    layer.append(
      el('rect', {
        class: 'marquee',
        x: marquee.x,
        y: marquee.y,
        width: marquee.w,
        height: marquee.h,
        fill: accent,
        'fill-opacity': 0.08,
        stroke: accent,
        'stroke-width': perPixel,
        'pointer-events': 'none',
      }),
    );
  }
  if (S.spacing) {
    const pad = Number(S.diagram.settings.padding ?? 24);
    // a group's gap also spaces its ranks
    const kinds: Spacing[] =
      S.spacing.kind === 'gap' && S.spacing.group ? [S.spacing, { ...S.spacing, kind: 'rank-gap' }] : [S.spacing];
    for (const path of kinds.flatMap((spacing) => spacingPaths(S.L, spacing, pad))) {
      layer.append(
        el('path', {
          d: path,
          'fill-rule': 'evenodd',
          fill: accent,
          'fill-opacity': 0.22,
          stroke: accent,
          'stroke-width': perPixel,
          'stroke-dasharray': `${3 * perPixel} ${2 * perPixel}`,
          'pointer-events': 'none',
        }),
      );
    }
  }
  const outline = (box: { x: number; y: number; w: number; h: number }, pad: number, rx: number) =>
    layer.append(
      el('rect', {
        x: box.x - pad,
        y: box.y - pad,
        width: box.w + 2 * pad,
        height: box.h + 2 * pad,
        rx,
        fill: 'none',
        stroke: accent,
        'stroke-width': 1.5,
        'stroke-dasharray': '4 3',
        'pointer-events': 'none',
      }),
    );
  if (!S.selection) {
    for (const id of S.selectedNodes) {
      outline(S.L.nodes.get(id)!, 4, 6);
    }
    svg.append(layer);
    return;
  }
  const handle = (
    x: number,
    y: number,
    kind: string,
    index: number,
    shape: 'circle' | 'square' | 'ring' = 'circle',
  ) => {
    const common = {
      'data-handle': kind,
      'data-i': index,
      stroke: accent,
      'stroke-width': 1.5 * perPixel,
      style: 'cursor:move',
    };
    if (shape === 'square') {
      layer.append(
        el('rect', {
          x: x - 5 * perPixel,
          y: y - 5 * perPixel,
          width: 10 * perPixel,
          height: 10 * perPixel,
          rx: 2 * perPixel,
          fill: '#fff',
          ...common,
        }),
      );
    } else {
      layer.append(
        el('circle', {
          cx: x,
          cy: y,
          r: (shape === 'ring' ? 4 : 5.5) * perPixel,
          fill: shape === 'ring' ? '#fff' : accent,
          ...common,
        }),
      );
    }
  };
  if (S.selection.kind === 'node') {
    const node = S.L.nodes.get(S.selection.id)!;
    outline(node, 4, 6);
    handle(node.x + node.w + 4, node.y + node.h + 4, 'resize', 0, 'square');
  } else if (S.selection.kind === 'panel') {
    const panel = laidPanel(S.selection)!;
    outline(panel.box, 3, 12);
    handle(panel.box.x + panel.box.w + 3, panel.box.y + panel.box.h + 3, 'resize', 0, 'square');
    const size = layer.lastElementChild!;
    size.setAttribute('style', 'cursor:nwse-resize');
    const tip = el('title', {});
    tip.textContent = 'drag to set the smallest frame size · double-click to reset';
    size.append(tip);
    // the plugin's handles: drag one to nudge that part, double-click to reset it
    panelHandles(panel).forEach((part, index) => {
      // a card or a day is its own grip
      if (part.areas) {
        return;
      }
      const moved = !!S.diagram.layout.panels?.[panel.decl.id]?.parts?.[part.part];
      handle(part.x, part.y, 'part', index, moved ? 'circle' : 'ring');
      const last = layer.lastElementChild!;
      const title = el('title', {});
      title.textContent = `${part.title ?? part.part}${moved ? ' · double-click to reset' : ''}`;
      last.append(title);
      last.setAttribute(
        'style',
        `cursor:${part.axis === 'x' ? 'ew-resize' : part.axis === 'y' ? 'ns-resize' : 'move'}`,
      );
    });
  } else if (S.selection.kind === 'group') {
    outline(
      S.L.groups.find((group) => group.id === S.selection!.id)!,
      3,
      14,
    );
  } else {
    const edge = S.L.edges.find((candidate) => candidate.key === S.selection!.id)!;
    layer.append(
      el('path', {
        d: edge.d,
        fill: 'none',
        stroke: accent,
        'stroke-width': edge.style.width + 4,
        opacity: 0.25,
        'pointer-events': 'none',
      }),
    );
    const tip = (text: string) => {
      const title = el('title', {});
      title.textContent = text;
      layer.lastElementChild!.append(title);
    };
    midHandles(edge).forEach((point, index) => {
      handle(point.x, point.y, 'mid', index, 'ring');
      tip('drag to add a bend');
    });
    edge.via.forEach((point, index) => {
      handle(point.x, point.y, 'via', index);
      tip('drag to move · right-click or double-click to remove');
    });
    handle(edge.start.x, edge.start.y, 'end', 0, 'square');
    tip('drag to pick a side · right-click to reset');
    handle(edge.end.x, edge.end.y, 'end', 1, 'square');
    tip('drag to pick a side · right-click to reset');
  }
  svg.append(layer);
}
