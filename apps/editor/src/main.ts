import './style.css';
import {
  parse,
  layout,
  GRID,
  renderSvg,
  writeLayout,
  writePanelDrag,
  setProp,
  setSetting,
  addNode,
  groupNodes,
  removeElement,
  SETTING_VALUES,
  themeNames,
  themePair,
  DEFAULT_PAIR,
  themeSource,
  nearestKit,
  joinPath,
  KIT_FILE,
  canvasMeasure,
  TABLE_KINDS,
  type TableKind,
  registry,
  svgToCanvas,
  loadFonts,
  type Point,
  type Target,
} from 'yuhwa';
import { SourceTyping, SaveQueue } from './editing.ts';
import { importFiles, importText } from './importers.ts';
import { TEMPLATES } from './templates.ts';
import releaseReadiness from '../../docs/public/examples/release-readiness/main.yu?raw';
import releaseWorkboard from '../../docs/public/examples/release-readiness/workboard.yu?raw';
import { SNIPPETS } from './snippets.ts';
import { attachLsp } from './lsp.ts';
import { enterEdit, closeIndent, shiftLines, type KeyEdit } from 'yuhwa/lsp';
import { Drags, snapToGrid, type Move, type Snap } from './drag.ts';
import {
  $,
  b64decode,
  b64encode,
  curveSel,
  diagBox,
  dirSel,
  insertSel,
  saveBtn,
  stage,
  status,
  summaryEl,
  svgEl,
  ta,
  tabsEl,
  templateSel,
  themeSel,
  toSvg,
} from './dom.ts';
import { app, histories, laidPanel, MAIN, panelDecl, S, type Sel, selKey, serverMode } from './state.ts';
import { exists, expandDragViewport, setZoom, sizeDragSvg, sizeSvg, startDragViewport } from './zoom.ts';
import { drawOverlay } from './overlay.ts';
import { editLabelInline } from './inspector/fields.ts';
import { renderInspector } from './inspector.ts';
import { vscodeHost, type HostMessage } from './vscode.ts';

const snapInput = $<HTMLInputElement>('#snap');
const autoAlign = $<HTMLInputElement>('#auto-align');
const snap: Snap = (v, e) => snapToGrid(v, e, snapInput.checked);

// function declarations are hoisted, so the hooks are in place before any module calls them
Object.assign(app, { rebuild, commit, commitLayout, deleteSelection, groupSelection, addNodeAt });

const SAMPLE = `title: Hello yuhwa
direction: right

.svc [#3b82f6]

user "You" [shape: circle, purple]

group app "Your app" {
  web "Web app" .svc [sub: "Next.js"]
  api "API" .svc
}
db "Database" [shape: cylinder, #f59e0b]

user -> web: visits
web -> api
api -> db: SQL

// Drag boxes, edges and labels in the preview.
// Positions are written to the layout block below.
`;

let undoStack: string[] = [];
let redoStack: string[] = [];

/** the kit `yuhwa edit` found on disk, relative to the main file; the browser editor looks among its tabs */
let diskKit: string | undefined;
/** the theme select's last option */
const CUSTOMIZE = '\u0000customize';

/** the kit the open file shares: the nearest `yuhwa.kit.yu` tab, none for the kit itself */
function kitFile(): string | undefined {
  if (diskKit && diskKit in S.files) {
    return diskKit === S.current ? undefined : diskKit;
  }
  return nearestKit(S.current, (path) => path in S.files);
}

function layoutCanvas() {
  return layout(S.diagram, {
    measureFor: (t) => canvasMeasure(t.font),
    alignToGrid: autoAlign.checked,
    roundPositions: true,
  });
}

function rebuild(reparse = true) {
  if (reparse) {
    const kit = kitFile();
    S.diagram = parse(S.source, {
      file: S.current,
      resolve: (path) => (path === S.current ? S.source : S.files[path]),
      kit: kit && importPath(kit),
    });
  }
  S.L = layoutCanvas();
  const drag = S.drag;
  const viewport = drag && (drag.moved ? expandDragViewport(drag.viewport, S.L.bounds) : drag.viewport.bounds);
  const scroll = { x: stage.scrollLeft, y: stage.scrollTop };
  const drawn = renderSvg(S.diagram, S.L, {
    interactive: true,
    idPrefix: 'ed',
    snapGrid: snapInput.checked || autoAlign.checked ? GRID : undefined,
    viewport: viewport ?? undefined,
  });
  stage.innerHTML = drawn;
  const empty = !S.diagram.nodes.size && !S.diagram.panels.length && !S.diagram.settings.title;
  stage.classList.toggle('is-empty', empty);
  if (empty) {
    const hint = document.createElement('p');
    hint.className = 'empty-hint';
    hint.textContent = isKitFile(S.current)
      ? 'This is the kit: every diagram in its folder and below shares its themes, classes, variables, components and settings. Open a diagram tab to see them.'
      : Object.keys(S.diagram.classes).length
        ? 'Nothing to draw yet: this file only defines classes. Import it from another file, or add a node.'
        : 'Nothing to draw yet. Type a line like  a -> b  or pick something from Add. Double-click the canvas for a new node.';
    stage.append(hint);
  }
  const svg = svgEl()!;
  if (drag) {
    sizeDragSvg(svg, drag.viewport, scroll);
  } else {
    sizeSvg(svg);
  }
  if (S.selection && !exists(S.selection)) {
    S.selection = null;
  }
  for (const id of S.selectedNodes) {
    if (!S.L.nodes.has(id)) {
      S.selectedNodes.delete(id);
    }
  }
  collapseNodeSelection();
  drawOverlay(svg);
  if (reparse) {
    // web fonts the page declares load on first use; `loadingdone` redraws
    void loadFonts(drawn);
    lsp.sync();
    showDiagnostics();
    syncToolbar();
  }
  // the inspector only changes with the selection or its source, not while
  // dragging or typing elsewhere
  const shown = S.selectedNodes.size ? JSON.stringify([...S.selectedNodes]) : selKey(S.selection);
  if (reparse || shown !== inspected) {
    const lines = selLines(S.selection);
    // shade the selection's source; scroll to it only when the selection changed
    lsp.mark(lines, shown !== inspected);
    const key = inspectorKey(lines);
    if (shown !== inspected || !key || key !== inspectedSource) {
      renderInspector();
    }
    inspected = shown;
    inspectedSource = key;
  }
}
let inspected = '';
let inspectedSource = '';

/** what the selection's inspector shows, as text; '' when it must always be rebuilt */
function inspectorKey(lines: [number, number] | null): string {
  if (!S.selection || !lines) {
    return '';
  }
  const text = S.source
    .split('\n')
    .slice(lines[0], lines[1] + 1)
    .join('\n');
  return [text, JSON.stringify(S.diagram.layout), Object.keys(S.diagram.classes).join()].join('\n\0');
}

/** a panel's place among the drawn panels with its id */
function panelIndex(element: Element, id: string): number {
  const all = svgEl()?.querySelectorAll(`[data-panel="${CSS.escape(id)}"]`) ?? [];
  return [...all].indexOf(element);
}

