/** Zoom: fit, steps and the svg's on-screen size. */
import { stage, svgEl, zoomFit } from './dom.ts';
import type { Box, Point } from 'yuhwa';
import { laidPanel, S, type DragViewport, type Sel } from './state.ts';
import { drawOverlay } from './overlay.ts';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const fitScale = () => {
  const B = S.L.bounds;
  return Math.min(1.5, Math.max(0.2, Math.min((stage.clientWidth - 48) / B.w, (stage.clientHeight - 48) / B.h)));
};

export function startDragViewport(svg: SVGSVGElement): DragViewport {
  const { x, y, width: w, height: h } = svg.viewBox.baseVal;
  const initial = { x, y, w, h };
  const transform = svg.getScreenCTM()!;
  const scale = transform.a;
  const frame = stage.getBoundingClientRect();
  const css = getComputedStyle(stage);
  const left = parseFloat(css.paddingLeft);
  const top = parseFloat(css.paddingTop);
  const leading = {
    x: Math.max(0, transform.e + x * scale - frame.left - stage.clientLeft + stage.scrollLeft - left),
    y: Math.max(0, transform.f + y * scale - frame.top - stage.clientTop + stage.scrollTop - top),
  };
  const trailing = {
    x: Math.max(0, stage.clientWidth - left - parseFloat(css.paddingRight) - leading.x - w * scale),
    y: Math.max(0, stage.clientHeight - top - parseFloat(css.paddingBottom) - leading.y - h * scale),
  };
  return { initial, bounds: initial, scale, leading, trailing, scrollShift: { x: 0, y: 0 } };
}

export function expandDragViewport(viewport: DragViewport, bounds: Box): Box {
  const prev = viewport.bounds;
  const x = Math.min(prev.x, bounds.x);
  const y = Math.min(prev.y, bounds.y);
  return (viewport.bounds = {
    x,
    y,
    w: Math.max(prev.x + prev.w, bounds.x + bounds.w) - x,
    h: Math.max(prev.y + prev.h, bounds.y + bounds.h) - y,
  });
}

export function sizeDragSvg(svg: SVGSVGElement, viewport: DragViewport, scroll: Point): void {
  const { initial, bounds, scale, leading, trailing } = viewport;
  const x = leading.x + (bounds.x - initial.x) * scale;
  const y = leading.y + (bounds.y - initial.y) * scale;
  const w = bounds.w * scale;
  const h = bounds.h * scale;
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const surface = document.createElement('div');
  surface.className = 'drag-surface';
  surface.style.width = `${left + w + trailing.x}px`;
  surface.style.height = `${top + h + trailing.y}px`;
  svg.style.left = `${left}px`;
  svg.style.top = `${top}px`;
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  svg.replaceWith(surface);
  surface.append(svg);
  // New space on the left or top must offset the scroll to preserve the pointer's diagram coordinate.
  const shift = { x: Math.max(0, -x), y: Math.max(0, -y) };
  stage.scrollLeft = scroll.x + shift.x - viewport.scrollShift.x;
  stage.scrollTop = scroll.y + shift.y - viewport.scrollShift.y;
  viewport.scrollShift = shift;
}

/** The SVG's on-screen size when the canvas is idle. */
export function sizeSvg(svg: SVGSVGElement): void {
  const B = S.L.bounds;
  const scale = S.zoom || fitScale();
  svg.setAttribute('width', String(Math.round(B.w * scale)));
  svg.setAttribute('height', String(Math.round(B.h * scale)));
  zoomFit.textContent = `${Math.round(scale * 100)}%`;
  zoomFit.title = S.zoom ? 'Fit to view (⌘0)' : 'Fitted to view';
}

/**
 * Zoom to `z` (0 = fit) keeping the diagram point under `at` (a pointer, or the
 * stage's centre) where it is. Only resizes the svg: no re-layout per wheel tick.
 */
export function setZoom(z: number, at?: { clientX: number; clientY: number }): void {
  const svg = svgEl();
  if (!svg || S.drag) {
    return;
  }
  const next = z ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) : 0;
  if (next === S.zoom) {
    return;
  }
  const sr = stage.getBoundingClientRect();
  const ax = at?.clientX ?? sr.left + sr.width / 2;
  const ay = at?.clientY ?? sr.top + sr.height / 2;
  const r = svg.getBoundingClientRect();
  const fx = (ax - r.left) / r.width;
  const fy = (ay - r.top) / r.height;
  S.zoom = next;
  sizeSvg(svg);
  svg.querySelector(':scope > .overlay')?.remove();
  drawOverlay(svg);
  if (!S.zoom) {
    return;
  }
  const r2 = svg.getBoundingClientRect();
  stage.scrollLeft += r2.left + fx * r2.width - ax;
  stage.scrollTop += r2.top + fy * r2.height - ay;
}

export function exists(s: NonNullable<Sel>): boolean {
  if (s.kind === 'node') {
    return S.L.nodes.has(s.id);
  }
  if (s.kind === 'group') {
    return S.L.groups.some((g) => g.id === s.id);
  }
  if (s.kind === 'panel') {
    return !!laidPanel(s);
  }
  return S.L.edges.some((e) => e.key === s.id);
}
