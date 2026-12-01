/**
 * Runs `attach` once the page is parsed, and again (batched to one frame)
 * whenever elements are added, the page loads or comes back from the
 * back/forward cache. Client-side navigation and hydration bring new figures
 * this way. It watches `document`, not `<html>`, because hydration can replace
 * the `<html>` element. `flag` on `window` makes a second install a no-op.
 *
 * Self-contained: `zoomScript` inlines its source, so it may not use imports.
 */
export function watchFigures(flag: string, attach: () => void): void {
  const w = window as unknown as Record<string, boolean>;
  if (w[flag]) {
    return;
  }
  w[flag] = true;
  let queued = false;
  const later = (): void => {
    if (queued) {
      return;
    }
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      attach();
    });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach, { once: true });
  } else {
    attach();
  }
  addEventListener('load', later);
  addEventListener('pageshow', later);
  // only added elements can bring a new figure; skip text churn
  new MutationObserver((records) => {
    if (records.some((r) => [...r.addedNodes].some((n) => n.nodeType === 1))) {
      later();
    }
  }).observe(document, { childList: true, subtree: true });
}
