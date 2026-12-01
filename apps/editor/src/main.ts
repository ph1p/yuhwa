import './style.css';
import {
  parse,
  layout,
  GRID,
  renderSvg,
  writeLayout,
  writePanelDrag,
  setProp,
  setLabel,
  setSetting,
  editPart,
  addEdge,
  addNode,
  removeElement,
  PANEL_PROP_HELP,
  lineStyle,
  SHAPES,
  TONES,
  THEME_NAMES,
  themeNames,
  ramp,
  canvasMeasure,
  toSource,
  registry,
  optionKind,
  svgToCanvas,
  loadFonts,
  fontStack,
  fontFamilies,
  getTheme,
  ENUMS,
  ALIGN_SIDES,
  SETTING_HELP,
  SETTING_VALUES,
  type Diagram,
  type Layout,
  type Point,
  type PanelPart,
  type PartEdit,
  type Target,
} from 'yuhwa';
import { SourceTyping, SaveQueue } from './editing.ts';
import { TEMPLATES } from './templates.ts';
import { SNIPPETS } from './snippets.ts';
import { attachLsp } from './lsp.ts';
import { enterEdit, closeIndent, shiftLines, type KeyEdit } from 'yuhwa/lsp';
import { Drags, midHandles, type Move } from './drag.ts';
import { FONT_SUGGESTIONS, available, shownFont } from './fonts.ts';
import { spacingPaths, type Spacing } from './spacing.ts';

// ---- dom ----------------------------------------------------------------------

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const ta = $<HTMLTextAreaElement>('#source');
const stage = $<HTMLDivElement>('#stage');
const diagBox = $<HTMLDivElement>('#diagnostics');
const inspector = $<HTMLElement>('#inspector');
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

.svc [blue]

user "You" [shape: circle, purple]

group app "Your app" {
  web "Web app" .svc [sub: "Next.js"]
  api "API" .svc
}
db "Database" [shape: cylinder, amber]

user -> web: visits
web -> api
api -> db: SQL

