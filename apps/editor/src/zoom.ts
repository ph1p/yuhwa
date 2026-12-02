/** Zoom: fit, steps and the svg's on-screen size. */
import { stage, svgEl, zoomFit } from './dom.ts';
import { laidPanel, S, type Sel } from './state.ts';
import { drawOverlay } from './overlay.ts';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const fitScale = () => {
  const B = S.L.bounds;
  return Math.min(1.5, Math.max(0.2, Math.min((stage.clientWidth - 48) / B.w, (stage.clientHeight - 48) / B.h)));
};

/** the svg's on-screen size: the zoom, or fit; a drag keeps the size it started with */
export function sizeSvg(svg: SVGSVGElement): void {
  const B = S.L.bounds;
  const scale = S.zoom || fitScale();
  if (S.frozen) {
    svg.setAttribute('viewBox', S.frozen.viewBox);
    svg.setAttribute('width', String(S.frozen.w));
    svg.setAttribute('height', String(S.frozen.h));
  } else {
    svg.setAttribute('width', String(Math.round(B.w * scale)));
    svg.setAttribute('height', String(Math.round(B.h * scale)));
  }
  zoomFit.textContent = `${Math.round((S.frozen ? S.frozen.w / B.w : scale) * 100)}%`;
  zoomFit.title = S.zoom ? 'Fit to view (⌘0)' : 'Fitted to view';
}

/**
 * Zoom to `z` (0 = fit) keeping the diagram point under `at` (a pointer, or the
 * stage's centre) where it is. Only resizes the svg: no re-layout per wheel tick.
 */
export function setZoom(z: number, at?: { clientX: number; clientY: number }): void {
  const svg = svgEl();
  if (!svg || S.frozen) {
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
