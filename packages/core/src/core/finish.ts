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

export function finish(parser: Parser): void {
  checkThemes(parser);
  checkColors(parser);
  checkClasses(parser);
  if (parser.hasExport) {
    checkExports(parser);
  }
  settlePanels(parser);
  checkNames(parser);
  lint(parser.d, (kind) => PANELS.get(kind));
  // once per render: an imported file is folded into the importer, which runs them
  if (!parser.opts.chain) {
    collecting(parser.d.diagnostics, () => TRANSFORMS.forEach((transform) => transform(parser.d)));
  }
  checkLayout(parser);
  checkLanes(parser);
  if (!parser.opts.chain) {
    checkBudget(parser);
  }
}

/**
 * Layout work grows faster than the graph: past these sizes a render takes
 * seconds to minutes. Beyond them the graph is left out, with an error, so a
 * service or an editor never stalls on one diagram. Panels still draw.
 */
const MAX_NODES = 2000;
const MAX_EDGES = 2000;

function checkBudget(parser: Parser) {
  const { nodes, edges } = parser.d;
  if (nodes.size <= MAX_NODES && edges.length <= MAX_EDGES) {
    return;
  }
  parser.warn(
    0,
    `Diagram too large to lay out: ${nodes.size} nodes and ${edges.length} edges (at most ${MAX_NODES} nodes and ${MAX_EDGES} edges). The graph is not drawn; split it into files or panels`,
    'error',
  );
  nodes.clear();
  edges.length = 0;
  parser.d.groups.clear();
}

/**
 * The colors in theme keys (`accent: brand`, `series: brand teal`) once every
 * theme's color names are known, and `[brand]` read as `[color: brand]`
 * where a theme defines `brand`.
 */
