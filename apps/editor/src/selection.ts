/** Which element a source line belongs to, and the selection state that follows from it. */
import { stage, svgEl, ta } from './dom.ts';
import { app, panelDecl, S, type Sel, selKey } from './state.ts';
import { exists } from './zoom.ts';

/** what the selection's inspector shows, as text; '' when it must always be rebuilt */
export function inspectorKey(lines: [number, number] | null): string {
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
export function panelIndex(element: Element, id: string): number {
  const all = svgEl()?.querySelectorAll(`[data-panel="${CSS.escape(id)}"]`) ?? [];
  return [...all].indexOf(element);
}

/** the 0-based line of the `}` closing a block opened on `line` (or `line` itself) */
function blockEnd(line: number, lines: string[]): number {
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
export function selLines(selection: Sel, sourceLines?: string[]): [number, number] | null {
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
    return line === undefined ? null : [line, blockEnd(line, sourceLines ?? S.source.split('\n'))];
  }
  return panelDecl(selection)?.lines ?? null;
}

/** the innermost element whose source covers 0-based `line`; nodes win ties */
function elementAt(line: number): Sel {
  let best: Sel = null;
  let size = Infinity;
  const sourceLines = S.source.split('\n');
  const consider = (candidate: NonNullable<Sel>) => {
    const lines = selLines(candidate, sourceLines);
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
  // still typing: the parse is stale
  if (ta.value !== S.source) {
    return;
  }
  const next = elementAt(S.source.slice(0, ta.selectionStart).split('\n').length - 1);
  if (!S.selectedNodes.size && selKey(next) === selKey(S.selection)) {
    return;
  }
  S.selectedNodes.clear();
  S.selection = next;
  app.rebuild(false);
  if (next) {
    revealOnCanvas(next);
  }
}

export function collapseNodeSelection(): void {
  if (S.selectedNodes.size === 1) {
    S.selection = { kind: 'node', id: S.selectedNodes.values().next().value! };
    S.selectedNodes.clear();
  }
}

ta.addEventListener('click', selectFromCaret);
ta.addEventListener('keyup', (event) => {
  if (/^(Arrow|Page|Home|End)/.test(event.key)) {
    selectFromCaret();
  }
});
