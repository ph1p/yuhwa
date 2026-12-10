/**
 * Semantic checks after parsing: unknown props, tones, shapes and enum values.
 * Every message names the valid choices or a close match, so a human or an AI
 * tool can fix the source from the diagnostic alone.
 */
import type { Diagram, NodeDecl, Props } from './types.ts';
import { ALIGN_SIDES_HINT, alignProps } from './align.ts';
import { parseDate } from './date.ts';
import type { PanelKind, PanelOption } from './plugin.ts';
import { SHAPES, SHAPE_ALIASES } from './shapes.ts';
import { parsePadding } from './style.ts';
import { TONES, colorNames, isColor, isNamedColor, isSafeLink, themeColorNames, themeNames } from './theme.ts';
import { LINE_STYLES, effectiveProps } from './style.ts';
import { table } from './guard.ts';
import { SPAN_KEYS, isColorName, parseSpanStyle } from './inline.ts';
import { SIDES as BOX_SIDES } from './route/geometry.ts';

const CURVES = ['smooth', 'orthogonal', 'straight'];
/** `none` is core; `use()` adds every plugin's markers (the built-in ones too) in front of it */
const HEADS = ['none'];
/** the sides an edge may leave or enter a node by: the four of a box, or `auto` */
export const SIDES: string[] = [...BOX_SIDES, 'auto'];

/**
 * Node props that place a node next to another one: the value is that node's
 * id. `below`/`above`/`right-of`/`left-of` are screen directions, whatever the
 * diagram's `direction`; `rank` puts the node in the other node's rank.
 */
export const PLACEMENT_PROPS: string[] = ['below', 'above', 'right-of', 'left-of', 'rank'];

/**
 * Text props every element takes: nodes (label), edges (label), groups and
 * panels (title). `font` takes `sans`, `serif`, `mono` or font names. Inline
 * `{text-color: …, font-size: …, font-weight: …, font: …, italic | text}` spans
 * style part of a text.
 */
export const TEXT_PROPS: string[] = ['text-color', 'font', 'font-size', 'font-weight', 'italic'];

export const NODE_PROPS: string[] = [
  'shape',
  'color',
  'fill',
  'stroke',
  ...TEXT_PROPS,
  'sub',
  'sub-color',
  'icon',
  'stroke-width',
  'style',
  'dashed',
  'dotted',
  'radius',
  'bold',
  'shadow',
  'opacity',
  'width',
  'height',
  'link',
  'tooltip',
  'meta',
  'caps',
  'mono',
  'body-size',
  'body-color',
  'body-weight',
  'line-height',
  'max-width',
  ...PLACEMENT_PROPS,
  'align',
  'merge',
];
export const EDGE_PROPS: string[] = [
  'style',
  'stroke-width',
  'color',
  'stroke',
  'curve',
  'head',
  'tail',
  'flow',
  'opacity',
  ...TEXT_PROPS,
  'label-fill',
  'dashed',
  'dotted',
  'thick',
  'exit',
  'enter',
  'constraint',
  'caption',
  'rotate',
  'length',
  'merge',
];
export const GROUP_PROPS: string[] = [
  'color',
  'fill',
  'stroke',
  ...TEXT_PROPS,
  'style',
  'dashed',
  'dotted',
  'meta',
  'caps',
  'align',
  'merge',
  'gap',
  'padding',
  'lane',
];

/** frame props every panel takes, next to the plugin's own */
export const PANEL_PROPS: string[] = [
  'color',
  'theme',
  'background',
  'fill',
  'stroke',
  ...TEXT_PROPS,
  'stroke-width',
  'style',
  'radius',
  'shadow',
  'frame',
  'edge-color',
  'edge-width',
  'width',
  'height',
];

/** what a panel prop does, where the value alone does not say it (hover, the editor, the guide) */
export const PANEL_PROP_HELP: Record<string, string> = {
  width: "the smallest width of the panel's frame, in pixels",
  height: "the smallest height of the panel's frame, in pixels",
  frame: '`true` draws the box; panels have none unless asked (`color`, `background`, `stroke`, `shadow` also draw it)',
  theme: 'a theme name',
  stroke: '`none`, a color name or any CSS color',
};

