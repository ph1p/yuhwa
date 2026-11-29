import './style.css';
import {
  parse,
  layout,
  groupPath,
  GRID,
  renderSvg,
  writeLayout,
  setProp,
  setLabel,
  setSetting,
  SHAPES,
  TONES,
  THEME_NAMES,
  getTheme,
  ramp,
  canvasMeasure,
  toSource,
  registry,
  type Diagram,
  type Layout,
  type Point,
  type Side,
  type EdgeOverride,
} from 'yuhwa';
import { TEMPLATES } from './templates.ts';
import { SNIPPETS } from './snippets.ts';

// ---- dom ----------------------------------------------------------------------

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const ta = $<HTMLTextAreaElement>('#source');
const stage = $<HTMLDivElement>('#stage');
const diagBox = $<HTMLDivElement>('#diagnostics');
const inspector = $<HTMLDivElement>('#inspector');
const statusEl = $<HTMLSpanElement>('#status');
const themeSel = $<HTMLSelectElement>('#theme');
const dirSel = $<HTMLSelectElement>('#direction');
const curveSel = $<HTMLSelectElement>('#curve');
const templateSel = $<HTMLSelectElement>('#template');
const saveBtn = $<HTMLButtonElement>('#save');
const summaryEl = $<HTMLSpanElement>('#summary');
const zoomFit = $<HTMLButtonElement>('#zoom-fit');
const tabsEl = $<HTMLDivElement>('#tabs');
const insertSel = $<HTMLSelectElement>('#insert');

const SAMPLE = `title: Hello yuhwa
direction: right

.svc [tone: blue]

user "You" [shape: circle, tone: purple]

group app "Your app" {
  web "Web app" .svc [sub: "Next.js"]
  api "API" .svc
}
db "Database" [shape: cylinder, tone: amber]

user -> web: visits
web -> api
api -> db: SQL

// Drag boxes, edges and labels in the preview.
// Positions are written to the layout block below.
`;

// ---- state --------------------------------------------------------------------

type Sel = { kind: 'node' | 'edge' | 'group' | 'panel'; id: string } | null;

let source = '';
let diagram: Diagram;
let L: Layout;
let selection: Sel = null;
let zoom = 0; // 0 = fit
let frozen: { viewBox: string; w: number; h: number } | null = null;
let undoStack: string[] = [];
let redoStack: string[] = [];
// several files: the open one is `current`, its text lives in `source`;
// `import "./other.yuhwa"` reads the others
const MAIN = 'main.yuhwa';
let files: Record<string, string> = { [MAIN]: '' };
let current = MAIN;
const histories = new Map<string, { undo: string[]; redo: string[] }>();
const serverMode = new URLSearchParams(location.search).has('server');
let serverFiles: Record<string, string> = {};
let dirty = false;

// ---- helpers ------------------------------------------------------------------

// one grid for snapping and for the dots drawn on the canvas (GRID diagram units)
const snap = (v: number, e?: { altKey: boolean }) => (e?.altKey ? Math.round(v) : Math.round(v / GRID) * GRID);
const status = (s: string) => {
  statusEl.textContent = s;
  if (s) setTimeout(() => statusEl.textContent === s && (statusEl.textContent = ''), 2000);
};

function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64decode(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function svgEl(): SVGSVGElement | null {
  return stage.querySelector('svg');
}

function toSvg(e: { clientX: number; clientY: number }): Point {
  const svg = svgEl()!;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: p.x, y: p.y };
}

// ---- render -------------------------------------------------------------------

function rebuild(reparse = true) {
  if (reparse) diagram = parse(source, { file: current, resolve: (p) => (p === current ? source : files[p]) });
  const theme = getTheme(diagram.settings.theme);
  L = layout(diagram, { measure: canvasMeasure(theme.font) });
  stage.innerHTML = renderSvg(diagram, L, { interactive: true, idPrefix: 'ed', snapGrid: GRID });
  const empty = !diagram.nodes.size && !diagram.panels.length && !diagram.settings.title;
  stage.classList.toggle('is-empty', empty);
  if (empty) {
    const hint = document.createElement('p');
    hint.className = 'empty-hint';
    hint.textContent = Object.keys(diagram.classes).length
      ? 'Nothing to draw yet: this file only defines classes. Import it from another file, or add a node.'
      : 'Nothing to draw yet. Type a line like  a -> b  or pick something from Insert.';
    stage.append(hint);
  }
  const svg = svgEl()!;
  const B = L.bounds;
  const scale =
    zoom || Math.min(1.5, Math.max(0.2, Math.min((stage.clientWidth - 48) / B.w, (stage.clientHeight - 48) / B.h)));
  if (frozen) {
    svg.setAttribute('viewBox', frozen.viewBox);
    svg.setAttribute('width', String(frozen.w));
    svg.setAttribute('height', String(frozen.h));
  } else {
    svg.setAttribute('width', String(Math.round(B.w * scale)));
    svg.setAttribute('height', String(Math.round(B.h * scale)));
  }
  zoomFit.textContent = `${Math.round((frozen ? frozen.w / B.w : scale) * 100)}%`;
  if (selection && !exists(selection)) selection = null;
  drawOverlay(svg);
  if (reparse) {
    showDiagnostics();
    syncToolbar();
  }
  // the inspector only changes with the source or the selection, not while dragging
  const shown = selection ? `${selection.kind}:${selection.id}` : '';
  if (reparse || shown !== inspected) {
    inspected = shown;
    renderInspector();
  }
}
let inspected = '';

function exists(s: NonNullable<Sel>): boolean {
  if (s.kind === 'node') return L.nodes.has(s.id);
  if (s.kind === 'group') return L.groups.some((g) => g.id === s.id);
  if (s.kind === 'panel') return L.panels.some((p) => p.decl.id === s.id);
  return L.edges.some((e) => e.key === s.id);
}