/** the 0-based line of the `}` closing a block opened on `line` (or `line` itself) */
function blockEnd(line: number): number {
  const lines = S.source.split('\n');
  let depth = 0;
  for (let i = line; i < lines.length; i++) {
    for (const char of lines[i].replace(/"[^"]*"/g, '')) {
      if (char === '{') {
        depth++;
      } else if (char === '}' && --depth === 0) {
        return i;
      }
    }
    if (!depth) {
      return line;
    }
  }
  return line;
}

/** 0-based source lines of an element of the open file, null when it has none (imported) */
function selLines(selection: Sel): [number, number] | null {
  if (!selection) {
    return null;
  }
  if (selection.kind === 'node') {
    const node = S.diagram.nodes.get(selection.id);
    if (!node) {
      return null;
    }
    if (!node.ref || node.implicit) {
      // declared only by edges: point at the first edge that names it
      const line = S.diagram.edges.find((edge) => (edge.from === selection.id || edge.to === selection.id) && edge.ref)
        ?.ref!.line;
      return line === undefined ? null : [line, line];
    }
    const end = Math.max(node.ref.line, node.bodyLines?.[1] ?? 0, ...Object.values(node.ref.propLines ?? {}));
    return [node.ref.line, end];
  }
  if (selection.kind === 'edge') {
    const line = S.diagram.edges.find((edge) => edge.key === selection.id)?.ref?.line;
    return line === undefined ? null : [line, line];
  }
  if (selection.kind === 'group') {
    const line = S.diagram.groups.get(selection.id)?.ref?.line;
    return line === undefined ? null : [line, blockEnd(line)];
  }
  return panelDecl(selection)?.lines ?? null;
}

/** the innermost element whose source covers 0-based `line`; nodes win ties */
function elementAt(line: number): Sel {
  let best: Sel = null;
  let size = Infinity;
  const consider = (candidate: NonNullable<Sel>) => {
    const lines = selLines(candidate);
    if (lines && line >= lines[0] && line <= lines[1] && lines[1] - lines[0] < size) {
      best = candidate;
      size = lines[1] - lines[0];
    }
  };
  for (const node of S.diagram.nodes.values()) {
    if (!node.implicit) {
      consider({ kind: 'node', id: node.id });
    }
  }
  for (const edge of S.diagram.edges) {
    consider({ kind: 'edge', id: edge.key });
  }
  for (const id of S.diagram.groups.keys()) {
    consider({ kind: 'group', id });
  }
  const seen = new Map<string, number>();
  for (const panel of S.diagram.panels) {
    const index = seen.get(panel.id) ?? 0;
    seen.set(panel.id, index + 1);
    consider({ kind: 'panel', id: panel.id, k: index });
  }
  return best && exists(best) ? best : null;
}

/** scroll the stage so the element is in view */
function revealOnCanvas(selection: NonNullable<Sel>) {
  const attr = { node: 'data-node', edge: 'data-edge', group: 'data-group', panel: 'data-panel' }[selection.kind];
  const element = svgEl()?.querySelectorAll(`[${attr}="${CSS.escape(selection.id)}"]`)[selection.k ?? 0];
  if (!element) {
    return;
  }
  const rect = element.getBoundingClientRect();
  const view = stage.getBoundingClientRect();
  if (rect.left >= view.left && rect.right <= view.right && rect.top >= view.top && rect.bottom <= view.bottom) {
    return;
  }
  stage.scrollBy({
    left: rect.left + rect.width / 2 - (view.left + view.width / 2),
    top: rect.top + rect.height / 2 - (view.top + view.height / 2),
    behavior: 'smooth',
  });
}

/** the caret moved in the source: select what it sits on */
function selectFromCaret() {
  if (ta.value !== S.source) {
    return;
  } // still typing: the parse is stale
  const next = elementAt(S.source.slice(0, ta.selectionStart).split('\n').length - 1);
  if (!S.selectedNodes.size && selKey(next) === selKey(S.selection)) {
    return;
  }
  S.selectedNodes.clear();
  S.selection = next;
  rebuild(false);
  if (next) {
    revealOnCanvas(next);
  }
}

function showDiagnostics() {
  diagBox.innerHTML = '';
  // the language server's diagnostics: exact ranges, and quick fixes
  const diags = lsp.diagnostics(S.current);
  const errors = diags.filter((diagnostic) => diagnostic.severity === 1).length;
  const warnings = diags.length - errors;
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  summaryEl.textContent = `${plural(S.diagram.nodes.size, 'node')} · ${plural(S.diagram.edges.length, 'edge')}`;
  if (errors || warnings) {
    const bad = document.createElement('span');
    bad.className = 'bad';
    bad.textContent = ` · ${errors ? plural(errors, 'error') : plural(warnings, 'warning')}`;
    summaryEl.append(bad);
  }
  for (const diagnostic of diags) {
    const div = document.createElement('div');
    div.className = diagnostic.severity === 1 ? 'error' : 'warning';
    const message = typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value;
    div.textContent = `${diagnostic.range.start.line + 1}: ${message}`;
    div.onclick = () => lsp.reveal(diagnostic.range);
    // the server offers a quick fix for every "did you mean" hint
    const hint = message.match(/did you mean "([^"\n]+)"/);
    if (hint) {
      const fix = document.createElement('button');
      fix.className = 'fix';
      fix.textContent = `use ${hint[1]}`;
      fix.onclick = (event) => {
        event.stopPropagation();
        void lsp.fix(diagnostic);
      };
      div.append(fix);
    }
    diagBox.append(div);
  }
}

/** the theme select's options: the file's own themes join the built-in ones, after the default pair and the diagram's own pair */
function themeOptions(): string[] {
  const own = S.diagram.settings.theme;
  const pairs = [DEFAULT_PAIR, ...(own && themePair(own).length === 2 ? [themePair(own).join(', ')] : [])];
  return [...new Set([...pairs, ...themeNames(S.diagram.themes)])];
}

function syncToolbar() {
  const names = themeOptions();
  const options = names.map((name) => new Option(name.replace(', ', ' / '), name));
  if (!vscodeHost) {
    // the last option copies the theme into the kit, to change it there
    options.push(new Option('Customize…', CUSTOMIZE));
  }
  if ([...themeSel.options].map((option) => option.value).join() !== options.map((option) => option.value).join()) {
    themeSel.replaceChildren(...options);
  }
  themeSel.value = shownTheme(names);
  dirSel.value = S.diagram.settings.direction || 'right';
  curveSel.value = S.diagram.settings.curve || 'smooth';
}

/** the theme select's value: the diagram's theme (a pair written `a, b`) when the select knows it */
function shownTheme(names = themeOptions()): string {
  const theme = S.diagram.settings.theme;
  const written = theme && themePair(theme).join(', ');
  return written && names.includes(written) ? written : 'paper';
}

function pushUndo(prev: string) {
  if (undoStack[undoStack.length - 1] !== prev) {
    undoStack.push(prev);
  }
  if (undoStack.length > 200) {
    undoStack.shift();
  }
  redoStack.length = 0;
}

function setSource(next: string, recordUndo = true) {
  if (next === S.source) {
    return;
  }
  typing.end();
  if (recordUndo) {
    pushUndo(S.source);
  }
  S.source = next;
  const scroll = ta.scrollTop;
  ta.value = next;
  ta.scrollTop = scroll;
  persist();
}

function commit(next: string) {
  setSource(next);
  rebuild(true);
}