// Drag boxes, edges and labels in the preview.
// Positions are written to the layout block below.
`;

// ---- state --------------------------------------------------------------------

/** `k` tells apart panels sharing an id (parse warns): the k-th one with it, 0 when absent */
/** k: which of the declarations sharing the id (0 when unset) */
type Sel = (Target & { k?: number }) | null;

let source = '';
let diagram: Diagram;
let L: Layout;
let selection: Sel = null;
/** the spacing field under the pointer or in focus: its spaces are shaded on the canvas */
let spacing: Spacing | null = null;
let zoom = 0; // 0 = fit
let frozen: { viewBox: string; w: number; h: number } | null = null;
let undoStack: string[] = [];
let redoStack: string[] = [];
// several files: the open one is `current`, its text lives in `source`;
// `import "./other.yu"` reads the others
const MAIN = 'main.yu';
let files: Record<string, string> = { [MAIN]: '' };
let current = MAIN;
const histories = new Map<string, { undo: string[]; redo: string[] }>();
const serverMode = new URLSearchParams(location.search).has('server');

// ---- helpers ------------------------------------------------------------------

// one grid for snapping and for the dots drawn on the canvas (GRID diagram units)
const snap = (v: number, e?: { altKey: boolean }) => (e?.altKey ? Math.round(v) : Math.round(v / GRID) * GRID);
const status = (s: string) => {
  statusEl.textContent = s;
  if (s) {
    setTimeout(() => statusEl.textContent === s && (statusEl.textContent = ''), 2000);
  }
};

function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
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
  if (reparse) {
    diagram = parse(source, { file: current, resolve: (p) => (p === current ? source : files[p]) });
  }
  L = layout(diagram, { measureFor: (t) => canvasMeasure(t.font) });
  const drawn = renderSvg(diagram, L, { interactive: true, idPrefix: 'ed', snapGrid: GRID });
  stage.innerHTML = drawn;
  const empty = !diagram.nodes.size && !diagram.panels.length && !diagram.settings.title;
  stage.classList.toggle('is-empty', empty);
  if (empty) {
    const hint = document.createElement('p');
    hint.className = 'empty-hint';
    hint.textContent = Object.keys(diagram.classes).length
      ? 'Nothing to draw yet: this file only defines classes. Import it from another file, or add a node.'
      : 'Nothing to draw yet. Type a line like  a -> b  or pick something from Add. Double-click the canvas for a new node.';
    stage.append(hint);
  }
  const svg = svgEl()!;
  sizeSvg(svg);
  if (selection && !exists(selection)) {
    selection = null;
  }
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
  const shown = selKey(selection);
  if (reparse || shown !== inspected) {
    const lines = selLines(selection);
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
  if (!selection || !lines) {
    return '';
  }
  const text = source
    .split('\n')
    .slice(lines[0], lines[1] + 1)
    .join('\n');
  return [text, JSON.stringify(diagram.layout), Object.keys(diagram.classes).join()].join('\n\0');
}

// ---- canvas <-> source ----------------------------------------------------------

const selKey = (s: Sel) => (s ? `${s.kind}:${s.id}${s.k ? `#${s.k}` : ''}` : '');

/** the k-th of `list` with the selection's id */
const nth = <T>(list: T[], id: (x: T) => string, s: { id: string; k?: number }): T | undefined => {
  let k = s.k ?? 0;
  for (const x of list) {
    if (id(x) === s.id && !k--) {
      return x;
    }
  }
  return undefined;
};
const panelDecl = (s: { id: string; k?: number }) => nth(diagram.panels, (p) => p.id, s);
const laidPanel = (s: { id: string; k?: number }) => nth(L.panels, (p) => p.decl.id, s);

/** a panel's place among the drawn panels with its id */
function panelIndex(el: Element, id: string): number {
  const all = svgEl()?.querySelectorAll(`[data-panel="${CSS.escape(id)}"]`) ?? [];
  return [...all].indexOf(el);
}

/** the 0-based line of the `}` closing a block opened on `line` (or `line` itself) */
function blockEnd(line: number): number {
  const ls = source.split('\n');
  let depth = 0;
  for (let i = line; i < ls.length; i++) {
    for (const ch of ls[i].replace(/"[^"]*"/g, '')) {
      if (ch === '{') {
        depth++;
      } else if (ch === '}' && --depth === 0) {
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
function selLines(s: Sel): [number, number] | null {
  if (!s) {
    return null;
  }
  if (s.kind === 'node') {
    const n = diagram.nodes.get(s.id);
    if (!n) {
      return null;
    }
    if (!n.ref || n.implicit) {
      // declared only by edges: point at the first edge that names it
      const l = diagram.edges.find((e) => (e.from === s.id || e.to === s.id) && e.ref)?.ref!.line;
      return l === undefined ? null : [l, l];
    }
    const end = Math.max(n.ref.line, n.bodyLines?.[1] ?? 0, ...Object.values(n.ref.propLines ?? {}));
    return [n.ref.line, end];
  }
  if (s.kind === 'edge') {
    const l = diagram.edges.find((e) => e.key === s.id)?.ref?.line;
    return l === undefined ? null : [l, l];
  }
  if (s.kind === 'group') {
    const l = diagram.groups.get(s.id)?.ref?.line;
    return l === undefined ? null : [l, blockEnd(l)];
  }
  return panelDecl(s)?.lines ?? null;
}

/** the innermost element whose source covers 0-based `line`; nodes win ties */
function elementAt(line: number): Sel {
  let best: Sel = null;
  let size = Infinity;
  const consider = (s: NonNullable<Sel>) => {
    const r = selLines(s);
    if (r && line >= r[0] && line <= r[1] && r[1] - r[0] < size) {
      best = s;
      size = r[1] - r[0];
    }
  };
  for (const n of diagram.nodes.values()) {
    if (!n.implicit) {
      consider({ kind: 'node', id: n.id });
    }
  }
  for (const e of diagram.edges) {
    consider({ kind: 'edge', id: e.key });
  }
  for (const id of diagram.groups.keys()) {
    consider({ kind: 'group', id });
  }
  const seen = new Map<string, number>();
  for (const p of diagram.panels) {
    const k = seen.get(p.id) ?? 0;
    seen.set(p.id, k + 1);
    consider({ kind: 'panel', id: p.id, k });
  }
  return best && exists(best) ? best : null;
}

/** scroll the stage so the element is in view */
function revealOnCanvas(s: NonNullable<Sel>) {
  const attr = { node: 'data-node', edge: 'data-edge', group: 'data-group', panel: 'data-panel' }[s.kind];
  const el = svgEl()?.querySelectorAll(`[${attr}="${CSS.escape(s.id)}"]`)[s.k ?? 0];
  if (!el) {
    return;
  }
  const r = el.getBoundingClientRect();
  const b = stage.getBoundingClientRect();
  if (r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom) {
    return;
  }
  stage.scrollBy({
    left: r.left + r.width / 2 - (b.left + b.width / 2),
    top: r.top + r.height / 2 - (b.top + b.height / 2),
    behavior: 'smooth',
  });
}

/** the caret moved in the source: select what it sits on */
function selectFromCaret() {
  if (ta.value !== source) {
    return;
  } // still typing: the parse is stale
  const next = elementAt(source.slice(0, ta.selectionStart).split('\n').length - 1);
  if (selKey(next) === selKey(selection)) {
    return;
  }
  selection = next;
  rebuild(false);
  if (next) {
    revealOnCanvas(next);
  }
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const fitScale = () => {
  const B = L.bounds;
  return Math.min(1.5, Math.max(0.2, Math.min((stage.clientWidth - 48) / B.w, (stage.clientHeight - 48) / B.h)));
};

/** the svg's on-screen size: the zoom, or fit; a drag keeps the size it started with */
function sizeSvg(svg: SVGSVGElement) {
  const B = L.bounds;
  const scale = zoom || fitScale();
  if (frozen) {
    svg.setAttribute('viewBox', frozen.viewBox);
    svg.setAttribute('width', String(frozen.w));
    svg.setAttribute('height', String(frozen.h));
  } else {
    svg.setAttribute('width', String(Math.round(B.w * scale)));
    svg.setAttribute('height', String(Math.round(B.h * scale)));
  }
  zoomFit.textContent = `${Math.round((frozen ? frozen.w / B.w : scale) * 100)}%`;
  zoomFit.title = zoom ? 'Fit to view (⌘0)' : 'Fitted to view';
}

/**
 * Zoom to `z` (0 = fit) keeping the diagram point under `at` (a pointer, or the
 * stage's centre) where it is. Only resizes the svg: no re-layout per wheel tick.
 */
function setZoom(z: number, at?: { clientX: number; clientY: number }) {
  const svg = svgEl();
  if (!svg || frozen) {
    return;
  }
  const next = z ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) : 0;
  if (next === zoom) {
    return;
  }
  const sr = stage.getBoundingClientRect();
  const ax = at?.clientX ?? sr.left + sr.width / 2;
  const ay = at?.clientY ?? sr.top + sr.height / 2;
  const r = svg.getBoundingClientRect();
  const fx = (ax - r.left) / r.width;
  const fy = (ay - r.top) / r.height;
  zoom = next;
  sizeSvg(svg);
  svg.querySelector(':scope > .overlay')?.remove();
  drawOverlay(svg);
  if (!zoom) {
    return;
  }
  const r2 = svg.getBoundingClientRect();
  stage.scrollLeft += r2.left + fx * r2.width - ax;
  stage.scrollTop += r2.top + fy * r2.height - ay;
}

function exists(s: NonNullable<Sel>): boolean {
  if (s.kind === 'node') {
    return L.nodes.has(s.id);
  }
  if (s.kind === 'group') {
    return L.groups.some((g) => g.id === s.id);
  }
  if (s.kind === 'panel') {
    return !!laidPanel(s);
  }
  return L.edges.some((e) => e.key === s.id);
}

const NS = 'http://www.w3.org/2000/svg';
function el(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    e.setAttribute(k, String(v));
  }
  return e;
}

let accentColor = '';
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => (accentColor = ''));

function drawOverlay(svg: SVGSVGElement) {
  if (!selection && !spacing) {
    return;
  }
  const g = el('g', { class: 'overlay' });
  // handles keep their on-screen size at any zoom
  const k = L.bounds.w / (svg.width.baseVal.value || L.bounds.w);
  const accent = (accentColor ||=
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2563eb');
  if (spacing) {
    const pad = Number(diagram.settings.padding ?? 24);
    // a group's gap also spaces its ranks
    const kinds: Spacing[] =
      spacing.kind === 'gap' && spacing.group ? [spacing, { ...spacing, kind: 'rank-gap' }] : [spacing];
    for (const d of kinds.flatMap((s) => spacingPaths(L, s, pad))) {
      g.append(
        el('path', {
          d,
          'fill-rule': 'evenodd',
          fill: accent,
          'fill-opacity': 0.22,
          stroke: accent,
          'stroke-width': k,
          'stroke-dasharray': `${3 * k} ${2 * k}`,
          'pointer-events': 'none',
        }),
      );
    }
  }
  if (!selection) {
    svg.append(g);
    return;
  }
  const outline = (b: { x: number; y: number; w: number; h: number }, pad: number, rx: number) =>
    g.append(
      el('rect', {
        x: b.x - pad,
        y: b.y - pad,
        width: b.w + 2 * pad,
        height: b.h + 2 * pad,
        rx,
        fill: 'none',
        stroke: accent,
        'stroke-width': 1.5,
        'stroke-dasharray': '4 3',
        'pointer-events': 'none',
      }),
    );
  const handle = (x: number, y: number, kind: string, i: number, shape: 'circle' | 'square' | 'ring' = 'circle') => {
    const common = { 'data-handle': kind, 'data-i': i, stroke: accent, 'stroke-width': 1.5 * k, style: 'cursor:move' };
    if (shape === 'square') {
      g.append(
        el('rect', { x: x - 5 * k, y: y - 5 * k, width: 10 * k, height: 10 * k, rx: 2 * k, fill: '#fff', ...common }),
      );
    } else {
      g.append(
        el('circle', {
          cx: x,
          cy: y,
          r: (shape === 'ring' ? 4 : 5.5) * k,
          fill: shape === 'ring' ? '#fff' : accent,
          ...common,
        }),
      );
    }
  };
  if (selection.kind === 'node') {
    const n = L.nodes.get(selection.id)!;
    outline(n, 4, 6);
    handle(n.x + n.w + 4, n.y + n.h + 4, 'resize', 0, 'square');
  } else if (selection.kind === 'panel') {
    const p = laidPanel(selection)!;
    outline(p.box, 3, 12);
    handle(p.box.x + p.box.w + 3, p.box.y + p.box.h + 3, 'resize', 0, 'square');
    const size = g.lastElementChild!;
    size.setAttribute('style', 'cursor:nwse-resize');
    const tip = el('title', {});
    tip.textContent = 'drag to set the smallest frame size · double-click to reset';
    size.append(tip);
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
    outline(
      L.groups.find((x) => x.id === selection!.id)!,
      3,
      14,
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
    const tip = (text: string) => {
      const t = el('title', {});
      t.textContent = text;
      g.lastElementChild!.append(t);
    };
    midHandles(e).forEach((p, i) => {
      handle(p.x, p.y, 'mid', i, 'ring');
      tip('drag to add a bend');
    });
    e.via.forEach((p, i) => {
      handle(p.x, p.y, 'via', i);
      tip('drag to move · right-click or double-click to remove');
    });
    handle(e.start.x, e.start.y, 'end', 0, 'square');
    tip('drag to pick a side · right-click to reset');
    handle(e.end.x, e.end.y, 'end', 1, 'square');
    tip('drag to pick a side · right-click to reset');
  }
  svg.append(g);
}

function showDiagnostics() {
  diagBox.innerHTML = '';
  // the language server's diagnostics: exact ranges, and quick fixes
  const diags = lsp.diagnostics(current);
  const errors = diags.filter((d) => d.severity === 1).length;
  const warnings = diags.length - errors;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  summaryEl.textContent = `${plural(diagram.nodes.size, 'node')} · ${plural(diagram.edges.length, 'edge')}`;
  if (errors || warnings) {
    const bad = document.createElement('span');
    bad.className = 'bad';
    bad.textContent = ` · ${errors ? plural(errors, 'error') : plural(warnings, 'warning')}`;
    summaryEl.append(bad);
  }
  for (const d of diags) {
    const div = document.createElement('div');
    div.className = d.severity === 1 ? 'error' : 'warning';
    const msg = typeof d.message === 'string' ? d.message : d.message.value;
    div.textContent = `${d.range.start.line + 1}: ${msg}`;
    div.onclick = () => lsp.reveal(d.range);
    // the server offers a quick fix for every "did you mean" hint
    const hint = msg.match(/did you mean "([^"\n]+)"/);
    if (hint) {
      const fix = document.createElement('button');
      fix.className = 'fix';
      fix.textContent = `use ${hint[1]}`;
      fix.onclick = (e) => {
        e.stopPropagation();
        void lsp.fix(d);
      };
      div.append(fix);
    }
    diagBox.append(div);
  }
}

function syncToolbar() {
  // the file's own `theme name { … }` definitions join the built-in ones
  const names = themeNames(diagram.themes);
  if ([...themeSel.options].map((o) => o.value).join() !== names.join()) {
    themeSel.replaceChildren();
    for (const t of names) {
      themeSel.append(new Option(t, t));
    }
  }
  themeSel.value = names.includes(diagram.settings.theme) ? diagram.settings.theme : 'paper';
  dirSel.value = diagram.settings.direction || 'right';
  curveSel.value = diagram.settings.curve || 'smooth';
}

// ---- inspector ----------------------------------------------------------------

/** a labelled row in the sidebar: name on the left, control on the right */
function row(label: string, control: HTMLElement, unset = false, cls = ''): HTMLElement {
  const wrap = document.createElement('label');
  wrap.className = `field ${cls}`.trim();
  wrap.classList.toggle('unset', unset);
  const name = document.createElement('span');
  name.textContent = label;
  wrap.append(name, control);
  return wrap;
}

function select(label: string, options: string[], value: string, onChange: (v: string) => void): HTMLElement {
  const s = document.createElement('select');
  for (const o of options) {
    s.append(new Option(o || 'default', o));
  }
  // keep a value the list does not know (from a newer syntax, or a typo) visible
  if (value && !options.includes(value)) {
    s.append(new Option(value, value));
  }
  s.value = value;
  s.onchange = () => onChange(s.value);
  return row(label, s, !value);
}
/** labels show newlines as `\n`, the way the source spells them */
const toField = (s: string) => s.replace(/\n/g, '\\n');
const fromField = (s: string) => s.replace(/\\n/g, '\n');

function input(value: string, onChange: (v: string) => void, type = 'text', placeholder = ''): HTMLInputElement {
  const el = document.createElement('input');
  el.type = type;
  el.value = type === 'text' ? toField(value) : value;
  el.placeholder = placeholder;
  el.spellcheck = false;
  if (type === 'number') {
    el.step = 'any';
  }
  el.onchange = () => onChange(type === 'text' ? fromField(el.value.trim()) : el.value);
  el.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      el.blur();
    } else if (e.key === 'Escape') {
      el.value = type === 'text' ? toField(value) : value;
      el.blur();
    }
  };
  return el;
}

/** what an empty group `gap` falls back to, and where it comes from */
function inheritedGap(parent: string | undefined): string {
  for (let id = parent, n = 0; id && n < 50; n++) {
    const p = diagram.groups.get(id);
    if (p?.props.gap) {
      return `${p.props.gap} from ${id}`;
    }
    id = p?.parent;
  }
  return `${diagram.settings.gap ?? '36'} from diagram`;
}

/** under the inspector title: what the fields below apply to */
function scope(text: string): HTMLElement {
  const p = document.createElement('p');
  p.className = 'scope';
  p.textContent = text;
  return p;
}

/** shade the spaces a field controls on the canvas while it is hovered or focused */
function shades(field: HTMLElement, s: Spacing): HTMLElement {
  const show = (on: boolean) => {
    spacing = on ? s : null;
    const svg = svgEl();
    if (svg) {
      svg.querySelector(':scope > .overlay')?.remove();
      drawOverlay(svg);
    }
  };
  field.addEventListener('mouseenter', () => show(true));
  field.addEventListener('mouseleave', () => show(field.contains(document.activeElement)));
  field.addEventListener('focusin', () => show(true));
  field.addEventListener('focusout', () => show(false));
  return field;
}

/** a diagram setting's field: an ⓘ note on what it does */
function help(key: string, el: HTMLElement): HTMLElement {
  return explained(el, SETTING_HELP[key]?.replace(/`/g, ''));
}

