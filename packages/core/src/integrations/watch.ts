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
  const flags = window as unknown as Record<string, boolean>;
  if (flags[flag]) {
    return;
  }
  flags[flag] = true;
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
    if (records.some((record) => [...record.addedNodes].some((node) => node.nodeType === 1))) {
      later();
    }
  }).observe(document, { childList: true, subtree: true });
}
