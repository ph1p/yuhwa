/**
 * Pan and zoom for a rendered diagram: drag to move, Ctrl/⌘ + wheel or a
 * pinch to zoom, double-click to zoom in, buttons in the corner, keys
 * `+` `-` `0` and the arrows, and full screen.
 *
 *   zoomable(document.querySelector('figure.yuhwa'), { height: '480px' })
 *
 * `zoomable` is self-contained on purpose: no imports and no module-level
 * helpers, so `String(zoomable)` can be inlined into a page as a script
 * (`yuhwa/zoom`'s `zoomScript`, `yuhwa render -o x.html`, `yuhwa serve`'s
 * `/view` routes).
 */

export interface ZoomOptions {
  /** smallest zoom (default 1: the fitted diagram) */
  min?: number;
  /** largest zoom (default 8) */
  max?: number;
  /** fixed viewport height (any CSS length); the diagram is fitted inside it */
  height?: string;
  /**
   * zoom with the plain wheel. Off by default, so the page still scrolls:
   * then Ctrl/⌘ + wheel and trackpad pinches zoom, and the plain wheel pans
   * only while zoomed in. Always on in full screen.
   */
  wheel?: boolean;
  /** the buttons in the corner (default `true`) */
  controls?: boolean;
}

export interface Zoomer {
  /** current zoom, 1 = fitted */
  readonly scale: number;
  /** zoom by `factor` around a point in the element (default: its centre) */
  zoom(factor: number, at?: { x: number; y: number }): void;
  /** back to the fitted view */
  reset(): void;
  /** remove the viewer and put the diagram back as it was */
  destroy(): void;
}

