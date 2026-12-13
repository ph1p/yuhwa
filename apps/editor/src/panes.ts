/** Resizable and foldable side panes, with their sizes kept in local storage. */
import { $, diagBox } from './dom.ts';
import { app, S } from './state.ts';

/** a drag handle that reports the pointer's position; sizes survive a reload */
function splitter(className: string, place: (handle: HTMLElement) => void, apply: (event: PointerEvent) => void) {
  const handle = document.createElement('div');
  handle.className = `split ${className}`;
  handle.setAttribute('role', 'separator');
  place(handle);
  handle.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('dragging');
    const release = () => {
      handle.classList.remove('dragging');
      handle.removeEventListener('pointermove', apply);
      handle.removeEventListener('pointerup', release);
      handle.removeEventListener('pointercancel', release);
      savePanes();
      if (!S.zoom && S.diagram) {
        app.rebuild(false);
      }
    };
    handle.addEventListener('pointermove', apply);
    handle.addEventListener('pointerup', release);
    handle.addEventListener('pointercancel', release);
  });
}
const mainEl = $('main');
const leftEl = $('#left');
type Sidebar = 'source' | 'inspector';
let panes: { left?: number; diag?: number; folded?: Sidebar[]; compact?: Sidebar } = {};
try {
  panes = JSON.parse(localStorage.getItem('yuhwa-panes') ?? '{}');
} catch {
  // stay with the default sizes
}

const compactLayout = matchMedia('(max-width: 820px)');
const sidebars = [
  { id: 'source', pane: leftEl, button: $<HTMLButtonElement>('#toggle-source') },
  { id: 'inspector', pane: $('#inspector'), button: $<HTMLButtonElement>('#toggle-inspector') },
] as const;

function savePanes() {
  try {
    localStorage.setItem('yuhwa-panes', JSON.stringify(panes));
  } catch {
    // sizes just are not kept
  }
}

function syncSidebars() {
  for (const { id, pane, button } of sidebars) {
    const open = compactLayout.matches ? panes.compact === id : !panes.folded?.includes(id);
    const restoreFocus = !open && pane.contains(document.activeElement);
    pane.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (restoreFocus) {
      button.focus();
    }
  }
  if (!S.zoom && S.diagram && !S.drag) {
    app.rebuild(false);
  }
}

for (const { id, button } of sidebars) {
  button.onclick = () => {
    if (compactLayout.matches) {
      panes.compact = panes.compact === id ? undefined : id;
    } else {
      const folded = new Set(panes.folded);
      if (!folded.delete(id)) {
        folded.add(id);
      }
      panes.folded = [...folded];
    }
    savePanes();
    syncSidebars();
  };
}
compactLayout.addEventListener('change', syncSidebars);

const sizePanes = () => {
  if (panes.left) {
    mainEl.style.setProperty('--source-width', `${panes.left}px`);
  }
  if (panes.diag) {
    Object.assign(diagBox.style, { height: `${panes.diag}px`, maxHeight: 'none' });
  }
};
splitter(
  'split-x',
  (handle) => leftEl.append(handle),
  (event) => {
    panes.left = Math.round(
      Math.min(Math.max(event.clientX - mainEl.getBoundingClientRect().left, 220), mainEl.clientWidth / 2),
    );
    sizePanes();
  },
);
splitter(
  'split-y',
  (handle) => diagBox.before(handle),
  (event) => {
    const bottom = leftEl.getBoundingClientRect().bottom;
    panes.diag = Math.round(Math.min(Math.max(bottom - event.clientY, 40), leftEl.clientHeight - 160));
    sizePanes();
  },
);
sizePanes();
syncSidebars();
