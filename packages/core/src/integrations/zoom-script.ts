import { zoomable } from '../zoom.ts';

/**
 * Pan and zoom for figures rendered with `zoom`: every
 * `[data-zoom] > .yuhwa-view` becomes a viewer (drag, Ctrl/⌘ + wheel, pinch,
 * double-click, `+` `-` `0`, buttons and full screen). The figure's
 * `data-zoom` value, when set, is the viewer's height. A MutationObserver
 * picks up figures added later by client-side navigation, and figures whose
 * viewer a framework threw away on hydration. It watches `document`, not
 * `<html>`, because hydration can replace the `<html>` element.
 *
 * `make` is the viewer itself; `zoomScript` passes it in as an argument, so
 * the string needs no imports.
 */
export function installZoom(make: typeof zoomable = zoomable): void {
  const w = window as unknown as { __yuhwaZoom?: boolean };
  if (w.__yuhwaZoom) return;
  w.__yuhwaZoom = true;
  const attach = (): void => {
    document.querySelectorAll<HTMLElement>('[data-zoom] > .yuhwa-view').forEach((view) => {
      // a live viewer keeps its stage; hydration may have replaced the children
      const live = (view as any).yuhwaZoom && view.querySelector(':scope > .yuhwa-zoom-stage');
      if (live) return;
      const h = view.parentElement?.getAttribute('data-zoom');
      make(view, { height: h || undefined });
    });
  };
  let queued = false;
  const later = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      attach();
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach, { once: true });
  else attach();
  addEventListener('load', later);
  addEventListener('pageshow', later);
  // only added elements can bring a new figure or a replaced view; skip text churn
  new MutationObserver((records) => {
    if (records.some((r) => [...r.addedNodes].some((n) => n.nodeType === 1))) later();
  }).observe(document, { childList: true, subtree: true });
}

/**
 * The same code as a string, for an inline `<script>` or a site's `head`.
 * Squeezed: no blank lines (they would end a Markdown HTML block), and none of
 * the code's strings hold two spaces in a row.
 */
export const zoomScript: string = `(${installZoom})(${zoomable});`
  .replace(/\s*\n\s*/g, '\n')
  .replace(/[ \t]{2,}/g, ' ');