const NS = 'http://www.w3.org/2000/svg';
function el(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

let accentColor = '';
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => (accentColor = ''));

function drawOverlay(svg: SVGSVGElement) {
  if (!selection) return;
  const g = el('g', { class: 'overlay' });
  const accent = (accentColor ||=
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2563eb');
  const handle = (x: number, y: number, kind: string, i: number, shape: 'circle' | 'square' | 'ring' = 'circle') => {
    const common = { 'data-handle': kind, 'data-i': i, stroke: accent, 'stroke-width': 1.5, style: 'cursor:move' };
    if (shape === 'square')
      g.append(el('rect', { x: x - 5, y: y - 5, width: 10, height: 10, rx: 2, fill: '#fff', ...common }));
    else
      g.append(
        el('circle', {
          cx: x,
          cy: y,
          r: shape === 'ring' ? 4 : 5.5,
          fill: shape === 'ring' ? '#fff' : accent,
          ...common,
        }),
      );
  };
  if (selection.kind === 'node') {
    const n = L.nodes.get(selection.id)!;
    g.append(
      el('rect', {
        x: n.x - 4,
        y: n.y - 4,
        width: n.w + 8,
        height: n.h + 8,
        rx: 6,
        fill: 'none',
        stroke: accent,
        'stroke-width': 1.5,
        'stroke-dasharray': '4 3',
        'pointer-events': 'none',
      }),
    );
    handle(n.x + n.w + 4, n.y + n.h + 4, 'resize', 0, 'square');
  } else if (selection.kind === 'panel') {
    const p = L.panels.find((x) => x.decl.id === selection!.id)!;
    g.append(
      el('rect', {
        x: p.box.x - 3,
        y: p.box.y - 3,
        width: p.box.w + 6,
        height: p.box.h + 6,
        rx: 12,
        fill: 'none',
        stroke: accent,
        'stroke-width': 1.5,
        'stroke-dasharray': '4 3',
        'pointer-events': 'none',
      }),
    );
    // the plugin's handles: drag one to nudge that part, double-click to reset it
    p.handles.forEach((h, i) => {
      const moved = !!diagram.layout.panels?.[p.decl.id]?.parts?.[h.part];
      handle(h.x, h.y, 'part', i, moved ? 'circle' : 'ring');
      const last = g.lastElementChild!;
      const t = el('title', {});
      t.textContent = `${h.title ?? h.part}${moved ? ' · double-click to reset' : ''}`;
      last.append(t);
      last.setAttribute('style', `cursor:${h.axis === 'x' ? 'ew-resize' : h.axis === 'y' ? 'ns-resize' : 'move'}`);
    });
  } else if (selection.kind === 'group') {
    const gr = L.groups.find((x) => x.id === selection!.id)!;
    g.append(
      el('rect', {
        x: gr.x - 3,
        y: gr.y - 3,
        width: gr.w + 6,
        height: gr.h + 6,
        rx: 14,
        fill: 'none',
        stroke: accent,
        'stroke-width': 1.5,
        'stroke-dasharray': '4 3',
        'pointer-events': 'none',
      }),
    );
  } else {
    const e = L.edges.find((x) => x.key === selection!.id)!;
    g.append(
      el('path', {
        d: e.d,
        fill: 'none',
        stroke: accent,
        'stroke-width': e.style.width + 4,
        opacity: 0.25,
        'pointer-events': 'none',
      }),
    );
    const P = [e.start, ...e.via, e.end];
    for (let i = 0; i < P.length - 1; i++)
      handle((P[i].x + P[i + 1].x) / 2, (P[i].y + P[i + 1].y) / 2, 'mid', i, 'ring');
    e.via.forEach((p, i) => handle(p.x, p.y, 'via', i));
    handle(e.start.x, e.start.y, 'end', 0, 'square');
    handle(e.end.x, e.end.y, 'end', 1, 'square');
  }
  svg.append(g);
}

function showDiagnostics() {
  diagBox.innerHTML = '';
  const errors = diagram.diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagram.diagnostics.length - errors;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  summaryEl.textContent = `${plural(diagram.nodes.size, 'node')} · ${plural(diagram.edges.length, 'edge')}`;
  if (errors || warnings) {
    const bad = document.createElement('span');
    bad.className = 'bad';
    bad.textContent = ` · ${errors ? plural(errors, 'error') : plural(warnings, 'warning')}`;
    summaryEl.append(bad);
  }
  for (const d of diagram.diagnostics) {
    const div = document.createElement('div');
    div.className = d.severity;
    div.textContent = `${d.line}: ${d.message}`;
    div.onclick = () => {
      const lines = source.split('\n');
      const pos = lines.slice(0, d.line - 1).join('\n').length + (d.line > 1 ? 1 : 0);
      ta.focus();
      ta.setSelectionRange(pos, pos + (lines[d.line - 1]?.length ?? 0));
    };
    diagBox.append(div);
  }
}

function syncToolbar() {
  themeSel.value = THEME_NAMES.includes(diagram.settings.theme) ? diagram.settings.theme : 'paper';
  dirSel.value = diagram.settings.direction || 'right';
  curveSel.value = diagram.settings.curve || 'smooth';
}

// ---- inspector ----------------------------------------------------------------

function select(label: string, options: string[], value: string, onChange: (v: string) => void): HTMLElement {
  const wrap = document.createElement('label');
  wrap.className = 'field';
  const name = document.createElement('span');
  name.textContent = label;
  const s = document.createElement('select');
  for (const o of options) s.append(new Option(o || 'default', o));
  s.value = value;
  // tone fields show the colour next to the label
  const swatch = label === 'tone' ? document.createElement('i') : null;
  const paint = () => {
    wrap.classList.toggle('unset', !s.value);
    if (!swatch) return;
    swatch.className = s.value ? 'swatch' : 'swatch none';
    swatch.style.setProperty('--sw', ramp(s.value, 400) ?? 'transparent');
  };
  if (swatch) name.prepend(swatch);
  paint();
  s.onchange = () => {
    paint();
    onChange(s.value);
  };
  wrap.append(name, s);
  return wrap;
}
/** labels show newlines as `\n`, the way the source spells them */
const toField = (s: string) => s.replace(/\n/g, '\\n');
const fromField = (s: string) => s.replace(/\\n/g, '\n');

type Target = NonNullable<Sel>;

/** the label of a target, or null when the source can't take a new one (imported, generated) */
function labelOf(t: Target): string | null {
  const d =
    t.kind === 'node'
      ? diagram.nodes.get(t.id)
      : t.kind === 'group'
        ? diagram.groups.get(t.id)
        : t.kind === 'panel'
          ? diagram.panels.find((p) => p.id === t.id)
          : diagram.edges.find((e) => e.key === t.id);
  if (!d) return null;
  const editable = d.labelRef ? !d.labelRef.generated : t.kind === 'node' && !d.ref;
  return editable ? (d.label ?? '') : null;
}

function commitLabel(t: Target, text: string) {
  if (text !== labelOf(t)) commit(setLabel(source, t, text, diagram));
}

function textField(label: string, value: string, onChange: (v: string) => void): HTMLElement {
  const wrap = document.createElement('label');
  wrap.className = 'field text';
  const name = document.createElement('span');
  name.textContent = label;
  const input = document.createElement('input');
  input.value = toField(value);
  input.spellcheck = false;
  input.onchange = () => onChange(fromField(input.value));
  input.onkeydown = (e) => {
    if (e.key === 'Enter') input.blur();
    else if (e.key === 'Escape') {
      input.value = toField(value);
      input.blur();
    }
  };
  wrap.append(name, input);
  return wrap;
}

/** Edit a label in place: an input over the element, Enter saves, Esc cancels. */
function editLabelInline(t: Target, el: Element) {
  const current = labelOf(t);
  if (current === null) return;
  // groups and panels: sit on the title (or where it would go), not the middle
  const title = t.kind === 'group' || t.kind === 'panel' ? el.querySelector(':scope > text') : null;
  const r = (title ?? el).getBoundingClientRect();
  const w = Math.max(r.width + 24, 140);
  const input = document.createElement('input');
  input.className = 'label-edit';
  input.value = toField(current);
  input.spellcheck = false;
  const top = title || (t.kind !== 'group' && t.kind !== 'panel') ? r.top + r.height / 2 - 15 : r.top + 6;
  const left = title || (t.kind !== 'group' && t.kind !== 'panel') ? r.left + r.width / 2 - w / 2 : r.left + 6;
  Object.assign(input.style, { top: `${top}px`, left: `${Math.max(4, left)}px`, width: `${w}px` });
  document.body.append(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    input.remove();
    if (save) commitLabel(t, fromField(input.value));
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  };
  input.onblur = () => finish(true);
}

function button(text: string, onClick: () => void): HTMLElement {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = onClick;
  return b;
}

/** A button that drops one layout override, shown only while it is set. */
function resetButton(label: string, isSet: unknown, drop: () => void) {
  if (isSet)
    inspector.append(
      button(label, () => {
        drop();
        commitLayout();
      }),
    );
}

function renderInspector() {
  inspector.innerHTML = '';
  if (!selection) {
    inspector.innerHTML =
      '<span class="hint">Click a box, edge, group or panel to style it · double-click it to edit its text · drag to move · drag an edge to bend it · drag a panel\'s dots to adjust it · double-click a bend or dot to reset it · <kbd>alt</kbd> no snapping · <kbd>←</kbd><kbd>→</kbd> nudge</span>';
    return;
  }
  const sel = selection;
  const title = document.createElement('span');
  title.className = 'title';
  const kind = document.createElement('small');
  kind.textContent = sel.kind;
  title.append(kind, sel.id);
  inspector.append(title);
  const target = { kind: sel.kind, id: sel.id };
  const set = (key: string) => (v: string) => commit(setProp(source, target, key, v || null));
  const label = labelOf(target);
  if (label !== null)
    inspector.append(textField(sel.kind === 'panel' ? 'title' : 'label', label, (v) => commitLabel(target, v)));
  if (sel.kind === 'panel') {
    const p = diagram.panels.find((x) => x.id === sel.id)!;
    kind.textContent = p.kind;
    const opts = registry.panels.get(p.kind)?.options ?? {};
    if (p.ref)
      for (const [key, values] of Object.entries(opts))
        inspector.append(select(key, ['', ...values], p.props[key] ?? '', set(key)));
    const o = diagram.layout.panels?.[sel.id];
    resetButton('Unpin', o?.at, () => delete o!.at);
    resetButton('Reset layout', o?.parts, () => delete o!.parts);
    return;
  }
  if (sel.kind === 'node') {
    const n = diagram.nodes.get(sel.id)!;
    const p = { ...Object.assign({}, ...n.classes.map((c) => diagram.classes[c] ?? {})), ...n.props };
    inspector.append(
      select('shape', ['', ...SHAPES], n.props.shape ?? '', set('shape')),
      select('tone', ['', ...TONES], n.props.tone ?? '', set('tone')),
      select('border', ['', 'solid', 'dashed', 'dotted'], n.props['border-style'] ?? '', set('border-style')),
    );
    if (p.shape && !n.props.shape) title.title = `shape ${p.shape} from class`;
    resetButton('Unpin', diagram.layout.nodes[sel.id], () => delete diagram.layout.nodes[sel.id]);
  } else if (sel.kind === 'edge') {
    const e = diagram.edges.find((x) => x.key === sel.id)!;
    inspector.append(
      select('curve', ['', 'smooth', 'orthogonal', 'straight'], e.props.curve ?? '', set('curve')),
      select('line', ['', 'solid', 'dashed', 'dotted'], e.props.style ?? '', set('style')),
      select('tone', ['', ...TONES], e.props.tone ?? '', set('tone')),
      select('head', ['', 'arrow', 'open', 'dot', 'diamond', 'bar', 'none'], e.props.head ?? '', set('head')),
      select('flow', ['', 'true'], e.props.flow ?? '', set('flow')),
    );
    resetButton('Reset route', diagram.layout.edges[sel.id], () => delete diagram.layout.edges[sel.id]);
    if (e.ref && diagram.edges.filter((x) => x.ref === e.ref).length > 1) {
      const hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = 'style applies to every edge on this line';
      inspector.append(hint);
    }
  } else {
    const g = diagram.groups.get(sel.id)!;
    inspector.append(
      select('tone', ['', ...TONES], g.props.tone ?? '', set('tone')),
      select('border', ['', 'solid', 'dashed'], g.props['border-style'] ?? '', set('border-style')),
    );
  }
}

// ---- source updates -----------------------------------------------------------

function pushUndo(prev: string) {
  if (undoStack[undoStack.length - 1] !== prev) undoStack.push(prev);
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
}

function setSource(next: string, recordUndo = true) {
  if (next === source) return;
  if (recordUndo) pushUndo(source);
  source = next;
  const st = ta.scrollTop;
  ta.value = next;
  ta.scrollTop = st;
  persist();
}

function commit(next: string) {
  setSource(next);
  rebuild(true);
}

/** Write the (mutated) diagram.layout back into the source. */
function commitLayout() {
  commit(writeLayout(source, diagram.layout, diagram));
}

let saveTimer = 0;
function persist() {
  dirty = true;
  files[current] = source;
  if (serverMode) {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 500);
  } else {
    try {
      localStorage.setItem('yuhwa-files', JSON.stringify({ files, current }));
    } catch {
      /* private mode */
    }
  }
}