function checkColors(parser: Parser) {
  const names = themeColorNames(parser.d.themes);
  const known = (value: string) => isColor(value) || isNamedColor(value, names);
  for (const { line, key, value } of parser.colorChecks) {
    if (key === 'series') {
      const unknown = seriesWords(value).filter((word) => !known(word));
      if (unknown.length) {
        parser.warn(line, `series takes colors such as blue, teal, #f59e0b, not "${unknown.join(' ')}"`);
      }
    } else if (!known(value)) {
      parser.warn(line, `Unknown color "${value}" for ${key}${colorHint(value, names)}`);
    }
  }
  if (!names.size) {
    return;
  }
  const props: Props[] = [
    ...[...parser.d.nodes.values()].map((node) => node.props),
    ...parser.d.edges.map((edge) => edge.props),
    ...[...parser.d.groups.values()].map((group) => group.props),
    ...parser.d.panels.map((panel) => panel.props),
    ...Object.values(parser.d.classes),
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
function checkThemes(parser: Parser) {
  const names = themeNames(parser.d.themes);
  for (const [name, lineIndex] of parser.themeLines) {
    const base = parser.d.themes![name].base;
    if (base && base !== name && !names.includes(base)) {
      parser.warn(lineIndex, `Unknown base theme "${base}"${didYouMean(base, names)}`);
    }
    // `theme a extends b`, `theme b extends a`: the loop would start from paper
    const chain = [name];
    for (let next = base; next && parser.d.themes![next]; next = parser.d.themes![next].base) {
      // `theme midnight extends midnight` tweaks the built-in midnight
      if (next === chain[chain.length - 1] && THEMES[next]) {
        break;
      }
      if (chain.includes(next)) {
        parser.warn(lineIndex, `Theme "${name}" extends itself: ${[...chain, next].join(' extends ')}`);
        break;
      }
      chain.push(next);
    }
  }
  const theme = parser.d.settings.theme;
  if (parser.themeLine === undefined || !theme || theme.includes('$')) {
    return;
  }
  const pair = themePair(theme);
  if (theme.split(',').length > 2) {
    parser.warn(
      parser.themeLine,
      `theme: takes one theme, or two: the light one and the dark one, e.g. theme: ${pair.join(', ')}`,
    );
  }
  for (const name of pair.filter((name) => !names.includes(name))) {
    parser.warn(
      parser.themeLine,
      `Unknown theme "${name}"${didYouMean(name, names) || ` (use one of: ${names.join(', ')})`}`,
    );
  }
}

/** every `.class` used, once per line */
function checkClasses(parser: Parser) {
  const seen = new Set<string>();
  for (const [className, line, builder] of parser.classUses) {
    if ((parser.d.classes[className] && !builder) || seen.has(`${line}.${className}`)) {
      continue;
    }
    seen.add(`${line}.${className}`);
    parser.warn(
      line,
      parser.d.classes[className]
        ? `.${builder} extends .${className}, which is defined further down: a class builds on the classes above it`
        : `Unknown class ".${className}"${didYouMean(className, Object.keys(parser.d.classes))}`,
    );
  }
}

/** keep the exported names that are declared, warn on the rest */
function checkExports(parser: Parser) {
  const { d: diagram } = parser;
  const panelIds = new Set(diagram.panels.map((panel) => panel.id));
  diagram.exports = [...parser.exported.keys()].filter((name) =>
    name.startsWith('.')
      ? name.slice(1) in diagram.classes
      : name.startsWith('$')
        ? name.slice(1) in parser.vars
        : diagram.nodes.has(name) ||
          diagram.groups.has(name) ||
          panelIds.has(name) ||
          name in parser.defs ||
          name in (diagram.themes ?? {}),
  );
  for (const [name, line] of parser.exported) {
    if (!diagram.exports.includes(name) && !PANELS.has(name) && name !== 'group' && name !== 'def') {
      parser.warn(line, `export: "${name}" is not declared in this file`);
    }
  }
}

/** panels own their id: drop the nodes and layout entries made for it before the panel was known */
function settlePanels(parser: Parser) {
  const { d: diagram } = parser;
  for (const panel of diagram.panels) {
    // an edge to a panel id connects to the panel: drop the box the edge made for it
    if (diagram.nodes.get(panel.id)?.implicit) {
      diagram.nodes.delete(panel.id);
    }
    // a panel declared below the layout block was read as a node entry: move its pin over
    const pin = diagram.layout.nodes[panel.id];
    if (!pin) {
      continue;
    }
    if (pin.x !== undefined && pin.y !== undefined) {
      panelOverride(diagram, panel.id).at = { x: pin.x, y: pin.y };
    }
    delete diagram.layout.nodes[panel.id];
  }
}

/** panel ids used twice, and names that are both a node and a group */
function checkNames(parser: Parser) {
  const { d: diagram } = parser;
  // panels sharing an id share their layout entry, edges and edits: reported on the later one
  const panelAt = new Map<string, PanelDecl>();
  for (const panel of diagram.panels) {
    const first = panelAt.get(panel.id);
    if (!first) {
      panelAt.set(panel.id, panel);
    } else if (panel.lines) {
      parser.warn(
        panel.lines[0],
        `panel id "${panel.id}" is already used${first.lines ? ` on line ${first.lines[0] + 1}` : ' by an import'}: layout, edges and edits can't tell them apart, rename one`,
      );
    }
  }
  // a node and a group share a name: reported once, where an edge uses it
  for (const [id, group] of diagram.groups) {
    if (diagram.nodes.has(id)) {
      const at =
        diagram.edges.find((edge) => edge.ref && (edge.from === id || edge.to === id))?.ref?.line ??
        group.ref?.line ??
        0;
      parser.warn(
        at,
        `"${id}" is both a node and a group. Edges connect nodes, not groups: use a node inside "${id}", or rename one of them`,
      );
    }
  }
}

/** positions for nodes that no longer exist: usually left over after a rename */
function checkLayout(parser: Parser) {
  const { d: diagram } = parser;
  for (const id of Object.keys(diagram.layout.nodes)) {
    const at = parser.layoutLines.get(id);
    if (at !== undefined && !diagram.nodes.has(id) && !diagram.groups.has(id)) {
      parser.warn(
        at,
        `layout: there is no node "${id}" (renamed or deleted?); remove this line${didYouMean(id, [...diagram.nodes.keys()])}`,
      );
    }
  }
}

/** `lane` only makes a top-level group a lane, and with lanes every node belongs in one */
function checkLanes(parser: Parser) {
  const { d: diagram } = parser;
  let lanes = 0;
  for (const group of diagram.groups.values()) {
    if (isLane(diagram, group)) {
      lanes++;
    } else if (
      group.parent &&
      bool(effectiveProps(diagram, group).lane, false) &&
      group.props.lane !== undefined &&
      group.ref
    ) {
      parser.warn(group.ref.line, `"${group.id}" is inside "${group.parent}": only a top-level group can be a lane`);
    }
  }
  if (!lanes) {
    return;
  }
  const outside = [...diagram.nodes.values()].filter((node) => {
    let groupId = node.group;
    while (groupId && diagram.groups.get(groupId)?.parent) {
      groupId = diagram.groups.get(groupId)!.parent;
    }
    return !groupId || !isLane(diagram, diagram.groups.get(groupId)!);
  });
  if (outside.length) {
    const names = outside.slice(0, 3).map((node) => `"${node.id}"`);
    const more = outside.length > 3 ? ` and ${outside.length - 3} more` : '';
    parser.warn(
      outside[0].ref?.line ?? 0,
      `${names.join(', ')}${more} ${outside.length > 1 ? 'are' : 'is'} in no lane: ${outside.length > 1 ? 'they sit' : 'it sits'} after the last lane`,
    );
  }
}
