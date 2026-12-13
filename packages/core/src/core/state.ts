/**
 * The parser's state: the diagram being built, the stack of open blocks and
 * what the end-of-file checks need. `parse` creates one per file; the
 * statement handlers in blocks.ts, declare.ts, imports.ts and components.ts
 * read and update it.
 */
import { didYouMean } from './lint.ts';
import { table } from './guard.ts';
import { THEME_KEYS, toneSlots, toneSlotCount } from './theme.ts';
import type { Component, Diagram, NodeDecl, PanelDecl, Props, SourceRef } from './types.ts';
import type { Tok } from './lex.ts';

/** a setting, prop or theme key given from JavaScript; numbers and booleans become text */
export type OptionValue = string | number | boolean;

export interface ParseOptions {
  /**
   * Reads a file named by `import "..."`. Gets the resolved path (relative
   * imports are joined to `file`) and returns its source, or undefined when it
   * does not exist. Without it, imports are an error.
   */
  resolve?: (path: string) => string | undefined;
  /** path of this source; relative imports resolve against its folder */
  file?: string;
  /**
   * Kit files (`.yu`, resolved like imports) whose themes, classes,
   * variables, components and settings every diagram shares. The diagram's
   * own definitions and settings win. `false` uses none.
   */
  kit?: string | string[] | false;
  /** variables every diagram sees, as if defined at the top: `{ brand: 'violet' }` for `$brand` */
  vars?: Record<string, OptionValue>;
  /**
   * Settings every diagram starts with, as if set in a kit:
   * `{ direction: 'right', spacing: 'loose' }`. The diagram's own settings win.
   */
  settings?: Record<string, OptionValue>;
  /**
   * Classes every diagram can use, as if defined in a kit: props by class
   * name, `{ service: { fill: 'blue', shape: 'rounded' } }` for `.service`.
   */
  classes?: Record<string, Record<string, OptionValue>>;
  /**
   * Themes every diagram can pick, as if defined in a kit: the keys of a
   * `theme` block by theme name, `base` for the theme it extends.
   * `{ brand: { base: 'midnight', accent: '#f97316' } }`
   */
  themes?: Record<string, Record<string, OptionValue>>;
  /**
   * A theme file (`.yu`, resolved like imports) whose theme the diagram
   * uses instead of its `theme:` setting: the one the file's `theme:` picks,
   * else the last it defines.
   */
  themeFile?: string;
  /** @internal what `kit`, `vars`, `settings`, `classes` and `themes` give, read once and handed to every imported file */
  globals?: Diagram;
  /** @internal files on the current import chain, for cycle detection */
  chain?: string[];
  /** @internal files already merged anywhere in the import tree */
  seen?: Set<string>;
}

/** what every diagram of a project shares: a kit and the settings, variables, classes and themes under its own */
export type SharedOptions = Pick<ParseOptions, 'kit' | 'settings' | 'vars' | 'classes' | 'themes'>;

/** an open block */
export interface Ctx {
  kind: 'group' | 'layout' | 'body' | 'panel' | 'def';
  id?: string;
  /** def: open braces and parameters */
  depth?: number;
  params?: Component['params'];
  start?: number;
  lines?: string[];
  panel?: PanelDecl;
}

/** what an indented `key: value` line below a declaration writes to */
export type Target = { props: Props; ref?: SourceRef };

export type Warn = (line: number, message: string, severity?: 'error' | 'warning') => void;

export interface Parser {
  d: Diagram;
  opts: ParseOptions;
  lines: string[];
  stack: Ctx[];
  /** files merged anywhere in the import tree, and filtered imports by key */
  merged: Set<string>;
  edgeCount: Map<string, number>;
  /** exported name to the line that exports it */
  exported: Map<string, number>;
  hasExport: boolean;
  /**
   * every `.class` written on a node, edge or group, with its line, and for
   * `.a extends .b` the class built on it: checked once all classes are known
   */
  classUses: [string, number, string?][];
  /** the line of the `theme:` setting, checked once every theme is known */
  themeLine?: number;
  /** theme name → the line of its definition in this file */
  themeLines: Map<string, number>;
  /** colors in theme keys (`accent: brand`) checked once every theme's color names are known */
  colorChecks: { line: number; key: string; value: string }[];
  /** node id → the line that last labelled it */
  labelled: Map<string, number>;
  /** layout entry id → its line */
  layoutLines: Map<string, number>;
  vars: Record<string, string>;
  defs: Record<string, Component>;
  used: Set<string>;
  /** set while a line comes from a variable or a component: refs then carry `generated` */
  gen: boolean;
  /** component calls nested right now */
  depth: number;
  /** lines stamped out by component calls so far: recursion that fans out stops at MAX_EXPANSION */
  expanded: number;
  tooDeep: Set<string>;
  /** the last declaration, so indented `key: value` lines below it become its props */
  lastDecl: { indent: number; targets: Target[]; theme?: string; braced?: boolean } | null;
  /** the indent of an `export …` line while it is read again without the keyword */
  exportIndent?: number;
  warn: Warn;
  /** one source line: variables, components, then the statement itself */
  step: (raw: string, lineIndex: number, done?: boolean, scope?: Record<string, Component>) => void;
  /** one line after substitution */
  statement: (raw: string, lineIndex: number) => void;
  /** parse another file (an import) */
  parse: (source: string, opts: ParseOptions) => Diagram;
}