async function save() {
  if (!serverMode) return;
  files[current] = source;
  // the server writes only the files whose text changed
  const res = await fetch('/api/source', { method: 'PUT', body: JSON.stringify({ files }) });
  if (res.ok) {
    dirty = false;
    const { written = [] } = (await res.json()) as { written?: string[] };
    status(written.length ? `saved ${written.join(', ')}` : 'saved');
  } else status('save failed');
}

// ---- dragging -----------------------------------------------------------------

/** Freeze every node at its current position so manual moves are stable. */
function pinAll() {
  for (const n of L.nodes.values()) {
    const o = (diagram.layout.nodes[n.id] ??= {});
    if (o.x === undefined || o.y === undefined) {
      o.x = Math.round(n.x);
      o.y = Math.round(n.y);
    }
  }
}

function edgeOverride(key: string): EdgeOverride {
  return (diagram.layout.edges[key] ??= {});
}

function nearestSide(id: string, p: Point): Side {
  const n = L.nodes.get(id)!;
  const dx = (p.x - (n.x + n.w / 2)) / (n.w / 2);
  const dy = (p.y - (n.y + n.h / 2)) / (n.h / 2);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
}

function segDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The layout entry of a node or panel, pinned where it is drawn now. */
function pinned(id: string, isNode: boolean) {
  if (isNode) pinAll();
  const box = isNode ? L.nodes.get(id)! : L.panels.find((x) => x.decl.id === id)!.box;
  const o = isNode
    ? (diagram.layout.nodes[id] ??= {})
    : (((diagram.layout.panels ??= {})[id] ??= {}).at ??= { x: box.x, y: box.y });
  o.x ??= box.x;
  o.y ??= box.y;
  return { o, w: box.w, h: box.h };
}