function textField(label: string, value: string, onChange: (v: string) => void, placeholder = ''): HTMLElement {
  return row(label, input(value, onChange, 'text', placeholder), !value, 'text');
}

/**
 * A font field, with suggestions and a note on the font the editor really
 * shows. `own`: an element's font, noted only when set (unset: the diagram's).
 */
/** the id of the `<datalist>` font inputs suggest from: installed suggestions and loaded web fonts */
function fontList(): string {
  const id = 'font-list';
  if (document.getElementById(id)) {
    return id;
  }
  const list = Object.assign(document.createElement('datalist'), { id });
  const fill = () => {
    const web = [...document.fonts].flatMap((f) => fontFamilies(f.family));
    const names = new Set([...FONT_SUGGESTIONS.filter((f, i) => i < 3 || available(f)), ...web]);
    list.replaceChildren(...[...names].map((f) => Object.assign(document.createElement('option'), { value: f })));
  };
  fill();
  // a font the diagram imports joins the list once it has loaded
  document.fonts.addEventListener('loadingdone', fill);
  document.body.append(list);
  return id;
}

function fontField(value: string, onChange: (v: string) => void, own = false): HTMLElement[] {
  const field = textField('font', value, onChange, own ? 'diagram font' : 'theme font');
  field.querySelector('input')!.setAttribute('list', fontList());
  if (own && !value) {
    return [field];
  }
  const stack = value ? fontStack(value).font : getTheme(diagram.settings.theme, diagram.themes).font;
  const { shown, missing } = shownFont(stack);
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent =
    value && missing.length
      ? `${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not on this computer, so the editor shows ${shown}. A viewer without the font sees the next one in the list.`
      : `Shown as ${shown}.`;
  return [field, note];
}
function numberField(label: string, value: string, onChange: (v: string) => void, placeholder = ''): HTMLElement {
  return row(label, input(value, onChange, 'number', placeholder), !value, 'text');
}

