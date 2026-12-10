/**
 * The parser's state: the diagram being built, the stack of open blocks and
 * what the end-of-file checks need. `parse` creates one per file; the
 * statement handlers in blocks.ts, declare.ts, imports.ts and components.ts
 * read and update it.
 */
import { didYouMean } from './lint.ts';
import { table } from './guard.ts';
import { TONES, THEME_KEYS, isTone, isColor, seriesWords, toneSlots, toneSlotCount } from './theme.ts';
import type { Component, Diagram, NodeDecl, PanelDecl, Props, SourceRef } from './types.ts';
import type { Tok } from './lex.ts';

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
   * own definitions and settings win.
   */
  kit?: string | string[];
  /** variables every diagram sees, as if defined at the top: `{ brand: 'violet' }` for `$brand` */
  vars?: Record<string, string>;
  /**
   * A theme file (`.yu`, resolved like imports) whose theme the diagram
   * uses instead of its `theme:` setting: the one the file's `theme:` picks,
   * else the last it defines.
   */
  themeFile?: string;
  /** @internal what `kit` and `vars` give, read once and handed to every imported file */
  globals?: Diagram;
  /** @internal files on the current import chain, for cycle detection */
  chain?: string[];
  /** @internal files already merged anywhere in the import tree */
  seen?: Set<string>;
}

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
  /** every `.class` written on a node, edge or group, with its line: checked once all classes are known */
  /** each class a line names, and for `.a extends .b` the class built on it */
  classUses: [string, number, string?][];
  /** the line of the `theme:` setting, checked once every theme is known */
  themeLine?: number;
  /** theme name → the line of its definition in this file */
  themeLines: Map<string, number>;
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
  step: (raw: string, li: number, done?: boolean, scope?: Record<string, Component>) => void;
  /** one line after substitution */
  statement: (raw: string, li: number) => void;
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
export const declIndent = (p: Parser, line: string): number => p.exportIndent ?? indentOf(line);

export const useClass = (p: Parser, c: string, li: number): void => void p.classUses.push([c, li]);

export function currentGroup(p: Parser): string | undefined {
  for (let i = p.stack.length - 1; i >= 0; i--) {
    if (p.stack[i].kind === 'group') {
      return p.stack[i].id;
    }
  }
  return undefined;
}

export function touchNode(p: Parser, id: string): NodeDecl {
  let n = p.d.nodes.get(id);
  if (!n) {
    n = { id, label: id, props: {}, classes: [], implicit: true, group: currentGroup(p) };
    p.d.nodes.set(id, n);
  }
  return n;
}

/** a second, different label in this file is almost always a misplaced edge label */
export function relabel(p: Parser, n: NodeDecl, tok: Tok, lineNo: number, onEdge: boolean): void {
  const label = tok.value;
  n.labelRef = { line: lineNo, at: tok.start, range: [tok.start, tok.end], generated: p.gen || undefined };
  const before = p.labelled.get(n.id);
  if (before !== undefined && n.label !== label) {
    p.warn(
      lineNo,
      `"${n.id}" already has the label "${n.label}" (line ${before + 1}); this renames it to "${label}"` +
        (onEdge ? `. For an edge label write: ... -> ${n.id}: ${label}` : ''),
    );
  }
  n.label = label;
  p.labelled.set(n.id, lineNo);
}

/** one `key: value` of a theme, checked against the theme keys */
export function themeProp(p: Parser, props: Props, key: string, value: string, li: number): void {
  if (key === 'light' || key === 'dark') {
    return p.warn(
      li,
      `A theme no longer names its ${key} side: the diagram picks the pair, e.g. theme: brand, ${key === 'dark' ? value : 'brand-night'}`,
    );
  }
  if (key === 'base') {
    // 1.x named the base theme in the body
    return p.warn(li, `Unknown theme key "base": a theme names its base with extends, theme NAME extends ${value}`);
  }
  if (key === 'mode' && !value.includes('$') && !THEME_KEYS.mode.values!.includes(value)) {
    p.warn(li, `Unknown mode "${value}" (use light or dark)`);
  }
  if (!(key in THEME_KEYS)) {
    return p.warn(
      li,
      `Unknown theme key "${key}"${didYouMean(key, THEME_KEY_NAMES) || ` (keys: ${THEME_KEY_NAMES.join(', ')})`}`,
    );
  }
  const notColours = key === 'series' ? seriesWords(value).filter((word) => !isTone(word) && !isColor(word)) : [];
  if (notColours.length && !value.includes('$')) {
    p.warn(li, `series takes colours such as blue, teal, #f59e0b, not "${notColours.join(' ')}"`);
  }
  if (
    THEME_KEYS[key].kind === 'color' &&
    !['none', 'transparent', ...(THEME_KEYS[key].values ?? [])].includes(value) &&
    !value.includes('$') &&
    !isColor(value)
  ) {
    p.warn(li, `Unknown color "${value}" for ${key}${didYouMean(value, TONES)}`);
  }
  if (THEME_KEYS[key].kind === 'number' && !value.includes('$') && !(parseFloat(value) >= 0)) {
    p.warn(li, `${key} takes a number of 0 or more, got "${value}"`);
  }
  if (THEME_KEYS[key].kind === 'tone' && !value.includes('$') && !toneSlots(value, toneSlotCount(key))) {
    p.warn(
      li,
      toneSlotCount(key) === 1
        ? `${key} takes one shade level such as 500, a level with opacity (400/80) or a colour`
        : `${key} takes three shade levels for fill, stroke and text, such as 50 300 900 (950/50 adds 50% opacity)`,
    );
  }
  props[key] = value;
}

export function defineTheme(p: Parser, name: string, props: Props, li: number): void {
  if (p.themeLines.has(name)) {
    p.warn(li, `Theme "${name}" is defined twice`);
  }
  (p.d.themes ??= table({}))[name] = props;
  p.themeLines.set(name, li);
}