/** Drag a node or panel by its centre, so boxes on one grid line share it and edges between them run straight. */
function centreDrag(id: string, isNode: boolean): Drag['move'] {
  const { o, w, h } = pinned(id, isNode);
  const cx = o.x! + w / 2;
  const cy = o.y! + h / 2;
  return (_p, d, ev) => {
    o.x = Math.round(snap(cx + d.x, ev) - w / 2);
    o.y = Math.round(snap(cy + d.y, ev) - h / 2);
  };
}

type Drag = { move: (p: Point, d: Point, e: PointerEvent) => void; moved: boolean; start: Point };
let drag: Drag | null = null;

stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !svgEl()) return;
  const t = e.target as Element;
  const hit = t.closest('[data-handle],[data-node],[data-edge-label],[data-edge],[data-group],[data-panel]');
  if (!hit) {
    selection = null;
    rebuild(false);
    return;
  }
  const start = toSvg(e);
  const svg = svgEl()!;
  frozen = { viewBox: svg.getAttribute('viewBox')!, w: svg.width.baseVal.value, h: svg.height.baseVal.value };
  let move: Drag['move'] = () => {};

  if (hit.hasAttribute('data-handle')) {
    const kind = hit.getAttribute('data-handle')!;
    const i = Number(hit.getAttribute('data-i'));
    if (selection?.kind === 'panel' && kind === 'part') {
      const id = selection.id;
      const h = L.panels.find((x) => x.decl.id === id)!.handles[i];
      const parts = (((diagram.layout.panels ??= {})[id] ??= {}).parts ??= {});
      const o0 = parts[h.part] ?? { x: 0, y: 0 };
      // the handle itself lands on the grid; the stored offset is whatever gets it there
      const by = (from: number, dd: number, ev: PointerEvent) => Math.round(snap(from + dd, ev) - from);
      move = (_p, d, ev) => {
        const a = h.axis ?? 'xy';
        // a one-axis offset is a single number along that axis, kept in x
        parts[h.part] =
          a === 'xy'
            ? { x: o0.x + by(h.x, d.x, ev), y: o0.y + by(h.y, d.y, ev) }
            : { x: o0.x + by(h[a], d[a], ev), y: 0 };
      };
    } else if (selection?.kind === 'node' && kind === 'resize') {
      const id = selection.id;
      const n = L.nodes.get(id)!;
      const w0 = n.w;
      const h0 = n.h;
      pinAll();
      move = (_p, d, ev) => {
        const o = diagram.layout.nodes[id];
        o.w = Math.max(24, snap(w0 + d.x, ev));
        o.h = Math.max(16, snap(h0 + d.y, ev));
      };
    } else if (selection?.kind === 'edge') {
      const key = selection.id;
      const e0 = L.edges.find((x) => x.key === key)!;
      if (kind === 'via' || kind === 'mid') {
        pinAll();
        const o = edgeOverride(key);
        o.via = e0.via.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
        if (kind === 'mid') o.via.splice(i, 0, { x: Math.round(start.x), y: Math.round(start.y) });
        const p0 = { ...o.via[i] };
        move = (_p, d, ev) => (o.via![i] = { x: snap(p0.x + d.x, ev), y: snap(p0.y + d.y, ev) });
      } else if (kind === 'end') {
        const o = edgeOverride(key);
        const nodeId = i === 0 ? e0.decl.from : e0.decl.to;
        move = (p) => {
          const ports: [Side | 'auto', Side | 'auto'] = o.ports ? [...o.ports] : ['auto', 'auto'];
          ports[i] = nearestSide(nodeId, p);
          o.ports = ports;
        };
      }
    }
  } else if (hit.hasAttribute('data-node')) {
    const id = hit.getAttribute('data-node')!;
    selection = { kind: 'node', id };
    move = centreDrag(id, true);
  } else if (hit.hasAttribute('data-edge-label')) {
    const key = hit.getAttribute('data-edge-label')!;
    selection = { kind: 'edge', id: key };
    const o = edgeOverride(key);
    const l0 = o.label ? { ...o.label } : { x: 0, y: 0 };
    move = (_p, d) => (o.label = { x: Math.round(l0.x + d.x), y: Math.round(l0.y + d.y) });
  } else if (hit.hasAttribute('data-edge')) {
    const key = hit.getAttribute('data-edge')!;
    selection = { kind: 'edge', id: key };
    // dragging the line itself bends it: insert a waypoint on the nearest segment
    const e0 = L.edges.find((x) => x.key === key)!;
    let o: EdgeOverride | null = null;
    let idx = 0;
    move = (_p, d, ev) => {
      if (!o) {
        pinAll();
        o = edgeOverride(key);
        o.via = e0.via.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
        const P = [e0.start, ...e0.via, e0.end];
        let best = Infinity;
        for (let s = 0; s < P.length - 1; s++) {
          const dd = segDist(start, P[s], P[s + 1]);
          if (dd < best) {
            best = dd;
            idx = s;
          }
        }
        o.via.splice(idx, 0, { x: Math.round(start.x), y: Math.round(start.y) });
      }
      o.via![idx] = { x: snap(start.x + d.x, ev), y: snap(start.y + d.y, ev) };
    };
  } else if (hit.hasAttribute('data-panel')) {
    const id = hit.getAttribute('data-panel')!;
    selection = { kind: 'panel', id };
    move = centreDrag(id, false);
  } else if (hit.hasAttribute('data-group')) {
    const id = hit.getAttribute('data-group')!;
    selection = { kind: 'group', id };
    pinAll();
    const members = [...diagram.nodes.values()]
      .filter((n) => groupPath(diagram, n.group).includes(id))
      .map((n) => n.id);
    const starts = members.map((m) => ({ ...diagram.layout.nodes[m] }));
    const viaStarts = Object.entries(diagram.layout.edges)
      .filter(([k]) => {
        const e = diagram.edges.find((x) => x.key === k);
        return e && members.includes(e.from) && members.includes(e.to);
      })
      .map(([k, o]) => ({ o, via: (o.via ?? []).map((p) => ({ ...p })), k }));
    move = (_p, d, ev) => {
      const dx = snap(d.x, ev);
      const dy = snap(d.y, ev);
      members.forEach((m, i) => {
        diagram.layout.nodes[m].x = starts[i].x! + dx;
        diagram.layout.nodes[m].y = starts[i].y! + dy;
      });
      for (const v of viaStarts) v.o.via = v.via.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    };
  }

  drag = { move, moved: false, start };
  stage.setPointerCapture(e.pointerId);
  rebuild(false);
  e.preventDefault();
});