/** Make the diagram inside `host` pannable and zoomable. Calling it again replaces the earlier viewer. */
export function zoomable(host: HTMLElement, opts: ZoomOptions = {}): Zoomer {
  (host as any).yuhwaZoom?.destroy();
  const doc = host.ownerDocument;
  const win = doc.defaultView ?? window;
  if (!doc.getElementById('yuhwa-zoom-css')) {
    const css = doc.createElement('style');
    css.id = 'yuhwa-zoom-css';
    css.textContent = `
.yuhwa-zoom{position:relative;display:block;overflow:hidden;touch-action:pan-x pan-y;-webkit-user-select:none;user-select:none;outline:none}
.yuhwa-zoom:focus-visible{box-shadow:0 0 0 2px Highlight}
.yuhwa-zoom[data-zoomed]{cursor:grab;touch-action:none}
.yuhwa-zoom[data-dragging]{cursor:grabbing}
.yuhwa-zoom-stage{transform-origin:0 0}
.yuhwa-zoom-stage.yuhwa-zoom-anim{transition:transform .18s ease-out}
.yuhwa-zoom-fixed .yuhwa-zoom-stage,.yuhwa-zoom:fullscreen .yuhwa-zoom-stage{height:100%;display:flex;align-items:center;justify-content:center}
.yuhwa-zoom-fixed .yuhwa-zoom-stage :is(svg,img,canvas),.yuhwa-zoom:fullscreen .yuhwa-zoom-stage :is(svg,img,canvas){max-width:100%;max-height:100%;width:auto;height:auto}
.yuhwa-zoom:fullscreen{background:var(--yuhwa-zoom-bg,Canvas)}
.yuhwa-zoom-stage img{-webkit-user-drag:none}
.yuhwa-zoom-bar{position:absolute;top:8px;right:8px;display:flex;align-items:center;gap:2px;padding:3px;border-radius:8px;background:color-mix(in srgb,Canvas 86%,transparent);box-shadow:0 1px 4px rgba(0,0,0,.18);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);opacity:0;transition:opacity .15s;font:500 12px/1 system-ui,sans-serif;color:CanvasText;cursor:default}
.yuhwa-zoom:hover .yuhwa-zoom-bar,.yuhwa-zoom:focus-within .yuhwa-zoom-bar,.yuhwa-zoom[data-zoomed] .yuhwa-zoom-bar{opacity:1}
@media (hover:none){.yuhwa-zoom-bar{opacity:1}}
.yuhwa-zoom-bar button{all:unset;box-sizing:border-box;min-width:28px;height:28px;padding:0 6px;display:grid;place-items:center;border-radius:6px;cursor:pointer;font-variant-numeric:tabular-nums}
.yuhwa-zoom-bar button:hover{background:color-mix(in srgb,CanvasText 10%,transparent)}
.yuhwa-zoom-bar button:focus-visible{outline:2px solid Highlight}
.yuhwa-zoom-bar button:disabled{opacity:.35;cursor:default;background:none}
.yuhwa-zoom-hint{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);padding:5px 10px;border-radius:6px;background:rgba(20,20,20,.78);color:#fff;font:12px/1.3 system-ui,sans-serif;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .2s}
.yuhwa-zoom-hint[data-show]{opacity:1}
@media (prefers-reduced-motion:reduce){.yuhwa-zoom-stage.yuhwa-zoom-anim,.yuhwa-zoom-hint,.yuhwa-zoom-bar{transition:none}}`;
    doc.head.append(css);
  }

  const min = opts.min ?? 1;
  const max = Math.max(opts.max ?? 8, min);
  let s = 1;
  let x = 0;
  let y = 0;

  const addedTabIndex = !host.hasAttribute('tabindex');
  const oldHeight = host.style.height;
  host.classList.add('yuhwa-zoom');
  if (opts.height) {
    host.classList.add('yuhwa-zoom-fixed');
    host.style.height = opts.height;
  }
  if (addedTabIndex) {
    host.tabIndex = 0;
  }

  const stage = doc.createElement('div');
  stage.className = 'yuhwa-zoom-stage';
  stage.append(...host.childNodes);
  host.append(stage);

  const icon = (d: string) =>
    `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const button = (label: string, html: string, onClick: () => void) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = html;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  };
  const bar = doc.createElement('div');
  bar.className = 'yuhwa-zoom-bar';
  const minus = button('Zoom out (−)', icon('M3.5 8h9'), () => zoom(1 / 1.5, undefined, true));
  const pct = button('Reset zoom (0)', '100%', () => reset());
  const plus = button('Zoom in (+)', icon('M3.5 8h9M8 3.5v9'), () => zoom(1.5, undefined, true));
  bar.append(minus, pct, plus);
  const canFullscreen = !!(doc.fullscreenEnabled && host.requestFullscreen);
  if (canFullscreen) {
    bar.append(
      button('Full screen', icon('M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10'), () =>
        doc.fullscreenElement === host ? doc.exitFullscreen() : host.requestFullscreen().catch(() => {}),
      ),
    );
  }
  if (opts.controls !== false) {
    host.append(bar);
  }

  const hint = doc.createElement('div');
  hint.className = 'yuhwa-zoom-hint';
  hint.setAttribute('aria-hidden', 'true');
  hint.textContent = /Mac|iP/.test(win.navigator.platform) ? 'Pinch or ⌘ + scroll to zoom' : 'Ctrl + scroll to zoom';
  host.append(hint);
  let hintTimer = 0;
  const showHint = () => {
    hint.setAttribute('data-show', '');
    win.clearTimeout(hintTimer);
    hintTimer = win.setTimeout(() => hint.removeAttribute('data-show'), 1400);
  };

  // the stage fills the host, so at zoom s it may move by (1 - s) * size and no further
  const apply = (animate = false) => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    const ex = w - w * s;
    const ey = h - h * s;
    x = Math.min(Math.max(x, Math.min(0, ex)), Math.max(0, ex));
    y = Math.min(Math.max(y, Math.min(0, ey)), Math.max(0, ey));
    stage.classList.toggle('yuhwa-zoom-anim', animate);
    stage.style.transform = s === 1 && !x && !y ? '' : `translate(${x}px, ${y}px) scale(${s})`;
    host.toggleAttribute('data-zoomed', s > 1.001);
    // only on change: a new text node on every frame wakes page-wide MutationObservers
    const label = `${Math.round(s * 100)}%`;
    if (pct.textContent !== label) {
      pct.textContent = label;
    }
    minus.disabled = s <= min + 1e-3;
    plus.disabled = s >= max - 1e-3;
  };
  const zoom = (factor: number, at?: { x: number; y: number }, animate = false) => {
    const p = at ?? { x: host.clientWidth / 2, y: host.clientHeight / 2 };
    const next = Math.min(max, Math.max(min, s * factor));
    x = p.x - ((p.x - x) * next) / s;
    y = p.y - ((p.y - y) * next) / s;
    s = next;
    apply(animate);
  };
  const reset = (animate = true) => {
    s = 1;
    x = y = 0;
    apply(animate);
  };
  const local = (e: { clientX: number; clientY: number }) => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onWheel = (e: WheelEvent) => {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? host.clientHeight : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    if (e.ctrlKey || e.metaKey || opts.wheel || doc.fullscreenElement === host) {
      e.preventDefault();
      // trackpad pinches arrive as small ctrl+wheel steps, mouse wheels as big ones
      zoom(Math.exp(-dy * (Math.abs(dy) < 50 ? 0.01 : 0.002)), local(e));
    } else if (s > 1.001) {
      const ox = x;
      const oy = y;
      x -= dx;
      y -= dy;
      apply();
      // at the edge the page scrolls on
      if (x !== ox || y !== oy) {
        e.preventDefault();
      }
    } else if (Math.abs(dy) > Math.abs(dx)) {
      showHint();
    }
  };

  // pointers: one drags (when zoomed in), two pinch
  const points = new Map<number, { x: number; y: number }>();
  let pinch: { d: number; x: number; y: number } | null = null;
  let moved = 0;
  const pinchState = () => {
    const [a, b] = [...points.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const onDown = (e: PointerEvent) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || bar.contains(e.target as Node)) {
      return;
    }
    if (points.size === 0) {
      moved = 0;
    }
    points.set(e.pointerId, local(e));
    if (points.size === 2) {
      pinch = pinchState();
      for (const id of points.keys()) {
        host.setPointerCapture?.(id);
      }
    } else if (points.size === 1 && s > 1.001) {
      host.setPointerCapture?.(e.pointerId);
      host.setAttribute('data-dragging', '');
    }
  };
  const onMove = (e: PointerEvent) => {
    const last = points.get(e.pointerId);
    if (!last) {
      return;
    }
    const p = local(e);
    points.set(e.pointerId, p);
    if (points.size >= 2 && pinch) {
      const now = pinchState();
      x += now.x - pinch.x;
      y += now.y - pinch.y;
      zoom(now.d / pinch.d, now);
      moved += Math.abs(now.d - pinch.d) + Math.abs(now.x - pinch.x) + Math.abs(now.y - pinch.y);
      pinch = now;
    } else if (host.hasAttribute('data-dragging')) {
      x += p.x - last.x;
      y += p.y - last.y;
      moved += Math.abs(p.x - last.x) + Math.abs(p.y - last.y);
      apply();
    }
  };
  const onUp = (e: PointerEvent) => {
    points.delete(e.pointerId);
    pinch = points.size >= 2 ? pinchState() : null;
    if (points.size === 0) {
      host.removeAttribute('data-dragging');
    }
  };
  // a drag over a linked node must not follow the link
  const onClick = (e: MouseEvent) => {
    if (moved > 4 && !bar.contains(e.target as Node)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const onDblClick = (e: MouseEvent) => {
    if (bar.contains(e.target as Node)) {
      return;
    }
    e.preventDefault();
    if (s >= max - 1e-3) {
      reset();
    } else {
      zoom(2, local(e), true);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== host || e.altKey || e.ctrlKey || e.metaKey) {
      return;
    }
    const step = 60;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (e.key === '+' || e.key === '=') {
      zoom(1.5, undefined, true);
    } else if (e.key === '-' || e.key === '_') {
      zoom(1 / 1.5, undefined, true);
    } else if (e.key === '0') {
      reset();
    } else if (moves[e.key] && s > 1.001) {
      const ox = x;
      const oy = y;
      x += moves[e.key][0];
      y += moves[e.key][1];
      apply(true);
      if (x === ox && y === oy) {
        return;
      }
    } else {
      return;
    }
    e.preventDefault();
  };
  const onDragStart = (e: Event) => e.preventDefault();
  // one signal removes every listener in destroy()
  const off = new AbortController();
  const signal = off.signal;
  host.addEventListener('wheel', onWheel, { passive: false, signal });
  host.addEventListener('pointerdown', onDown, { signal });
  host.addEventListener('pointermove', onMove, { signal });
  host.addEventListener('pointerup', onUp, { signal });
  host.addEventListener('pointercancel', onUp, { signal });
  host.addEventListener('click', onClick, { capture: true, signal });
  host.addEventListener('dblclick', onDblClick, { signal });
  host.addEventListener('keydown', onKey, { signal });
  host.addEventListener('dragstart', onDragStart, { signal });
  doc.addEventListener('fullscreenchange', () => reset(false), { signal });
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => apply());
  resize?.observe(host);
  apply();

  const api: Zoomer = {
    get scale() {
      return s;
    },
    zoom: (factor, at) => zoom(factor, at, true),
    reset: () => reset(),
    destroy() {
      off.abort();
      resize?.disconnect();
      win.clearTimeout(hintTimer);
      bar.remove();
      hint.remove();
      // only when the stage is still ours: a framework may have replaced it
      if (stage.parentNode === host) {
        host.append(...stage.childNodes);
        stage.remove();
      }
      host.classList.remove('yuhwa-zoom', 'yuhwa-zoom-fixed');
      host.removeAttribute('data-zoomed');
      host.removeAttribute('data-dragging');
      host.style.height = oldHeight;
      if (addedTabIndex) {
        host.removeAttribute('tabindex');
      }
      delete (host as any).yuhwaZoom;
    },
  };
  (host as any).yuhwaZoom = api;
  return api;
}

/**
 * The `height` of a `zoom` flag or attribute: empty means the diagram's own
 * height, a bare number means pixels, anything else is a CSS length.
 */
export function zoomHeight(value: string | number | boolean | null | undefined): string | undefined {
  const height = typeof value === 'boolean' ? undefined : String(value ?? '').trim();
  if (!height || height === 'true') {
    return undefined;
  }
  return /^\d+(\.\d+)?$/.test(height) ? `${height}px` : height;
}
