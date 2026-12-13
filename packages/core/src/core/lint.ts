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
import { LINE_STYLES, effectiveProps, parsePadding } from './style.ts';
import { TONES, colorNames, isColor, isNamedColor, isSafeLink, themeColorNames, themeNames } from './theme.ts';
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
const badColor = (color: string, own: Set<string>) =>
  !['none', 'transparent', 'currentcolor', 'inherit'].includes(color.toLowerCase()) &&
  !/^var\(--[\w-]+\)$/.test(color) &&
  !isColor(color) &&
  !isNamedColor(color, own);
/** why a color is unknown: a near name, else what a color may be */
export const colorHint = (color: string, own: Iterable<string>): string => {
  const names = colorNames(own);
  return didYouMean(color, names) || `: use a color name (${names.join(', ')}), #hex, rgb(), hsl() or a CSS color name`;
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

/** the largest size, coordinate or offset a diagram takes: past it, layout math overflows to Infinity */
export const MAX_NUMBER = 100_000;
/** a finite number no further than MAX_NUMBER from 0 */
export const inRange = (value: number): boolean => Number.isFinite(value) && Math.abs(value) <= MAX_NUMBER;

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

function distance(source: string, target: string) {
  const costs = Array.from({ length: target.length + 1 }, (_, index) => index);
  for (let row = 1; row <= source.length; row++) {
    let diagonal = costs[0];
    costs[0] = row;
    for (let col = 1; col <= target.length; col++) {
      const above = costs[col];
      costs[col] = Math.min(
        costs[col] + 1,
        costs[col - 1] + 1,
        diagonal + (source[row - 1] === target[col - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return costs[target.length];
}

/** the option nearest to `value` and its edit distance, ignoring case */
function closest(value: string, options: Iterable<string>): [string, number] {
  const lowerValue = value.toLowerCase();
  let best = '';
  let bestDistance = Infinity;
  for (const option of options) {
    const optionDistance = distance(lowerValue, option.toLowerCase());
    if (optionDistance < bestDistance) {
      [best, bestDistance] = [option, optionDistance];
    }
  }
  return [best, bestDistance];
}

/** " (did you mean "x"?)" for a close match, else "" */
export function didYouMean(value: string, options: string[]): string {
  const [best, bestDistance] = closest(value, options);
  return bestDistance <= (value.length <= 3 ? 1 : Math.max(2, Math.floor(value.length / 3)))
    ? ` (did you mean "${best}"?)`
    : '';
}

function checkProps(
  props: Props,
  allowed: string[],
  what: string,
  statementLine: number,
  warn: (line: number, message: string) => void,
  ownColors: Set<string>,
  propLines?: Record<string, number>,
) {
  for (const [key, value] of Object.entries(props)) {
    // a prop on its own indented line is reported there
    const line = propLines?.[key] ?? statementLine;
    if (!allowed.includes(key)) {
      if (value === 'true' && SHAPE_ALIASES[key.toLowerCase()]) {
        // `[db]`: another tool's name for a shape
        warn(line, `Unknown ${what} prop "${key}": write [${SHAPE_ALIASES[key.toLowerCase()]}]`);
        continue;
      }
      // `[label-color: red]`, an edge's `[width: 2]`: a 1.x name
      const renamed = RENAMED_PROPS[key] ?? (what === 'edge' && key === 'width' ? 'stroke-width' : undefined);
      if (renamed) {
        warn(line, `"${key}" is now "${renamed}": write [${value === 'true' ? renamed : `${renamed}: ${value}`}]`);
        continue;
      }
      // `a -> b [dashed]` styles node b: say where edge props go
      if (what === 'node' && EDGE_PROPS.includes(key)) {
        warn(
          line,
          `"${key}" is an edge prop, but here it is on a node. On an edge line, edge props go after a colon: a -> b: [${key}]`,
        );
      } else if (key === 'label' || key === 'name' || key === 'title') {
        // `api [label: "API"]` / `a -> b [label: calls]`
        warn(
          line,
          `"${key}" is not a prop. A label follows the id in quotes: id "${value}"; an edge label follows a colon: a -> b: ${value}`,
        );
      } else if (value === 'true' && /^[a-z][a-z0-9-]*$/.test(key)) {
        // `[brand]`: a bare word is a flag prop or a color
        const colors = colorNames(ownColors);
        const bare = [...allowed.filter((prop) => BOOLS.includes(prop)), ...(allowed.includes('shape') ? SHAPES : [])];
        warn(
          line,
          `Unknown ${what} prop or color "${key}"${
            didYouMean(key, [...bare, ...colors]) ||
            `: a bare word is a flag such as [bold], a shape or a color (${colors.join(', ')}); a theme block adds one with color ${key}: #hex`
          }`,
        );
      } else {
        warn(
          line,
          `Unknown ${what} prop "${key}"${didYouMean(key, allowed) || ` (${what} props: ${allowed.join(', ')})`}`,
        );
      }
      continue;
    }
    const choices = ENUMS[key];
    // free text may follow an enum word: `frame: browser example.com`
    const word = key === 'frame' ? value.trim().split(/\s+/)[0].toLowerCase() : value.toLowerCase();
    if (COLORS.includes(key) && badColor(value, ownColors)) {
      warn(line, `Unknown ${key} "${value}"${colorHint(value, ownColors)}`);
    } else if (key === 'shape' && SHAPE_ALIASES[word]) {
      warn(line, `Unknown shape "${value}": write shape: ${SHAPE_ALIASES[word]}`);
    } else if (choices && !choices.includes(word)) {
      const hint = choices.length
        ? ` (use one of: ${choices.join(', ')})`
        : ` (none registered: use the ${key}s plugin)`;
      warn(line, `Unknown ${key} "${value}"${didYouMean(value, choices) || hint}`);
    } else if (BOOLS.includes(key) && !['true', 'false'].includes(value)) {
      warn(line, `${key} expects true or false, got "${value}"`);
    } else if (NUMBERS.includes(key)) {
      const parsed = parseFloat(value);
      if (!(parsed >= 0 && Number.isFinite(parsed))) {
        warn(line, `${key} expects a number of 0 or more, got "${value}"`);
      } else if (parsed > MAX_NUMBER) {
        // clamped in place, so layout never sees a size it cannot add up
        warn(line, `${key} is at most ${MAX_NUMBER}, got "${value}"`);
        props[key] = String(MAX_NUMBER);
      }
    } else if (key === 'padding' && !parsePadding(value)) {
      warn(line, `padding expects 1 to 4 numbers of 0 or more, like CSS (top right bottom left), got "${value}"`);
    } else if (key === 'link' && !isSafeLink(value)) {
      warn(line, `link "${value}" is not rendered: use http(s), mailto, an #anchor or a relative path`);
    }
  }
}

/** a panel's own header props against the types its `options` declare */
function checkPanelOptions(
  props: Props,
  options: Record<string, PanelOption> | undefined,
  line: number,
  warn: (line: number, message: string) => void,
  ownColors: Set<string>,
) {
  if (!options) {
    return;
  }
  for (const [key, value] of Object.entries(props)) {
    const option = options[key];
    if (option === undefined || option === 'text') {
      continue;
    }
    if (option === 'color') {
      if (!isColor(value) && !isNamedColor(value, ownColors)) {
        warn(
          line,
          `Unknown ${key} "${value}"${didYouMean(value, TONES) || ': use a color name, #hex, rgb(), hsl() or a CSS color name'}`,
        );
      }
    } else if (option === 'number') {
      if (!Number.isFinite(parseFloat(value))) {
        warn(line, `${key} expects a number, got "${value}"`);
      }
    } else if (option === 'flag') {
      if (!['true', 'false'].includes(value)) {
        warn(line, `${key} expects true or false, got "${value}"`);
      }
    } else if (option === 'date') {
      if (value.trim() !== 'now' && Number.isNaN(parseDate(value))) {
        warn(line, `${key} expects a date (YYYY-MM-DD, YYYY-MM, YYYY-Q1) or now, got "${value}"`);
      }
    } else if (!option.includes(value.toLowerCase())) {
      warn(line, `Unknown ${key} "${value}"${didYouMean(value, [...option]) || ` (use one of: ${option.join(', ')})`}`);
    }
  }
}

/** the 0-based line where a node's prop `key` was written: its own line below, its `[...]`, or the declaration */
export const propLine = (node: Pick<NodeDecl, 'ref' | 'propAt'>, key: string): number | undefined =>
  node.ref?.propLines?.[key] ?? node.propAt?.[key] ?? node.ref?.line;

/**
 * The placement prop a node uses (the first one written) and its anchor id.
 * Layout reads the same choice, so the warnings below describe what it does.
 */
export function placementOf(props: Props): [string, string] | undefined {
  for (const [key, value] of Object.entries(props)) {
    if (PLACEMENT_PROPS.includes(key) && value) {
      return [key, value.trim()];
    }
  }
}

/** `align` props: the id must name another node or group; a lone side only fits a group */
function checkAlign(diagram: Diagram, warn: (line: number, message: string) => void) {
  const known = (id: string) => diagram.nodes.has(id) || diagram.groups.has(id);
  for (const { decl, group, value, rest } of alignProps(diagram)) {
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
        `align: unknown node or group "${target}"${didYouMean(target, [...diagram.nodes.keys(), ...diagram.groups.keys()])}`,
      );
    }
  }
}

/** placement props: the anchor must be another node, one prop per node, no loops */
function checkPlacement(diagram: Diagram, warn: (line: number, message: string) => void) {
  const anchor = new Map<string, string>();
  for (const node of diagram.nodes.values()) {
    const props = effectiveProps(diagram, node);
    const used = placementOf(props);
    if (!used) {
      continue;
    }
    const [key, id] = used;
    const line = propLine(node, key);
    for (const other of Object.keys(props)) {
      if (other !== key && PLACEMENT_PROPS.includes(other) && node.ref) {
        warn(
          propLine(node, other)!,
          `${node.id} already has ${key}: ${id}, so ${other} is ignored. A node takes one placement prop`,
        );
      }
    }
    if (id === node.id) {
      if (node.ref) {
        warn(line!, `${key}: ${id} places ${node.id} next to itself; use another node's id`);
      }
      continue;
    }
    if (!diagram.nodes.has(id)) {
      if (!node.ref) {
        continue;
      }
      if (diagram.groups.has(id)) {
        warn(line!, `${key}: ${id} names a group; placement takes a node id`);
      } else {
        warn(line!, `${key}: unknown node "${id}"${didYouMean(id, [...diagram.nodes.keys()])}`);
      }
      continue;
    }
    anchor.set(node.id, id);
  }
  // each node has at most one anchor, so a loop is a chain that comes back
  const reported = new Set<string>();
  for (const start of anchor.keys()) {
    const chain: string[] = [];
    let current: string | undefined = start;
    while (current !== undefined && !chain.includes(current)) {
      chain.push(current);
      current = anchor.get(current);
    }
    if (current !== start || reported.has(start)) {
      continue;
    }
    chain.forEach((id) => reported.add(id));
    const node = diagram.nodes.get(start)!;
    const key = placementOf(effectiveProps(diagram, node))![0];
    if (node.ref) {
      warn(
        propLine(node, key)!,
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
function checkNodeTypos(diagram: Diagram, warn: (line: number, message: string) => void) {
  const nodes = [...diagram.nodes.values()];
  const declared = nodes.filter((node) => !node.implicit).map((node) => ({ id: node.id, series: series(node.id) }));
  if (!declared.length || nodes.every((node) => !node.implicit || node.id.length < 3)) {
    return;
  }
  // the line of the first edge in this file that names each id
  const edgeLine = new Map<string, number>();
  for (const edge of diagram.edges) {
    if (edge.ref) {
      for (const id of [edge.from, edge.to]) {
        if (!edgeLine.has(id)) {
          edgeLine.set(id, edge.ref.line);
        }
      }
    }
  }
  for (const node of nodes) {
    const line = edgeLine.get(node.id);
    // only used by an import or a panel: not this file's edge
    if (!node.implicit || node.id.length < 3 || line === undefined) {
      continue;
    }
    const ownSeries = series(node.id);
    const max = node.id.length < 7 ? 1 : 2;
    const options = declared.filter(
      (option) => option.series !== ownSeries && Math.abs(option.id.length - node.id.length) <= max,
    );
    const [best, bestDistance] = closest(
      node.id,
      options.map((option) => option.id),
    );
    if (bestDistance <= max) {
      warn(
        line,
        `Node "${node.id}" is only used in edges (did you mean "${best}"?). If it is a separate node, declare it: ${node.id} "Label"`,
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
) {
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

export function lint(diagram: Diagram, panelKinds?: PanelKinds): void {
  const warn = (line: number, message: string) =>
    diagram.diagnostics.push({ line: line + 1, message, severity: 'warning', code: 'lint' });
  const ownColors = themeColorNames(diagram.themes);
  for (const node of diagram.nodes.values()) {
    if (node.ref) {
      const lines = { ...node.propAt, ...node.ref.propLines };
      checkProps(node.props, NODE_PROPS, 'node', node.ref.line, warn, ownColors, lines);
      checkSpans(node.label, node.ref.line, warn, ownColors);
    }
  }
  checkPlacement(diagram, warn);
  checkAlign(diagram, warn);
  const seen = new Set<number>();
  for (const edge of diagram.edges) {
    // imported: checked in its own file
    if (!edge.ref) {
      continue;
    }
    const line = edge.ref.line;
    if (seen.has(line)) {
      continue;
    }
    seen.add(line);
    checkProps(edge.props, EDGE_PROPS, 'edge', line, warn, ownColors, edge.ref.propLines);
    checkSpans(edge.label, line, warn, ownColors);
  }
  for (const group of diagram.groups.values()) {
    if (group.ref) {
      checkProps(group.props, GROUP_PROPS, 'group', group.ref.line, warn, ownColors, group.ref.propLines);
      checkSpans(group.label, group.ref.line, warn, ownColors);
    }
  }
  checkNodeTypos(diagram, warn);
  const names = themeNames(diagram.themes);
  for (const panel of diagram.panels) {
    if (!panel.ref) {
      continue;
    }
    const line = panel.lines?.[0] ?? panel.ref.line;
    const panelProps = panel.props;
    if (panelProps.theme && !names.includes(panelProps.theme)) {
      warn(
        line,
        `Unknown theme "${panelProps.theme}"${didYouMean(panelProps.theme, names) || ` (themes: ${names.join(', ')})`}`,
      );
    }
    for (const key of COLORS) {
      if (panelProps[key] && badColor(panelProps[key], ownColors)) {
        warn(line, `Unknown ${key} "${panelProps[key]}"${colorHint(panelProps[key], ownColors)}`);
      }
    }
    const kind = panelKinds?.(panel.kind);
    checkPanelOptions(panelProps, kind?.options, line, warn, ownColors);
    if (kind?.applies && !panel.failed) {
      for (const key of Object.keys(panelProps)) {
        const where = kind.applies(panel.data, key);
        if (where) {
          warn(line, `${panel.kind}: "${key}" only applies to ${where}`);
        }
      }
    }
  }
  const allProps = [...new Set([...NODE_PROPS, ...EDGE_PROPS, ...GROUP_PROPS])];
  for (const [name, props] of Object.entries(diagram.classes)) {
    const line = diagram.classLines?.[name];
    if (line !== undefined) {
      checkProps(props, allProps, `class .${name}`, line, warn, ownColors);
    }
  }
  diagram.diagnostics.sort((left, right) => left.line - right.line);
}