stage.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = toSvg(e);
  const d = { x: p.x - drag.start.x, y: p.y - drag.start.y };
  if (!drag.moved && Math.hypot(d.x, d.y) < 3) return;
  drag.moved = true;
  stage.classList.add('dragging');
  drag.move(p, d, e);
  // one redraw per frame, however fast the pointer reports
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    rebuild(false);
  });
});
let frame = 0;

function endDrag() {
  if (!drag) return;
  const moved = drag.moved;
  drag = null;
  frozen = null;
  stage.classList.remove('dragging');
  if (moved) commitLayout();
  else {
    // a click: discard pins/overrides that pinAll may have introduced
    rebuild();
  }
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

stage.addEventListener('dblclick', (e) => {
  const t = e.target as Element;
  const h = t.closest('[data-handle]');
  const lbl = t.closest('[data-edge-label]');
  if (selection?.kind === 'panel' && h?.getAttribute('data-handle') === 'part') {
    const id = selection.id;
    const part = L.panels.find((x) => x.decl.id === id)?.handles[Number(h.getAttribute('data-i'))]?.part;
    const o = diagram.layout.panels?.[id];
    if (!part || !o?.parts?.[part]) return;
    delete o.parts[part];
    if (!Object.keys(o.parts).length) delete o.parts;
    commitLayout();
  } else if (selection?.kind === 'edge' && h) {
    const o = diagram.layout.edges[selection.id];
    const i = Number(h.getAttribute('data-i'));
    if (!o) return;
    if (h.getAttribute('data-handle') === 'via' && o.via) {
      o.via.splice(i, 1);
      if (!o.via.length) delete o.via;
    } else if (h.getAttribute('data-handle') === 'end' && o.ports) {
      o.ports[i] = 'auto';
    } else return;
    commitLayout();
  } else if (!h) {
    const hit = lbl ?? t.closest('[data-node],[data-edge],[data-group],[data-panel]');
    if (!hit) return;
    const [kind, id] = lbl
      ? (['edge', lbl.getAttribute('data-edge-label')!] as const)
      : (['node', 'edge', 'group', 'panel'] as const)
          .map((k) => [k, hit.getAttribute(`data-${k}`)] as const)
          .find(([, v]) => v !== null)!;
    // an edge without a label: put the input where the label will go
    const at = kind === 'edge' && !lbl ? (stage.querySelector(`[data-edge-label="${CSS.escape(id!)}"]`) ?? hit) : hit;
    editLabelInline({ kind, id: id! }, at);
  }
});

// ---- keyboard -----------------------------------------------------------------

document.addEventListener('keydown', (e) => {
  const inField =
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement ||
    e.target instanceof HTMLInputElement;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void save();
    return;
  }
  if (inField) return;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? doRedo() : doUndo();
    return;
  }
  if (e.key === 'Escape') {
    selection = null;
    rebuild(false);
    return;
  }
  const arrows: Record<string, Point> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
  };
  if (arrows[e.key] && (selection?.kind === 'node' || selection?.kind === 'panel')) {
    e.preventDefault();
    const step = e.shiftKey ? GRID : 1;
    const { o } = pinned(selection.id, selection.kind === 'node');
    o.x! += arrows[e.key].x * step;
    o.y! += arrows[e.key].y * step;
    commitLayout();
  }
});

