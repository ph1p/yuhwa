/** Zoom: fit, steps and the svg's on-screen size. */
import { stage, svgEl, zoomFit } from './dom.ts';
import { laidPanel, S, type Sel } from './state.ts';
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

/** the svg's on-screen size: the zoom, or fit; a drag keeps the size it started with */
export function sizeSvg(svg: SVGSVGElement): void {
  const bounds = S.L.bounds;
  const scale = S.zoom || fitScale();
  if (S.frozen) {
    svg.setAttribute('viewBox', S.frozen.viewBox);
    svg.setAttribute('width', String(S.frozen.w));
    svg.setAttribute('height', String(S.frozen.h));
  } else {
    svg.setAttribute('width', String(Math.round(bounds.w * scale)));
    svg.setAttribute('height', String(Math.round(bounds.h * scale)));
  }
  zoomFit.textContent = `${Math.round((S.frozen ? S.frozen.w / bounds.w : scale) * 100)}%`;
  zoomFit.title = S.zoom ? 'Fit to view (⌘0)' : 'Fitted to view';
}

/**
 * Zoom to `zoom` (0 = fit) keeping the diagram point under `at` (a pointer, or the
 * stage's centre) where it is. Only resizes the svg: no re-layout per wheel tick.
 */
export function setZoom(zoom: number, at?: { clientX: number; clientY: number }): void {
  const svg = svgEl();
  if (!svg || S.frozen) {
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
