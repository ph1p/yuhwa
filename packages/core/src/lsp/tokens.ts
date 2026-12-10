/** Semantic tokens: colors for every line, panel and card bodies included. */
import { lex, TONES, type Tok } from '../index.ts';
import type { SemanticTokens } from 'vscode-languageserver-types';
import { isThemeColorLine } from '../core/theme.ts';
import { ALIGN_SIDES } from '../core/align.ts';
import { LAYOUT_KEYWORDS } from '../core/statements.ts';
import { type Analysis, type NameKind, isKeywordHead } from './analysis.ts';

/** the token types `semanticTokens` reports, by index (standard LSP names, so editor themes color them) */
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

type Push = (line: number, start: number, end: number, type: string) => void;
const NAME_TYPE: Record<NameKind, string> = { node: 'variable', group: 'namespace', panel: 'type', class: 'class' };
const LAYOUT_WORDS = new Set(LAYOUT_KEYWORDS);
// layout words a side follows
const SIDE_AFTER = new Set(['align', 'exit', 'enter']);
// inside `[...]`: a string, a `key:` (first in its entry), a number or color, a bare value (`https://x` whole)
const PROP_PART =
  /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(?<=(?:^|,)\s*)([\w-]+)(?=\s*:)|(#[0-9a-fA-F]{3,8}|-?\d+(?:\.\d+)?%?)(?=[\s,]|$)|([^\s,:"'][^\s,"']*)/g;

/** Semantic tokens for the whole file, encoded the LSP way (see `SEMANTIC_LEGEND`). */
export function semanticTokens(a: Analysis): SemanticTokens {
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
      bodyTokens(li, a.lines[li], push);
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
    // `color brand: #f97316` in a theme body names a color: `color` reads as the keyword
    const colorLine = !layout && !h && isThemeColorLine(t);
    const keywordHead = !!t.length && isKeywordHead(t);
    if (keyed) {
      keyedTokens(li, t, h, push);
    } else if (colorLine) {
      keyedTokens(li, t, 1, push, 'type');
    }
    let arrow = false;
    let label = false;
    for (const [k, x] of keyed || colorLine ? [] : t.entries()) {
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
        propTokens(li, x, push);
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
      }
      // `theme brand extends midnight`, `.hot extends .svc`
      else if (x.value === 'extends' && (head === 'theme' || t[0]?.kind === 'class')) {
        push(li, x.start, x.end, 'keyword');
      } else if (head === 'theme' && (k === h + 1 || t[k - 1]?.value === 'extends')) {
        push(li, x.start, x.end, 'type', k === h + 1);
      } else if (layout && LAYOUT_WORDS.has(x.value)) {
        push(li, x.start, x.end, 'keyword');
      }
      // `align top: …`, `exit top`, `enter left`
      else if (layout && SIDE_AFTER.has(t[k - 1]?.value) && ALIGN_SIDES.some((side) => side === x.value)) {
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
 * Colors a line of a panel or node body. Plugins own that syntax, so this
 * reads the shapes they share: `keyword args`, `a -> b: text`, `key: value`.
 */
function bodyTokens(li: number, line: string, push: Push): void {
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
      propTokens(li, x, push);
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

/**
 * A `key: value` line. A `$name` key declares a variable. Touching tokens in
 * the value read as one (`2025-01-20`, `https://x.y`), colored by what they
 * hold: a `$variable`, a number, date or color, or a bare word.
 */
function keyedTokens(
  li: number,
  toks: Tok[],
  h: number,
  push: (line: number, start: number, end: number, type: string, decl?: boolean) => void,
  keyType = 'property',
): void {
  if (h) {
    push(li, toks[0].start, toks[0].end, 'keyword');
  }
  const key = toks[h];
  const variable = key.value.startsWith('$');
  push(li, key.start, key.end, variable ? 'variable' : keyType, variable || keyType === 'type');
  for (const run of touching(toks.slice(h + 2))) {
    const first = run[0];
    const value = run.map((x) => x.value).join('');
    const end = run[run.length - 1].end;
    if (run.length === 1 && first.kind === 'props') {
      propTokens(li, first, push);
    } else if (run.length === 1 && first.kind === 'string') {
      push(li, first.start, end, 'string');
    } else if (run.length === 1 && first.kind === 'arrow') {
      push(li, first.start, end, 'operator');
    } else if (run.length === 1 && first.kind === 'class') {
      push(li, first.start, end, 'class');
    } else if (run.length === 1 && first.kind === 'punct') {
      continue;
    } else {
      push(li, first.start, end, valueType(value));
    }
  }
}

function valueType(value: string): string {
  if (value.startsWith('$')) {
    return 'variable';
  }
  return /^#[0-9a-f]{3,8}$/i.test(value) || /^-?\d[\d.:-]*%?$/.test(value) ? 'number' : 'enumMember';
}

/** groups tokens with no space between them; strings, props and arrows stand alone */
function touching(toks: Tok[]): Tok[][] {
  const alone = (x: Tok) =>
    x.kind === 'string' || x.kind === 'props' || x.kind === 'arrow' || (x.kind === 'punct' && x.value !== ':');
  const runs: Tok[][] = [];
  for (const x of toks) {
    const run = runs[runs.length - 1];
    const prev = run?.[run.length - 1];
    if (prev && prev.end === x.start && !alone(prev) && !alone(x)) {
      run.push(x);
    } else {
      runs.push([x]);
    }
  }
  return runs;
}

/** the parts of one `[...]` block */
function propTokens(li: number, x: Tok, push: Push): void {
  const base = x.start + 1;
  for (const m of x.value.matchAll(PROP_PART)) {
    const at = base + m.index;
    const end = at + m[0].length;
    push(li, at, end, m[1] ? 'string' : m[2] ? 'property' : m[3] ? 'number' : 'enumMember');
  }
}
