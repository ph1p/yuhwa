/** Parse, lay out and draw the diagram, then bring the toolbar, diagnostics and inspector up to date. */
import { loadFonts, parse, renderSvg, GRID } from 'yuhwa';
import { autoAlign, layoutCanvas, snapInput } from './canvas-options.ts';
import { stage, svgEl } from './dom.ts';
import { lsp, showDiagnostics } from './language.ts';
import { drawOverlay } from './overlay.ts';
import { renderInspector } from './inspector.ts';
import { collapseNodeSelection, inspectorKey, selLines } from './selection.ts';
import { importPath, isKitFile, kitFile, project } from './session.ts';
import { S, selKey } from './state.ts';
import { syncToolbar } from './toolbar.ts';
import { exists, expandDragViewport, sizeDragSvg, sizeSvg } from './zoom.ts';

export function rebuild(reparse = true): void {
  if (reparse) {
    const kit = kitFile();
    S.diagram = parse(S.source, {
      ...project.shared,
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