function toggle(label: string, on: boolean, onChange: (on: boolean) => void): HTMLElement {
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = on;
  box.onchange = () => onChange(box.checked);
  return row(label, box, !on, 'toggle');
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/** what a colour value paints: a tone name (optionally `-200`), a #hex or any CSS colour */
function cssColor(v: string, level = 400): string | undefined {
  if (!v) {
    return undefined;
  }
  const m = v.match(/^([a-z]+)(?:-(\d{2,3}))?$/);
  const r = m && ramp(m[1], (m[2] ? Number(m[2]) : level) as Parameters<typeof ramp>[1]);
  return r ?? (CSS.supports('color', v) ? v : undefined);
}
/** `<input type=color>` only takes #rrggbb */
const hex6 = (c: string | undefined) => {
  if (!c || !HEX.test(c)) {
    return '#888888';
  }
  return c.length === 4
    ? `#${c
        .slice(1)
        .split('')
        .map((x) => x + x)
        .join('')}`
    : c.toLowerCase();
};

function swatch(v: string): HTMLElement {
  const i = document.createElement('i');
  i.className = v ? 'swatch' : 'swatch none';
  if (v) {
    i.style.setProperty('--sw', cssColor(v) ?? 'transparent');
  }
  return i;
}

/** every palette colour as a dot, "default", and a custom colour that writes #hex */
function palette(value: string, onChange: (v: string) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'palette';
  const dot = (v: string, title: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dot${v ? '' : ' none'}${v === value ? ' on' : ''}`;
    b.title = title;
    b.setAttribute('aria-label', title);
    if (v) {
      b.style.setProperty('--sw', cssColor(v) ?? 'transparent');
    }
    b.onclick = () => onChange(v);
    return b;
  };
  box.append(dot('', 'default'), ...TONES.map((t) => dot(t, t)));
  const custom = document.createElement('label');
  const own = !!value && !TONES.includes(value);
  custom.className = `dot custom${own ? ' on' : ''}`;
  custom.title = 'custom colour';
  if (own) {
    custom.style.setProperty('--sw', cssColor(value) ?? 'transparent');
  }
  const pick = document.createElement('input');
  pick.type = 'color';
  pick.value = hex6(cssColor(value, 500));
  pick.onchange = () => onChange(pick.value);
  custom.append(pick);
  box.append(custom);
  return box;
}

/** a colour: the full palette under a heading that names the current one */
function toneField(label: string, value: string, onChange: (v: string) => void, inherited = ''): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'color-field';
  const head = document.createElement('div');
  head.className = 'color-head';
  const name = document.createElement('span');
  name.textContent = label;
  const cur = document.createElement('code');
  cur.textContent = value || (inherited ? `${inherited} (class)` : 'default');
  head.append(name, cur);
  // the palette, plus a text box for any CSS colour: #hex, rgb(), hsl(), names
  const text = input(value, onChange, 'text', inherited || '#hex, rgb(), hsl(), tomato');
  text.classList.add('color-text');
  wrap.append(head, palette(value, onChange), text);
  return wrap;
}

/** any other colour: a picker dot, the value as text (palette names work too) and a clear button */
function colorField(label: string, value: string, onChange: (v: string) => void, placeholder = ''): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'field color';
  wrap.classList.toggle('unset', !value);
  const name = document.createElement('span');
  name.textContent = label;
  const dot = document.createElement('label');
  dot.className = `dot${value ? '' : ' none'}`;
  dot.style.setProperty('--sw', cssColor(value, 500) ?? 'transparent');
  dot.title = 'pick a colour';
  const pick = document.createElement('input');
  pick.type = 'color';
  pick.value = hex6(cssColor(value, 500));
  pick.onchange = () => onChange(pick.value);
  dot.append(pick);
  const text = input(value, onChange, 'text', placeholder || 'none');
  wrap.append(name, dot, text);
  if (value) {
    wrap.append(button('×', () => onChange(''), 'clear'));
  }
  return wrap;
}

/** the label of a target, or null when the source can't take a new one (imported, generated) */
function labelOf(t: Target): string | null {
  const d =
    t.kind === 'node'
      ? diagram.nodes.get(t.id)
      : t.kind === 'group'
        ? diagram.groups.get(t.id)
        : t.kind === 'panel'
          ? panelDecl(t)
          : diagram.edges.find((e) => e.key === t.id);
  if (!d) {
    return null;
  }
  const editable = d.labelRef ? !d.labelRef.generated : t.kind === 'node' && !d.ref;
  return editable ? (d.label ?? '') : null;
}

function commitLabel(t: Target, text: string) {
  if (text !== labelOf(t)) {
    commit(setLabel(source, t, text, diagram));
  }
}

/** Edit a label in place: an input over the element, Enter saves, Esc cancels. */
function editLabelInline(t: Target, el: Element) {
  const current = labelOf(t);
  if (current === null) {
    return;
  }
  // groups and panels: sit on the title (or where it would go), not the middle
  const title = t.kind === 'group' || t.kind === 'panel' ? el.querySelector(':scope > text') : null;
  const r = (title ?? el).getBoundingClientRect();
  const w = Math.max(r.width + 24, 140);
  const input = document.createElement('input');
  input.className = 'label-edit';
  input.value = toField(current);
  input.spellcheck = false;
  const centred = title || (t.kind !== 'group' && t.kind !== 'panel');
  const top = centred ? r.top + r.height / 2 - 15 : r.top + 6;
  const left = centred ? r.left + r.width / 2 - w / 2 : r.left + 6;
  Object.assign(input.style, { top: `${top}px`, left: `${Math.max(4, left)}px`, width: `${w}px` });
  document.body.append(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) {
      return;
    }
    done = true;
    input.remove();
    if (save) {
      commitLabel(t, fromField(input.value));
    }
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      finish(true);
    } else if (e.key === 'Escape') {
      finish(false);
    }
  };
  input.onblur = () => finish(true);
}

function button(text: string, onClick: () => void, cls = ''): HTMLElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (cls) {
    b.className = cls;
  }
  b.onclick = onClick;
  return b;
}

/** A button that drops one layout override, shown only while it is set. */
function resetButton(label: string, isSet: unknown, drop: () => void): HTMLElement | null {
  return isSet
    ? button(label, () => {
        drop();
        commitLayout();
      })
    : null;
}

/** the section titles folded shut, kept across reloads */
const folded = new Set<string>(
  (() => {
    try {
      return JSON.parse(localStorage.getItem('yuhwa-folded') ?? '[]') as string[];
    } catch {
      return [];
    }
  })(),
);

/** a titled block in the sidebar that folds shut on a click; empty ones are left out */
function section(title: string, ...items: (HTMLElement | null | false | undefined)[]) {
  const kids = items.filter((x): x is HTMLElement => !!x);
  if (!kids.length) {
    return;
  }
  const s = document.createElement('section');
  s.classList.toggle('folded', folded.has(title));
  const h = document.createElement('h3');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = title;
  toggle.setAttribute('aria-expanded', String(!folded.has(title)));
  toggle.onclick = () => {
    const shut = s.classList.toggle('folded');
    toggle.setAttribute('aria-expanded', String(!shut));
    if (shut) {
      folded.add(title);
    } else {
      folded.delete(title);
    }
    try {
      localStorage.setItem('yuhwa-folded', JSON.stringify([...folded]));
    } catch {}
  };
  h.append(toggle);
  const body = document.createElement('div');
  body.className = 'rows';
  body.append(...kids);
  s.append(h, body);
  inspector.append(s);
}

/** `field` with an ⓘ after its name that shows what it does on hover or focus */
function explained(field: HTMLElement, help: string | undefined): HTMLElement {
  if (!help) {
    return field;
  }
  const info = document.createElement('i');
  info.className = 'info';
  info.tabIndex = 0;
  info.textContent = 'i';
  info.setAttribute('aria-label', help);
  info.dataset.tip = help;
  // reading the tip should not open the control
  info.onclick = (e) => e.preventDefault();
  field.querySelector(':scope > span')?.append(info);
  return field;
}

function hint(html: string): HTMLElement {
  const p = document.createElement('p');
  p.className = 'hint';
  p.innerHTML = html;
  return p;
}

/** the panel part whose palette is open, kept across re-renders */
let openPart: string | null = null;

const ACTION_ICON = { up: '↑', down: '↓', remove: '✕' } as const;

/** an open part row: its palette, fields and moves */
function partEditor(part: PanelPart, apply: (edit: PartEdit) => void): HTMLElement[] {
  const set = (k: string) => (v: string) => apply({ op: 'set', id: part.id, key: k, value: v || null });
  const out: HTMLElement[] = [palette(part.tone ?? '', set('color'))];
  const v = part.values ?? {};
  const fields = Object.entries(part.fields ?? {}).map(([k, opts]) =>
    // a `['', 'true']` list is an on/off switch
    opts.length === 2 && opts[0] === '' && opts[1] === 'true'
      ? toggle(k, v[k] === 'true', (on) => set(k)(on ? 'true' : ''))
      : opts.length
        ? select(k, opts, v[k] ?? '', set(k))
        : textField(k, v[k] ?? '', set(k)),
  );
  if (fields.length) {
    const rows = document.createElement('div');
    rows.className = 'rows';
    rows.append(...fields);
    out.push(rows);
  }
  if (part.actions?.length) {
    const bar = document.createElement('div');
    bar.className = 'part-actions';
    for (const op of part.actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = op === 'add' ? `+ ${part.adds ?? 'add'}` : ACTION_ICON[op];
      b.title = op === 'add' ? `add to ${part.label}` : `${op} ${part.id}`;
      b.onclick = () => apply({ op, id: part.id });
      bar.append(b);
    }
    out.push(bar);
  }
  return out;
}

/** one row per part: click to open its palette, fields and moves */
function partsList(panelId: string, parts: PanelPart[], adds?: string): HTMLElement {
  const list = document.createElement('div');
  list.className = 'parts';
  /** apply one edit; `keep` leaves the edited part (wherever it is now) open */
  const apply = (edit: PartEdit, keep = true) => {
    const r = editPart(source, panelId, edit, diagram);
    if (r.source === source) {
      return status('this part cannot be changed here');
    }
    openPart = keep && r.id ? `${panelId}:${r.id}` : null;
    commit(r.source);
  };
  let kind = '';
  for (const part of parts) {
    if (part.kind !== kind) {
      kind = part.kind;
      const h = document.createElement('div');
      h.className = 'parts-kind';
      h.textContent = kind;
      list.append(h);
    }
    const key = `${panelId}:${part.id}`;
    const item = document.createElement('div');
    item.className = 'part';
    // tree-shaped parts (treeview entries) are indented by how deep they nest
    if (part.depth) {
      item.style.marginLeft = `${Math.min(part.depth, 8) * 12}px`;
    }
    const head = document.createElement('button');
    head.type = 'button';
    head.title = `edit ${part.id}`;
    const label = document.createElement('span');
    label.textContent = part.label;
    const id = document.createElement('code');
    id.textContent = part.tone ?? '';
    head.append(swatch(part.tone ?? ''), label, id);
    // open in place: only this row's palette, fields and moves get built
    const open = (on: boolean) => {
      item.classList.toggle('open', on);
      item.replaceChildren(head, ...(on ? partEditor(part, apply) : []));
    };
    head.onclick = () => {
      const on = openPart !== key;
      list.querySelector<HTMLElement>('.part.open')?.dispatchEvent(new Event('close'));
      openPart = on ? key : null;
      open(on);
    };
    item.addEventListener('close', () => open(false));
    open(openPart === key);
    list.append(item);
  }
  if (adds) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'part-add';
    b.textContent = `+ ${adds}`;
    b.onclick = () => apply({ op: 'add' });
    list.append(b);
  }
  return list;
}

const LINE_STYLES = ['', ...ENUMS.style];
const CURVES = ['', ...SETTING_VALUES.curve];

const SETTING_HINT =
  "Click a box, edge, group or panel to style it · double-click to edit its text · drag to move · drag an edge to bend it · drag a panel's dots to adjust it · double-click a bend or dot to reset it · <kbd>alt</kbd> no snapping · <kbd>←</kbd><kbd>→</kbd> nudge";

/** with nothing selected: the diagram's own settings */
function renderSettings() {
  const s = diagram.settings;
  const set = (key: string) => (v: string) => commit(setSetting(source, key, v || null));
  const vertical = s.direction === 'down' || s.direction === 'up';
  const head = document.createElement('div');
  head.className = 'title';
  head.innerHTML = '<small>diagram</small>settings';
  inspector.append(
    head,
    scope('Whole diagram. Groups, nodes and edges can override some of these with their own props.'),
  );
  section(
    'Text',
    textField('title', s.title ?? '', set('title')),
    textField('subtitle', s.subtitle ?? '', set('subtitle')),
    ...fontField(s.font ?? '', set('font')),
    numberField('font size', s['font-size'] ?? '', set('font-size'), '14'),
  );
  section(
    'Style',
    select('theme', ['', ...themeNames(diagram.themes)], s.theme ?? '', set('theme')),
    colorField('accent', s.accent ?? '', set('accent'), 'theme'),
    colorField('background', s.background ?? '', set('background'), 'theme'),
    numberField('radius', s.radius ?? '', set('radius'), 'theme'),
    numberField('stroke', s['stroke-width'] ?? '', set('stroke-width'), 'theme'),
    colorField('edge color', s['edge-color'] ?? '', set('edge-color'), 'theme'),
    numberField('edge width', s['edge-width'] ?? '', set('edge-width'), 'theme'),
    toggle('shadow', !!s.shadow && s.shadow !== 'false', (on) => set('shadow')(on ? 'true' : '')),
    select('shape', ['', ...SHAPES], s.shape ?? '', set('shape')),
  );
  section(
    'Layout',
    select('direction', ['', 'right', 'down', 'left', 'up'], s.direction ?? '', set('direction')),
    select('curve', CURVES, s.curve ?? '', set('curve')),
    select('merge', ['', ...SETTING_VALUES.merge], s.merge ?? '', set('merge')),
    shades(help('gap', numberField('node gap', s.gap ?? '', set('gap'), '36')), { kind: 'gap' }),
    // a rank is a column when the flow runs sideways, a row when it runs down or up
    shades(
      help('rank-gap', numberField(vertical ? 'row gap' : 'column gap', s['rank-gap'] ?? '', set('rank-gap'), 'auto')),
      { kind: 'rank-gap' },
    ),
    shades(help('padding', numberField('padding', s.padding ?? '', set('padding'), '24')), { kind: 'padding' }),
    help('wrap', numberField('wrap', s.wrap ?? '', set('wrap'), 'off')),
    help('panels', select('panels', ['', 'row', 'column', 'grid', 'wrap'], s.panels ?? '', set('panels'))),
    shades(help('panel-gap', numberField('panel gap', s['panel-gap'] ?? '', set('panel-gap'), '48')), {
      kind: 'panel-gap',
    }),
    toggle('grid', !!s.grid && s.grid !== 'false', (on) => set('grid')(on ? 'true' : '')),
  );
  inspector.append(hint(SETTING_HINT));
}

function renderInspector() {
  inspector.innerHTML = '';
  if (!selection) {
    return renderSettings();
  }
  const sel = selection;
  const title = document.createElement('div');
  title.className = 'title';
  const kind = document.createElement('small');
  kind.textContent = sel.kind;
  const name = document.createElement('span');
  name.textContent = sel.id;
  const del = button('Delete', deleteSelection, 'delete');
  del.title = `delete this ${sel.kind} (Delete)`;
  const clear = button(
    '×',
    () => {
      selection = null;
      rebuild(false);
    },
    'clear',
  );
  clear.title = 'deselect (Esc)';
  title.append(kind, name, del, clear);
  inspector.append(
    title,
    scope(`Only this ${sel.kind}. Empty fields fall back to its classes, then the diagram settings.`),
  );
  const target = { kind: sel.kind, id: sel.id };
  const set = (key: string) => (v: string) => commit(setProp(source, target, key, v || null));
  const flag = (key: string, props: Record<string, string>) =>
    toggle(key, !!props[key] && props[key] !== 'false', (on) => set(key)(on ? 'true' : ''));
  // the text props every element shares: colour, font, size, weight, italic
  const textStyle = (props: Record<string, string>, size = 'auto', c: Record<string, string> = {}) => [
    colorField('text', props.text ?? props['label-color'] ?? '', set('text'), c.text),
    ...fontField(props.font ?? '', set('font'), true),
    numberField('font size', props['font-size'] ?? '', set('font-size'), c['font-size'] ?? size),
    numberField('font weight', props['font-weight'] ?? '', set('font-weight'), c['font-weight'] ?? 'auto'),
    flag('italic', props),
  ];
  // how a node or group lines up and joins its edges; class values show as placeholders.
  // `align: [side] [id]` is split into a side and the id to line up with: on a
  // group, a side without an id lines up the group's own members
  const arrange = (props: Record<string, string>, c: Record<string, string>, group: boolean) => {
    const words = (props.align ?? '').trim().split(/\s+/).filter(Boolean);
    const side = (ALIGN_SIDES as string[]).includes(words[0]) ? words[0] : '';
    const id = words.slice(side ? 1 : 0).join(' ');
    const write = (s: string, i: string) => set('align')([s, i.trim()].filter(Boolean).join(' '));
    return [
      select('merge', ['', ...ENUMS.merge], props.merge ?? '', set('merge')),
      select(group && !id ? 'align members' : 'align', ['', ...ALIGN_SIDES], side, (s) => write(s, id)),
      textField('align with', id, (i) => write(side, i), c.align ?? (group ? 'id, or empty for the members' : 'id')),
    ];
  };
  const label = labelOf(target);
  const labelField =
    label !== null && textField(sel.kind === 'panel' ? 'title' : 'label', label, (v) => commitLabel(target, v));
  if (sel.kind === 'panel') {
    const p = panelDecl(sel)!;
    const pk = registry.panels.get(p.kind);
    kind.textContent = p.kind;
    const opts = pk?.options ?? {};
    const editable = !!p.ref && !p.ref.generated;
    section('Text', labelField, ...(editable ? textStyle(p.props, 'theme') : []));
    if (editable) {
      section(
        'Options',
        ...Object.entries(opts).map(([key, opt]) => {
          const o = optionKind(opt);
          const v = p.props[key] ?? '';
          const field = (() => {
            switch (o.kind) {
              case 'select':
                return select(key, ['', ...o.values], v, set(key));
              case 'flag':
                return flag(key, p.props);
              case 'color':
                return colorField(key, v, set(key), 'default');
              case 'number':
                return numberField(key, v, set(key));
              case 'text':
                return textField(key, v, set(key));
              default:
                return o satisfies never;
            }
          })();
          return explained(field, pk?.help?.[key]);
        }),
      );
      section(
        'Size',
        explained(numberField('width', p.props.width ?? '', set('width'), 'auto'), PANEL_PROP_HELP.width),
        explained(numberField('height', p.props.height ?? '', set('height'), 'auto'), PANEL_PROP_HELP.height),
        hint('Or drag the square at the frame’s corner on the canvas.'),
      );
      // every panel has a frame and can take a colour
      section(
        'Style',
        toneField('color', p.props.color ?? '', set('color')),
        select('theme', ['', ...themeNames(diagram.themes)], p.props.theme ?? '', set('theme')),
        colorField('background', p.props.background ?? p.props.fill ?? '', set('background'), 'theme'),
        colorField('border', p.props.border ?? p.props.stroke ?? '', set('border'), 'theme'),
        select('border style', LINE_STYLES, lineStyle(p.props) ?? '', set('border-style')),
        numberField('border width', p.props['border-width'] ?? '', set('border-width'), '1'),
        colorField('edge color', p.props['edge-color'] ?? '', set('edge-color'), 'theme'),
        numberField('edge width', p.props['edge-width'] ?? '', set('edge-width'), 'theme'),
        numberField('radius', p.props.radius ?? '', set('radius'), '10'),
        flag('shadow', p.props),
        toggle('frame', p.props.frame !== 'false', (on) => set('frame')(on ? '' : 'false')),
      );
    }
    const parts = (!p.failed && pk?.parts?.(p.data as never)) || [];
    const canStyle = editable && !!pk?.editPart && !!p.lines && p.lines[1] - p.lines[0] - 1 === p.body.length;
    if (parts.length) {
      section(
        'Parts',
        canStyle
          ? partsList(sel.id, parts, pk?.adds)
          : hint('Write the panel body on its own lines to colour its parts here.'),
      );
    }
    const o = diagram.layout.panels?.[sel.id];
    section(
      'Layout',
      resetButton('Unpin', o?.at, () => delete o!.at),
      resetButton('Reset layout', o?.parts, () => delete o!.parts),
    );
    return;
  }
  if (sel.kind === 'node') {
    const n = diagram.nodes.get(sel.id)!;
    // values from classes show as placeholders
    const c: Record<string, string> = Object.assign({}, ...n.classes.map((k) => diagram.classes[k] ?? {}));
    const v = (k: string) => n.props[k] ?? '';
    section(
      'Text',
      labelField,
      textField('sub', v('sub'), set('sub'), c.sub),
      ...textStyle(n.props, 'auto', c),
      flag('bold', n.props),
      flag('mono', n.props),
      numberField('body size', v('body-size'), set('body-size'), c['body-size'] ?? 'auto'),
      colorField('body colour', v('body-color'), set('body-color'), c['body-color'] ?? 'from text'),
      textField('icon', v('icon'), set('icon'), c.icon),
      textField('link', v('link'), set('link'), c.link),
      textField('tooltip', v('tooltip'), set('tooltip'), c.tooltip),
    );
    section(
      'Colour',
      toneField('color', v('color'), set('color'), c.color),
      colorField('fill', v('fill'), set('fill'), c.fill ?? 'from color'),
      colorField('stroke', v('stroke'), set('stroke'), c.stroke ?? 'from color'),
    );
    section(
      'Shape',
      select('shape', ['', ...SHAPES], v('shape'), set('shape')),
      select('border', LINE_STYLES, lineStyle(n.props) ?? '', set('border-style')),
      numberField('border width', v('stroke-width'), set('stroke-width'), c['stroke-width'] ?? 'theme'),
      numberField('radius', v('radius'), set('radius'), c.radius ?? 'theme'),
      numberField('opacity', v('opacity'), set('opacity'), '1'),
      flag('shadow', n.props),
    );
    const others = [...diagram.nodes.keys()].filter((k) => k !== sel.id);
    section(
      'Connect',
      button('+ Connected node', () => addNodeAt({ from: sel.id, group: n.group })),
      others.length > 0 &&
        select('connect to', ['', ...others], '', (to) => to && commit(addEdge(source, { from: sel.id, to }, diagram))),
    );
    section(
      'Size',
      numberField('width', v('width'), set('width'), 'auto'),
      numberField('height', v('height'), set('height'), 'auto'),
      numberField('max width', v('max-width'), set('max-width'), 'auto'),
    );
    section(
      'Layout',
      ...arrange(n.props, c, false),
      resetButton('Unpin', diagram.layout.nodes[sel.id], () => delete diagram.layout.nodes[sel.id]),
    );
    if (c.shape && !n.props.shape) {
      title.title = `shape ${c.shape} from class`;
    }
  } else if (sel.kind === 'edge') {
    const e = diagram.edges.find((x) => x.key === sel.id)!;
    const v = (k: string) => e.props[k] ?? '';
    const heads = ['', 'arrow', 'open', 'dot', 'diamond', 'bar', 'none'];
    const sides = ['', 'top', 'right', 'bottom', 'left', 'auto'];
    section('Text', labelField, ...textStyle(e.props), colorField('label bg', v('label-bg'), set('label-bg')));
    section(
      'Line',
      toneField('color', v('color'), set('color')),
      colorField('stroke', v('stroke'), set('stroke'), 'from color'),
      select('style', LINE_STYLES, lineStyle(e.props, 'style') ?? '', set('style')),
      numberField('width', v('width'), set('width'), 'theme'),
      numberField('opacity', v('opacity'), set('opacity'), '1'),
      flag('flow', e.props),
      flag('animate', e.props),
    );
    section(
      'Ends',
      select('head', heads, v('head'), set('head')),
      select('tail', heads, v('tail'), set('tail')),
      select('exit', sides, v('exit'), set('exit')),
      select('enter', sides, v('enter'), set('enter')),
    );
    section(
      'Route',
      select('curve', CURVES, v('curve'), set('curve')),
      flag('constraint', e.props),
      select('merge', ['', ...ENUMS.merge], v('merge'), set('merge')),
      resetButton('Reset route', diagram.layout.edges[sel.id], () => delete diagram.layout.edges[sel.id]),
    );
    if (e.ref && diagram.edges.filter((x) => x.ref === e.ref).length > 1) {
      inspector.append(hint('Style applies to every edge on this line.'));
    }
  } else {
    const g = diagram.groups.get(sel.id)!;
    const v = (k: string) => g.props[k] ?? '';
    section('Text', labelField, ...textStyle(g.props), flag('caps', g.props));
    section(
      'Colour',
      toneField('color', v('color'), set('color')),
      colorField('fill', v('fill'), set('fill'), 'from color'),
      colorField('stroke', v('stroke'), set('stroke'), 'from color'),
      select('border', LINE_STYLES, lineStyle(g.props) ?? '', set('border-style')),
    );
    section(
      'Content',
      button('+ Node inside', () => addNodeAt({ group: sel.id })),
    );
    section(
      'Layout',
      ...arrange(g.props, {}, true),
      // this group only; empty takes the parent group's value, then the diagram's
      shades(
        explained(
          numberField('gap', v('gap'), set('gap'), inheritedGap(g.parent)),
          "Space between this group's members and between its ranks, px. Only this group. Empty: the parent group's gap, else the diagram's node gap.",
        ),
        { kind: 'gap', group: sel.id },
      ),
      shades(
        explained(
          textField('padding', v('padding'), set('padding'), '18, or y x, or top right bottom left'),
          "Space inside this group's border, px, like CSS: all, y x, top x bottom, or top right bottom left. Only this group.",
        ),
        { kind: 'padding', group: sel.id },
      ),
    );
  }
}

// ---- source updates -----------------------------------------------------------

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
  if (next === source) {
    return;
  }
  typing.end();
  if (recordUndo) {
    pushUndo(source);
  }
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

/** Delete the selected element from the source; refused when it shares a line it can't be cut from. */
function deleteSelection() {
  if (!selection) {
    return;
  }
  const { kind, id } = selection;
  const next = removeElement(source, { kind, id }, diagram);
  if (next === source) {
    return status(`this ${kind} cannot be deleted here, edit the source`);
  }
  selection = null;
  commit(next);
  status(`${kind} ${id} deleted`);
}

/**
 * Add a node (linked from `from`, inside `group`), select it and open its label.
 * `at`: pin its centre there, in one undo step with the insert.
 */
function addNodeAt(opts: { from?: string; group?: string }, at?: Point) {
  const id = freeId('node');
  const next = addNode(source, { id, label: 'New node', ...opts }, diagram);
  if (next === source) {
    return status('cannot add a node here');
  }
  selection = { kind: 'node', id };
  commit(next);
  if (at && L.nodes.has(id)) {
    const { o, w, h } = drags().pinned(id, true);
    o.x = Math.round(snap(at.x) - w / 2);
    o.y = Math.round(snap(at.y) - h / 2);
    // the same undo step as the insert
    setSource(writeLayout(source, diagram.layout, diagram), false);
    rebuild(true);
  }
  const el = stage.querySelector(`[data-node="${CSS.escape(id)}"]`);
  if (el) {
    editLabelInline({ kind: 'node', id }, el);
  }
}

let saveTimer = 0;
function persist() {
  files[current] = source;
  if (serverMode) {
    saves.changed();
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

const saves = new SaveQueue(async () => {
  const res = await fetch('/api/source', { method: 'PUT', body: JSON.stringify({ files }) });
  if (!res.ok) {
    throw new Error('save failed');
  }
  const { written = [] } = (await res.json()) as { written?: string[] };
  return written.length ? `saved ${written.join(', ')}` : 'saved';
}, status);

function save() {
  if (!serverMode) {
    return;
  }
  clearTimeout(saveTimer);
  return saves.save();
}

// ---- dragging -----------------------------------------------------------------

/** the drag maths for the diagram as it is drawn now */
const drags = () => new Drags(diagram, L, snap);

type Drag = { finish: () => void; move: Move; moved: boolean; start: Point };
let drag: Drag | null = null;

// ---- pan and zoom -------------------------------------------------------------

/** a pan in progress: the pointer and scroll it started from */
let pan: { x: number; y: number; left: number; top: number; moved: boolean; clear: boolean } | null = null;
let spaceDown = false;
/** touch points on the stage, for pinch zoom */
const touches = new Map<number, { x: number; y: number }>();
let pinch: { d: number; z: number; mid: { x: number; y: number } } | null = null;

function startPan(e: PointerEvent, clear: boolean) {
  pan = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop, moved: false, clear };
  stage.setPointerCapture(e.pointerId);
  stage.classList.add('panning');
  e.preventDefault();
}

const touchMid = () => {
  const [a, b] = [...touches.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
};

stage.addEventListener(
  'wheel',
  (e) => {
    // ⌘/ctrl + wheel and trackpad pinch zoom; a plain wheel scrolls
    if (!(e.ctrlKey || e.metaKey) || drag || !svgEl()) {
      return;
    }
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    setZoom(currentScale() * Math.min(2, Math.max(0.5, Math.exp(-dy * 0.01))), e);
  },
  { passive: false },
);

stage.addEventListener(
  'pointerdown',
  (e) => {
    if (e.pointerType !== 'touch') {
      return;
    }
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size !== 2) {
      return;
    }
    // a second finger: stop whatever the first one started and pinch instead
    stopDrag();
    pan = null;
    const m = touchMid();
    pinch = { d: m.d, z: currentScale(), mid: m };
    e.stopImmediatePropagation();
  },
  { capture: true },
);

stage.addEventListener(
  'pointermove',
  (e) => {
    if (!touches.has(e.pointerId)) {
      return;
    }
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || touches.size !== 2) {
      return;
    }
    const m = touchMid();
    setZoom((pinch.z * m.d) / Math.max(1, pinch.d), { clientX: m.x, clientY: m.y });
    stage.scrollLeft -= m.x - pinch.mid.x;
    stage.scrollTop -= m.y - pinch.mid.y;
    pinch.mid = m;
    e.stopImmediatePropagation();
  },
  { capture: true },
);

const dropTouch = (e: PointerEvent) => {
  touches.delete(e.pointerId);
  if (touches.size < 2) {
    pinch = null;
  }
};
stage.addEventListener('pointerup', dropTouch, { capture: true });
stage.addEventListener('pointercancel', dropTouch, { capture: true });

stage.addEventListener('pointerdown', (e) => {
  if (!svgEl() || pinch) {
    return;
  }
  // middle button or space + drag pans from anywhere
  if (e.button === 1 || (e.button === 0 && spaceDown)) {
    return startPan(e, false);
  }
  if (e.button !== 0) {
    return;
  }
  const t = e.target as Element;
  const hit = t.closest('[data-handle],[data-node],[data-edge-label],[data-edge],[data-group],[data-panel]');
  // empty canvas: drag pans, a click clears the selection
  if (!hit) {
    return startPan(e, true);
  }
  const start = toSvg(e);
  const svg = svgEl()!;
  frozen = { viewBox: svg.getAttribute('viewBox')!, w: svg.width.baseVal.value, h: svg.height.baseVal.value };
  let finish = commitLayout;
  let move: Move = () => {};
  const g = drags();

  if (hit.hasAttribute('data-handle')) {
    const kind = hit.getAttribute('data-handle')!;
    const i = Number(hit.getAttribute('data-i'));
    if (selection?.kind === 'panel' && kind === 'part') {
      const id = selection.id;
      const h = laidPanel(selection)!.handles[i];
      finish = () => commit(writePanelDrag(source, diagram, id, h));
      move = g.part(id, h);
    } else if (selection?.kind === 'panel' && kind === 'resize') {
      const target: Target = { kind: 'panel', id: selection.id };
      const decl = panelDecl(selection)!;
      move = g.panelSize(decl, laidPanel(selection)!.box);
      finish = () => {
        const { width, height } = decl.props;
        commit(setProp(setProp(source, target, 'width', width), target, 'height', height));
      };
    } else if (selection?.kind === 'node' && kind === 'resize') {
      move = g.resize(selection.id);
    } else if (selection?.kind === 'edge') {
      if (kind === 'via' || kind === 'mid') {
        move = g.via(selection.id, i, kind === 'mid' ? start : null);
      } else if (kind === 'end') {
        move = g.port(selection.id, i === 0 ? 0 : 1);
      }
    }
  } else if (hit.hasAttribute('data-node')) {
    const id = hit.getAttribute('data-node')!;
    selection = { kind: 'node', id };
    move = g.centre(id, true);
  } else if (hit.hasAttribute('data-edge-label')) {
    const key = hit.getAttribute('data-edge-label')!;
    selection = { kind: 'edge', id: key };
    move = g.label(key);
  } else if (hit.hasAttribute('data-edge')) {
    const key = hit.getAttribute('data-edge')!;
    selection = { kind: 'edge', id: key };
    move = g.bend(key, start);
  } else if (hit.hasAttribute('data-panel')) {
    const id = hit.getAttribute('data-panel')!;
    selection = { kind: 'panel', id, k: panelIndex(hit, id) };
    move = g.centre(id, false);
  } else if (hit.hasAttribute('data-group')) {
    const id = hit.getAttribute('data-group')!;
    selection = { kind: 'group', id };
    move = g.group(id);
  }

  drag = { move, finish, moved: false, start };
  stage.setPointerCapture(e.pointerId);
  rebuild(false);
  e.preventDefault();
});

stage.addEventListener('pointermove', (e) => {
  if (pan) {
    const dx = e.clientX - pan.x;
    const dy = e.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 3) {
      return;
    }
    pan.moved = true;
    stage.scrollLeft = pan.left - dx;
    stage.scrollTop = pan.top - dy;
    return;
  }
  if (!drag) {
    return;
  }
  const p = toSvg(e);
  const d = { x: p.x - drag.start.x, y: p.y - drag.start.y };
  if (!drag.moved && Math.hypot(d.x, d.y) < 3) {
    return;
  }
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
  if (pan) {
    const { moved, clear } = pan;
    pan = null;
    stage.classList.remove('panning');
    if (!moved && clear && selection) {
      selection = null;
      rebuild(false);
    }
    return;
  }
  stopDrag();
}

function stopDrag() {
  if (!drag) {
    return;
  }
  const { moved, finish } = drag;
  drag = null;
  frozen = null;
  stage.classList.remove('dragging');
  if (moved) {
    finish();
  } else {
    // a click: discard pins/overrides that pinAll may have introduced
    rebuild();
  }
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

/** a waypoint handle drops that waypoint, an end handle goes back to auto */
function resetEdgeHandle(key: string, h: Element): boolean {
  const o = diagram.layout.edges[key];
  const i = Number(h.getAttribute('data-i'));
  if (!o) {
    return false;
  }
  if (h.getAttribute('data-handle') === 'via' && o.via) {
    o.via.splice(i, 1);
    if (!o.via.length) {
      delete o.via;
    }
  } else if (h.getAttribute('data-handle') === 'end' && o.ports) {
    o.ports[i] = 'auto';
  } else {
    return false;
  }
  commitLayout();
  return true;
}

// right-click: on a handle it resets that handle, on a bent edge it drops every waypoint
stage.addEventListener('contextmenu', (e) => {
  const t = e.target as Element;
  const h = t.closest('[data-handle]');
  if (selection?.kind === 'edge' && h) {
    if (resetEdgeHandle(selection.id, h)) {
      e.preventDefault();
    }
    return;
  }
  const key = t.closest('[data-edge]')?.getAttribute('data-edge');
  const o = key ? diagram.layout.edges[key] : undefined;
  if (!key || !o?.via) {
    return;
  }
  e.preventDefault();
  delete o.via;
  selection = { kind: 'edge', id: key };
  commitLayout();
});

stage.addEventListener('dblclick', (e) => {
  const t = e.target as Element;
  const h = t.closest('[data-handle]');
  const lbl = t.closest('[data-edge-label]');
  if (selection?.kind === 'panel' && h?.getAttribute('data-handle') === 'part') {
    const id = selection.id;
    const part = laidPanel(selection)?.handles[Number(h.getAttribute('data-i'))]?.part;
    const o = diagram.layout.panels?.[id];
    if (!part || !o?.parts?.[part]) {
      return;
    }
    delete o.parts[part];
    if (!Object.keys(o.parts).length) {
      delete o.parts;
    }
    commitLayout();
  } else if (selection?.kind === 'panel' && h?.getAttribute('data-handle') === 'resize') {
    const target: Target = { kind: 'panel', id: selection.id };
    commit(setProp(setProp(source, target, 'width', null), target, 'height', null));
  } else if (selection?.kind === 'edge' && h) {
    resetEdgeHandle(selection.id, h);
  } else if (!h) {
    const hit = lbl ?? t.closest('[data-node],[data-edge],[data-group],[data-panel]');
    // double-click the empty canvas: a new node there
    if (!hit) {
      return addNodeAt({}, toSvg(e));
    }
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
  if (inField) {
    return;
  }
  if (e.key === ' ' && !e.repeat) {
    spaceDown = true;
    stage.classList.add('can-pan');
    e.preventDefault();
    return;
  }
  // ⌘+ / ⌘- / ⌘0 fit / ⌘1 100%
  const zoomKey = mod && { '=': 1.25, '+': 1.25, '-': 0.8, _: 0.8, '0': 0, '1': -1 }[e.key];
  if (zoomKey !== undefined && zoomKey !== false) {
    e.preventDefault();
    setZoom(zoomKey === -1 ? 1 : zoomKey && currentScale() * zoomKey);
    return;
  }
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
  if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
    e.preventDefault();
    deleteSelection();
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
    const { o } = drags().pinned(selection.id, selection.kind === 'node');
    o.x! += arrows[e.key].x * step;
    o.y! += arrows[e.key].y * step;
    commitLayout();
  }
});

function doUndo() {
  const prev = undoStack.pop();
  if (prev === undefined) {
    return;
  }
  redoStack.push(source);
  setSource(prev, false);
  rebuild(true);
}
function doRedo() {
  const next = redoStack.pop();
  if (next === undefined) {
    return;
  }
  undoStack.push(source);
  setSource(next, false);
  rebuild(true);
}

// ---- toolbar ------------------------------------------------------------------

for (const t of THEME_NAMES) {
  themeSel.append(new Option(t, t));
}
for (const t of TEMPLATES) {
  templateSel.append(new Option(t.name, t.name));
}
templateSel.onchange = () => {
  const t = TEMPLATES.find((x) => x.name === templateSel.value);
  templateSel.value = '';
  if (!t) {
    return;
  }
  if (t.files) {
    // replaces every tab, so ask first when there is work to lose
    if (serverMode) {
      return status('multi-file templates need the browser editor');
    }
    files[current] = source;
    const work = Object.values(files).some((x) => x.trim() && x !== SAMPLE);
    if (work && !confirm(`Replace all files with "${t.name}"?`)) {
      return;
    }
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
  for (const p of Object.values(diagram.layout.panels ?? {})) {
    delete p.at;
  }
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
  return renderSvg(diagram, layout(diagram, { measureFor: (t) => canvasMeasure(t.font) }), { idPrefix: 'yuhwa' });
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
function downloadBlob(blob: Blob, ext: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (diagram.settings.title || 'diagram').toLowerCase().replace(/[^\w]+/g, '-') + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// a web font that finishes loading changes text widths: lay out again
document.fonts?.addEventListener('loadingdone', () => {
  rebuild(false);
  if (!selection) {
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
exportMenu.querySelector('.menu-list')!.addEventListener('click', (e) => {
  if ((e.target as Element).closest('button')) {
    exportMenu.open = false;
  }
});
document.addEventListener('pointerdown', (e) => {
  if (exportMenu.open && !exportMenu.contains(e.target as Node)) {
    exportMenu.open = false;
  }
});
exportMenu.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') {
    return;
  }
  exportMenu.open = false;
  exportMenu.querySelector('summary')!.focus();
});
$('#share').onclick = () => {
  const many = Object.keys(files).length > 1;
  const url = `${location.origin}${location.pathname}#${many ? `files=${b64encode(JSON.stringify({ files, current }))}` : `src=${b64encode(source)}`}`;
  history.replaceState(null, '', url);
  void copy(url, 'link');
};
$('#zoom-in').onclick = () => setZoom(currentScale() * 1.25);
$('#zoom-out').onclick = () => setZoom(currentScale() / 1.25);
// fit, or from fit to 100%
$('#zoom-fit').onclick = () => setZoom(zoom ? 0 : 1);
function currentScale(): number {
  const svg = svgEl();
  return svg ? svg.width.baseVal.value / L.bounds.w : 1;
}
saveBtn.hidden = !serverMode;
saveBtn.onclick = () => void save();
window.addEventListener('beforeunload', (e) => {
  if (serverMode && saves.dirty) {
    e.preventDefault();
  }
});
window.addEventListener('resize', () => zoom || rebuild(false));
const releaseSpace = () => {
  spaceDown = false;
  stage.classList.remove('can-pan');
};
document.addEventListener('keyup', (e) => {
  if (e.key === ' ') {
    releaseSpace();
  }
});
window.addEventListener('blur', releaseSpace);

// ---- textarea -----------------------------------------------------------------

const typing = new SourceTyping(
  (next, startGroup) => {
    if (startGroup) {
      pushUndo(source);
    }
    source = next;
    persist();
  },
  () => rebuild(true),
);
ta.addEventListener('input', () => typing.input(ta.value));
ta.addEventListener('click', selectFromCaret);
ta.addEventListener('keyup', (e) => {
  if (/^(Arrow|Page|Home|End)/.test(e.key)) {
    selectFromCaret();
  }
});
ta.addEventListener('keydown', (e) => {
  if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) {
    return;
  }
  const { value, selectionStart: from, selectionEnd: to } = ta;
  if (e.key === 'Tab') {
    // Tab moves the whole line (an outline item nests deeper), Shift+Tab lifts it
    e.preventDefault();
    const next = shiftLines(value, from, to, e.shiftKey);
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
  if (e.key === 'Enter' && !e.shiftKey) {
    edit = enterEdit(value, from, to);
  } else if (e.key === '}' && from === to && !value.slice(lineStart, from).trim())
  // a `}` alone on its line lines up with its opener
  {
    edit = { start: lineStart, end: to, insert: closeIndent(value, from) + '}' };
  }
  if (!edit) {
    return;
  }
  e.preventDefault();
  ta.setRangeText(edit.insert, edit.start, edit.end, 'end');
  if (edit.caret !== undefined) {
    ta.setSelectionRange(edit.caret, edit.caret);
  }
  ta.dispatchEvent(new Event('input'));
});

// ---- pane sizes ---------------------------------------------------------------------

/** a drag handle that reports the pointer's position; sizes survive a reload */
function splitter(cls: string, place: (el: HTMLElement) => void, apply: (e: PointerEvent) => void) {
  const el = document.createElement('div');
  el.className = `split ${cls}`;
  el.setAttribute('role', 'separator');
  place(el);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    const up = () => {
      el.classList.remove('dragging');
      el.removeEventListener('pointermove', apply);
      el.removeEventListener('pointerup', up);
      try {
        localStorage.setItem('yuhwa-panes', JSON.stringify(panes));
      } catch {}
      if (!zoom) {
        rebuild(false);
      }
    };
    el.addEventListener('pointermove', apply);
    el.addEventListener('pointerup', up);
  });
}
const mainEl = $('main');
const leftEl = $('#left');
let panes: { left?: number; diag?: number } = {};
try {
  panes = JSON.parse(localStorage.getItem('yuhwa-panes') ?? '{}');
} catch {}
const sizePanes = () => {
  if (panes.left) {
    mainEl.style.gridTemplateColumns = `${panes.left}px 1fr var(--side)`;
  }
  if (panes.diag) {
    Object.assign(diagBox.style, { height: `${panes.diag}px`, maxHeight: 'none' });
  }
};
splitter(
  'split-x',
  (el) => leftEl.append(el),
  (e) => {
    panes.left = Math.round(Math.min(Math.max(e.clientX - mainEl.getBoundingClientRect().left, 240), innerWidth - 640));
    sizePanes();
  },
);
splitter(
  'split-y',
  (el) => diagBox.before(el),
  (e) => {
    const bottom = leftEl.getBoundingClientRect().bottom;
    panes.diag = Math.round(Math.min(Math.max(bottom - e.clientY, 40), leftEl.clientHeight - 160));
    sizePanes();
  },
);
sizePanes();

