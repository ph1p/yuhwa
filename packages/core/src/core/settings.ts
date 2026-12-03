/** The diagram settings (`key: value` at the top level): names, allowed values and help. */
import { ENUMS } from './lint.ts';
import { table } from './guard.ts';

/**
 * Words that open a statement rather than name a node (parse.ts `statement`
 * has a handler for each). The LSP reads this list for completion,
 * highlighting and rename; the Mermaid converter renames ids that clash.
 */
export const STATEMENT_KEYWORDS: string[] = ['group', 'import', 'export', 'layout', 'def', 'theme'];

export const KNOWN_SETTINGS: Set<string> = new Set([
  'title',
  'subtitle',
  'theme',
  'accent',
  'direction',
  'curve',
  'gap',
  'rank-gap',
  'max-width',
  'font',
  'font-size',
  'background',
  'padding',
  'shadow',
  'radius',
  'stroke-width',
  'shape',
  'grid',
  'panels',
  'panel-gap',
  'wrap',
  'edge-color',
  'edge-width',
  'merge',
  'look',
  'lanes',
]);
export const SETTING_NAMES: string[] = [...KNOWN_SETTINGS];

/** settings with a fixed set of values; `theme` is checked against the registered themes */
export const SETTING_VALUES: Record<string, string[]> = table({
  direction: ['right', 'down', 'left', 'up'],
  curve: ENUMS.curve,
  panels: ['row', 'column', 'grid', 'wrap'],
  merge: ENUMS.merge,
  look: ['clean', 'sketch'],
  lanes: ['on', 'off'],
});
/**
 * What a setting does, for hover, completion and the editor. Settings hold for
 * the whole diagram; the note names the group prop that overrides one.
 * A rank is one step of the flow: a column in `right`/`left`, a row in `down`/`up`.
 */
export const SETTING_HELP: Record<string, string> = table({
  direction: 'which way the flow runs: `right`, `down`, `left` or `up`',
  curve: 'how edges bend: `smooth`, `orthogonal` or `straight`',
  gap: "space between nodes in the same rank, px. A group's `gap` overrides it for its members",
  'rank-gap':
    "space between ranks, px: between columns in `right`/`left`, between rows in `down`/`up`. Default 72, or 96 with groups. A group's `gap` overrides it where only the group's own edges cross",
  padding: "space around the whole diagram, px. A group's `padding` is the space inside its border",
  'max-width': 'fit the diagram into this width, px: ranks wrap into rows',
  wrap: 'wrap node labels wider than this, px',
  merge: "edges that share a node and side join into one line there. A node's, group's or edge's `merge` overrides it",
  panels: 'how panels line up next to the graph: `row`, `column`, `grid` or `wrap`',
  'panel-gap': 'space between the graph and the panels, px',
  look: '`sketch` draws lines and shapes as if by hand; text stays crisp. Default `clean`',
  lanes:
    "top-level groups become swimlanes: bands across the whole diagram, in the order they are declared. A group's `lane` prop overrides it",
});

/** Mermaid-style direction names are accepted too */
export const DIRECTION_ALIASES: Record<string, string> = table({
  lr: 'right',
  rl: 'left',
  tb: 'down',
  td: 'down',
  bt: 'up',
});
export const CURVES: Set<string> = new Set(SETTING_VALUES.curve);
