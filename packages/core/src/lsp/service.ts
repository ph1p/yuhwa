/**
 * The yuhwa language service: plain functions from source text (and a
 * position) to LSP results. It does no I/O and knows no transport, so the same
 * code runs in a Node language server, in a Web Worker or straight in a page.
 */
import {
  parse,
  lex,
  blockBraces,
  joinPath,
  serializeProps,
  PANELS,
  KNOWN_SETTINGS,
  SETTING_HELP,
  SETTING_VALUES,
  NODE_PROPS,
  EDGE_PROPS,
  GROUP_PROPS,
  PANEL_PROPS,
  PANEL_PROP_HELP,
  ENUMS,
  BOOLS,
  NUMBERS,
  COLORS,
  TONES,
  optionKind,
  THEME_KEYS,
  themeNames,
  SHAPES,
  type Diagram,
  type NodeDecl,
  type Tok,
} from '../index.ts';
import type {
  CompletionItem,
  CompletionItemKind,
  Diagnostic,
  DocumentHighlight,
  DocumentSymbol,
  FoldingRange,
  Hover,
  Position,
  Range,
  SemanticTokens,
  SymbolKind,
  TextEdit,
} from 'vscode-languageserver-types';
import { format, diffEdits, formatPage, onTypeEdits } from './format.ts';
import { tidy } from '../core/tidy.ts';
import { parseSpanStyle, SPAN_KEYS, spanKey } from '../core/inline.ts';
import { table } from '../core/guard.ts';
import { PLACEMENT_PROPS } from '../core/lint.ts';
import { ALIGN_SIDES, ALIGN_SIDES_HINT, listsIds } from '../core/align.ts';

// numeric LSP enums, written out so the service needs no runtime dependency
const SEVERITY = { error: 1, warning: 2 } as const;
const HINT = 4;
const UNNECESSARY = 1;
const ITEM = { Function: 3, Variable: 6, Class: 7, Module: 9, Property: 10, Value: 12, Keyword: 14, File: 17 } as const;
const SYMBOL = {
  Module: 2,
  Namespace: 3,
  Class: 5,
  Property: 7,
  Function: 12,
  Variable: 13,
  Object: 19,
} as const;

export interface ServiceOptions {
  /** Source of an imported file by its resolved path, as for `parse`; undefined when missing. */
  resolve?: (path: string) => string | undefined;
  /** Paths of the `.yu` files an import may name, for completing import paths. */
  files?: () => string[];
}

/** Where a definition lives: `file` is set when it is another file than the one asked about. */
export interface Target {
  file?: string;
  range: Range;
}

/** A quick fix for one diagnostic. */
export interface Fix {
  title: string;
  edits: TextEdit[];
  diagnostic: Diagnostic;
}

type NameKind = 'node' | 'group' | 'panel' | 'class';

/** One mention of a node, group, panel or class on a source line. */
interface Occ {
  key: string;
  line: number;
  start: number;
  end: number;
}

interface Analysis {
  diagram: Diagram;
  file?: string;
  lines: string[];
  toks: Tok[][];
  /** lines inside panel and card bodies: free text, not statements */
  opaque: boolean[];
  /** `{` nesting depth at the start of each line */
  depth: number[];
  /** line of the innermost `{` still open at the start of each line, -1 at the top */
  open: number[];
  /** `{ ... }` blocks as inclusive line ranges */
  blocks: [number, number][];
  /** name (classes with their dot) → what it is */
  kinds: Map<string, NameKind>;
  occ: Occ[];
  /** name → its declaring mention in this file */
  decl: Map<string, Occ>;
}

const HEAD_KEYWORDS = new Set(['group', 'import', 'export', 'layout', 'def', 'theme']);
/** `tone` is the old name of `color`: still read, never offered */
const DEPRECATED_PROPS = new Set(['tone']);
const SIDES = ['top', 'right', 'bottom', 'left', 'auto'];
const ARROWS: Record<string, string> = table({
  '-': 'solid line',
  '--': 'dashed line',
  '..': 'dotted line',
  '=': 'thick line',
  '==': 'thick line',
});
const ALL_PROPS = [...new Set([...NODE_PROPS, ...EDGE_PROPS, ...GROUP_PROPS])];