// completion, hover, F2 rename, F12 definition and quick fixes from the language server
const lsp = attachLsp({
  ta,
  files: () => ({ ...files, [current]: ta.value }),
  current: () => current,
  commit,
  open: switchTo,
  status,
  onDiagnostics: (file) => {
    if (file === current) {
      showDiagnostics();
    }
  },
});

// ---- files ----------------------------------------------------------------------

function switchTo(name: string) {
  if (name === current || !(name in files)) {
    return;
  }
  files[current] = source;
  typing.end();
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
  return !n ? '' : /\.\w+$/.test(n) ? n : `${n}.yu`;
};

function addFile(name: string, text: string) {
  let n = name;
  for (let i = 2; n in files; i++) {
    n = name.replace(/(\.\w+)?$/, `-${i}$1`);
  }
  files[n] = text;
  switchTo(n);
  return n;
}

/** relative import path from the current file to `target` */
function importPath(target: string): string {
  const from = current.split('/').slice(0, -1);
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
  if (next in files) {
    return status(`${next} exists`);
  }
  files[current] = source;
  typing.end();
  const text = files[old];
  delete files[old];
  files[next] = text;
  // keep `import "./old.yu"` lines (and commented-out ones) working
  const base = (p: string) => p.split('/').pop()!;
  for (const k of Object.keys(files)) {
    files[k] = files[k].replace(
      /^(\s*(?:\/\/\s*)?import\s+(?:\{[^}]*\}\s*from\s+)?")([^"]+)(")/gm,
      (m, a, path: string, b) => (base(path) === base(old) ? a + path.slice(0, -base(old).length) + base(next) + b : m),
    );
  }
  if (current === old) {
    current = next;
  }
  source = files[current];
  ta.value = source;
  persist();
  renderTabs();
  rebuild(true);
}