/** Write the (mutated) diagram.layout back into the source. */
function commitLayout() {
  commit(writeLayout(S.source, S.diagram.layout, S.diagram));
}

/** Delete the selected element from the source; refused when it shares a line it can't be cut from. */
function deleteSelection() {
  if (!S.selection) {
    return;
  }
  const { kind, id } = S.selection;
  const next = removeElement(S.source, { kind, id }, S.diagram);
  if (next === S.source) {
    return status(`this ${kind} cannot be deleted here, edit the source`);
  }
  S.selection = null;
  commit(next);
  status(`${kind} ${id} deleted`);
}

function groupSelection() {
  const id = freeId('group');
  const next = groupNodes(S.source, id, S.selectedNodes, S.diagram);
  if (next === S.source) {
    return;
  }
  S.selectedNodes.clear();
  S.selection = { kind: 'group', id };
  commit(next);
}

/**
 * Add a node (linked from `from`, inside `group`), select it and open its label.
 * `at`: pin its centre there, in one undo step with the insert.
 */
function addNodeAt(opts: { from?: string; group?: string }, at?: Point) {
  const id = freeId('node');
  const next = addNode(S.source, { id, label: 'New node', ...opts }, S.diagram);
  if (next === S.source) {
    return status('cannot add a node here');
  }
  S.selectedNodes.clear();
  S.selection = { kind: 'node', id };
  commit(next);
  if (at && S.L.nodes.has(id)) {
    const { o: override, w: width, h: height } = drags().pinned(id, true);
    override.x = Math.round(snap(at.x) - width / 2);
    override.y = Math.round(snap(at.y) - height / 2);
    // the same undo step as the insert
    setSource(writeLayout(S.source, S.diagram.layout, S.diagram), false);
    rebuild(true);
  }
  const element = stage.querySelector(`[data-node="${CSS.escape(id)}"]`);
  if (element) {
    editLabelInline({ kind: 'node', id }, element);
  }
}

let saveTimer = 0;
function persist() {
  const before = S.files[S.current];
  S.files[S.current] = S.source;
  if (vscodeHost) {
    if (before !== S.source) {
      vscodeHost.postMessage({ type: 'edit', before, source: S.source });
    }
  } else if (serverMode) {
    saves.changed();
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 500);
  } else {
    try {
      localStorage.setItem('yuhwa-files', JSON.stringify({ files: S.files, current: S.current }));
    } catch {
      /* private mode */
    }
  }
}

const saves = new SaveQueue(async () => {
  const response = await fetch('/api/source', { method: 'PUT', body: JSON.stringify({ files: S.files }) });
  if (!response.ok) {
    throw new Error('save failed');
  }
  const { written = [] } = (await response.json()) as { written?: string[] };
  return written.length ? `saved ${written.join(', ')}` : 'saved';
}, status);

function save() {
  if (vscodeHost) {
    vscodeHost.postMessage({ type: 'save' });
    return;
  }
  if (!serverMode) {
    return;
  }
  clearTimeout(saveTimer);
  return saves.save();
}

/** the drag maths for the diagram as it is drawn now */
const drags = () => new Drags(S.diagram, S.L, snap);

/** a pan in progress: the pointer and scroll it started from */
let pan: { x: number; y: number; left: number; top: number; moved: boolean; clear: boolean } | null = null;
let spaceDown = false;
/** touch points on the stage, for pinch zoom */
const touches = new Map<number, { x: number; y: number }>();
let pinch: { d: number; z: number; mid: { x: number; y: number } } | null = null;

function startPan(event: PointerEvent, clear: boolean) {
  pan = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop, moved: false, clear };
  stage.setPointerCapture(event.pointerId);
  stage.classList.add('panning');
  event.preventDefault();
}

const touchMid = () => {
  const [first, second] = [...touches.values()];
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    d: Math.hypot(first.x - second.x, first.y - second.y),
  };
};

stage.addEventListener(
  'wheel',
  (event) => {
    // ⌘/ctrl + wheel and trackpad pinch zoom; a plain wheel scrolls
    if (!(event.ctrlKey || event.metaKey) || S.drag || !svgEl()) {
      return;
    }
    event.preventDefault();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    setZoom(currentScale() * Math.min(2, Math.max(0.5, Math.exp(-delta * 0.01))), event);
  },
  { passive: false },
);

stage.addEventListener(
  'pointerdown',
  (event) => {
    if (event.pointerType !== 'touch') {
      return;
    }
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size !== 2) {
      return;
    }
    // a second finger: stop whatever the first one started and pinch instead
    stopDrag();
    pan = null;
    const touch = touchMid();
    pinch = { d: touch.d, z: currentScale(), mid: touch };
    event.stopImmediatePropagation();
  },
  { capture: true },
);

stage.addEventListener(
  'pointermove',
  (event) => {
    if (!touches.has(event.pointerId)) {
      return;
    }
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!pinch || touches.size !== 2) {
      return;
    }
    const touch = touchMid();
    setZoom((pinch.z * touch.d) / Math.max(1, pinch.d), { clientX: touch.x, clientY: touch.y });
    stage.scrollLeft -= touch.x - pinch.mid.x;
    stage.scrollTop -= touch.y - pinch.mid.y;
    pinch.mid = touch;
    event.stopImmediatePropagation();
  },
  { capture: true },
);

const dropTouch = (event: PointerEvent) => {
  touches.delete(event.pointerId);
  if (touches.size < 2) {
    pinch = null;
  }
};
stage.addEventListener('pointerup', dropTouch, { capture: true });
stage.addEventListener('pointercancel', dropTouch, { capture: true });

function collapseNodeSelection() {
  if (S.selectedNodes.size === 1) {
    S.selection = { kind: 'node', id: S.selectedNodes.values().next().value! };
    S.selectedNodes.clear();
  }
}