/** allowed values for enum-like props */
export const ENUMS: Record<string, string[]> = table({
  shape: [...SHAPES],
  style: LINE_STYLES,
  curve: CURVES,
  head: HEADS,
  tail: HEADS,
  exit: SIDES,
  enter: SIDES,
  // which ends join a trunk (route.ts MERGE_ENDS): on an edge its own ends,
  // on a node or group the edges that end there, as a setting every edge
  merge: ['none', 'in', 'out', 'both'],
});
/** props whose value must be a color (or `none`/`transparent`), on nodes, edges, groups and panels */
export const COLORS: string[] = [
  'color',
  'fill',
  'stroke',
  'text-color',
  'sub-color',
  'body-color',
  'label-fill',
  'background',
  'edge-color',
];
// render passes any safe CSS through: allow the keywords and custom properties too
/** not a color: `own` holds the color names the diagram's themes define (`color brand: …`) */
const badColor = (v: string, own: Set<string>) =>
  !['none', 'transparent', 'currentcolor', 'inherit'].includes(v.toLowerCase()) &&
  !/^var\(--[\w-]+\)$/.test(v) &&
  !isColor(v) &&
  !isNamedColor(v, own);
/** why a color is unknown: a near name, else what a color may be */
export const colorHint = (v: string, own: Iterable<string>): string => {
  const names = colorNames(own);
  return didYouMean(v, names) || `: use a color name (${names.join(', ')}), #hex, rgb(), hsl() or a CSS color name`;
};
export const BOOLS: string[] = [
  'dashed',
  'dotted',
  'thick',
  'bold',
  'italic',
  'shadow',
  'flow',
  'constraint',
  'caps',
  'mono',
  'rotate',
  'lane',
];
/** the largest size, coordinate or offset a diagram takes: past it, layout math overflows to Infinity */
/** 1.x prop names, and the name 2.0 reads instead (see guide/migrate.md) */
const RENAMED_PROPS: Record<string, string> = {
  text: 'text-color',
  'label-color': 'text-color',
  'label-bg': 'label-fill',
  'border-style': 'style',
  border: 'stroke-width',
  animate: 'flow',
  'from-side': 'exit',
  'to-side': 'enter',
  tone: 'color',
};

export const MAX_NUMBER = 100_000;
/** a finite number no further than MAX_NUMBER from 0 */
export const inRange = (v: number): boolean => Number.isFinite(v) && Math.abs(v) <= MAX_NUMBER;

export const NUMBERS: string[] = [
  'stroke-width',
  'radius',
  'font-size',
  'font-weight',
  'opacity',
  'width',
  'height',
  'max-width',
  'length',
  'body-size',
  'body-weight',
  'line-height',
  'gap',
];

function distance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** the option nearest to `v` and its edit distance, ignoring case */
function closest(v: string, options: Iterable<string>): [string, number] {
  const lv = v.toLowerCase();
  let best = '';
  let bestD = Infinity;
  for (const o of options) {
    const dd = distance(lv, o.toLowerCase());
    if (dd < bestD) {
      [best, bestD] = [o, dd];
    }
  }
  return [best, bestD];
}

/** " (did you mean "x"?)" for a close match, else "" */
export function didYouMean(v: string, options: string[]): string {
  const [best, bestD] = closest(v, options);
  return bestD <= (v.length <= 3 ? 1 : Math.max(2, Math.floor(v.length / 3))) ? ` (did you mean "${best}"?)` : '';
}