export const emptyDiagram = (): Diagram => ({
  settings: {},
  nodes: new Map(),
  edges: [],
  groups: new Map(),
  classes: table({}),
  layout: { nodes: {}, edges: {} },
  panels: [],
  diagnostics: [],
});

export const THEME_KEY_NAMES: string[] = Object.keys(THEME_KEYS);

export const indentOf = (line: string): number => line.match(/^\s*/)![0].length;

/** the indent of a declaration line: an exported one keeps the indent of its `export` */
export const declIndent = (parser: Parser, line: string): number => parser.exportIndent ?? indentOf(line);

export const useClass = (parser: Parser, className: string, lineIndex: number): void =>
  void parser.classUses.push([className, lineIndex]);

export function currentGroup(parser: Parser): string | undefined {
  for (let i = parser.stack.length - 1; i >= 0; i--) {
    if (parser.stack[i].kind === 'group') {
      return parser.stack[i].id;
    }
  }
  return undefined;
}

export function touchNode(parser: Parser, id: string): NodeDecl {
  let node = parser.d.nodes.get(id);
  if (!node) {
    node = { id, label: id, props: {}, classes: [], implicit: true, group: currentGroup(parser) };
    parser.d.nodes.set(id, node);
  }
  return node;
}

/** a second, different label in this file is almost always a misplaced edge label */
export function relabel(parser: Parser, node: NodeDecl, token: Tok, lineNo: number, onEdge: boolean): void {
  const label = token.value;
  node.labelRef = {
    line: lineNo,
    at: token.start,
    range: [token.start, token.end],
    generated: parser.gen || undefined,
  };
  const before = parser.labelled.get(node.id);
  if (before !== undefined && node.label !== label) {
    parser.warn(
      lineNo,
      `"${node.id}" already has the label "${node.label}" (line ${before + 1}); this renames it to "${label}"` +
        (onEdge ? `. For an edge label write: ... -> ${node.id}: ${label}` : ''),
    );
  }
  node.label = label;
  parser.labelled.set(node.id, lineNo);
}

/** one `key: value` of a theme, checked against the theme keys */
export function themeProp(parser: Parser, props: Props, key: string, value: string, lineIndex: number): void {
  if (key === 'light' || key === 'dark') {
    return parser.warn(
      lineIndex,
      `A theme no longer names its ${key} side: the diagram picks the pair, e.g. theme: brand, ${key === 'dark' ? value : 'brand-night'}`,
    );
  }
  if (key === 'base') {
    // 1.x named the base theme in the body
    return parser.warn(
      lineIndex,
      `Unknown theme key "base": a theme names its base with extends, theme NAME extends ${value}`,
    );
  }
  if (key === 'mode' && !value.includes('$') && !THEME_KEYS.mode.values!.includes(value)) {
    parser.warn(lineIndex, `Unknown mode "${value}" (use light or dark)`);
  }
  if (!(key in THEME_KEYS)) {
    return parser.warn(
      lineIndex,
      `Unknown theme key "${key}"${didYouMean(key, THEME_KEY_NAMES) || ` (keys: ${THEME_KEY_NAMES.join(', ')})`}`,
    );
  }
  const colorKey = key === 'series' || THEME_KEYS[key].kind === 'color';
  if (colorKey && !value.includes('$') && !['none', 'transparent', ...(THEME_KEYS[key].values ?? [])].includes(value)) {
    // a color name a theme defines may come later in the file: checked in `finish`
    parser.colorChecks.push({ line: lineIndex, key, value });
  }
  if (THEME_KEYS[key].kind === 'number' && !value.includes('$') && !(parseFloat(value) >= 0)) {
    parser.warn(lineIndex, `${key} takes a number of 0 or more, got "${value}"`);
  }
  if (THEME_KEYS[key].kind === 'tone' && !value.includes('$') && !toneSlots(value, toneSlotCount(key))) {
    parser.warn(
      lineIndex,
      toneSlotCount(key) === 1
        ? `${key} takes one shade level such as 500, a level with opacity (400/80) or a color`
        : `${key} takes three shade levels for fill, stroke and text, such as 50 300 900 (950/50 adds 50% opacity)`,
    );
  }
  props[key] = value;
}

export function defineTheme(parser: Parser, name: string, props: Props, lineIndex: number): void {
  if (parser.themeLines.has(name)) {
    parser.warn(lineIndex, `Theme "${name}" is defined twice`);
  }
  (parser.d.themes ??= table({}))[name] = props;
  parser.themeLines.set(name, lineIndex);
}