function doUndo() {
  const prev = undoStack.pop();
  if (prev === undefined) return;
  redoStack.push(source);
  setSource(prev, false);
  rebuild(true);
}
function doRedo() {
  const next = redoStack.pop();
  if (next === undefined) return;
  undoStack.push(source);
  setSource(next, false);
  rebuild(true);
}

// ---- toolbar ------------------------------------------------------------------

for (const t of THEME_NAMES) themeSel.append(new Option(t, t));
for (const t of TEMPLATES) templateSel.append(new Option(t.name, t.name));
templateSel.onchange = () => {
  const t = TEMPLATES.find((x) => x.name === templateSel.value);
  templateSel.value = '';
  if (!t) return;
  if (t.files) {
    // replaces every tab, so ask first when there is work to lose
    if (serverMode) return status('multi-file templates need the browser editor');
    files[current] = source;
    const work = Object.values(files).some((x) => x.trim() && x !== SAMPLE);
    if (work && !confirm(`Replace all files with "${t.name}"?`)) return;
    loadFiles({ files: { [MAIN]: t.source, ...t.files }, current: MAIN });
    ta.value = source;
    persist();
    renderTabs();
    rebuild(true);
    return;
  }
  // undo brings the previous diagram back
  commit(t.source);
};
// paper is the default, so drop the line, unless an import could supply another theme
themeSel.onchange = () =>
  commit(
    setSetting(source, 'theme', themeSel.value === 'paper' && !/^\s*import\b/m.test(source) ? null : themeSel.value),
  );
dirSel.onchange = () => {
  // a new direction makes old positions meaningless
  diagram.layout.nodes = {};
  diagram.layout.edges = {};
  // panel pins go too; part nudges are named by meaning and survive the switch
  for (const p of Object.values(diagram.layout.panels ?? {})) delete p.at;
  commit(setSetting(writeLayout(source, diagram.layout, diagram), 'direction', dirSel.value));
};
curveSel.onchange = () => commit(setSetting(source, 'curve', curveSel.value === 'smooth' ? null : curveSel.value));
$('#undo').onclick = doUndo;
$('#redo').onclick = doRedo;
$('#reset').onclick = () => {
  diagram.layout = { nodes: {}, edges: {} };
  commitLayout();
};

function exportSvg(): string {
  const theme = getTheme(diagram.settings.theme);
  return renderSvg(diagram, layout(diagram, { measure: canvasMeasure(theme.font) }), { idPrefix: 'yuhwa' });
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
$('#copy-md').onclick = () => copy('```yuhwa\n' + source.replace(/\s*$/, '') + '\n```\n', 'Markdown');
$('#download').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportSvg()], { type: 'image/svg+xml' }));
  a.download = (diagram.settings.title || 'diagram').toLowerCase().replace(/[^\w]+/g, '-') + '.svg';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#share').onclick = () => {
  const many = Object.keys(files).length > 1;
  const url = `${location.origin}${location.pathname}#${many ? `files=${b64encode(JSON.stringify({ files, current }))}` : `src=${b64encode(source)}`}`;
  history.replaceState(null, '', url);
  void copy(url, 'link');
};
$('#zoom-in').onclick = () => {
  zoom = (zoom || currentScale()) * 1.25;
  rebuild(false);
};
$('#zoom-out').onclick = () => {
  zoom = (zoom || currentScale()) / 1.25;
  rebuild(false);
};
$('#zoom-fit').onclick = () => {
  zoom = 0;
  rebuild(false);
};
function currentScale(): number {
  const svg = svgEl();
  return svg ? svg.width.baseVal.value / L.bounds.w : 1;
}
saveBtn.hidden = !serverMode;
saveBtn.onclick = () => void save();
window.addEventListener('beforeunload', (e) => {
  if (serverMode && dirty) e.preventDefault();
});
window.addEventListener('resize', () => zoom || rebuild(false));