function checkProps(
  props: Props,
  allowed: string[],
  what: string,
  line0: number,
  warn: (l: number, m: string) => void,
  ownColors: Set<string>,
  propLines?: Record<string, number>,
) {
  for (const [k, v] of Object.entries(props)) {
    // a prop on its own indented line is reported there
    const line = propLines?.[k] ?? line0;
    if (!allowed.includes(k)) {
      if (v === 'true' && SHAPE_ALIASES[k.toLowerCase()]) {
        // `[db]`: another tool's name for a shape
        warn(line, `Unknown ${what} prop "${k}": write [${SHAPE_ALIASES[k.toLowerCase()]}]`);
        continue;
      }
      // `[label-color: red]`, an edge's `[width: 2]`: a 1.x name
      const renamed = RENAMED_PROPS[k] ?? (what === 'edge' && k === 'width' ? 'stroke-width' : undefined);
      if (renamed) {
        warn(line, `"${k}" is now "${renamed}": write [${v === 'true' ? renamed : `${renamed}: ${v}`}]`);
        continue;
      }
      // `a -> b [dashed]` styles node b: say where edge props go
      if (what === 'node' && EDGE_PROPS.includes(k)) {
        warn(
          line,
          `"${k}" is an edge prop, but here it is on a node. On an edge line, edge props go after a colon: a -> b: [${k}]`,
        );
      } else if (k === 'label' || k === 'name' || k === 'title') {
        // `api [label: "API"]` / `a -> b [label: calls]`
        warn(
          line,
          `"${k}" is not a prop. A label follows the id in quotes: id "${v}"; an edge label follows a colon: a -> b: ${v}`,
        );
      } else {
        warn(line, `Unknown ${what} prop "${k}"${didYouMean(k, allowed) || ` (${what} props: ${allowed.join(', ')})`}`);
      }
      continue;
    }
    const opts = ENUMS[k];
    // free text may follow an enum word: `frame: browser example.com`
    const word = k === 'frame' ? v.trim().split(/\s+/)[0].toLowerCase() : v.toLowerCase();
    if (COLORS.includes(k) && badColor(v, ownColors)) {
      warn(line, `Unknown ${k} "${v}"${colorHint(v, ownColors)}`);
    } else if (k === 'shape' && SHAPE_ALIASES[word]) {
      warn(line, `Unknown shape "${v}": write shape: ${SHAPE_ALIASES[word]}`);
    } else if (opts && !opts.includes(word)) {
      const hint = opts.length ? ` (use one of: ${opts.join(', ')})` : ` (none registered: use the ${k}s plugin)`;
      warn(line, `Unknown ${k} "${v}"${didYouMean(v, opts) || hint}`);
    } else if (BOOLS.includes(k) && !['true', 'false'].includes(v)) {
      warn(line, `${k} expects true or false, got "${v}"`);
    } else if (NUMBERS.includes(k)) {
      const n = parseFloat(v);
      if (!(n >= 0 && Number.isFinite(n))) {
        warn(line, `${k} expects a number of 0 or more, got "${v}"`);
      } else if (n > MAX_NUMBER) {
        // clamped in place, so layout never sees a size it cannot add up
        warn(line, `${k} is at most ${MAX_NUMBER}, got "${v}"`);
        props[k] = String(MAX_NUMBER);
      }
    } else if (k === 'padding' && !parsePadding(v)) {
      warn(line, `padding expects 1 to 4 numbers of 0 or more, like CSS (top right bottom left), got "${v}"`);
    } else if (k === 'link' && !isSafeLink(v)) {
      warn(line, `link "${v}" is not rendered: use http(s), mailto, an #anchor or a relative path`);
    }
  }
}

/** a panel's own header props against the types its `options` declare */
function checkPanelOptions(
  props: Props,
  options: Record<string, PanelOption> | undefined,
  line: number,
  warn: (l: number, m: string) => void,
) {
  if (!options) {
    return;
  }
  for (const [k, v] of Object.entries(props)) {
    const o = options[k];
    if (o === undefined || o === 'text') {
      continue;
    }
    if (o === 'color') {
      if (!isColor(v)) {
        warn(
          line,
          `Unknown ${k} "${v}"${didYouMean(v, TONES) || ': use a color name, #hex, rgb(), hsl() or a CSS color name'}`,
        );
      }
    } else if (o === 'number') {
      if (!Number.isFinite(parseFloat(v))) {
        warn(line, `${k} expects a number, got "${v}"`);
      }
    } else if (o === 'flag') {
      if (!['true', 'false'].includes(v)) {
        warn(line, `${k} expects true or false, got "${v}"`);
      }
    } else if (o === 'date') {
      if (v.trim() !== 'now' && Number.isNaN(parseDate(v))) {
        warn(line, `${k} expects a date (YYYY-MM-DD, YYYY-MM, YYYY-Q1) or now, got "${v}"`);
      }
    } else if (!o.includes(v.toLowerCase())) {
      warn(line, `Unknown ${k} "${v}"${didYouMean(v, [...o]) || ` (use one of: ${o.join(', ')})`}`);
    }
  }
}

/** the 0-based line where a node's prop `key` was written: its own line below, its `[...]`, or the declaration */
export const propLine = (n: Pick<NodeDecl, 'ref' | 'propAt'>, key: string): number | undefined =>
  n.ref?.propLines?.[key] ?? n.propAt?.[key] ?? n.ref?.line;

/**
 * The placement prop a node uses (the first one written) and its anchor id.
 * Layout reads the same choice, so the warnings below describe what it does.
 */
export function placementOf(props: Props): [string, string] | undefined {
  for (const [k, v] of Object.entries(props)) {
    if (PLACEMENT_PROPS.includes(k) && v) {
      return [k, v.trim()];
    }
  }
}