stage.addEventListener('pointerdown', (event) => {
  if (!svgEl() || pinch) {
    return;
  }
  // middle button or space + drag pans from anywhere
  if (event.button === 1 || (event.button === 0 && spaceDown)) {
    return startPan(event, false);
  }
  if (event.button !== 0) {
    return;
  }
  const clicked = event.target as Element;
  const hit = clicked.closest('[data-handle],[data-node],[data-edge-label],[data-edge],[data-group],[data-panel]');
  // empty canvas: drag pans, a click clears the selection
  if (!hit) {
    return startPan(event, true);
  }
  const nodeId = hit.getAttribute('data-node');
  if (event.shiftKey && nodeId !== null) {
    if (S.selection?.kind === 'node') {
      S.selectedNodes.add(S.selection.id);
    }
    S.selection = null;
    if (!S.selectedNodes.delete(nodeId)) {
      S.selectedNodes.add(nodeId);
    }
    rebuild(false);
    event.preventDefault();
    return;
  }
  S.selectedNodes.clear();
  const start = toSvg(event);
  const viewport = startDragViewport(svgEl()!);
  const snapDistance = snapInput.checked ? Math.min(GRID / 2, 5 / viewport.scale) : 0;
  let finish = commitLayout;
  let move: Move = () => {};
  const drag = drags();

  if (hit.hasAttribute('data-handle')) {
    const kind = hit.getAttribute('data-handle')!;
    const index = Number(hit.getAttribute('data-i'));
    if (S.selection?.kind === 'panel' && kind === 'part') {
      const id = S.selection.id;
      const handle = laidPanel(S.selection)!.handles[index];
      finish = () => commit(writePanelDrag(S.source, S.diagram, id, handle));
      move = drag.part(id, handle);
    } else if (S.selection?.kind === 'panel' && kind === 'resize') {
      const target: Target = { kind: 'panel', id: S.selection.id };
      const decl = panelDecl(S.selection)!;
      move = drag.panelSize(decl, laidPanel(S.selection)!.box);
      finish = () => {
        const { width, height } = decl.props;
        commit(setProp(setProp(S.source, target, 'width', width), target, 'height', height));
      };
    } else if (S.selection?.kind === 'node' && kind === 'resize') {
      move = drag.resize(S.selection.id);
    } else if (S.selection?.kind === 'edge') {
      if (kind === 'via' || kind === 'mid') {
        move = drag.via(S.selection.id, index, kind === 'mid' ? start : null);
      } else if (kind === 'end') {
        move = drag.port(S.selection.id, index === 0 ? 0 : 1);
      }
    }
  } else if (hit.hasAttribute('data-node')) {
    const id = hit.getAttribute('data-node')!;
    S.selection = { kind: 'node', id };
    move = drag.centre(id, true, snapDistance);
  } else if (hit.hasAttribute('data-edge-label')) {
    const key = hit.getAttribute('data-edge-label')!;
    S.selection = { kind: 'edge', id: key };
    move = drag.label(key);
  } else if (hit.hasAttribute('data-edge')) {
    const key = hit.getAttribute('data-edge')!;
    S.selection = { kind: 'edge', id: key };
    move = drag.bend(key, start);
  } else if (hit.hasAttribute('data-panel')) {
    const id = hit.getAttribute('data-panel')!;
    S.selection = { kind: 'panel', id, k: panelIndex(hit, id) };
    move = drag.centre(id, false, snapDistance);
  } else if (hit.hasAttribute('data-group')) {
    const id = hit.getAttribute('data-group')!;
    S.selection = { kind: 'group', id };
    move = drag.group(id);
  }

  S.drag = { move, finish, moved: false, start, viewport };
  stage.setPointerCapture(event.pointerId);
  rebuild(false);
  event.preventDefault();
});

stage.addEventListener('pointermove', (event) => {
  if (pan) {
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 3) {
      return;
    }
    pan.moved = true;
    stage.scrollLeft = pan.left - dx;
    stage.scrollTop = pan.top - dy;
    return;
  }
  if (!S.drag) {
    return;
  }
  const point = toSvg(event);
  const delta = { x: point.x - S.drag.start.x, y: point.y - S.drag.start.y };
  if (!S.drag.moved && Math.hypot(delta.x, delta.y) < 3) {
    return;
  }
  S.drag.moved = true;
  stage.classList.add('dragging');
  S.drag.feedback = S.drag.move(point, delta, event) || undefined;
  // one redraw per frame, however fast the pointer reports
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    rebuild(false);
  });
});
let frame = 0;

function endDrag() {
  if (pan) {
    const { moved, clear } = pan;
    pan = null;
    stage.classList.remove('panning');
    if (!moved && clear && (S.selection || S.selectedNodes.size)) {
      S.selection = null;
      S.selectedNodes.clear();
      rebuild(false);
    }
    return;
  }
  stopDrag();
}

function stopDrag() {
  if (!S.drag) {
    return;
  }
  const { moved, finish, feedback } = S.drag;
  S.drag = null;
  cancelAnimationFrame(frame);
  frame = 0;
  stage.classList.remove('dragging');
  if (moved && !feedback?.atOrigin) {
    finish();
  } else {
    // Discard temporary pins after a click or after returning to the starting position.
    rebuild();
  }
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

/** a waypoint handle drops that waypoint, an end handle goes back to auto */
function resetEdgeHandle(key: string, handle: Element): boolean {
  const override = S.diagram.layout.edges[key];
  const index = Number(handle.getAttribute('data-i'));
  if (!override) {
    return false;
  }
  if (handle.getAttribute('data-handle') === 'via' && override.via) {
    override.via.splice(index, 1);
    if (!override.via.length) {
      delete override.via;
    }
  } else if (handle.getAttribute('data-handle') === 'end' && override.ports) {
    override.ports[index] = 'auto';
  } else {
    return false;
  }
  commitLayout();
  return true;
}

// right-click: on a handle it resets that handle, on a bent edge it drops every waypoint
stage.addEventListener('contextmenu', (event) => {
  const clicked = event.target as Element;
  const handle = clicked.closest('[data-handle]');
  if (S.selection?.kind === 'edge' && handle) {
    if (resetEdgeHandle(S.selection.id, handle)) {
      event.preventDefault();
    }
    return;
  }
  const key = clicked.closest('[data-edge]')?.getAttribute('data-edge');
  const override = key ? S.diagram.layout.edges[key] : undefined;
  if (!key || !override?.via) {
    return;
  }
  event.preventDefault();
  delete override.via;
  S.selectedNodes.clear();
  S.selection = { kind: 'edge', id: key };
  commitLayout();
});

stage.addEventListener('dblclick', (event) => {
  if (event.shiftKey) {
    return;
  }
  const clicked = event.target as Element;
  const handle = clicked.closest('[data-handle]');
  const label = clicked.closest('[data-edge-label]');
  if (S.selection?.kind === 'panel' && handle?.getAttribute('data-handle') === 'part') {
    const id = S.selection.id;
    const part = laidPanel(S.selection)?.handles[Number(handle.getAttribute('data-i'))]?.part;
    const override = S.diagram.layout.panels?.[id];
    if (!part || !override?.parts?.[part]) {
      return;
    }
    delete override.parts[part];
    if (!Object.keys(override.parts).length) {
      delete override.parts;
    }
    commitLayout();
  } else if (S.selection?.kind === 'panel' && handle?.getAttribute('data-handle') === 'resize') {
    const target: Target = { kind: 'panel', id: S.selection.id };
    commit(setProp(setProp(S.source, target, 'width', null), target, 'height', null));
  } else if (S.selection?.kind === 'edge' && handle) {
    resetEdgeHandle(S.selection.id, handle);
  } else if (!handle) {
    const hit = label ?? clicked.closest('[data-node],[data-edge],[data-group],[data-panel]');
    // double-click the empty canvas: a new node there
    if (!hit) {
      return addNodeAt({}, toSvg(event));
    }
    const [kind, id] = label
      ? (['edge', label.getAttribute('data-edge-label')!] as const)
      : (['node', 'edge', 'group', 'panel'] as const)
          .map((candidate) => [candidate, hit.getAttribute(`data-${candidate}`)] as const)
          .find(([, value]) => value !== null)!;
    // an edge without a label: put the input where the label will go
    const at = kind === 'edge' && !label ? (stage.querySelector(`[data-edge-label="${CSS.escape(id!)}"]`) ?? hit) : hit;
    editLabelInline({ kind, id: id! }, at);
  }
});

document.addEventListener('keydown', (event) => {
  const inField =
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLSelectElement ||
    event.target instanceof HTMLInputElement;
  const mod = event.metaKey || event.ctrlKey;
  if (mod && event.key.toLowerCase() === 's') {
    event.preventDefault();
    void save();
    return;
  }
  if (inField) {
    return;
  }
  if (event.key === ' ' && !event.repeat && !(event.target instanceof HTMLButtonElement)) {
    spaceDown = true;
    stage.classList.add('can-pan');
    event.preventDefault();
    return;
  }
  // ⌘+ / ⌘- / ⌘0 fit / ⌘1 100%
  const zoomKey = mod && { '=': 1.25, '+': 1.25, '-': 0.8, _: 0.8, '0': 0, '1': -1 }[event.key];
  if (zoomKey !== undefined && zoomKey !== false) {
    event.preventDefault();
    setZoom(zoomKey === -1 ? 1 : zoomKey && currentScale() * zoomKey);
    return;
  }
  if (mod && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    event.shiftKey ? doRedo() : doUndo();
    return;
  }
  if (mod && event.key.toLowerCase() === 'g' && S.selectedNodes.size) {
    event.preventDefault();
    groupSelection();
    return;
  }
  if (event.key === 'Escape') {
    S.selection = null;
    S.selectedNodes.clear();
    rebuild(false);
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && S.selection) {
    event.preventDefault();
    deleteSelection();
    return;
  }
  const arrows: Record<string, Point> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
  };
  if (arrows[event.key] && (S.selection?.kind === 'node' || S.selection?.kind === 'panel')) {
    event.preventDefault();
    const step = event.shiftKey ? GRID : 1;
    const { o: override } = drags().pinned(S.selection.id, S.selection.kind === 'node');
    override.x! += arrows[event.key].x * step;
    override.y! += arrows[event.key].y * step;
    commitLayout();
  }
});

