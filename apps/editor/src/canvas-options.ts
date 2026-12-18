/** Canvas toggles (snap, auto-align), zoom buttons and the layout the canvas draws with. */
import { canvasMeasure, DEFAULT_PAIR, layout, type ColorScheme, type Layout } from 'yuhwa';
import { $, svgEl } from './dom.ts';
import { Drags, snapToGrid, type Snap } from './drag.ts';
import { app, S } from './state.ts';
import { currentScale, setZoom } from './zoom.ts';

export const snapInput: HTMLInputElement = $<HTMLInputElement>('#snap');
export const autoAlign: HTMLInputElement = $<HTMLInputElement>('#auto-align');
export const snap: Snap = (value, event) => snapToGrid(value, event, snapInput.checked);

/** the drag maths for the diagram as it is drawn now */
export const drags = (): Drags => new Drags(S.diagram, S.L, snap);

const darkScheme = matchMedia('(prefers-color-scheme: dark)');
/** the side of a theme pair the canvas draws: the one matching the editor's own colors */
export const canvasScheme = (): ColorScheme => (darkScheme.matches ? 'dark' : 'light');

/**
 * The layout the canvas draws. A diagram with no `theme:` gets paper or midnight,
 * as `render` gives a reader with a color scheme; exports pass `light` and get paper.
 */
export function layoutCanvas(scheme: ColorScheme = canvasScheme()): Layout {
  return layout(S.diagram, {
    theme: S.diagram.settings.theme === undefined ? DEFAULT_PAIR : undefined,
    scheme,
    measureFor: (theme) => canvasMeasure(theme.font),
    alignToGrid: autoAlign.checked,
    roundPositions: true,
  });
}

/** read the stored toggles; the defaults stay when browser storage is unavailable */
export function loadCanvasPreferences(): void {
  try {
    snapInput.checked = localStorage.getItem('yuhwa-snap') !== 'off';
    autoAlign.checked = localStorage.getItem('yuhwa-auto-align') === 'on';
  } catch {
    // Keep the default when browser storage is unavailable.
  }
}

function saveCanvasPreference(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    // The toggle also works when browser storage is unavailable.
  }
  if (svgEl()) {
    app.rebuild(false);
  }
}

snapInput.onchange = () => saveCanvasPreference('yuhwa-snap', snapInput.checked);
autoAlign.onchange = () => saveCanvasPreference('yuhwa-auto-align', autoAlign.checked);
$('#zoom-in').onclick = () => setZoom(currentScale() * 1.25);
$('#zoom-out').onclick = () => setZoom(currentScale() / 1.25);
// fit, or from fit to 100%
$('#zoom-fit').onclick = () => setZoom(S.zoom ? 0 : 1);