/** `align` props: the id must name another node or group; a lone side only fits a group */
function checkAlign(d: Diagram, warn: (l: number, m: string) => void) {
  const known = (id: string) => d.nodes.has(id) || d.groups.has(id);
  for (const { decl, group, value, rest } of alignProps(d)) {
    const line = decl.ref && propLine(decl, 'align');
    const [target] = rest;
    if (line === undefined) {
      continue;
    } else if (rest.length > 1) {
      warn(line, `align takes one id: align: ${ALIGN_SIDES_HINT} id`);
    } else if (!target) {
      if (!group) {
        warn(line, `align: ${value} needs an id to line up with: align: ${value} other`);
      }
    } else if (target === decl.id) {
      warn(line, `align: ${target} lines ${decl.id} up with itself; use another id`);
    } else if (!known(target)) {
      warn(
        line,
        `align: unknown node or group "${target}"${didYouMean(target, [...d.nodes.keys(), ...d.groups.keys()])}`,
      );
    }
  }
}

/** placement props: the anchor must be another node, one prop per node, no loops */
function checkPlacement(d: Diagram, warn: (l: number, m: string) => void) {
  const anchor = new Map<string, string>();
  for (const n of d.nodes.values()) {
    const p = effectiveProps(d, n);
    const used = placementOf(p);
    if (!used) {
      continue;
    }
    const [key, id] = used;
    const line = propLine(n, key);
    for (const k of Object.keys(p)) {
      if (k !== key && PLACEMENT_PROPS.includes(k) && n.ref) {
        warn(propLine(n, k)!, `${n.id} already has ${key}: ${id}, so ${k} is ignored. A node takes one placement prop`);
      }
    }
    if (id === n.id) {
      if (n.ref) {
        warn(line!, `${key}: ${id} places ${n.id} next to itself; use another node's id`);
      }
      continue;
    }
    if (!d.nodes.has(id)) {
      if (!n.ref) {
        continue;
      }
      if (d.groups.has(id)) {
        warn(line!, `${key}: ${id} names a group; placement takes a node id`);
      } else {
        warn(line!, `${key}: unknown node "${id}"${didYouMean(id, [...d.nodes.keys()])}`);
      }
      continue;
    }
    anchor.set(n.id, id);
  }
  // each node has at most one anchor, so a loop is a chain that comes back
  const reported = new Set<string>();
  for (const start of anchor.keys()) {
    const chain: string[] = [];
    let cur: string | undefined = start;
    while (cur !== undefined && !chain.includes(cur)) {
      chain.push(cur);
      cur = anchor.get(cur);
    }
    if (cur !== start || reported.has(start)) {
      continue;
    }
    chain.forEach((id) => reported.add(id));
    const n = d.nodes.get(start)!;
    const key = placementOf(effectiveProps(d, n))![0];
    if (n.ref) {
      warn(
        propLine(n, key)!,
        `placement loop: ${[...chain, start].join(' → ')}. These nodes cannot all be placed; remove one placement prop`,
      );
    }
  }
}

/** ids that differ only in their numbers (`s1`, `s2`) are a series, not a typo */
const series = (id: string) => id.toLowerCase().replace(/\d+/g, '#');

/**
 * A node that only an edge mentions, while a declared node has an id one or
 * two edits away, is almost always a typo: `api -> dbb` next to `db "Postgres"`
 * draws a second, unlabelled box. Short ids are skipped (`a`, `b` are a series).
 */
function checkNodeTypos(d: Diagram, warn: (line: number, message: string) => void) {
  const nodes = [...d.nodes.values()];
  const declared = nodes.filter((n) => !n.implicit).map((n) => ({ id: n.id, series: series(n.id) }));
  if (!declared.length || nodes.every((n) => !n.implicit || n.id.length < 3)) {
    return;
  }
  // the line of the first edge in this file that names each id
  const edgeLine = new Map<string, number>();
  for (const e of d.edges) {
    if (e.ref) {
      for (const id of [e.from, e.to]) {
        if (!edgeLine.has(id)) {
          edgeLine.set(id, e.ref.line);
        }
      }
    }
  }
  for (const n of nodes) {
    const line = edgeLine.get(n.id);
    // only used by an import or a panel: not this file's edge
    if (!n.implicit || n.id.length < 3 || line === undefined) {
      continue;
    }
    const s = series(n.id);
    const max = n.id.length < 7 ? 1 : 2;
    const options = declared.filter((o) => o.series !== s && Math.abs(o.id.length - n.id.length) <= max);
    const [best, bestD] = closest(
      n.id,
      options.map((o) => o.id),
    );
    if (bestD <= max) {
      warn(
        line,
        `Node "${n.id}" is only used in edges (did you mean "${best}"?). If it is a separate node, declare it: ${n.id} "Label"`,
      );
    }
  }
}