function doUndo() {
  const prev = undoStack.pop();
  if (prev === undefined) {
    return;
  }
  redoStack.push(S.source);
  setSource(prev, false);
  rebuild(true);
}
function doRedo() {
  const next = redoStack.pop();
  if (next === undefined) {
    return;
  }
  undoStack.push(S.source);
  setSource(next, false);
  rebuild(true);
}

// the core's setting values, so a new direction or curve shows up here by itself
for (const [select, key] of [
  [dirSel, 'direction'],
  [curveSel, 'curve'],
] as const) {
  select.replaceChildren(...SETTING_VALUES[key].map((value) => new Option(value, value)));
}
const templates = [
  { name: 'Release readiness', source: releaseReadiness, files: { 'workboard.yu': releaseWorkboard } },
  ...TEMPLATES,
];
for (const template of templates) {
  if (!vscodeHost || !template.files) {
    templateSel.append(new Option(template.name, template.name));
  }
}
templateSel.onchange = () => {
  const template = templates.find((entry) => entry.name === templateSel.value);
  templateSel.value = '';
  if (!template) {
    return;
  }
  if (template.files) {
    // replaces every tab, so ask first when there is work to lose
    if (serverMode) {
      return status('multi-file templates need the browser editor');
    }
    S.files[S.current] = S.source;
    const work = Object.values(S.files).some((text) => text.trim() && text !== SAMPLE);
    if (work && !confirm(`Replace all files with "${template.name}"?`)) {
      return;
    }
    loadFiles({ files: { [MAIN]: template.source, ...template.files }, current: MAIN });
    ta.value = S.source;
    persist();
    renderTabs();
    rebuild(true);
    return;
  }
  // undo brings the previous diagram back
  commit(template.source);
};
// paper is the default, so drop the line, unless an import could supply another theme
themeSel.onchange = () => {
  if (themeSel.value === CUSTOMIZE) {
    themeSel.value = shownTheme();
    // a pair copies its light theme: the dark one stays as it is
    return customizeTheme(themePair(themeSel.value)[0]);
  }
  commit(
    setSetting(
      S.source,
      'theme',
      themeSel.value === 'paper' && !/^\s*import\b/m.test(S.source) ? null : themeSel.value,
    ),
  );
};

/** what a new kit starts with: one of everything it can share */
const KIT_STARTER = `// Every diagram in this folder and below shares what this file defines:
// variables, classes, components, themes and settings.
$brand: #8b5cf6
theme: paper, midnight
accent: $brand

.service [$brand, rounded]
`;

/** true when the path names a kit file */
function isKitFile(path: string): boolean {
  return path.split('/').pop() === KIT_FILE;
}

/** true when `text` defines `theme name` itself: bare, with `extends`, `[ … ]` or the old `{ … }` */
const definesTheme = (text: string, name: string) =>
  new RegExp(
    `^\\s*(?:export\\s+)?theme\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s*[{[]|\\s+extends\\b|\\s*(?://.*)?$)`,
    'm',
  ).test(text);

/** open the kit, making one next to the open file when there is none */
function openKit(starter = KIT_STARTER): string {
  const kit = kitFile() ?? (isKitFile(S.current) ? S.current : undefined);
  if (kit) {
    switchTo(kit);
    return kit;
  }
  const path = joinPath(S.current, KIT_FILE);
  S.files[path] = starter;
  switchTo(path);
  status(`${KIT_FILE}: shared by every diagram here`);
  return path;
}

/**
 * Copy a theme's whole definition into the kit, under its own name, so it
 * can be changed there: the kit's copy then wins over the built-in one.
 */
function customizeTheme(name: string) {
  if (definesTheme(S.source, name)) {
    return status(`${name} is defined in this file`);
  }
  const themes = S.diagram.themes;
  // a new kit gets no `theme:` line here: that would change the diagram's theme
  const kit = openKit('// Every diagram in this folder and below shares what this file defines.\n');
  const text = S.files[kit];
  if (definesTheme(text, name)) {
    return status(`${name} is defined in the kit`);
  }
  commit(text.replace(/\n*$/, '\n\n') + themeSource(name, themes));
  status(`${name} copied into the kit: change it there`);
}

const kitButton = $<HTMLButtonElement>('#kit');
kitButton.hidden = !!vscodeHost;
kitButton.onclick = () => void openKit();
dirSel.onchange = () => {
  // a new direction makes old positions meaningless
  S.diagram.layout.nodes = {};
  S.diagram.layout.edges = {};
  // panel pins go too; part nudges are named by meaning and survive the switch
  for (const panel of Object.values(S.diagram.layout.panels ?? {})) {
    delete panel.at;
  }
  commit(setSetting(writeLayout(S.source, S.diagram.layout, S.diagram), 'direction', dirSel.value));
};
curveSel.onchange = () => commit(setSetting(S.source, 'curve', curveSel.value === 'smooth' ? null : curveSel.value));
$('#undo').onclick = doUndo;
$('#redo').onclick = doRedo;
$('#reset').onclick = () => {
  S.diagram.layout = { nodes: {}, edges: {} };
  commitLayout();
};