// ---- textarea -----------------------------------------------------------------

let typingTimer = 0;
let typingBase: string | null = null;
ta.addEventListener('input', () => {
  if (typingBase === null) typingBase = source;
  clearTimeout(typingTimer);
  typingTimer = window.setTimeout(() => {
    const prev = typingBase!;
    typingBase = null;
    source = ta.value;
    pushUndo(prev);
    persist();
    rebuild(true);
  }, 150);
});
ta.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
    ta.dispatchEvent(new Event('input'));
  }
});

// ---- files ----------------------------------------------------------------------

function switchTo(name: string) {
  if (name === current || !(name in files)) return;
  files[current] = source;
  histories.set(current, { undo: undoStack, redo: redoStack });
  current = name;
  source = files[name];
  const h = histories.get(name);
  undoStack = h?.undo ?? [];
  redoStack = h?.redo ?? [];
  selection = null;
  ta.value = source;
  ta.scrollTop = 0;
  persist();
  renderTabs();
  rebuild(true);
}

const fileName = (raw: string) => {
  const n = raw
    .trim()
    .replace(/^\.?\//, '')
    .replace(/\s+/g, '-');
  return !n ? '' : /\.\w+$/.test(n) ? n : `${n}.yuhwa`;
};

function addFile(name: string, text: string) {
  let n = name;
  for (let i = 2; n in files; i++) n = name.replace(/(\.\w+)?$/, `-${i}$1`);
  files[n] = text;
  switchTo(n);
  return n;
}

/** relative import path from the current file to `target` */
function importPath(target: string): string {
  const from = current.split('/').slice(0, -1);
  const to = target.split('/');
  let i = 0;
  while (i < from.length && from[i] === to[i]) i++;
  const up = from.slice(i).map(() => '..');
  return (up.length ? up.join('/') + '/' : './') + to.slice(i).join('/');
}

function renameFile(old: string) {
  const next = fileName(prompt('Rename file', old) ?? '');
  if (!next || next === old) return;
  if (next in files) return status(`${next} exists`);
  files[current] = source;
  const text = files[old];
  delete files[old];
  files[next] = text;
  // keep `import "./old.yuhwa"` lines (and commented-out ones) working
  const base = (p: string) => p.split('/').pop()!;
  for (const k of Object.keys(files))
    files[k] = files[k].replace(
      /^(\s*(?:\/\/\s*)?import\s+(?:\{[^}]*\}\s*from\s+)?")([^"]+)(")/gm,
      (m, a, path: string, b) => (base(path) === base(old) ? a + path.slice(0, -base(old).length) + base(next) + b : m),
    );
  if (current === old) current = next;
  source = files[current];
  ta.value = source;
  persist();
  renderTabs();
  rebuild(true);
}

function deleteFile(name: string) {
  if (Object.keys(files).length < 2) return;
  if (files[name].trim() && !confirm(`Delete ${name}?`)) return;
  if (name === current) switchTo(Object.keys(files).find((k) => k !== name)!);
  delete files[name];
  histories.delete(name);
  persist();
  renderTabs();
  rebuild(true);
}

function renderTabs() {
  tabsEl.innerHTML = '';
  for (const name of Object.keys(files)) {
    const b = document.createElement('button');
    b.className = 'tab';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(name === current));
    b.textContent = name;
    b.onclick = () => switchTo(name);
    // files on disk keep their names: `yuhwa edit` writes them back by path
    if (!serverMode) {
      b.title = `${name}: double-click to rename`;
      b.ondblclick = () => renameFile(name);
    }
    const x = document.createElement('span');
    x.className = 'x';
    x.textContent = '×';
    x.title = `Delete ${name}`;
    x.onclick = (e) => {
      e.stopPropagation();
      deleteFile(name);
    };
    if (!serverMode) b.append(x);
    tabsEl.append(b);
  }
  tabsEl.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  addFileBtn.hidden = serverMode;
  fillInsert();
}

const addFileBtn = $<HTMLButtonElement>('#add-file');
addFileBtn.onclick = () => {
  const name = fileName(prompt('New file name', 'shared.yuhwa') ?? '');
  if (!name) return;
  const from = current;
  const n = addFile(
    name,
    `// Shared classes and nodes. Use them from ${from} with:\n//   import "${importPath(name).replace(/^(\.\.\/)+/, './')}"\n\n.svc [tone: blue]\n`,
  );
  status(`${n} added`);
};

// ---- insert menu ------------------------------------------------------------------

function freeId(prefix: string): string {
  const taken = new Set([
    ...diagram.nodes.keys(),
    ...diagram.panels.map((p) => p.id),
    ...diagram.groups.keys(),
    ...Object.keys(diagram.classes),
    ...Object.keys(diagram.vars ?? {}),
    ...Object.keys(diagram.defs ?? {}),
  ]);
  for (let i = 1; ; i++) {
    const id = i === 1 ? prefix : `${prefix}${i}`;
    if (!taken.has(id) && !source.includes(`${id} `)) return id;
  }
}

function fillInsert() {
  insertSel.length = 1;
  const groups = new Map<string, HTMLOptGroupElement>();
  const opt = (group: string, label: string, value: string) => {
    let g = groups.get(group);
    if (!g) {
      g = document.createElement('optgroup');
      g.label = group;
      groups.set(group, g);
      insertSel.append(g);
    }
    g.append(new Option(label, value));
  };
  SNIPPETS.forEach((sn, i) => opt(sn.group, sn.label, `s${i}`));
  // panel kinds from other plugins
  for (const k of registry.panels.keys())
    if (!SNIPPETS.some((sn) => sn.text.startsWith(k + ' '))) opt('Panels', k, `k${k}`);
  for (const f of Object.keys(files)) if (f !== current) opt('Import a file', `import "${importPath(f)}"`, `f${f}`);
}

