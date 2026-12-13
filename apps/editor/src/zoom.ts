/** Zoom: fit, steps and the svg's on-screen size. */
import { stage, svgEl, zoomFit } from './dom.ts';
import type { Box, Point } from 'yuhwa';
import { laidPanel, S, type DragViewport, type Sel } from './state.ts';
import { drawOverlay } from './overlay.ts';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const fitScale = () => {
  const bounds = S.L.bounds;
  return Math.min(
    1.5,
    Math.max(0.2, Math.min((stage.clientWidth - 48) / bounds.w, (stage.clientHeight - 48) / bounds.h)),
  );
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
  const bounds = S.L.bounds;
  const scale = S.zoom || fitScale();
  svg.setAttribute('width', String(Math.round(bounds.w * scale)));
  svg.setAttribute('height', String(Math.round(bounds.h * scale)));
  zoomFit.textContent = `${Math.round(scale * 100)}%`;
  zoomFit.title = S.zoom ? 'Fit to view (⌘0)' : 'Fitted to view';
}

/**
 * Zoom to `zoom` (0 = fit) keeping the diagram point under `at` (a pointer, or the
 * stage's centre) where it is. Only resizes the svg: no re-layout per wheel tick.
 */
export function setZoom(zoom: number, at?: { clientX: number; clientY: number }): void {
  const svg = svgEl();
  if (!svg || S.drag) {
    return;
  }
  const next = zoom ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) : 0;
  if (next === S.zoom) {
    return;
  }
  const stageRect = stage.getBoundingClientRect();
  const anchorX = at?.clientX ?? stageRect.left + stageRect.width / 2;
  const anchorY = at?.clientY ?? stageRect.top + stageRect.height / 2;
  const before = svg.getBoundingClientRect();
  const fractionX = (anchorX - before.left) / before.width;
  const fractionY = (anchorY - before.top) / before.height;
  S.zoom = next;
  sizeSvg(svg);
  svg.querySelector(':scope > .overlay')?.remove();
  drawOverlay(svg);
  if (!S.zoom) {
    return;
  }
  const after = svg.getBoundingClientRect();
  stage.scrollLeft += after.left + fractionX * after.width - anchorX;
  stage.scrollTop += after.top + fractionY * after.height - anchorY;
}

export function exists(selection: NonNullable<Sel>): boolean {
  if (selection.kind === 'node') {
    return S.L.nodes.has(selection.id);
  }
  if (selection.kind === 'group') {
    return S.L.groups.some((group) => group.id === selection.id);
  }
  if (selection.kind === 'panel') {
    return !!laidPanel(selection);
  }
  return S.L.edges.some((edge) => edge.key === selection.id);
}

/** the svg's on-screen scale: 1 is its natural size */
export function currentScale(): number {
  const svg = svgEl();
  return svg ? svg.width.baseVal.value / S.L.bounds.w : 1;
}