function exportSvg(): string {
  return renderSvg(S.diagram, layoutCanvas(), { idPrefix: 'yuhwa' });
}
async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    status(`${what} copied`);
  } catch {
    status('clipboard blocked');
  }
}
$('#copy-svg').onclick = () => copy(exportSvg(), 'SVG');
$('#copy-md').onclick = () => copy('```yuhwa\n' + S.source.replace(/\s*$/, '') + '\n```\n', 'Markdown');
function downloadBlob(blob: Blob, ext: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = (S.diagram.settings.title || 'diagram').toLowerCase().replace(/[^\w]+/g, '-') + ext;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
// a web font that finishes loading changes text widths: lay out again
document.fonts?.addEventListener('loadingdone', () => {
  rebuild(false);
  if (!S.selection) {
    renderInspector();
  }
});
$('#download').onclick = () => downloadBlob(new Blob([exportSvg()], { type: 'image/svg+xml' }), '.svg');
// twice the natural size, so the PNG stays sharp on high-density screens
$('#download-png').onclick = async () => {
  try {
    const canvas = await svgToCanvas(exportSvg(), { scale: 2 });
    canvas.toBlob((png) => (png ? downloadBlob(png, '.png') : status('PNG export failed')), 'image/png');
  } catch {
    status('PNG export failed');
  }
};
// the export menu shuts after a pick, on a click elsewhere and on Escape
const exportMenu = $<HTMLDetailsElement>('#export');
exportMenu.querySelector('.menu-list')!.addEventListener('click', (event) => {
  if ((event.target as Element).closest('button')) {
    exportMenu.open = false;
  }
});
document.addEventListener('pointerdown', (event) => {
  if (exportMenu.open && !exportMenu.contains(event.target as Node)) {
    exportMenu.open = false;
  }
});
exportMenu.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') {
    return;
  }
  exportMenu.open = false;
  exportMenu.querySelector('summary')!.focus();
});
$('#share').onclick = () => {
  const many = Object.keys(S.files).length > 1;
  const base = vscodeHost ? 'https://ph1p.github.io/yuhwa/editor/' : location.origin + location.pathname;
  const url = `${base}#${many ? `files=${b64encode(JSON.stringify({ files: S.files, current: S.current }))}` : `src=${b64encode(S.source)}`}`;
  if (!vscodeHost) {
    history.replaceState(null, '', url);
  }
  void copy(url, 'link');
};
snapInput.onchange = () => saveCanvasPreference('yuhwa-snap', snapInput.checked);
autoAlign.onchange = () => saveCanvasPreference('yuhwa-auto-align', autoAlign.checked);

function saveCanvasPreference(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    // The toggle also works when browser storage is unavailable.
  }
  if (svgEl()) {
    rebuild(false);
  }
}
$('#zoom-in').onclick = () => setZoom(currentScale() * 1.25);
$('#zoom-out').onclick = () => setZoom(currentScale() / 1.25);
// fit, or from fit to 100%
$('#zoom-fit').onclick = () => setZoom(S.zoom ? 0 : 1);
function currentScale(): number {
  const svg = svgEl();
  return svg ? svg.width.baseVal.value / S.L.bounds.w : 1;
}
saveBtn.hidden = !serverMode;
saveBtn.onclick = () => void save();
window.addEventListener('beforeunload', (event) => {
  if (serverMode && saves.dirty) {
    event.preventDefault();
  }
});
window.addEventListener('resize', () => S.diagram && !S.zoom && rebuild(false));
const releaseSpace = () => {
  spaceDown = false;
  stage.classList.remove('can-pan');
};
document.addEventListener('keyup', (event) => {
  if (event.key === ' ') {
    releaseSpace();
  }
});
window.addEventListener('blur', releaseSpace);

const typing = new SourceTyping(
  (next, startGroup) => {
    if (startGroup) {
      pushUndo(S.source);
    }
    S.source = next;
    persist();
  },
  () => rebuild(true),
);
ta.addEventListener('input', () => typing.input(ta.value));
ta.addEventListener('click', selectFromCaret);
ta.addEventListener('keyup', (event) => {
  if (/^(Arrow|Page|Home|End)/.test(event.key)) {
    selectFromCaret();
  }
});
ta.addEventListener('keydown', (event) => {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }
  const { value, selectionStart: from, selectionEnd: to } = ta;
  if (event.key === 'Tab') {
    // Tab moves the whole line (an outline item nests deeper), Shift+Tab lifts it
    event.preventDefault();
    const next = shiftLines(value, from, to, event.shiftKey);
    if (next.text === value) {
      return;
    }
    const scroll = ta.scrollTop;
    ta.value = next.text;
    ta.setSelectionRange(next.from, next.to);
    ta.scrollTop = scroll;
    ta.dispatchEvent(new Event('input'));
    return;
  }
  const lineStart = value.lastIndexOf('\n', from - 1) + 1;
  let edit: KeyEdit | undefined;
  if (event.key === 'Enter' && !event.shiftKey) {
    edit = enterEdit(value, from, to);
  } else if (event.key === '}' && from === to && !value.slice(lineStart, from).trim())
  // a `}` alone on its line lines up with its opener
  {
    edit = { start: lineStart, end: to, insert: closeIndent(value, from) + '}' };
  }
  if (!edit) {
    return;
  }
  event.preventDefault();
  ta.setRangeText(edit.insert, edit.start, edit.end, 'end');
  if (edit.caret !== undefined) {
    ta.setSelectionRange(edit.caret, edit.caret);
  }
  ta.dispatchEvent(new Event('input'));
});

/** a drag handle that reports the pointer's position; sizes survive a reload */
function splitter(cls: string, place: (handle: HTMLElement) => void, apply: (event: PointerEvent) => void) {
  const handle = document.createElement('div');
  handle.className = `split ${cls}`;
  handle.setAttribute('role', 'separator');
  place(handle);
  handle.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('dragging');
    const up = () => {
      handle.classList.remove('dragging');
      handle.removeEventListener('pointermove', apply);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      savePanes();
      if (!S.zoom && S.diagram) {
        rebuild(false);
      }
    };
    handle.addEventListener('pointermove', apply);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}
const mainEl = $('main');
const leftEl = $('#left');
type Sidebar = 'source' | 'inspector';
let panes: { left?: number; diag?: number; folded?: Sidebar[]; compact?: Sidebar } = {};
try {
  panes = JSON.parse(localStorage.getItem('yuhwa-panes') ?? '{}');
} catch {}

const compactLayout = matchMedia('(max-width: 820px)');
const sidebars = [
  { id: 'source', pane: leftEl, button: $<HTMLButtonElement>('#toggle-source') },
  { id: 'inspector', pane: $('#inspector'), button: $<HTMLButtonElement>('#toggle-inspector') },
] as const;

