/** The canvas overlay: selection outline, handles and tips drawn over the svg. */
import { midHandles } from './drag.ts';
import { spacingPaths, type Spacing } from './spacing.ts';
import { laidPanel, S } from './state.ts';

const NS = 'http://www.w3.org/2000/svg';
function el(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    e.setAttribute(k, String(v));
  }
  return e;
}

let accentColor = '';
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => (accentColor = ''));

export function drawOverlay(svg: SVGSVGElement): void {
  if (!S.selection && !S.selectedNodes.size && !S.spacing) {
    return;
  }
  const g = el('g', { class: 'overlay' });
  // handles keep their on-screen size at any zoom
  const width = svg.viewBox.baseVal.width;
  const k = width / (svg.width.baseVal.value || width);
  const accent = (accentColor ||=
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2563eb');
  const feedback = S.drag?.feedback;
  if (feedback && !feedback.atOrigin) {
    const { x, y, w: width, h: height } = feedback.origin;
    g.append(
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
        'stroke-dasharray': `${4 * k} ${3 * k}`,
        'vector-effect': 'non-scaling-stroke',
        'pointer-events': 'none',
      }),
    );
    for (const { from, to } of feedback.guides) {
      g.append(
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
  if (S.spacing) {
    const pad = Number(S.diagram.settings.padding ?? 24);
    // a group's gap also spaces its ranks
    const kinds: Spacing[] =
      S.spacing.kind === 'gap' && S.spacing.group ? [S.spacing, { ...S.spacing, kind: 'rank-gap' }] : [S.spacing];
    for (const d of kinds.flatMap((s) => spacingPaths(S.L, s, pad))) {
      g.append(
        el('path', {
          d,
          'fill-rule': 'evenodd',
          fill: accent,
          'fill-opacity': 0.22,
          stroke: accent,
          'stroke-width': k,
          'stroke-dasharray': `${3 * k} ${2 * k}`,
          'pointer-events': 'none',
        }),
      );
    }
  }
  const outline = (b: { x: number; y: number; w: number; h: number }, pad: number, rx: number) =>
    g.append(
      el('rect', {
        x: b.x - pad,
        y: b.y - pad,
        width: b.w + 2 * pad,
        height: b.h + 2 * pad,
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
    svg.append(g);
    return;
  }
  const handle = (x: number, y: number, kind: string, i: number, shape: 'circle' | 'square' | 'ring' = 'circle') => {
    const common = { 'data-handle': kind, 'data-i': i, stroke: accent, 'stroke-width': 1.5 * k, style: 'cursor:move' };
    if (shape === 'square') {
      g.append(
        el('rect', { x: x - 5 * k, y: y - 5 * k, width: 10 * k, height: 10 * k, rx: 2 * k, fill: '#fff', ...common }),
      );
    } else {
      g.append(
        el('circle', {
          cx: x,
          cy: y,
          r: (shape === 'ring' ? 4 : 5.5) * k,
          fill: shape === 'ring' ? '#fff' : accent,
          ...common,
        }),
      );
    }
  };
  if (S.selection.kind === 'node') {
    const n = S.L.nodes.get(S.selection.id)!;
    outline(n, 4, 6);
    handle(n.x + n.w + 4, n.y + n.h + 4, 'resize', 0, 'square');
  } else if (S.selection.kind === 'panel') {
    const p = laidPanel(S.selection)!;
    outline(p.box, 3, 12);
    handle(p.box.x + p.box.w + 3, p.box.y + p.box.h + 3, 'resize', 0, 'square');
    const size = g.lastElementChild!;
    size.setAttribute('style', 'cursor:nwse-resize');
    const tip = el('title', {});
    tip.textContent = 'drag to set the smallest frame size · double-click to reset';
    size.append(tip);
    // the plugin's handles: drag one to nudge that part, double-click to reset it
    p.handles.forEach((h, i) => {
      const moved = !!S.diagram.layout.panels?.[p.decl.id]?.parts?.[h.part];
      handle(h.x, h.y, 'part', i, moved ? 'circle' : 'ring');
      const last = g.lastElementChild!;
      const t = el('title', {});
      t.textContent = `${h.title ?? h.part}${moved ? ' · double-click to reset' : ''}`;
      last.append(t);
      last.setAttribute('style', `cursor:${h.axis === 'x' ? 'ew-resize' : h.axis === 'y' ? 'ns-resize' : 'move'}`);
    });
  } else if (S.selection.kind === 'group') {
    outline(
      S.L.groups.find((x) => x.id === S.selection!.id)!,
      3,
      14,
    );
  } else {
    const e = S.L.edges.find((x) => x.key === S.selection!.id)!;
    g.append(
      el('path', {
        d: e.d,
        fill: 'none',
        stroke: accent,
        'stroke-width': e.style.width + 4,
        opacity: 0.25,
        'pointer-events': 'none',
      }),
    );
    const tip = (text: string) => {
      const t = el('title', {});
      t.textContent = text;
      g.lastElementChild!.append(t);
    };
    midHandles(e).forEach((p, i) => {
      handle(p.x, p.y, 'mid', i, 'ring');
      tip('drag to add a bend');
    });
    e.via.forEach((p, i) => {
      handle(p.x, p.y, 'via', i);
      tip('drag to move · right-click or double-click to remove');
    });
    handle(e.start.x, e.start.y, 'end', 0, 'square');
    tip('drag to pick a side · right-click to reset');
    handle(e.end.x, e.end.y, 'end', 1, 'square');
    tip('drag to pick a side · right-click to reset');
  }
  svg.append(g);
}