function insertBlock(text: string, top = false) {
  // panels and nodes go before the layout block the editor writes at the end
  const lay = source.search(/^layout\s*\{/m);
  const at = top ? 0 : lay >= 0 ? lay : source.length;
  const before = source.slice(0, at).replace(/\s*$/, '');
  const after = source.slice(at);
  const sep = before ? (top ? '' : '\n\n') : '';
  const next = top ? `${text}\n${source}` : `${before}${sep}${text}\n${after ? '\n' + after : ''}`;
  commit(next);
  const start = top ? 0 : before.length + sep.length;
  ta.focus();
  ta.setSelectionRange(start, start + text.length);
  // scroll the selection into view
  const line = next.slice(0, start).split('\n').length;
  ta.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(ta).lineHeight || '20'));
}

insertSel.onchange = () => {
  const v = insertSel.value;
  insertSel.value = '';
  if (v.startsWith('s')) {
    const sn = SNIPPETS[Number(v.slice(1))];
    const id = freeId(sn.id);
    insertBlock(sn.text.replaceAll('{id}', id));
    status(`${sn.label.toLowerCase()} added`);
  } else if (v.startsWith('k')) {
    const k = registry.panels.get(v.slice(1))!;
    insertBlock(`${k.name} ${freeId(k.name)} "${k.name}" {\n  // ${k.syntax ?? ''}\n}`);
  } else if (v.startsWith('f')) {
    const line = `import "${importPath(v.slice(1))}"`;
    if (source.includes(line)) return status('already imported');
    insertBlock(line, true);
  }
};

// ---- import -------------------------------------------------------------------------

const importDlg = $<HTMLDialogElement>('#import-dlg');
const importText = $<HTMLTextAreaElement>('#import-text');
const importMsg = $<HTMLDivElement>('#import-msg');
const importNew = $<HTMLInputElement>('#import-new');
let importName = 'imported.yuhwa';

function openImport(text = '', name = 'imported.yuhwa') {
  importText.value = text;
  importName = name;
  importMsg.textContent = '';
  importMsg.className = '';
  importNew.checked = !serverMode;
  importNew.disabled = serverMode;
  importDlg.showModal();
  importText.focus();
}
$('#import').onclick = () => openImport();

async function readFile(file: File) {
  openImport(await file.text(), fileName(file.name.replace(/\.(mmd|mermaid|json|txt|md)$/, '')));
}
$<HTMLInputElement>('#import-file').onchange = async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) await readFile(file);
  (e.target as HTMLInputElement).value = '';
};

// a markdown file: take the first diagram block
const fromMarkdown = (t: string) => t.match(/```(?:yuhwa|mermaid|json)[^\n]*\n([\s\S]*?)```/)?.[1] ?? t;

$('#import-go').onclick = (e) => {
  e.preventDefault();
  const raw = fromMarkdown(importText.value);
  if (!raw.trim()) return importDlg.close();
  const r = toSource(raw);
  const errs = r.diagnostics.filter((d) => d.severity === 'error');
  if (errs.length || !r.source.trim()) {
    importMsg.className = 'error';
    importMsg.textContent = errs.map((d) => d.message).join('\n') || 'nothing to import';
    return;
  }
  const what = r.format === 'yuhwa' ? 'yuhwa' : r.format === 'json' ? 'JSON' : 'Mermaid';
  if (importNew.checked) addFile(importName, r.source);
  else commit(r.source);
  importDlg.close();
  const warn = r.diagnostics.length;
  status(`imported ${what}${warn ? ` (${warn} warning${warn > 1 ? 's' : ''})` : ''}`);
};

// drop a file anywhere to import it
addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
addEventListener('drop', (e) => {
  const file = e.dataTransfer?.files[0];
  if (!file) return;
  e.preventDefault();
  void readFile(file);
});

// ---- boot ---------------------------------------------------------------------

async function boot() {
  if (serverMode) {
    const res = await fetch('/api/source');
    const j = await res.json();
    source = j.source;
    current = String(j.name).split('/').pop() || MAIN;
    serverFiles = j.files ?? {};
    document.title = `${j.name} — yuhwa`;
    status(j.name);
  } else {
    if (!loadHash()) {
      let stored: string | null = null;
      try {
        stored = localStorage.getItem('yuhwa-files');
        if (stored) loadFiles(JSON.parse(stored));
        // older versions stored a single source
        else loadFiles({ files: { [MAIN]: localStorage.getItem('yuhwa-source') ?? SAMPLE } });
      } catch {
        loadFiles({ files: { [MAIN]: SAMPLE } });
      }
    }
    files[current] = source;
  }
  // main file first, then every imported file as its own tab
  if (serverMode) files = { [current]: source, ...serverFiles };
  ta.value = source;
  renderTabs();
  rebuild(true);
  dirty = false;
}

/** `#src=` holds one file, `#files=` several; false when the hash has neither */
function loadHash(): boolean {
  const one = location.hash.match(/src=([\w-]+)/);
  const many = location.hash.match(/files=([\w-]+)/);
  try {
    if (many) loadFiles(JSON.parse(b64decode(many[1])));
    else if (one) loadFiles({ files: { [MAIN]: b64decode(one[1]) } });
    else return false;
  } catch {
    status('broken link');
    return false;
  }
  return true;
}

function loadFiles(state: { files: Record<string, string>; current?: string }) {
  files = Object.keys(state.files ?? {}).length ? { ...state.files } : { [MAIN]: SAMPLE };
  current = state.current && state.current in files ? state.current : Object.keys(files)[0];
  source = files[current];
  histories.clear();
  undoStack = [];
  redoStack = [];
}
void boot();

// a second "Open in editor" link opened in this tab only changes the hash
addEventListener('hashchange', () => {
  if (!loadHash()) return;
  ta.value = source;
  renderTabs();
  rebuild(true);
  dirty = false;
});