function savePanes() {
  try {
    localStorage.setItem('yuhwa-panes', JSON.stringify(panes));
  } catch {}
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
    rebuild(false);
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

// completion, hover, F2 rename, F12 definition and quick fixes from the language server
const lsp = attachLsp({
  ta,
  files: () => ({ ...S.files, [S.current]: ta.value }),
  current: () => S.current,
  commit,
  open: switchTo,
  status,
  onDiagnostics: (file) => {
    if (file === S.current) {
      showDiagnostics();
    }
  },
});

// ---- files ----------------------------------------------------------------------

function switchTo(name: string): void | false {
  if (name === S.current || !(name in S.files)) {
    return;
  }
  if (vscodeHost) {
    vscodeHost.postMessage({ type: 'open', file: name });
    return false;
  }
  S.files[S.current] = S.source;
  typing.end();
  histories.set(S.current, { undo: undoStack, redo: redoStack });
  S.current = name;
  S.source = S.files[name];
  const history = histories.get(name);
  undoStack = history?.undo ?? [];
  redoStack = history?.redo ?? [];
  S.selection = null;
  S.selectedNodes.clear();
  ta.value = S.source;
  ta.scrollTop = 0;
  persist();
  renderTabs();
  rebuild(true);
}

const fileName = (raw: string) => {
  const name = raw
    .trim()
    .replace(/^\.?\//, '')
    .replace(/\s+/g, '-');
  return !name ? '' : /\.\w+$/.test(name) ? name : `${name}.yu`;
};

function addFile(name: string, text: string) {
  let unique = name;
  for (let i = 2; unique in S.files; i++) {
    unique = name.replace(/(\.\w+)?$/, `-${i}$1`);
  }
  S.files[unique] = text;
  switchTo(unique);
  return unique;
}

/** relative import path from the current file to `target` */
function importPath(target: string): string {
  const from = S.current.split('/').slice(0, -1);
  const to = target.split('/');
  let i = 0;
  while (i < from.length && from[i] === to[i]) {
    i++;
  }
  const up = from.slice(i).map(() => '..');
  return (up.length ? up.join('/') + '/' : './') + to.slice(i).join('/');
}

function renameFile(old: string) {
  const next = fileName(prompt('Rename file', old) ?? '');
  if (!next || next === old) {
    return;
  }
  if (next in S.files) {
    return status(`${next} exists`);
  }
  S.files[S.current] = S.source;
  typing.end();
  const text = S.files[old];
  delete S.files[old];
  S.files[next] = text;
  // keep `import "./old.yu"` lines (and commented-out ones) working
  const base = (filePath: string) => filePath.split('/').pop()!;
  for (const file of Object.keys(S.files)) {
    S.files[file] = S.files[file].replace(
      /^(\s*(?:\/\/\s*)?import\s+(?:\{[^}]*\}\s*from\s+)?")([^"]+)(")/gm,
      (match, head, path: string, tail) =>
        base(path) === base(old) ? head + path.slice(0, -base(old).length) + base(next) + tail : match,
    );
  }
  if (S.current === old) {
    S.current = next;
  }
  S.source = S.files[S.current];
  ta.value = S.source;
  persist();
  renderTabs();
  rebuild(true);
}

function deleteFile(name: string) {
  if (Object.keys(S.files).length < 2) {
    return;
  }
  if (S.files[name].trim() && !confirm(`Delete ${name}?`)) {
    return;
  }
  if (name === S.current) {
    switchTo(Object.keys(S.files).find((file) => file !== name)!);
  }
  delete S.files[name];
  histories.delete(name);
  persist();
  renderTabs();
  rebuild(true);
}

function renderTabs() {
  tabsEl.innerHTML = '';
  for (const name of Object.keys(S.files)) {
    const tab = document.createElement('button');
    tab.className = 'tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(name === S.current));
    tab.textContent = name;
    tab.onclick = () => switchTo(name);
    // files on disk keep their names: `yuhwa edit` writes them back by path
    if (!serverMode) {
      tab.title = `${name}: double-click to rename`;
      tab.ondblclick = () => renameFile(name);
    }
    const close = document.createElement('span');
    close.className = 'x';
    close.textContent = '×';
    close.title = `Delete ${name}`;
    close.onclick = (event) => {
      event.stopPropagation();
      deleteFile(name);
    };
    if (!serverMode) {
      tab.append(close);
    }
    tabsEl.append(tab);
  }
  tabsEl.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  addFileBtn.hidden = serverMode;
  fillInsert();
}

const addFileBtn = $<HTMLButtonElement>('#add-file');
addFileBtn.onclick = () => {
  const name = fileName(prompt('New file name', 'shared.yu') ?? '');
  if (!name) {
    return;
  }
  const added = addFile(
    name,
    `// Shared classes and nodes. Use them from ${S.current} with:\n//   import "${importPath(name).replace(/^(\.\.\/)+/, './')}"\n\n.svc [blue]\n`,
  );
  status(`${added} added`);
};

function freeId(prefix: string): string {
  const taken = new Set([
    ...S.diagram.nodes.keys(),
    ...S.diagram.panels.map((panel) => panel.id),
    ...S.diagram.groups.keys(),
    ...Object.keys(S.diagram.classes),
    ...Object.keys(S.diagram.vars ?? {}),
    ...Object.keys(S.diagram.defs ?? {}),
  ]);
  for (let i = 1; ; i++) {
    const id = i === 1 ? prefix : `${prefix}${i}`;
    if (!taken.has(id) && !S.source.includes(`${id} `)) {
      return id;
    }
  }
}

function fillInsert() {
  // length = 1 drops options but keeps their (now empty) optgroups
  insertSel.replaceChildren(insertSel.options[0]);
  const groups = new Map<string, HTMLOptGroupElement>();
  const opt = (group: string, label: string, value: string) => {
    let optgroup = groups.get(group);
    if (!optgroup) {
      optgroup = document.createElement('optgroup');
      optgroup.label = group;
      groups.set(group, optgroup);
      insertSel.append(optgroup);
    }
    optgroup.append(new Option(label, value));
  };
  SNIPPETS.forEach((snippet, i) => opt(snippet.group, snippet.label, `s${i}`));
  // panel kinds from other plugins
  for (const kind of registry.panels.keys()) {
    if (!SNIPPETS.some((snippet) => snippet.text.startsWith(kind + ' '))) {
      opt('Panels', kind, `k${kind}`);
    }
  }
  for (const file of Object.keys(S.files)) {
    if (file !== S.current) {
      opt('Import a file', `import "${importPath(file)}"`, `f${file}`);
    }
  }
}

function insertBlock(text: string, top = false) {
  // panels and nodes go before the layout block the editor writes at the end
  const layoutAt = S.source.search(/^layout\s*\{/m);
  const at = top ? 0 : layoutAt >= 0 ? layoutAt : S.source.length;
  const before = S.source.slice(0, at).replace(/\s*$/, '');
  const after = S.source.slice(at);
  const separator = before ? (top ? '' : '\n\n') : '';
  const next = top ? `${text}\n${S.source}` : `${before}${separator}${text}\n${after ? '\n' + after : ''}`;
  commit(next);
  const start = top ? 0 : before.length + separator.length;
  ta.focus();
  ta.setSelectionRange(start, start + text.length);
  // scroll the selection into view
  const line = next.slice(0, start).split('\n').length;
  ta.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(ta).lineHeight || '20'));
}

insertSel.onchange = () => {
  const value = insertSel.value;
  insertSel.value = '';
  if (value.startsWith('s')) {
    const snippet = SNIPPETS[Number(value.slice(1))];
    const id = freeId(snippet.id);
    insertBlock(snippet.text.replaceAll('{id}', id));
    status(`${snippet.label.toLowerCase()} added`);
  } else if (value.startsWith('k')) {
    const panelKind = registry.panels.get(value.slice(1))!;
    insertBlock(`${panelKind.name} ${freeId(panelKind.name)} "${panelKind.name}" {\n  // ${panelKind.syntax ?? ''}\n}`);
  } else if (value.startsWith('f')) {
    const line = `import "${importPath(value.slice(1))}"`;
    if (S.source.includes(line)) {
      return status('already imported');
    }
    insertBlock(line, true);
  }
};