/** 1.x span forms in a label, and the 2.0 form to write instead (see guide/migrate.md) */
function checkSpans(
  label: string | undefined,
  line: number,
  warn: (line: number, message: string) => void,
  ownColors: Set<string>,
): void {
  if (!label) {
    return;
  }
  for (const [, color, text] of label.matchAll(/\{(#?[\w-]+):\s*([^{}|\n]+)\}/g)) {
    if (isColorName(color) || isNamedColor(color, ownColors)) {
      warn(line, `Spans put the style before a bar: write {${color} | ${text.trim()}}`);
    }
  }
  for (const [, style] of label.matchAll(/\{([^{}|\n]+?)\s?\|[^{}\n]*\}/g)) {
    if (!parseSpanStyle(style, ownColors)) {
      warn(line, `Unknown span style "${style.trim()}": span keys are ${Object.keys(SPAN_KEYS).join(', ')}`);
    }
  }
  for (const [, color, text] of label.matchAll(/\[\[(?:([^[\]:]+):\s*)?([^[\]]+)\]\]/g)) {
    warn(line, `Chips are spans now: write {chip${color ? `, ${color.trim()}` : ''} | ${text.trim()}}`);
  }
}

/** the panel kind of a name, for its header options and where each applies */
export type PanelKinds = (kind: string) => Pick<PanelKind, 'options' | 'applies'> | undefined;

export function lint(d: Diagram, panelKinds?: PanelKinds): void {
  const warn = (line: number, message: string) =>
    d.diagnostics.push({ line: line + 1, message, severity: 'warning', code: 'lint' });
  const ownColors = themeColorNames(d.themes);
  for (const n of d.nodes.values()) {
    if (n.ref) {
      const lines = { ...n.propAt, ...n.ref.propLines };
      checkProps(n.props, NODE_PROPS, 'node', n.ref.line, warn, ownColors, lines);
      checkSpans(n.label, n.ref.line, warn, ownColors);
    }
  }
  checkPlacement(d, warn);
  checkAlign(d, warn);
  const seen = new Set<number>();
  for (const e of d.edges) {
    if (!e.ref) {
      continue;
    } // imported: checked in its own file
    const line = e.ref.line;
    if (seen.has(line)) {
      continue;
    }
    seen.add(line);
    checkProps(e.props, EDGE_PROPS, 'edge', line, warn, ownColors, e.ref.propLines);
    checkSpans(e.label, line, warn, ownColors);
  }
  for (const g of d.groups.values()) {
    if (g.ref) {
      checkProps(g.props, GROUP_PROPS, 'group', g.ref.line, warn, ownColors, g.ref.propLines);
      checkSpans(g.label, g.ref.line, warn, ownColors);
    }
  }
  checkNodeTypos(d, warn);
  const names = themeNames(d.themes);
  for (const p of d.panels) {
    if (!p.ref) {
      continue;
    }
    const line = p.lines?.[0] ?? p.ref.line;
    const pp = p.props;
    if (pp.theme && !names.includes(pp.theme)) {
      warn(line, `Unknown theme "${pp.theme}"${didYouMean(pp.theme, names) || ` (themes: ${names.join(', ')})`}`);
    }
    for (const k of COLORS) {
      if (pp[k] && badColor(pp[k], ownColors)) {
        warn(line, `Unknown ${k} "${pp[k]}"${colorHint(pp[k], ownColors)}`);
      }
    }
    const kind = panelKinds?.(p.kind);
    checkPanelOptions(pp, kind?.options, line, warn);
    if (kind?.applies && !p.failed) {
      for (const k of Object.keys(pp)) {
        const where = kind.applies(p.data, k);
        if (where) {
          warn(line, `${p.kind}: "${k}" only applies to ${where}`);
        }
      }
    }
  }
  const any = [...new Set([...NODE_PROPS, ...EDGE_PROPS, ...GROUP_PROPS])];
  for (const [c, props] of Object.entries(d.classes)) {
    const line = d.classLines?.[c];
    if (line !== undefined) {
      checkProps(props, any, `class .${c}`, line, warn, ownColors);
    }
  }
  d.diagnostics.sort((a, b) => a.line - b.line);
}
