import { zoomable } from '../zoom.ts';
import { watchFigures } from './watch.ts';

/**
 * Pan and zoom for figures rendered with `zoom`: every
 * `[data-zoom] > .yuhwa-view` becomes a viewer (drag, Ctrl/⌘ + wheel, pinch,
 * double-click, `+` `-` `0`, buttons and full screen). The figure's
 * `data-zoom` value, when set, is the viewer's height. Figures added later by
 * client-side navigation, and figures whose viewer a framework threw away on
 * hydration, get one too.
 *
 * `make` is the viewer and `watch` the figure watcher; `zoomScript` passes
 * both in as arguments, so the string needs no imports.
 */
export function installZoom(make: typeof zoomable = zoomable, watch: typeof watchFigures = watchFigures): void {
  watch('__yuhwaZoom', () => {
    document.querySelectorAll<HTMLElement>('[data-zoom] > .yuhwa-view').forEach((view) => {
      // a live viewer keeps its stage; hydration may have replaced the children
      const live = (view as any).yuhwaZoom && view.querySelector(':scope > .yuhwa-zoom-stage');
      if (live) {
        return;
      }
      const height = view.parentElement?.getAttribute('data-zoom');
      make(view, { height: height || undefined });
    });
  });
}

/**
 * The same code as a string, for an inline `<script>` or a site's `head`.
 * Squeezed: no blank lines (they would end a Markdown HTML block), and none of
 * the code's strings hold two spaces in a row.
 */
export const zoomScript: string = `(${installZoom})(${zoomable}, ${watchFigures});`
  .replace(/\s*\n\s*/g, '\n')
  .replace(/[ \t]{2,}/g, ' ');