const importDlg = $<HTMLDialogElement>('#import-dlg');
const importArea = $<HTMLTextAreaElement>('#import-text');
const importMsg = $<HTMLDivElement>('#import-msg');
const importNew = $<HTMLInputElement>('#import-new');
const importAs = $<HTMLSelectElement>('#import-as');
importAs.append(...TABLE_KINDS.map((kind) => new Option(kind, kind)));
let importName = 'imported.yu';
/** the name of the file the text came from: a .csv or .ts name says how to read it */
let importSource = '';

function openImport(text = '', name = 'imported.yu', sourceName = '') {
  importArea.value = text;
  importName = name;
  importSource = sourceName;
  importMsg.textContent = '';
  importMsg.className = '';
  importNew.checked = !serverMode;
  importNew.disabled = serverMode;
  importDlg.showModal();
  importArea.focus();
}
$('#import').onclick = () => openImport();

const IMPORT_EXTENSIONS = /\.(mmd|mermaid|json|txt|md|csv|tsv|sql|log|ts|tsx|mts|cts)$/;

/** one file opens in the dialog as it is; several (.ts files, package.json files) open converted */
async function readFiles(fileList: FileList) {
  const files = await Promise.all(
    [...fileList].map(async (file) => ({ name: file.webkitRelativePath || file.name, text: await file.text() })),
  );
  if (!files.length) {
    return;
  }
  const first = files[0];
  const name = fileName(first.name.split('/').pop()!.replace(IMPORT_EXTENSIONS, ''));
  if (files.length === 1) {
    return openImport(first.text, name, first.name);
  }
  const imported = importFiles(files);
  openImport(imported.source, name);
  if (imported.errors.length) {
    importMsg.className = 'error';
    importMsg.textContent = imported.errors.join('\n');
  }
}
$<HTMLInputElement>('#import-file').onchange = async (event) => {
  const input = event.target as HTMLInputElement;
  if (input.files) {
    await readFiles(input.files);
  }
  input.value = '';
};

// a markdown file: take the first diagram block
const fromMarkdown = (text: string) => text.match(/```(?:yuhwa|mermaid|json)[^\n]*\n([\s\S]*?)```/)?.[1] ?? text;

$('#import-go').onclick = (event) => {
  event.preventDefault();
  const raw = fromMarkdown(importArea.value);
  if (!raw.trim()) {
    return importDlg.close();
  }
  const imported = importText(raw, importSource, (importAs.value || undefined) as TableKind | undefined);
  if (imported.errors.length) {
    importMsg.className = 'error';
    importMsg.textContent = imported.errors.join('\n');
    return;
  }
  if (importNew.checked) {
    addFile(importName, imported.source);
  } else {
    commit(imported.source);
  }
  importDlg.close();
  const warnings = imported.warnings;
  status(`imported ${imported.what}${warnings ? ` (${warnings} warning${warnings > 1 ? 's' : ''})` : ''}`);
};

// drop a file anywhere to import it
addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types.includes('Files')) {
    event.preventDefault();
  }
});
addEventListener('drop', (event) => {
  const files = event.dataTransfer?.files;
  if (!files?.length) {
    return;
  }
  event.preventDefault();
  void readFiles(files);
});

async function boot() {
  try {
    snapInput.checked = localStorage.getItem('yuhwa-snap') !== 'off';
    autoAlign.checked = localStorage.getItem('yuhwa-auto-align') === 'on';
  } catch {
    // Keep the default when browser storage is unavailable.
  }
  if (vscodeHost) {
    document.body.inert = true;
    window.addEventListener('message', (e: MessageEvent<HostMessage>) => receiveVSCode(e.data));
    vscodeHost.postMessage({ type: 'ready' });
    return;
  }
  if (serverMode) {
    const response = await fetch('/api/source');
    const data = await response.json();
    S.source = data.source;
    S.current = String(data.name).split('/').pop() || MAIN;
    // main file first, then every imported file as its own tab
    S.files = { [S.current]: S.source, ...data.files };
    diskKit = data.kit;
    document.title = `${data.name} — yuhwa`;
    status(data.name);
  } else {
    if (!loadHash()) {
      let stored: string | null = null;
      try {
        stored = localStorage.getItem('yuhwa-files');
        if (stored) {
          loadFiles(JSON.parse(stored));
        }
        // older versions stored a single source
        else {
          loadFiles({ files: { [MAIN]: localStorage.getItem('yuhwa-source') ?? SAMPLE } });
        }
      } catch {
        loadFiles({ files: { [MAIN]: SAMPLE } });
      }
    }
    S.files[S.current] = S.source;
  }
  ta.value = S.source;
  renderTabs();
  rebuild(true);
}

function receiveVSCode(message: HostMessage) {
  if (message.type === 'status') {
    status(message.text);
    return;
  }
  if (message.type === 'project') {
    loadFiles({ current: message.name, files: { [message.name]: message.source, ...message.files } });
    diskKit = message.kit;
    document.body.inert = false;
  } else if (message.type === 'imports') {
    const existing = Object.keys(S.files).filter((file) => file !== S.current);
    if (
      diskKit === message.kit &&
      existing.length === Object.keys(message.files).length &&
      existing.every((file) => S.files[file] === message.files[file])
    ) {
      return;
    }
    S.files = { [S.current]: S.source, ...message.files };
    diskKit = message.kit;
    if (S.drag) {
      renderTabs();
      return;
    }
  } else if (message.type === 'source' && message.source !== S.source) {
    if (S.drag) {
      S.drag = null;
      cancelAnimationFrame(frame);
      frame = 0;
      stage.classList.remove('dragging');
    }
    typing.end();
    undoStack = [];
    redoStack = [];
    S.files[S.current] = S.source = message.source;
  } else {
    return;
  }
  if (ta.value !== S.source) {
    const { selectionStart, selectionEnd, scrollTop } = ta;
    ta.value = S.source;
    ta.setSelectionRange(selectionStart, selectionEnd);
    ta.scrollTop = scrollTop;
  }
  if (message.type !== 'source') {
    renderTabs();
  }
  rebuild(true);
}

/** `#src=` holds one file, `#files=` several; false when the hash has neither */
function loadHash(): boolean {
  const one = location.hash.match(/src=([\w-]+)/);
  const many = location.hash.match(/files=([\w-]+)/);
  try {
    if (many) {
      loadFiles(JSON.parse(b64decode(many[1])));
    } else if (one) {
      loadFiles({ files: { [MAIN]: b64decode(one[1]) } });
    } else {
      return false;
    }
  } catch {
    status('broken link');
    return false;
  }
  return true;
}

function loadFiles(state: { files: Record<string, string>; current?: string }) {
  typing.end();
  S.files = Object.keys(state.files ?? {}).length ? { ...state.files } : { [MAIN]: SAMPLE };
  S.current = state.current && state.current in S.files ? state.current : Object.keys(S.files)[0];
  S.source = S.files[S.current];
  histories.clear();
  undoStack = [];
  redoStack = [];
}
void boot();

// a second "Open in editor" link opened in this tab only changes the hash
addEventListener('hashchange', () => {
  if (serverMode || !loadHash()) {
    return;
  }
  ta.value = S.source;
  renderTabs();
  rebuild(true);
});
