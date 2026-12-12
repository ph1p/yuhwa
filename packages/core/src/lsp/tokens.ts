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
const TYPE = Object.fromEntries(SEMANTIC_LEGEND.tokenTypes.map((type, i) => [type, i]));

type Push = (line: number, start: number, end: number, type: string, decl?: boolean) => void;
const NAME_TYPE: Record<NameKind, string> = { node: 'variable', group: 'namespace', panel: 'type', class: 'class' };
const LAYOUT_WORDS = new Set(LAYOUT_KEYWORDS);
// layout words a side follows
const SIDE_AFTER = new Set(['align', 'exit', 'enter']);
// inside `[...]`: a string, a `key:` (first in its entry), a number or color, a bare value (`https://x` whole)
const PROP_PART =
  /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(?<=(?:^|,)\s*)([\w-]+)(?=\s*:)|(#[0-9a-fA-F]{3,8}|-?\d+(?:\.\d+)?%?)(?=[\s,]|$)|([^\s,:"'][^\s,"']*)/g;

/** Semantic tokens for the whole file, encoded the LSP way (see `SEMANTIC_LEGEND`). */
export function semanticTokens(analysis: Analysis): SemanticTokens {
  const out: [number, number, number, number, number][] = [];
  const push = (line: number, start: number, end: number, type: string, decl = false) => {
    if (end > start) {
      out.push([line, start, end - start, TYPE[type], decl ? 1 : 0]);
    }
  };
  const named = new Map(analysis.occ.map((mention) => [`${mention.line}:${mention.start}`, mention]));
  const decls = new Set(analysis.decl.values());
  const [layoutStart, layoutEnd] = analysis.diagram.layoutBlock ?? [-1, -1];
  for (let li = 0; li < analysis.lines.length; li++) {
    if (analysis.opaque[li]) {
      bodyTokens(li, analysis.lines[li], push, analysis.bodyKeywords.get(li));
      continue;
    }
    const toks = analysis.toks[li];
    const layout = li > layoutStart && li < layoutEnd;
    const headAt = toks[0]?.value === 'export' ? 1 : 0;
    const head = toks[headAt]?.value;
    // `key: value`: a setting at the top level, a prop inside a block. The
    // colon right after the first word rules out an edge, so the value may
    // hold arrows (a legend's `--> async` swatch)
    const keyed = !layout && toks[headAt]?.kind === 'ident' && toks[headAt + 1]?.value === ':';
    // `color brand: #f97316` in a theme body names a color: `color` reads as the keyword
    const colorLine = !layout && !headAt && isThemeColorLine(toks);
    const keywordHead = !!toks.length && isKeywordHead(toks);
    if (keyed) {
      keyedTokens(li, toks, headAt, push);
    } else if (colorLine) {
      keyedTokens(li, toks, 1, push, 'type');
    }
    let arrow = false;
    let label = false;
    for (const [index, tok] of keyed || colorLine ? [] : toks.entries()) {
      const mention = named.get(`${li}:${tok.start}`);
      if (mention && analysis.kinds.has(mention.key)) {
        push(li, tok.start, tok.end, NAME_TYPE[analysis.kinds.get(mention.key)!], decls.has(mention));
        continue;
      }
      if (tok.kind === 'arrow') {
        arrow = true;
      } else if (tok.kind === 'punct' && tok.value === ':' && arrow) {
        label = true;
      }
      if (tok.kind === 'props') {
        propTokens(li, tok, push);
      } else if (tok.kind === 'string') {
        push(li, tok.start, tok.end, 'string');
      } else if (tok.kind === 'number') {
        push(li, tok.start, tok.end, layout || keyed ? 'number' : label ? 'string' : 'number');
      } else if (tok.kind === 'arrow') {
        push(li, tok.start, tok.end, 'operator');
      } else if (tok.kind === 'class') {
        push(li, tok.start, tok.end, 'class');
      } else if (tok.kind === 'punct') {
        continue;
      } else if (label) {
        push(li, tok.start, tok.end, 'string');
      } else if (index < headAt || (index === 0 && keywordHead) || (index === headAt && head === 'def')) {
        push(li, tok.start, tok.end, 'keyword');
      }
      // `def name`: a new shape
      else if (index === headAt + 1 && head === 'def') {
        push(li, tok.start, tok.end, 'type', true);
      } else if ((head === 'import' || toks[0]?.value === 'export') && (tok.value === 'from' || tok.value === 'as')) {
        push(li, tok.start, tok.end, 'keyword');
      }
      // `theme brand extends midnight`, `.hot extends .svc`
      else if (tok.value === 'extends' && (head === 'theme' || toks[0]?.kind === 'class')) {
        push(li, tok.start, tok.end, 'keyword');
      } else if (head === 'theme' && (index === headAt + 1 || toks[index - 1]?.value === 'extends')) {
        push(li, tok.start, tok.end, 'type', index === headAt + 1);
      } else if (layout && LAYOUT_WORDS.has(tok.value)) {
        push(li, tok.start, tok.end, 'keyword');
      }
      // `align top: …`, `exit top`, `enter left`
      else if (layout && SIDE_AFTER.has(toks[index - 1]?.value) && ALIGN_SIDES.some((side) => side === tok.value)) {
        push(li, tok.start, tok.end, 'enumMember');
      }
    }
    const line = analysis.lines[li];
    const end = lex(line).codeEnd;
    if (line.slice(end).trim()) {
      push(li, end, line.length, 'comment');
    }
  }
  out.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  const data: number[] = [];
  let prevLine = 0;
  let prevStart = 0;
  for (const [line, start, length, type, modifiers] of out) {
    data.push(line - prevLine, line === prevLine ? start - prevStart : start, length, type, modifiers);
    prevLine = line;
    prevStart = start;
  }
  return { data };
}

/**
 * Colors a line of a panel or node body. Plugins own that syntax, so this
 * reads the shapes they share: `keyword args`, `a -> b: text`, `key: value`.
 */
function bodyTokens(li: number, line: string, push: Push, keywords?: ReadonlySet<string>) {
  const end = lex(line).codeEnd;
  if (line.slice(end).trim()) {
    push(li, end, line.length, 'comment');
  }
  // glue touching tokens: `feature/login` lexes as two
  const parts: Tok[] = [];
  for (const tok of lex(line.slice(0, end)).tokens) {
    const prev = parts[parts.length - 1];
    const word = (kind: string) => kind === 'ident' || kind === 'word' || kind === 'number';
    if (prev && prev.end === tok.start && word(prev.kind) && word(tok.kind)) {
      parts[parts.length - 1] = { ...prev, kind: 'word', value: prev.value + tok.value, end: tok.end };
    } else {
      parts.push(tok);
    }
  }
  const colon = parts.findIndex((tok) => tok.kind === 'punct' && tok.value === ':');
  const arrow = parts.some((tok) => tok.kind === 'arrow' && tok.value.includes('>'));
  const head = parts.filter((tok, index) => (colon < 0 || index < colon) && tok.kind !== 'props').length;
  // `- detail`, `--- section ---`: the rest is text
  const dash = !arrow && parts[0]?.kind === 'arrow';
  let first = true;
  for (const [index, tok] of parts.entries()) {
    const after = colon >= 0 && index > colon;
    if (tok.kind === 'props') {
      propTokens(li, tok, push);
    } else if (tok.kind === 'string') {
      push(li, tok.start, tok.end, 'string');
    } else if (tok.kind === 'arrow' || (tok.kind === 'punct' && tok.value === '|')) {
      push(li, tok.start, tok.end, 'operator');
    } else if (tok.kind === 'punct') {
      continue;
    } else if (after || dash) {
      push(li, tok.start, tok.end, tok.kind === 'number' ? 'number' : 'string');
    } else if (tok.kind === 'number') {
      push(li, tok.start, tok.end, 'number');
    } else if (first && !arrow && colon >= 0 && head === 1) {
      push(li, tok.start, tok.end, 'property');
    } else if (first && !arrow && (!keywords || keywords.has(tok.value))) {
      push(li, tok.start, tok.end, 'keyword');
    }
    // a panel that lists its keywords: the rest of the line is its text
    else if (!keywords || arrow) {
      push(li, tok.start, tok.end, TONES.includes(tok.value) ? 'enumMember' : 'variable');
    }
    if (tok.kind !== 'punct') {
      first = false;
    }
  }
}

/**
 * A `key: value` line. A `$name` key declares a variable. Touching tokens in
 * the value read as one (`2025-01-20`, `https://x.y`), colored by what they
 * hold: a `$variable`, a number, date or color, or a bare word.
 */
function keyedTokens(li: number, toks: Tok[], headAt: number, push: Push, keyType = 'property') {
  if (headAt) {
    push(li, toks[0].start, toks[0].end, 'keyword');
  }
  const key = toks[headAt];
  const variable = key.value.startsWith('$');
  push(li, key.start, key.end, variable ? 'variable' : keyType, variable || keyType === 'type');
  for (const run of touching(toks.slice(headAt + 2))) {
    const first = run[0];
    const value = run.map((tok) => tok.value).join('');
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
function touching(toks: Tok[]) {
  const alone = (tok: Tok) =>
    tok.kind === 'string' ||
    tok.kind === 'props' ||
    tok.kind === 'arrow' ||
    (tok.kind === 'punct' && tok.value !== ':');
  const runs: Tok[][] = [];
  for (const tok of toks) {
    const run = runs[runs.length - 1];
    const prev = run?.[run.length - 1];
    if (prev && prev.end === tok.start && !alone(prev) && !alone(tok)) {
      run.push(tok);
    } else {
      runs.push([tok]);
    }
  }
  return runs;
}

/** the parts of one `[...]` block */
function propTokens(li: number, props: Tok, push: Push) {
  const base = props.start + 1;
  for (const match of props.value.matchAll(PROP_PART)) {
    const at = base + match.index;
    const end = at + match[0].length;
    push(li, at, end, match[1] ? 'string' : match[2] ? 'property' : match[3] ? 'number' : 'enumMember');
  }
}
