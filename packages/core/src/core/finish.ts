/**
 * Checks that need the whole file, run once every line is read: a definition
 * may come after its use (themes, classes, exports, panels below the layout).
 */
import { colorHint, didYouMean, lint } from './lint.ts';
import { collecting } from './guard.ts';
import { THEMES, bool, isColor, isNamedColor, seriesWords, themeColorNames, themeNames, themePair } from './theme.ts';
import { effectiveProps, isLane } from './style.ts';
import type { PanelDecl, Props } from './types.ts';
import { PANELS, TRANSFORMS } from './registry.ts';
import { panelOverride } from './statements.ts';
import type { Parser } from './state.ts';

export function finish(p: Parser): void {
  checkThemes(p);
  checkColors(p);
  checkClasses(p);
  if (p.hasExport) {
    checkExports(p);
  }
  settlePanels(p);
  checkNames(p);
  lint(p.d, (kind) => PANELS.get(kind));
  // once per render: an imported file is folded into the importer, which runs them
  if (!p.opts.chain) {
    collecting(p.d.diagnostics, () => TRANSFORMS.forEach((t) => t(p.d)));
  }
  checkLayout(p);
  checkLanes(p);
  if (!p.opts.chain) {
    checkBudget(p);
  }
}

/**
 * Layout work grows faster than the graph: past these sizes a render takes
 * seconds to minutes. Beyond them the graph is left out, with an error, so a
 * service or an editor never stalls on one diagram. Panels still draw.
 */
const MAX_NODES = 2000;
const MAX_EDGES = 2000;

function checkBudget(p: Parser): void {
  const { nodes, edges } = p.d;
  if (nodes.size <= MAX_NODES && edges.length <= MAX_EDGES) {
    return;
  }
  p.warn(
    0,
    `Diagram too large to lay out: ${nodes.size} nodes and ${edges.length} edges (at most ${MAX_NODES} nodes and ${MAX_EDGES} edges). The graph is not drawn; split it into files or panels`,
    'error',
  );
  nodes.clear();
  edges.length = 0;
  p.d.groups.clear();
}

/**
 * The colors in theme keys (`accent: brand`, `series: brand teal`) once every
 * theme's color names are known, and `[brand]` read as `[color: brand]`
 * where a theme defines `brand`.
 */
function checkColors(p: Parser): void {
  const names = themeColorNames(p.d.themes);
  const known = (value: string) => isColor(value) || isNamedColor(value, names);
  for (const { line, key, value } of p.colorChecks) {
    if (key === 'series') {
      const unknown = seriesWords(value).filter((word) => !known(word));
      if (unknown.length) {
        p.warn(line, `series takes colors such as blue, teal, #f59e0b, not "${unknown.join(' ')}"`);
      }
    } else if (!known(value)) {
      p.warn(line, `Unknown color "${value}" for ${key}${colorHint(value, names)}`);
    }
  }
  if (!names.size) {
    return;
  }
  const props: Props[] = [
    ...[...p.d.nodes.values()].map((n) => n.props),
    ...p.d.edges.map((e) => e.props),
    ...[...p.d.groups.values()].map((g) => g.props),
    ...p.d.panels.map((panel) => panel.props),
    ...Object.values(p.d.classes),
  ];
  for (const bag of props) {
    for (const key of Object.keys(bag)) {
      // `[brand]` and `[brand-700]` lexed as a flag before the theme was known
      if (bag[key] === 'true' && isNamedColor(key, names)) {
        delete bag[key];
        bag.color ??= key;
      }
    }
  }
}

/** the theme each `theme NAME extends BASE` names and the `theme:` setting (one name, or a light and a dark one): a theme may be defined further down */
function checkThemes(p: Parser): void {
  const names = themeNames(p.d.themes);
  for (const [name, li] of p.themeLines) {
    const base = p.d.themes![name].base;
    if (base && base !== name && !names.includes(base)) {
      p.warn(li, `Unknown base theme "${base}"${didYouMean(base, names)}`);
    }
    // `theme a extends b`, `theme b extends a`: the loop would start from paper
    const chain = [name];
    for (let next = base; next && p.d.themes![next]; next = p.d.themes![next].base) {
      // `theme midnight extends midnight` tweaks the built-in midnight
      if (next === chain[chain.length - 1] && THEMES[next]) {
        break;
      }
      if (chain.includes(next)) {
        p.warn(li, `Theme "${name}" extends itself: ${[...chain, next].join(' extends ')}`);
        break;
      }
      chain.push(next);
    }
  }
  const theme = p.d.settings.theme;
  if (p.themeLine === undefined || !theme || theme.includes('$')) {
    return;
  }
  const pair = themePair(theme);
  if (theme.split(',').length > 2) {
    p.warn(
      p.themeLine,
      `theme: takes one theme, or two: the light one and the dark one, e.g. theme: ${pair.join(', ')}`,
    );
  }
  for (const name of pair.filter((name) => !names.includes(name))) {
    p.warn(p.themeLine, `Unknown theme "${name}"${didYouMean(name, names) || ` (use one of: ${names.join(', ')})`}`);
  }
}