function deleteFile(name: string) {
  if (Object.keys(files).length < 2) {
    return;
  }
  if (files[name].trim() && !confirm(`Delete ${name}?`)) {
    return;
  }
  if (name === current) {
    switchTo(Object.keys(files).find((k) => k !== name)!);
  }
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
    if (!serverMode) {
      b.append(x);
    }
    tabsEl.append(b);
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
  const n = addFile(
    name,
    `// Shared classes and nodes. Use them from ${current} with:\n//   import "${importPath(name).replace(/^(\.\.\/)+/, './')}"\n\n.svc [blue]\n`,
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
    if (!taken.has(id) && !source.includes(`${id} `)) {
      return id;
    }
  }
}

function fillInsert() {
  // length = 1 drops options but keeps their (now empty) optgroups
  insertSel.replaceChildren(insertSel.options[0]);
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
  for (const k of registry.panels.keys()) {
    if (!SNIPPETS.some((sn) => sn.text.startsWith(k + ' '))) {
      opt('Panels', k, `k${k}`);
    }
  }
  for (const f of Object.keys(files)) {
    if (f !== current) {
      opt('Import a file', `import "${importPath(f)}"`, `f${f}`);
    }
  }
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
    if (source.includes(line)) {
      return status('already imported');
    }
    insertBlock(line, true);
  }
};