/** the token types `semanticTokens` reports, by index (standard LSP names, so editor themes colour them) */
export const SEMANTIC_LEGEND: { tokenTypes: string[]; tokenModifiers: string[] } = {
  tokenTypes: [
    'comment',
    'keyword',
    'string',
    'number',
    'operator',
    'property',
    'enumMember',
    'variable',
    'namespace',
    'type',
    'class',
  ],
  tokenModifiers: ['declaration'],
};
const TYPE = Object.fromEntries(SEMANTIC_LEGEND.tokenTypes.map((t, i) => [t, i]));
const NAME_TYPE: Record<NameKind, string> = { node: 'variable', group: 'namespace', panel: 'type', class: 'class' };
/** props whose value is the id of the node placed against */
const PLACEMENT = new Set(PLACEMENT_PROPS.filter((p) => p !== 'rank'));
const PLACED = new RegExp(
  `(?:^\\[|[,;])\\s*(${[...PLACEMENT].join('|')})\\s*:\\s*([\\p{L}_][\\p{L}\\p{N}_-]*)(?=\\s*(?:[,;\\]]|$))`,
  'gu',
);
const LAYOUT_WORDS = new Set(['at', 'size', 'via', 'ports', 'rank', 'align', 'label']);
// inside `[...]`: a string, a `key:` (first in its entry), a number or colour, a bare value (`https://x` whole)
const PROP_PART =
  /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(?<=(?:^|,)\s*)([\w-]+)(?=\s*:)|(#[0-9a-fA-F]{3,8}|-?\d+(?:\.\d+)?%?)(?=[\s,]|$)|([^\s,:"'][^\s,"']*)/g;

/** first line that declares a node: `ref` is its last statement, `labelRef` the one that labelled it */
const declLine = (n: NodeDecl): number | undefined => {
  const lines = [n.ref, n.labelRef].filter((r) => r && !r.generated).map((r) => r!.line);
  return lines.length ? Math.min(...lines) : undefined;
};
const pos = (line: number, character: number): Position => ({ line, character });
const range = (line: number, start: number, end: number): Range => ({ start: pos(line, start), end: pos(line, end) });
const keyOf = (t: Tok) => (t.kind === 'class' ? '.' + t.value : t.value);
/** a statement's tokens without a leading `export` */
const unexported = (t: Tok[]): Tok[] =>
  t[0]?.value === 'export' && t[0].kind === 'ident' && t.length > 1 ? t.slice(1) : t;
const isKeywordHead = (t: Tok[]) =>
  t[0].kind === 'ident' &&
  (HEAD_KEYWORDS.has(t[0].value) || (PANELS.has(t[0].value) && t[t.length - 1].value === '{')) &&
  !!t[1] &&
  t[1].kind !== 'arrow' &&
  t[1].value !== ':' &&
  t[1].value !== ',';

function settingValues(key: string, d?: Diagram): string[] {
  if (key === 'theme') {
    return themeNames(d?.themes);
  }
  if (key === 'accent') {
    return TONES;
  }
  if (key === 'shape') {
    return SHAPES;
  }
  return SETTING_VALUES[key] ?? [];
}

/** values for a key of a `theme name { … }` definition */
function themeValues(key: string, d: Diagram): string[] {
  if (key === 'base') {
    return themeNames(d.themes);
  }
  const k = THEME_KEYS[key];
  if (!k) {
    return TONES;
  }
  return k.kind === 'color' ? [...(k.values ?? []), ...TONES] : [...(k.values ?? [])];
}

/** true when `line` sits directly inside a `theme name {` block, closed or not */
function inThemeBlock(a: Analysis, line: number): boolean {
  const t = a.toks[a.open[line]] ?? [];
  return t[t[0]?.value === 'export' ? 1 : 0]?.value === 'theme';
}

function propValues(key: string, panel?: string, d?: Diagram): string[] {
  const opt = panel ? PANELS.get(panel)?.options?.[key] : undefined;
  if (opt !== undefined) {
    const o = optionKind(opt);
    switch (o.kind) {
      case 'select':
        return [...o.values];
      case 'flag':
        return ['true', 'false'];
      case 'color':
        return TONES;
      case 'number':
      case 'text':
        return [];
      default:
        return o satisfies never;
    }
  }
  if (panel && key === 'frame') {
    return ['false'];
  }
  if (panel && key === 'theme') {
    return themeNames(d?.themes);
  }
  if (panel && key === 'border') {
    return ['none', ...TONES];
  }
  if (ENUMS[key]) {
    return ENUMS[key];
  }
  if (BOOLS.includes(key)) {
    return ['true', 'false'];
  }
  if (COLORS.includes(key)) {
    return TONES;
  }
  return [];
}

/** The open span spec (`{size: 18, red`) the cursor is typing, if any. */
function openSpan(before: string): string | undefined {
  const m = before.match(/\{([^{}|"\n]*)$/);
  return m && /^[\w\s,:#.()%-]*$/.test(m[1]) ? m[1] : undefined;
}

/** The span spec (`{…|`) whose keys cover column `ch`, with its offset. */
function spanAt(line: string, ch: number): { spec: string; at: number } | undefined {
  for (const m of line.matchAll(/\{([^{}|\n]+?)[ ]?\|/g)) {
    const at = m.index! + 1;
    if (ch >= at && ch <= at + m[1].length && parseSpanStyle(m[1])) {
      return { spec: m[1], at };
    }
  }
}

/** the values a panel option takes, in words */
function valuesText(o: ReturnType<typeof optionKind>): string {
  if (o.kind === 'select') {
    return `one of: ${o.values.join(', ')}`;
  }
  if (o.kind === 'flag') {
    return 'true or false';
  }
  if (o.kind === 'number') {
    return 'a number';
  }
  if (o.kind === 'color') {
    return 'a palette name or any CSS colour (#hex, rgb(), hsl())';
  }
  return 'text';
}

function propInfo(key: string, panel?: string): string {
  const kind = panel ? PANELS.get(panel) : undefined;
  const opt = kind?.options?.[key];
  if (opt !== undefined) {
    const help = kind?.help?.[key];
    const values = valuesText(optionKind(opt));
    return help ? `${help}; ${values}` : values;
  }
  if (panel && PANEL_PROP_HELP[key]) {
    return PANEL_PROP_HELP[key];
  }
  if (BOOLS.includes(key)) {
    return 'true or false';
  }
  if (NUMBERS.includes(key)) {
    return 'a number';
  }
  if (ENUMS[key]) {
    return `one of: ${ENUMS[key].join(', ')}`;
  }
  if (DEPRECATED_PROPS.has(key)) {
    return 'old name of `color`';
  }
  if (COLORS.includes(key)) {
    return 'a palette name or any CSS colour (#hex, rgb(), hsl())';
  }
  if (key === 'padding') {
    return '1 to 4 numbers like CSS: all sides, y x, top x bottom, or top right bottom left';
  }
  return 'text';
}

/**
 * The declaration that `line` is indented under, whose props its `key: value`
 * lines set (as `parse` does), or -1.
 */
function declAbove(a: Analysis, line: number): number {
  const indent = (l: number) => a.lines[l].match(/^\s*/)![0].length;
  for (let l = line - 1; l >= 0; l--) {
    const t = a.toks[l];
    if (!t.length || (t[0].kind === 'ident' && t[1]?.value === ':')) {
      continue;
    }
    // `}` closes a block and forgets the declaration
    return t[0].value !== '}' && indent(l) < indent(line) ? l : -1;
  }
  return -1;
}

/** Props an indented line under the declaration on `line` can set. */
function declProps(a: Analysis, line: number): string[] {
  const t = unexported(a.toks[line]);
  if (t[0].kind === 'class') {
    return ALL_PROPS;
  }
  if (t[0].value === 'group') {
    return GROUP_PROPS;
  }
  return t.some((x) => x.kind === 'arrow') ? EDGE_PROPS : NODE_PROPS;
}

/**
 * Where a name quoted in a diagnostic sits on its line: a whole word, so `shap`
 * is not found inside `shape`, and with `props` the one inside `[...]`, so the
 * value in `red [shape: red]` wins over the node id.
 */
function findQuoted(code: string, q: string, props: boolean): number {
  const re = new RegExp(`(?<![\\w-])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g');
  let first = -1;
  for (const m of code.matchAll(re)) {
    const depth = code
      .slice(0, m.index)
      .split('')
      .reduce((n, c) => n + (c === '[' ? 1 : c === ']' ? -1 : 0), 0);
    if (props && depth > 0) {
      return m.index;
    }
    if (first < 0) {
      first = m.index;
    }
  }
  return first >= 0 ? first : code.indexOf(q);
}

/** relative import path from one file to another */
function relPath(from: string | undefined, to: string): string {
  const a = (from ?? '').split('/').slice(0, -1);
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) {
    i++;
  }
  const up = a.slice(i).map(() => '..');
  return (up.length ? up.join('/') + '/' : './') + b.slice(i).join('/');
}

export class YuhwaService {
  private opts: ServiceOptions;
  private cache = new Map<string, Analysis>();

  constructor(opts: ServiceOptions = {}) {
    this.opts = opts;
  }

  /** Forget parsed files: call it when any file an import could read has changed. */
  invalidate(): void {
    this.cache.clear();
  }

  private analyze(text: string, file?: string): Analysis {
    const cacheKey = `${file ?? ''}\0${text}`;
    const hit = this.cache.get(cacheKey);
    if (hit) {
      return hit;
    }
    const diagram = parse(text, { file, resolve: this.opts.resolve });
    const lines = text.split(/\r?\n/);
    const opaque = lines.map(() => false);
    const body = (r?: [number, number]) => {
      if (r) {
        for (let i = r[0] + 1; i < r[1]; i++) {
          opaque[i] = true;
        }
      }
    };
    for (const p of diagram.panels) {
      body(p.lines);
    }
    for (const n of diagram.nodes.values()) {
      body(n.bodyLines);
    }
    const toks = lines.map((l, i) => (opaque[i] ? [] : lex(l).tokens));

    const depth: number[] = [];
    const open: number[] = [];
    const blocks: [number, number][] = [];
    const stack: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      depth.push(stack.length);
      open.push(stack.at(-1) ?? -1);
      for (const b of blockBraces(toks[i])) {
        if (b === '{') {
          stack.push(i);
        } else if (stack.length) {
          blocks.push([stack.pop()!, i]);
        }
      }
    }

    const kinds = new Map<string, NameKind>();
    for (const id of diagram.nodes.keys()) {
      kinds.set(id, 'node');
    }
    for (const id of diagram.groups.keys()) {
      kinds.set(id, 'group');
    }
    for (const p of diagram.panels) {
      kinds.set(p.id, 'panel');
    }
    for (const c of Object.keys(diagram.classes)) {
      kinds.set('.' + c, 'class');
    }

    const occ: Occ[] = [];
    const add = (line: number, t: Tok) => occ.push({ key: keyOf(t), line, start: t.start, end: t.end });
    const [ls, le] = diagram.layoutBlock ?? [-1, -1];
    for (let li = 0; li < lines.length; li++) {
      const t = toks[li];
      if (!t.length) {
        continue;
      }
      const known = (x: Tok | undefined): x is Tok => !!x && x.kind === 'ident' && kinds.has(x.value);
      if (li > ls && li < le) {
        // layout lines: `id at x y`, `a->b via …`, `rank a b`, `align left a b`, `panel:part dx`
        if (listsIds(t[0].value, t[1]?.value)) {
          for (const x of t.slice(1)) {
            if (known(x)) {
              add(li, x);
            }
          }
        } else {
          if (known(t[0])) {
            add(li, t[0]);
          }
          if (t[1]?.kind === 'arrow' && known(t[2])) {
            add(li, t[2]);
          }
        }
        continue;
      }
      const head = t[0].value;
      // settings, indented props, variables and `def` headers name no nodes
      let ids =
        head !== 'def' &&
        !(head === 'export' && t[1]?.value === 'def') &&
        t[1]?.value !== ':' &&
        !(head === 'export' && t[2]?.value === ':');
      let arrow = false;
      const skipHead = isKeywordHead(t);
      for (const [k, x] of t.entries()) {
        if (x.kind === 'arrow') {
          arrow = true;
        }
        // after the colon of an edge comes its label
        else if (x.kind === 'punct' && x.value === ':' && arrow) {
          ids = false;
        }
        if (x.kind === 'class') {
          add(li, x);
        } else if (ids && known(x) && !(k === 0 && skipHead)) {
          add(li, x);
        } else if (x.kind === 'props') {
          // `[below: a]` names the node it is placed against
          // blank out quoted values first, so `sub: "x, below: a"` names nothing
          const bare = lines[li]
            .slice(x.start, x.end)
            .replace(/(["'])(?:\\.|(?!\1).)*\1?/g, (q) => ' '.repeat(q.length));
          for (const m of bare.matchAll(PLACED)) {
            const start = x.start + m.index + m[0].length - m[2].length;
            if (kinds.get(m[2]) === 'node') {
              occ.push({ key: m[2], line: li, start, end: start + m[2].length });
            }
          }
        }
      }
      // the indented line form: `  below: a`
      if (PLACEMENT.has(head) && t[1]?.value === ':' && known(t[2]) && t.length === 3) {
        add(li, t[2]);
      }
    }

    const decl = new Map<string, Occ>();
    // first occurrence of each key on each line, so declaring stays linear
    const first = new Map<string, Occ>();
    for (const x of occ) {
      if (!first.has(`${x.line}\0${x.key}`)) {
        first.set(`${x.line}\0${x.key}`, x);
      }
    }
    const declare = (key: string, line: number | undefined) => {
      const o = line === undefined ? undefined : first.get(`${line}\0${key}`);
      if (o) {
        decl.set(key, o);
      }
    };
    for (const n of diagram.nodes.values()) {
      declare(n.id, declLine(n));
    }
    for (const g of diagram.groups.values()) {
      if (!g.ref?.generated && !g.labelRef?.id) {
        declare(g.id, g.ref?.line);
      }
    }
    for (const p of diagram.panels) {
      declare(p.id, p.lines?.[0]);
    }
    for (const [c, line] of Object.entries(diagram.classLines ?? {})) {
      declare('.' + c, line);
    }

    const a: Analysis = { diagram, file, lines, toks, opaque, depth, open, blocks, kinds, occ, decl };
    if (this.cache.size > 16) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    this.cache.set(cacheKey, a);
    return a;
  }

  private occAt(a: Analysis, p: Position): Occ | undefined {
    return a.occ.find((o) => o.line === p.line && o.start <= p.character && p.character <= o.end);
  }

  private tokAt(a: Analysis, p: Position): Tok | undefined {
    return a.toks[p.line]?.find((t) => t.start <= p.character && p.character <= t.end);
  }

  // ---- diagnostics ------------------------------------------------------------

  diagnostics(text: string, file?: string): Diagnostic[] {
    const a = this.analyze(text, file);
    const at = (line: number) => Math.min(Math.max(line - 1, 0), a.lines.length - 1);
    const found = a.diagram.diagnostics.map((d): Diagnostic => ({
      range: this.narrow(a, at(d.line), d.message),
      message: d.message,
      severity: SEVERITY[d.severity],
      source: 'yuhwa',
    }));
    // `yuhwa lint` findings: hints, and unused definitions fade out
    for (const d of tidy(text, a.diagram, a.toks)) {
      const li = at(d.line);
      const l = a.lines[li];
      found.push({
        range: range(li, l.length - l.trimStart().length, l.trimEnd().length),
        message: d.message,
        severity: HINT,
        source: 'yuhwa lint',
        ...(d.code?.startsWith('unused-') ? { tags: [UNNECESSARY] } : {}),
      });
    }
    return found;
  }

  /** Messages name only a line; point at the quoted word they complain about when it is there. */
  private narrow(a: Analysis, li: number, message: string): Range {
    const line = a.lines[li] ?? '';
    const { codeEnd } = lex(line);
    const start = Math.max(0, line.search(/\S/));
    const end = Math.max(start, line.slice(0, codeEnd).trimEnd().length);
    // `./other.yu:3: …` describes a line of the imported file
    const quoted = /^\S+\.(yu|yuhwa):\d+:/i.test(message) ? undefined : message.match(/"([^"\n]+)"/)?.[1];
    const at = quoted
      ? findQuoted(line.slice(0, codeEnd), quoted, /prop|unknown|expects|did you mean/i.test(message))
      : -1;
    return at >= 0 ? range(li, at, at + quoted!.length) : range(li, start, end);
  }

  /** Quick fixes: apply a diagnostic's `did you mean "…"` suggestion. */
  fixes(text: string, diagnostics: Diagnostic[]): Fix[] {
    const out: Fix[] = [];
    const lines = text.split(/\r?\n/);
    for (const d of diagnostics) {
      const msg = typeof d.message === 'string' ? d.message : d.message.value;
      const m = msg.match(/"([^"\n]+)".*\(did you mean "([^"\n]+)"\?\)/);
      if (!m) {
        continue;
      }
      const { line, character } = d.range.start;
      const at = lines[line]?.indexOf(m[1], character) ?? -1;
      if (at < 0) {
        continue;
      }
      out.push({
        title: `Change "${m[1]}" to "${m[2]}"`,
        edits: [{ range: range(line, at, at + m[1].length), newText: m[2] }],
        diagnostic: d,
      });
    }
    return out;
  }

  // ---- completion ---------------------------------------------------------------

  completion(text: string, p: Position, file?: string): CompletionItem[] {
    const a = this.analyze(text, file);
    const d = a.diagram;
    const line = a.lines[p.line] ?? '';
    const before = line.slice(0, p.character);
    const word = before.match(/[\p{L}\p{N}_-]*$/u)![0];
    const wordStart = p.character - word.length;
    const edit = (newText: string) => ({ range: range(p.line, wordStart, p.character), newText });
    const item = (label: string, kind: CompletionItemKind, detail?: string, insert = label): CompletionItem => ({
      label,
      kind,
      detail,
      textEdit: edit(insert),
    });
    const values = (vs: string[]) => vs.map((v) => item(v, ITEM.Value));
    const themeKeyItems = () =>
      Object.entries(THEME_KEYS).map(([k, { info }]) => item(k, ITEM.Property, info, `${k}: `));
    const nodes = () =>
      [...d.nodes.values()].map((n) => item(n.id, ITEM.Variable, n.label !== n.id ? n.label : undefined));
    const ends = () => [...nodes(), ...d.panels.map((x) => item(x.id, ITEM.Module, x.kind))];
    // what `align` lines up: a side first, then node and group ids
    const alignIds = () => [
      ...nodes(),
      ...[...d.groups.values()].map((g) => item(g.id, ITEM.Module, g.label || 'group')),
    ];
    const propItems = (key: string, panel?: string) =>
      !panel && key === 'align' ? [...values(ALIGN_SIDES), ...alignIds()] : values(propValues(key, panel, d));

    const toks = lex(line).tokens;
    const spec = openSpan(before);
    // a style span: in a string, a panel body line, or a card body line
    const brace = before.length - (spec?.length ?? 0) - 1;
    const inString = toks.some((t) => t.kind === 'string' && t.start < brace && brace < t.end);
    if (spec !== undefined && (inString || a.opaque[p.line])) {
      const seg = spec.split(',').pop()!;
      const colon = seg.indexOf(':');
      if (colon >= 0) {
        const key = seg.slice(0, colon).trim().toLowerCase();
        const k = spanKey(key);
        return values(k ? SPAN_KEYS[k].values : []);
      }
      return Object.entries(SPAN_KEYS).map(([k, { info, flag }]) => item(k, ITEM.Property, info, flag ? k : `${k}: `));
    }
    if (a.opaque[p.line]) {
      return [];
    }
    const tok = toks.find((t) => t.start < p.character && p.character < t.end);
    // an unclosed `[` or `"` swallows the rest of the line
    const open = toks.find(
      (t) =>
        (t.kind === 'props' || t.kind === 'string') &&
        t.start < p.character &&
        p.character === t.end &&
        t.end === line.length,
    );
    const inside = tok ?? (open && !/["'\]]$/.test(line.slice(open.start + 1)) ? open : undefined);

    if (inside?.kind === 'string') {
      if (toks[0]?.value !== 'import' || !this.opts.files) {
        return [];
      }
      const r = range(p.line, inside.start + 1, p.character);
      return this.opts
        .files()
        .filter((f) => f !== file)
        .map((f) => relPath(file, f))
        .map((rel) => ({ label: rel, kind: ITEM.File, textEdit: { range: r, newText: rel } }));
    }

    if (inside?.kind === 'props') {
      const seg = line
        .slice(inside.start + 1, p.character)
        .split(/[,;]/)
        .pop()!;
      const kind = this.statementKind(toks, inside);
      const panel = kind.startsWith('panel:') ? kind.slice(6) : undefined;
      const colon = seg.indexOf(':');
      if (colon >= 0) {
        const key = seg.slice(0, colon).trim().toLowerCase();
        if (kind === 'theme') {
          return values(themeValues(key, d));
        }
        return propItems(key, panel);
      }
      if (kind === 'theme') {
        return themeKeyItems();
      }
      const keys =
        kind === 'edge'
          ? EDGE_PROPS
          : kind === 'group'
            ? GROUP_PROPS
            : kind === 'class'
              ? ALL_PROPS
              : panel
                ? [...Object.keys(PANELS.get(panel)?.options ?? {}), ...PANEL_PROPS]
                : NODE_PROPS;
      return [...new Set(keys)]
        .filter((k) => !DEPRECATED_PROPS.has(k))
        .map((k) => item(k, ITEM.Property, propInfo(k, panel), `${k}: `));
    }
    if (inside) {
      return [];
    }

    // `.cls`
    if (/(^|[\s,:])\.$/.test(before.slice(0, wordStart))) {
      return Object.entries(d.classes).map(([c, props]) => item(c, ITEM.Class, serializeProps(props) || undefined));
    }

    // `key: value` lines: settings at the top, props below a statement
    const kv = before.match(/^(\s*)(?:export\s+)?([\w-]+)\s*:\s*[\p{L}\p{N}_-]*$/u);
    if (kv && !toks.some((t) => t.kind === 'arrow')) {
      const key = kv[2].toLowerCase();
      if (a.depth[p.line] === 0 && declAbove(a, p.line) < 0) {
        return values(settingValues(key, d));
      }
      if (inThemeBlock(a, p.line)) {
        return values(themeValues(key, d));
      }
      return propItems(key);
    }

    const [ls, le] = d.layoutBlock ?? [-1, -1];
    const lineStart = !before.slice(0, wordStart).trim();
    if (p.line > ls && p.line < le) {
      if (lineStart) {
        return [
          ...ends(),
          ...[...new Set(d.edges.map((e) => e.key))].map((k) => item(k, ITEM.Variable, 'edge')),
          item('rank', ITEM.Keyword),
          item('align', ITEM.Keyword, `line up nodes or groups: align ${ALIGN_SIDES_HINT} a b c`),
        ];
      }
      const prev = toks.filter((t) => t.end <= wordStart);
      if (prev[0]?.value === 'rank') {
        return nodes();
      }
      if (prev[0]?.value === 'align') {
        return prev.length === 1 ? propItems('align') : alignIds();
      }
      const last = prev[prev.length - 1]?.value;
      const before2 = prev[prev.length - 2]?.value;
      if (last === 'ports' || before2 === 'ports') {
        return values(SIDES);
      }
      const edge = prev[1]?.kind === 'arrow';
      return (edge ? ['via', 'ports', 'label'] : ['at', 'size']).map((k) => item(k, ITEM.Keyword));
    }

    if (lineStart && inThemeBlock(a, p.line)) {
      return themeKeyItems();
    }
    if (lineStart) {
      const out = ends();
      const decl = a.depth[p.line] === 0 ? declAbove(a, p.line) : -1;
      if (decl >= 0) {
        // indented under a declaration: its props, or another statement
        for (const k of new Set(declProps(a, decl))) {
          if (!DEPRECATED_PROPS.has(k)) {
            out.push(item(k, ITEM.Property, propInfo(k), `${k}: `));
          }
        }
      } else if (a.depth[p.line] === 0) {
        out.push(
          ...[...KNOWN_SETTINGS].map((k) =>
            item(k, ITEM.Property, SETTING_HELP[k] ?? 'setting (whole diagram)', `${k}: `),
          ),
        );
        for (const k of HEAD_KEYWORDS) {
          out.push(item(k, ITEM.Keyword));
        }
        for (const [k, kind] of PANELS) {
          out.push(item(k, ITEM.Module, kind.syntax ?? 'panel'));
        }
        for (const name of Object.keys(d.defs ?? {})) {
          out.push(item(name, ITEM.Function, 'component', `${name}(`));
        }
      } else {
        out.push(item('group', ITEM.Keyword));
      }
      return out;
    }

    // mid-statement: node ids, unless this is the text of an edge label
    let arrow = false;
    for (const t of toks) {
      if (t.end > wordStart) {
        break;
      }
      if (t.kind === 'arrow') {
        arrow = true;
      } else if (t.kind === 'punct' && t.value === ':' && arrow) {
        return [];
      }
    }
    if (toks[0]?.value === 'def' || toks[0]?.value === 'import') {
      return [];
    }
    return ends();
  }

  /** what a `[...]` block on this line styles */
  private statementKind(toks: Tok[], props: Tok): string {
    toks = unexported(toks);
    const head = toks[0];
    if (head.kind === 'class') {
      return 'class';
    }
    if (head.value === 'group') {
      return 'group';
    }
    if (head.value === 'theme' && toks[1]?.kind === 'ident') {
      return 'theme';
    }
    if (head.kind === 'ident' && PANELS.has(head.value) && toks[toks.length - 1].value === '{') {
      return 'panel:' + head.value;
    }
    let arrow = false;
    for (const t of toks) {
      if (t === props) {
        break;
      }
      if (t.kind === 'arrow') {
        arrow = true;
      } else if (arrow && t.kind === 'punct' && t.value === ':') {
        return 'edge';
      }
    }
    return 'node';
  }

  // ---- hover ----------------------------------------------------------------------

  hover(text: string, p: Position, file?: string): Hover | null {
    const a = this.analyze(text, file);
    const d = a.diagram;
    const md = (value: string, t?: { start: number; end: number }): Hover => ({
      contents: { kind: 'markdown', value },
      range: t ? range(p.line, t.start, t.end) : undefined,
    });
    const props = (x: Record<string, string>) => {
      const s = serializeProps(x);
      return s ? `\n\n\`[${s}]\`` : '';
    };
    const o = this.occAt(a, p);
    if (o) {
      const name = o.key;
      const kind = a.kinds.get(name);
      if (kind === 'class') {
        return md(`**class** \`${name}\`${props(d.classes[name.slice(1)])}`, o);
      }
      if (kind === 'node') {
        const n = d.nodes.get(name)!;
        const extra = [
          n.group && `in group \`${n.group}\``,
          n.classes.length && n.classes.map((c) => `\`.${c}\``).join(' '),
        ].filter(Boolean);
        const lbl = n.label !== n.id ? ` "${n.label.replace(/\n/g, '\\n')}"` : '';
        return md(`**node** \`${n.id}\`${lbl}${extra.length ? '\n\n' + extra.join(' · ') : ''}${props(n.props)}`, o);
      }
      if (kind === 'group') {
        const g = d.groups.get(name)!;
        const members = [...d.nodes.values()].filter((n) => n.group === g.id).length;
        return md(
          `**group** \`${g.id}\` "${g.label}"\n\n${members} node${members === 1 ? '' : 's'}${props(g.props)}`,
          o,
        );
      }
      if (kind === 'panel') {
        const x = d.panels.find((q) => q.id === name)!;
        return md(`**${x.kind} panel** \`${x.id}\`${x.label ? ` "${x.label}"` : ''}${props(x.props)}`, o);
      }
      return md(`**class** \`${name}\` is not defined`, o);
    }
    const span = spanAt(a.lines[p.line] ?? '', p.character);
    if (span) {
      const st = parseSpanStyle(span.spec)!;
      const parts = Object.entries(st).map(([k, v]) => `${k}: ${v}`);
      const keys = Object.entries(SPAN_KEYS)
        .map(([k, { info }]) => `- \`${k}\`: ${info}`)
        .join('\n');
      return md(`**style span** \`${parts.join(', ')}\`\n\nstyles the text after \`|\`. Keys:\n\n${keys}`, {
        start: span.at,
        end: span.at + span.spec.length,
      });
    }
    const t = this.tokAt(a, p);
    if (!t) {
      return null;
    }
    if (t.kind === 'class') {
      return md(`**class** \`.${t.value}\` is not defined`, t);
    }
    if (t.kind === 'arrow') {
      const m = t.value.match(/^(<)?(--|-|\.\.|==|=)(>)?$/);
      if (!m) {
        return null;
      }
      const heads =
        m[1] && m[3] ? 'heads at both ends' : m[3] ? 'head at the end' : m[1] ? 'head at the start' : 'no heads';
      return md(`**edge** \`${t.value}\`: ${ARROWS[m[2]]}, ${heads}`, t);
    }
    const toks = a.toks[p.line];
    if (
      t === toks[0] &&
      t.kind === 'ident' &&
      toks[1]?.value === ':' &&
      a.depth[p.line] === 0 &&
      declAbove(a, p.line) < 0
    ) {
      const key = t.value.toLowerCase();
      if (!KNOWN_SETTINGS.has(key)) {
        return null;
      }
      const vs = settingValues(key, a.diagram);
      const help = SETTING_HELP[key] ? `\n\n${SETTING_HELP[key]}` : '';
      return md(`**setting** \`${key}\` · whole diagram${help}${vs.length ? `\n\none of: ${vs.join(', ')}` : ''}`, t);
    }
    if (t === toks[0] && t.kind === 'ident' && toks[1]?.value === ':') {
      return md(`**prop** \`${t.value}\`: ${propInfo(t.value.toLowerCase())}`, t);
    }
    if (t.kind === 'props') {
      // the `key` of the `key: value` pair under the cursor
      const inner = a.lines[p.line].slice(t.start + 1, t.end);
      let from = 0;
      for (const part of inner.split(/[,;]/)) {
        const at = t.start + 1 + from;
        from += part.length + 1;
        if (p.character < at || p.character > at + part.length) {
          continue;
        }
        const key = part.split(':')[0].trim().toLowerCase();
        const start = at + part.indexOf(part.trim());
        const kind = this.statementKind(toks, t);
        const panel = kind.startsWith('panel:') ? kind.slice(6) : undefined;
        const known = panel
          ? key in (PANELS.get(panel)?.options ?? {}) || PANEL_PROPS.includes(key)
          : ALL_PROPS.includes(key);
        return key && known
          ? md(`**prop** \`${key}\`: ${propInfo(key, panel)}`, { start, end: start + key.length })
          : null;
      }
    }
    return null;
  }

  // ---- navigation -------------------------------------------------------------------

  definition(text: string, p: Position, file?: string): Target | null {
    const a = this.analyze(text, file);
    const t = this.tokAt(a, p);
    if (t?.kind === 'string' && a.toks[p.line][0]?.value === 'import') {
      return { file: joinPath(file, t.value), range: range(0, 0, 0) };
    }
    const o = this.occAt(a, p);
    if (!o) {
      return null;
    }
    const target = a.decl.get(o.key) ?? a.occ.find((x) => x.key === o.key)!;
    return { range: range(target.line, target.start, target.end) };
  }

  references(text: string, p: Position, file?: string, includeDeclaration = true): Range[] {
    const a = this.analyze(text, file);
    const o = this.occAt(a, p);
    if (!o) {
      return [];
    }
    const decl = a.decl.get(o.key);
    return a.occ
      .filter((x) => x.key === o.key && (includeDeclaration || x !== decl))
      .map((x) => range(x.line, x.start, x.end));
  }

  /** Semantic tokens for the whole file, encoded the LSP way (see `SEMANTIC_LEGEND`). */
  semanticTokens(text: string, file?: string): SemanticTokens {
    const a = this.analyze(text, file);
    const out: [number, number, number, number, number][] = [];
    const push = (line: number, start: number, end: number, type: string, decl = false) => {
      if (end > start) {
        out.push([line, start, end - start, TYPE[type], decl ? 1 : 0]);
      }
    };
    const named = new Map(a.occ.map((o) => [`${o.line}:${o.start}`, o]));
    const decls = new Set(a.decl.values());
    const [ls, le] = a.diagram.layoutBlock ?? [-1, -1];
    for (let li = 0; li < a.lines.length; li++) {
      if (a.opaque[li]) {
        this.bodyTokens(li, a.lines[li], push);
        continue;
      }
      const t = a.toks[li];
      const layout = li > ls && li < le;
      const h = t[0]?.value === 'export' ? 1 : 0;
      const head = t[h]?.value;
      // `key: value`: a setting at the top level, a prop inside a block. The
      // colon right after the first word rules out an edge, so the value may
      // hold arrows (a legend's `--> async` swatch)
      const keyed = !layout && t[h]?.kind === 'ident' && t[h + 1]?.value === ':';
      const keywordHead = !!t.length && isKeywordHead(t);
      let arrow = false;
      let label = false;
      for (const [k, x] of t.entries()) {
        const o = named.get(`${li}:${x.start}`);
        if (o && a.kinds.has(o.key)) {
          push(li, x.start, x.end, NAME_TYPE[a.kinds.get(o.key)!], decls.has(o));
          continue;
        }
        if (x.kind === 'arrow') {
          arrow = true;
        } else if (x.kind === 'punct' && x.value === ':' && arrow) {
          label = true;
        }
        if (x.kind === 'props') {
          this.propTokens(li, x, push);
        } else if (x.kind === 'string') {
          push(li, x.start, x.end, 'string');
        } else if (x.kind === 'number') {
          push(li, x.start, x.end, layout || keyed ? 'number' : label ? 'string' : 'number');
        } else if (x.kind === 'arrow') {
          push(li, x.start, x.end, 'operator');
        } else if (x.kind === 'class') {
          push(li, x.start, x.end, 'class');
        } else if (x.kind === 'punct') {
          continue;
        } else if (label) {
          push(li, x.start, x.end, 'string');
        } else if (k < h || (k === 0 && keywordHead) || (k === h && head === 'def')) {
          push(li, x.start, x.end, 'keyword');
        }
        // `def name`: a new shape
        else if (k === h + 1 && head === 'def') {
          push(li, x.start, x.end, 'type', true);
        } else if ((head === 'import' || t[0]?.value === 'export') && (x.value === 'from' || x.value === 'as')) {
          push(li, x.start, x.end, 'keyword');
        } else if (keyed) {
          push(li, x.start, x.end, k === h ? 'property' : 'enumMember');
        } else if (layout && LAYOUT_WORDS.has(x.value)) {
          push(li, x.start, x.end, 'keyword');
        } else if (layout && k === 1 && head === 'align' && ALIGN_SIDES.some((s) => s === x.value)) {
          push(li, x.start, x.end, 'enumMember');
        }
      }
      const line = a.lines[li];
      const end = lex(line).codeEnd;
      if (line.slice(end).trim()) {
        push(li, end, line.length, 'comment');
      }
    }
    out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const data: number[] = [];
    let pl = 0;
    let ps = 0;
    for (const [line, start, len, type, mods] of out) {
      data.push(line - pl, line === pl ? start - ps : start, len, type, mods);
      pl = line;
      ps = start;
    }
    return { data };
  }

  /**
   * Colours a line of a panel or node body. Plugins own that syntax, so this
   * reads the shapes they share: `keyword args`, `a -> b: text`, `key: value`.
   */
  private bodyTokens(li: number, line: string, push: (line: number, start: number, end: number, type: string) => void) {
    const end = lex(line).codeEnd;
    if (line.slice(end).trim()) {
      push(li, end, line.length, 'comment');
    }
    // glue touching tokens: `feature/login` lexes as two
    const parts: Tok[] = [];
    for (const x of lex(line.slice(0, end)).tokens) {
      const prev = parts[parts.length - 1];
      const word = (k: string) => k === 'ident' || k === 'word' || k === 'number';
      if (prev && prev.end === x.start && word(prev.kind) && word(x.kind)) {
        parts[parts.length - 1] = { ...prev, kind: 'word', value: prev.value + x.value, end: x.end };
      } else {
        parts.push(x);
      }
    }
    const colon = parts.findIndex((x) => x.kind === 'punct' && x.value === ':');
    const arrow = parts.some((x) => x.kind === 'arrow' && x.value.includes('>'));
    const head = parts.filter((x, k) => (colon < 0 || k < colon) && x.kind !== 'props').length;
    // `- detail`, `--- section ---`: the rest is text
    const dash = !arrow && parts[0]?.kind === 'arrow';
    let first = true;
    for (const [k, x] of parts.entries()) {
      const after = colon >= 0 && k > colon;
      if (x.kind === 'props') {
        this.propTokens(li, x, push);
      } else if (x.kind === 'string') {
        push(li, x.start, x.end, 'string');
      } else if (x.kind === 'arrow' || (x.kind === 'punct' && x.value === '|')) {
        push(li, x.start, x.end, 'operator');
      } else if (x.kind === 'punct') {
        continue;
      } else if (after || dash) {
        push(li, x.start, x.end, x.kind === 'number' ? 'number' : 'string');
      } else if (x.kind === 'number') {
        push(li, x.start, x.end, 'number');
      } else if (first && !arrow) {
        push(li, x.start, x.end, colon >= 0 && head === 1 ? 'property' : 'keyword');
      } else {
        push(li, x.start, x.end, TONES.includes(x.value) ? 'enumMember' : 'variable');
      }
      if (x.kind !== 'punct') {
        first = false;
      }
    }
  }

  /** the parts of one `[...]` block */
  private propTokens(li: number, x: Tok, push: (line: number, start: number, end: number, type: string) => void) {
    const base = x.start + 1;
    for (const m of x.value.matchAll(PROP_PART)) {
      const at = base + m.index;
      const end = at + m[0].length;
      push(li, at, end, m[1] ? 'string' : m[2] ? 'property' : m[3] ? 'number' : 'enumMember');
    }
  }

  highlights(text: string, p: Position, file?: string): DocumentHighlight[] {
    const a = this.analyze(text, file);
    const o = this.occAt(a, p);
    if (!o) {
      return [];
    }
    const decl = a.decl.get(o.key);
    return a.occ
      .filter((x) => x.key === o.key)
      .map((x) => ({ range: range(x.line, x.start, x.end), kind: x === decl ? 3 : 2 }));
  }

  // ---- rename ------------------------------------------------------------------------

  /** The name under the cursor and whether it can be renamed here. */
  prepareRename(text: string, p: Position, file?: string): { range: Range; placeholder: string } | { error: string } {
    const a = this.analyze(text, file);
    const o = this.occAt(a, p);
    if (!o) {
      return { error: 'Not a node, group, panel or class name' };
    }
    const why = this.blocked(a, o.key);
    if (why) {
      return { error: why };
    }
    return { range: range(o.line, o.start, o.end), placeholder: o.key };
  }

  /** Edits that rename the node, group, panel or class under the cursor everywhere in this file. */
  rename(text: string, p: Position, newName: string, file?: string): TextEdit[] | { error: string } {
    const a = this.analyze(text, file);
    const o = this.occAt(a, p);
    if (!o) {
      return { error: 'Not a node, group, panel or class name' };
    }
    const why = this.blocked(a, o.key);
    if (why) {
      return { error: why };
    }
    const isClass = o.key.startsWith('.');
    const name = isClass && !newName.startsWith('.') ? '.' + newName : newName;
    const t = lex(name).tokens;
    if (t.length !== 1 || t[0].end !== name.length || t[0].kind !== (isClass ? 'class' : 'ident') || name[0] === '$') {
      return { error: `"${newName}" is not a valid ${isClass ? 'class name' : 'id'}` };
    }
    if (HEAD_KEYWORDS.has(name) || PANELS.has(name)) {
      return { error: `"${name}" is a keyword` };
    }
    if (name !== o.key && a.kinds.has(name)) {
      return { error: `"${name}" already exists` };
    }
    return a.occ.filter((x) => x.key === o.key).map((x) => ({ range: range(x.line, x.start, x.end), newText: name }));
  }

  private blocked(a: Analysis, key: string): string | undefined {
    if (a.decl.has(key)) {
      return undefined;
    }
    const n = a.diagram.nodes.get(key);
    const g = a.diagram.groups.get(key);
    if (g?.labelRef?.id) {
      return `Group "${key}" takes its id from its label: give it an id first`;
    }
    if (n?.ref?.generated || g?.ref?.generated) {
      return `"${key}" comes from a variable or component`;
    }
    // mentioned here but declared nowhere in this file: an import owns it
    if (a.diagram.imports?.length && !(n?.implicit && !n.ref)) {
      return `"${key}" is declared in an imported file`;
    }
    return undefined;
  }

  // ---- structure ------------------------------------------------------------------------

  symbols(text: string, file?: string): DocumentSymbol[] {
    const a = this.analyze(text, file);
    const d = a.diagram;
    const blockAt = (li: number) => a.blocks.find((b) => b[0] === li);
    const lineEnd = (li: number) => a.lines[li].trimEnd().length;
    const flat: DocumentSymbol[] = [];
    const sym = (
      name: string,
      kind: SymbolKind,
      start: number,
      end: number,
      sel: Range | undefined,
      detail?: string,
    ): DocumentSymbol => {
      const r: Range = { start: pos(start, 0), end: pos(end, lineEnd(end)) };
      const s: DocumentSymbol = { name, kind, range: r, selectionRange: sel ?? r, detail, children: [] };
      flat.push(s);
      return s;
    };
    const sel = (key: string) => {
      const o = a.decl.get(key);
      return o && range(o.line, o.start, o.end);
    };

    for (let li = 0; li < a.lines.length; li++) {
      const t = a.toks[li];
      if (!t.length || a.depth[li] !== 0) {
        continue;
      }
      const k = t[0].value === 'export' && t.length > 2 ? 1 : 0;
      if (t[k].kind === 'ident' && t[k + 1]?.value === ':' && KNOWN_SETTINGS.has(t[k].value.toLowerCase())) {
        const value = a.lines[li].slice(t[k + 1].end).trim();
        sym(t[k].value, SYMBOL.Property, li, li, range(li, t[k].start, t[k].end), value);
      } else if (t[k].kind === 'ident' && t[k].value.startsWith('$') && t[k + 1]?.value === ':') {
        sym(t[k].value, SYMBOL.Variable, li, li, range(li, t[k].start, t[k].end));
      } else if (t[k].value === 'def' && t[k + 1]) {
        const b = blockAt(li);
        sym(
          t[k + 1].value.replace(/\(.*$/, ''),
          SYMBOL.Function,
          li,
          b?.[1] ?? li,
          range(li, t[k + 1].start, t[k + 1].end),
        );
      }
    }
    for (const [c, li] of Object.entries(d.classLines ?? {})) {
      sym('.' + c, SYMBOL.Class, li, li, sel('.' + c), serializeProps(d.classes[c]) || undefined);
    }
    for (const g of d.groups.values()) {
      if (!g.ref || g.ref.generated) {
        continue;
      }
      const b = blockAt(g.ref.line);
      sym(g.id, SYMBOL.Namespace, g.ref.line, b?.[1] ?? g.ref.line, sel(g.id), g.label !== g.id ? g.label : undefined);
    }
    for (const n of d.nodes.values()) {
      const li = declLine(n);
      if (li === undefined) {
        continue;
      }
      sym(n.id, SYMBOL.Object, li, n.bodyLines?.[1] ?? li, sel(n.id), n.label !== n.id ? n.label : undefined);
    }
    for (const x of d.panels) {
      if (x.lines) {
        sym(x.id, SYMBOL.Module, x.lines[0], x.lines[1], sel(x.id), x.label ?? x.kind);
      }
    }
    if (d.layoutBlock) {
      sym('layout', SYMBOL.Namespace, d.layoutBlock[0], d.layoutBlock[1], undefined);
    }

    // nest by line range: groups hold their nodes
    flat.sort((x, y) => x.range.start.line - y.range.start.line || y.range.end.line - x.range.end.line);
    const roots: DocumentSymbol[] = [];
    const stack: DocumentSymbol[] = [];
    for (const s of flat) {
      while (stack.length && stack[stack.length - 1].range.end.line < s.range.start.line) {
        stack.pop();
      }
      const parent = stack[stack.length - 1];
      if (parent && parent.range.end.line >= s.range.end.line && parent !== s) {
        parent.children!.push(s);
      } else {
        roots.push(s);
      }
      if (s.range.end.line > s.range.start.line) {
        stack.push(s);
      }
    }
    for (const s of flat) {
      if (!s.children!.length) {
        delete s.children;
      }
    }
    return roots;
  }

  /** Edits that format the document: indentation, line ends, blank lines. */
  format(text: string): TextEdit[] {
    return diffEdits(text, format(text));
  }

  /** Edits that format the diagram blocks of a Markdown page. */
  formatPage(text: string): TextEdit[] {
    return diffEdits(text, formatPage(text).text);
  }

  /** Re-indent after a newline or `}` was typed at `pos`. */
  onType(text: string, pos: Position, ch: string): TextEdit[] {
    return onTypeEdits(text, pos, ch);
  }

  folding(text: string, file?: string): FoldingRange[] {
    const a = this.analyze(text, file);
    const out: FoldingRange[] = a.blocks
      .filter(([s, e]) => e - 1 > s)
      .map(([s, e]) => ({ startLine: s, endLine: e - 1, kind: 'region' }));
    // runs of comment lines
    let run = -1;
    for (let i = 0; i <= a.lines.length; i++) {
      const comment = i < a.lines.length && !a.opaque[i] && /^\s*\/\//.test(a.lines[i]);
      if (comment && run < 0) {
        run = i;
      } else if (!comment && run >= 0) {
        if (i - 1 > run) {
          out.push({ startLine: run, endLine: i - 1, kind: 'comment' });
        }
        run = -1;
      }
    }
    return out.sort((x, y) => x.startLine - y.startLine);
  }
}