/** every `.class` used, once per line */
function checkClasses(p: Parser): void {
  const seen = new Set<string>();
  for (const [c, line, builder] of p.classUses) {
    if ((p.d.classes[c] && !builder) || seen.has(`${line}.${c}`)) {
      continue;
    }
    seen.add(`${line}.${c}`);
    p.warn(
      line,
      p.d.classes[c]
        ? `.${builder} extends .${c}, which is defined further down: a class builds on the classes above it`
        : `Unknown class ".${c}"${didYouMean(c, Object.keys(p.d.classes))}`,
    );
  }
}

/** keep the exported names that are declared, warn on the rest */
function checkExports(p: Parser): void {
  const { d } = p;
  const panelIds = new Set(d.panels.map((x) => x.id));
  d.exports = [...p.exported.keys()].filter((x) =>
    x.startsWith('.')
      ? x.slice(1) in d.classes
      : x.startsWith('$')
        ? x.slice(1) in p.vars
        : d.nodes.has(x) || d.groups.has(x) || panelIds.has(x) || x in p.defs || x in (d.themes ?? {}),
  );
  for (const [x, line] of p.exported) {
    if (!d.exports.includes(x) && !PANELS.has(x) && x !== 'group' && x !== 'def') {
      p.warn(line, `export: "${x}" is not declared in this file`);
    }
  }
}

/** panels own their id: drop the nodes and layout entries made for it before the panel was known */
function settlePanels(p: Parser): void {
  const { d } = p;
  for (const panel of d.panels) {
    // an edge to a panel id connects to the panel: drop the box the edge made for it
    if (d.nodes.get(panel.id)?.implicit) {
      d.nodes.delete(panel.id);
    }
    // a panel declared below the layout block was read as a node entry: move its pin over
    const o = d.layout.nodes[panel.id];
    if (!o) {
      continue;
    }
    if (o.x !== undefined && o.y !== undefined) {
      panelOverride(d, panel.id).at = { x: o.x, y: o.y };
    }
    delete d.layout.nodes[panel.id];
  }
}

/** panel ids used twice, and names that are both a node and a group */
function checkNames(p: Parser): void {
  const { d } = p;
  // panels sharing an id share their layout entry, edges and edits: reported on the later one
  const panelAt = new Map<string, PanelDecl>();
  for (const panel of d.panels) {
    const first = panelAt.get(panel.id);
    if (!first) {
      panelAt.set(panel.id, panel);
    } else if (panel.lines) {
      p.warn(
        panel.lines[0],
        `panel id "${panel.id}" is already used${first.lines ? ` on line ${first.lines[0] + 1}` : ' by an import'}: layout, edges and edits can't tell them apart, rename one`,
      );
    }
  }
  // a node and a group share a name: reported once, where an edge uses it
  for (const [id, g] of d.groups) {
    if (d.nodes.has(id)) {
      const at = d.edges.find((e) => e.ref && (e.from === id || e.to === id))?.ref?.line ?? g.ref?.line ?? 0;
      p.warn(
        at,
        `"${id}" is both a node and a group. Edges connect nodes, not groups: use a node inside "${id}", or rename one of them`,
      );
    }
  }
}

/** positions for nodes that no longer exist: usually left over after a rename */
function checkLayout(p: Parser): void {
  const { d } = p;
  for (const id of Object.keys(d.layout.nodes)) {
    const at = p.layoutLines.get(id);
    if (at !== undefined && !d.nodes.has(id) && !d.groups.has(id)) {
      p.warn(
        at,
        `layout: there is no node "${id}" (renamed or deleted?); remove this line${didYouMean(id, [...d.nodes.keys()])}`,
      );
    }
  }
}

/** `lane` only makes a top-level group a lane, and with lanes every node belongs in one */
function checkLanes(p: Parser): void {
  const { d } = p;
  let lanes = 0;
  for (const g of d.groups.values()) {
    if (isLane(d, g)) {
      lanes++;
    } else if (g.parent && bool(effectiveProps(d, g).lane, false) && g.props.lane !== undefined && g.ref) {
      p.warn(g.ref.line, `"${g.id}" is inside "${g.parent}": only a top-level group can be a lane`);
    }
  }
  if (!lanes) {
    return;
  }
  const outside = [...d.nodes.values()].filter((n) => {
    let g = n.group;
    while (g && d.groups.get(g)?.parent) {
      g = d.groups.get(g)!.parent;
    }
    return !g || !isLane(d, d.groups.get(g)!);
  });
  if (outside.length) {
    const names = outside.slice(0, 3).map((n) => `"${n.id}"`);
    const more = outside.length > 3 ? ` and ${outside.length - 3} more` : '';
    p.warn(
      outside[0].ref?.line ?? 0,
      `${names.join(', ')}${more} ${outside.length > 1 ? 'are' : 'is'} in no lane: ${outside.length > 1 ? 'they sit' : 'it sits'} after the last lane`,
    );
  }
}