// ---- import -------------------------------------------------------------------------

const importDlg = $<HTMLDialogElement>('#import-dlg');
const importText = $<HTMLTextAreaElement>('#import-text');
const importMsg = $<HTMLDivElement>('#import-msg');
const importNew = $<HTMLInputElement>('#import-new');
let importName = 'imported.yu';

function openImport(text = '', name = 'imported.yu') {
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
  if (file) {
    await readFile(file);
  }
  (e.target as HTMLInputElement).value = '';
};

// a markdown file: take the first diagram block
const fromMarkdown = (t: string) => t.match(/```(?:yuhwa|mermaid|json)[^\n]*\n([\s\S]*?)```/)?.[1] ?? t;

$('#import-go').onclick = (e) => {
  e.preventDefault();
  const raw = fromMarkdown(importText.value);
  if (!raw.trim()) {
    return importDlg.close();
  }
  const r = toSource(raw);
  const errs = r.diagnostics.filter((d) => d.severity === 'error');
  if (errs.length || !r.source.trim()) {
    importMsg.className = 'error';
    importMsg.textContent = errs.map((d) => d.message).join('\n') || 'nothing to import';
    return;
  }
  const what = r.format === 'yuhwa' ? 'yuhwa' : r.format === 'json' ? 'JSON' : 'Mermaid';
  if (importNew.checked) {
    addFile(importName, r.source);
  } else {
    commit(r.source);
  }
  importDlg.close();
  const warn = r.diagnostics.length;
  status(`imported ${what}${warn ? ` (${warn} warning${warn > 1 ? 's' : ''})` : ''}`);
};

// drop a file anywhere to import it
addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) {
    e.preventDefault();
  }
});
addEventListener('drop', (e) => {
  const file = e.dataTransfer?.files[0];
  if (!file) {
    return;
  }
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
    // main file first, then every imported file as its own tab
    files = { [current]: source, ...j.files };
    document.title = `${j.name} — yuhwa`;
    status(j.name);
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
    files[current] = source;
  }
  ta.value = source;
  renderTabs();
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
  if (serverMode || !loadHash()) {
    return;
  }
  ta.value = source;
  renderTabs();
  rebuild(true);
});
