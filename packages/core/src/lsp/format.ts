/**
 * Formatting and text edits, without a parser of their own beyond `lex`.
 *
 * The formatter only touches whitespace: it re-indents blocks by two spaces,
 * trims line ends, keeps one blank line between statements and ends the file
 * with a newline. Panel and node bodies (`timeline t { … }`, `card { … }`)
 * belong to their plugin and may give indentation meaning, so they are moved
 * as a whole and keep their inner indentation. Lines of a `def` body are moved
 * the same way, since they may hold such bodies.
 */
import { parse, lex, blockBraces, isMermaid } from '../index.ts';
import { pageBlocks, type PageBlock } from '../markdown.ts';
import { registry } from '../core/plugin.ts';
import type { Position, Range, TextEdit } from 'vscode-languageserver-types';

const INDENT = '  ';
const lead = (line: string) => line.match(/^\s*/)![0].length;
const leadTabs = (line: string) => line.match(/^[ \t]*/)![0].length;

/** `[open, close]` spans a block with lines of its own: `… {`, the body, `}` */
const ownLines = (lines: string[], span?: [number, number]): span is [number, number] =>
  !!span && span[1] > span[0] && /\{\s*(\/\/.*)?$/.test(lines[span[0]] ?? '') && lines[span[1]]?.trim() === '}';

/** line ranges `[open, close]` whose inner lines are kept as they are */
function verbatimBlocks(text: string, lines: string[]) {
  const diagram = parse(text);
  const out: [number, number][] = [];
  const add = (span?: [number, number]) => {
    // generated panels (from a def) point at the call line: skip them
    if (ownLines(lines, span)) {
      out.push(span);
    }
  };
  for (const panel of diagram.panels) {
    add(panel.lines);
  }
  for (const node of diagram.nodes.values()) {
    add(node.bodyLines);
  }
  return out;
}

/**
 * Lets panel kinds with a `format` lay out their bodies. The indent is fixed
 * later, with the other panel bodies.
 */
function formatBodies(lines: string[]) {
  const diagram = parse(lines.join('\n'));
  const out = [...lines];
  // from the bottom up, so the line numbers above stay right
  for (const panel of [...diagram.panels].reverse()) {
    const kind = registry.panels.get(panel.kind);
    const body = kind?.format && ownLines(lines, panel.lines) && kind.format(panel.body, panel.props);
    if (body) {
      const [open, close] = panel.lines!;
      out.splice(open + 1, close - open - 1, ...body.map((line) => (line ? INDENT + line : '')));
    }
  }
  return out;
}

/** Format yuhwa source. Returns the new text; whitespace is all that changes. */
export function format(text: string): string {
  // Mermaid and JSON input is converted, not edited
  if (isMermaid(text) || /^\s*\{/.test(text)) {
    return text;
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = formatBodies(text.split(/\r?\n/));
  text = lines.join('\n');
  const verbatim = new Map<number, number>(); // inner line → its block's open line
  for (const [open, close] of verbatimBlocks(text, lines)) {
    for (let i = open + 1; i < close; i++) {
      verbatim.set(i, open);
    }
  }

  // brace depth and the line that opened the enclosing block
  interface Frame {
    open: number;
    def: boolean;
  }
  const stack: Frame[] = [];
  const parent: (Frame | undefined)[] = [];
  const closes: boolean[] = [];
  const code: boolean[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (verbatim.has(i)) {
      parent.push(undefined);
      closes.push(false);
      code.push(false);
      continue;
    }
    const toks = lex(lines[i]).tokens;
    const first = toks[0];
    const close = first?.kind === 'punct' && first.value === '}';
    closes.push(close);
    // a closing line belongs to the block it closes, and lines up with its opener
    parent.push(stack[stack.length - 1]);
    code.push(toks.length > 0);
    for (const brace of blockBraces(toks)) {
      if (brace === '{') {
        stack.push({ open: i, def: /^\s*(export\s+)?def\b/.test(lines[i]) || !!stack[stack.length - 1]?.def });
      } else {
        stack.pop();
      }
    }
  }

  // inside one block, an indented line (`  sub: x` under a node) stays deeper
  // than the lines it sits under, one step of two spaces per level, the way
  // Python reads indentation
  const level: number[] = [];
  const stacks = new Map<number, number[]>(); // block open line (-1: top) → open indents
  lines.forEach((line, i) => {
    level.push(0);
    // after a closed block nothing above counts as a declaration any more
    const closed = closes[i] && parent[i];
    if (closed) {
      stacks.delete(parent[closed.open]?.open ?? -1);
    }
    if (verbatim.has(i) || !line.trim() || closes[i] || parent[i]?.def) {
      return;
    }
    const blockOpen = parent[i]?.open ?? -1;
    const indents = stacks.get(blockOpen) ?? [];
    stacks.set(blockOpen, indents);
    const indent = lead(line);
    if (!code[i]) {
      // a comment takes the level of the code it sits at or above
      level[i] = Math.max(0, indents.filter((stacked) => stacked <= indent).length - 1);
      return;
    }
    while (indents.length && indents[indents.length - 1] > indent) {
      indents.pop();
    }
    if (!indents.length || indents[indents.length - 1] < indent) {
      indents.push(indent);
    }
    level[i] = indents.length - 1;
  });

  const indentOf: number[] = []; // new indent width, per line
  const out: string[] = [];
  // the cut shared by all lines of a kept block, like `dedent` takes it
  const cuts = new Map<number, number>();
  const cutOf = (open: number, from: number) => {
    let cut = cuts.get(open);
    if (cut === undefined) {
      cut = Infinity;
      for (let j = from; verbatim.get(j) === open; j++) {
        if (lines[j].trim()) {
          cut = Math.min(cut, leadTabs(lines[j]));
        }
      }
      cuts.set(open, (cut = Number.isFinite(cut) ? cut : 0));
    }
    return cut;
  };
  // lines of a def body move with their block, keeping their own shape
  const defCut = new Map<number, number>();

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].replace(/\s+$/, '');
    const open = verbatim.get(i);
    if (open !== undefined) {
      const base = (indentOf[open] ?? 0) + INDENT.length;
      indentOf.push(base);
      out.push(raw ? ' '.repeat(base) + raw.slice(cutOf(open, i)) : '');
      continue;
    }
    const frame = parent[i];
    const base = frame ? indentOf[frame.open] + (closes[i] ? 0 : INDENT.length) : 0;
    let width = base;
    if (raw && !closes[i]) {
      if (frame?.def) {
        let cut = defCut.get(frame.open);
        if (cut === undefined) {
          cut = Infinity;
          for (let j = i; j < lines.length; j++) {
            if (parent[j] === frame && lines[j].trim() && !closes[j]) {
              cut = Math.min(cut, lead(lines[j]));
            }
          }
          defCut.set(frame.open, (cut = Number.isFinite(cut) ? cut : 0));
        }
        width = base + Math.max(0, lead(raw) - cut);
      } else {
        width = base + level[i] * INDENT.length;
      }
    }
    indentOf.push(width);
    out.push(raw ? ' '.repeat(width) + raw.trimStart() : '');
  }

  // one blank line at most, none at the ends
  const kept: string[] = [];
  for (const [i, line] of out.entries()) {
    const blank = !line;
    const inBody = verbatim.has(i);
    if (blank && !inBody && (!kept.length || kept[kept.length - 1] === '')) {
      continue;
    }
    kept.push(line);
  }
  while (kept.length && kept[kept.length - 1] === '') {
    kept.pop();
  }
  return kept.length ? kept.join(eol) + eol : '';
}

/**
 * A Markdown page with its diagram blocks formatted like `.yu` files: fences
 * in `languages` and `<!--yuhwa` comments. `only` limits it to some blocks.
 * A fence indented by up to three spaces keeps that indent on every line.
 */
export function formatPage(md: string, languages?: string[]): { text: string; changed: PageBlock[] } {
  const lines = md.split('\n');
  const changed: PageBlock[] = [];
  for (const block of pageBlocks(md, languages).reverse()) {
    const body = lines.slice(block.line, block.end - 1);
    const cr = body.some((line) => line.endsWith('\r')) ? '\r' : '';
    const indent = lines[block.line - 1].match(/^ */)![0];
    const inner = body.map((line) => line.replace(/\r$/, ''));
    const strip = indent && inner.every((line) => !line.trim() || line.startsWith(indent)) ? indent.length : 0;
    const source = inner.map((line) => line.slice(strip)).join('\n');
    const out = format(source).replace(/\n+$/, '');
    if (out === source) {
      continue;
    }
    changed.unshift(block);
    const next = out ? out.split('\n').map((line) => (line && strip ? indent + line : line) + cr) : [];
    lines.splice(block.line, body.length, ...next);
  }
  return { text: lines.join('\n'), changed };
}

/** One edit that turns `before` into `after`, covering only what differs. */
export function diffEdits(before: string, after: string): TextEdit[] {
  if (before === after) {
    return [];
  }
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }
  return [
    {
      range: { start: positionAt(before, prefix), end: positionAt(before, before.length - suffix) },
      newText: after.slice(prefix, after.length - suffix),
    },
  ];
}

/** LSP position of an offset. */
export function positionAt(text: string, offset: number): Position {
  const before = text.slice(0, offset).split('\n');
  return { line: before.length - 1, character: before[before.length - 1].length };
}

/** Offset of an LSP position (UTF-16 code units, as JS strings count). */
export function offsetAt(text: string, position: Position): number {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const newline = text.indexOf('\n', offset);
    if (newline < 0) {
      return text.length;
    }
    offset = newline + 1;
  }
  const end = text.indexOf('\n', offset);
  const lineEnd = end < 0 ? text.length : end;
  return Math.min(offset + Math.max(0, position.character), lineEnd);
}

/** Apply one `didChange` content change: a range edit, or the whole text when it has no range. */
export function applyChange(text: string, change: { text: string; range?: Range }): string {
  if (!change.range) {
    return change.text;
  }
  const start = offsetAt(text, change.range.start);
  const end = Math.max(start, offsetAt(text, change.range.end));
  return text.slice(0, start) + change.text + text.slice(end);
}

/**
 * The indent for a line broken at `offset`: the current line's own, one step
 * deeper when the text before the break opens a block. Indentation-shaped
 * bodies (mind maps, tree views) keep their depth, so Enter starts a sibling.
 */
export function newlineIndent(text: string, offset: number): string {
  const before = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset);
  const own = before.match(/^[ \t]*/)![0];
  let open = 0;
  for (const brace of blockBraces(lex(before).tokens)) {
    open = Math.max(0, open + (brace === '{' ? 1 : -1));
  }
  return open ? own + INDENT : own;
}

/** The indent for a `}` typed on the line holding `offset`: that of its opener. */
export function closeIndent(text: string, offset: number): string {
  let depth = 1;
  // walk the lines above backwards, stopping at the opener
  for (let end = text.lastIndexOf('\n', offset - 1); end >= 0;) {
    const start = end > 0 ? text.lastIndexOf('\n', end - 1) + 1 : 0;
    const line = text.slice(start, text[end - 1] === '\r' ? end - 1 : end);
    for (const brace of blockBraces(lex(line).tokens).reverse()) {
      depth += brace === '}' ? 1 : -1;
      if (!depth) {
        return line.match(/^[ \t]*/)![0];
      }
    }
    end = start - 1;
  }
  return '';
}

/**
 * What a line broken at `offset` starts with: its indent, plus the bullet of
 * an outline item (`- ` or `* `), so a list in a mind map or tree view goes on.
 */
export function newlinePrefix(text: string, offset: number): string {
  const indent = newlineIndent(text, offset);
  const before = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset);
  const own = before.match(/^[ \t]*/)![0];
  const bullet = indent === own ? before.match(/^[ \t]*([-*] +)\S/)?.[1] : undefined;
  return indent + (bullet ?? '');
}

/** A text change: replace `start`..`end` with `insert`, then put the caret at `caret` if set. */
export interface KeyEdit {
  start: number;
  end: number;
  insert: string;
  caret?: number;
}

/**
 * Enter with the selection `from`..`to`: the new line keeps the depth (one step
 * deeper after `{`) and continues a bullet. Enter on an empty bullet ends the
 * list, and Enter between `{` and `}` puts the `}` on a line of its own.
 */
export function enterEdit(text: string, from: number, to: number): KeyEdit {
  const lineStart = text.lastIndexOf('\n', from - 1) + 1;
  const before = text.slice(lineStart, from);
  const own = before.match(/^[ \t]*/)![0];
  const nl = text.indexOf('\n', to);
  const rest = text.slice(to, nl < 0 ? text.length : nl);
  // an empty bullet goes, its indent stays
  if (/^[ \t]*[-*] *$/.test(before) && !rest.trim()) {
    return { start: lineStart, end: to, insert: own };
  }
  const insert = '\n' + newlinePrefix(text, from);
  if (newlineIndent(text, from) !== own && /^[ \t]*\}/.test(rest)) {
    return { start: from, end: to, insert: insert + '\n' + own, caret: from + insert.length };
  }
  return { start: from, end: to, insert };
}

/**
 * Tab and Shift+Tab: indent (or outdent by one step) every line the selection
 * `from`..`to` touches, wherever the caret sits on it. Mind maps and tree
 * views nest by indentation, so Tab on `- item` moves the item, not its text.
 * Returns the new text and selection.
 */
export function shiftLines(
  text: string,
  from: number,
  to: number,
  out = false,
): { text: string; from: number; to: number } {
  const start = text.lastIndexOf('\n', from - 1) + 1;
  // a selection ending at a line start leaves that line alone
  const last = to > from && text[to - 1] === '\n' ? to - 1 : to;
  const nl = text.indexOf('\n', last);
  const end = nl < 0 ? text.length : nl;
  const lines = text.slice(start, end).split('\n');
  // each line's start in the original text and how many columns it gains (or loses)
  const shifts: [number, number][] = [];
  const body: string[] = [];
  let at = start;
  for (const line of lines) {
    const lead = line.match(/^ */)![0].length;
    // across several lines, blank ones stay blank
    const delta = out ? -Math.min(INDENT.length, lead) : lines.length > 1 && !line.trim() ? 0 : INDENT.length;
    shifts.push([at, delta]);
    body.push(delta > 0 ? INDENT + line : line.slice(-delta));
    at += line.length + 1;
  }
  const map = (offset: number, anchor: boolean) => {
    let moved = offset;
    for (const [lineAt, delta] of shifts) {
      if (delta > 0 && (offset > lineAt || (offset === lineAt && !anchor))) {
        moved += delta;
      } else if (delta < 0 && offset >= lineAt) {
        moved -= Math.min(-delta, offset - lineAt);
      }
    }
    return moved;
  };
  return {
    text: text.slice(0, start) + body.join('\n') + text.slice(end),
    // a selection starting at a line start keeps covering the whole line
    from: map(from, from < to),
    to: map(to, false),
  };
}

/**
 * Edits after a character was typed at `pos`: a newline re-indents the new
 * line and continues a bullet, a `}` alone on its line lines up with its opener.
 */
export function onTypeEdits(text: string, pos: Position, ch: string): TextEdit[] {
  // find the typed line by offset: splitting the whole document on every keystroke is slow
  const start = offsetAt(text, { line: pos.line, character: 0 });
  const nl = text.indexOf('\n', start);
  const line = text.slice(start, nl < 0 ? text.length : nl).replace(/\r$/, '');
  let end = line.match(/^[ \t]*/)![0].length;
  let want: string | undefined;
  if (ch === '\n' && pos.line > 0) {
    // the end of the line above, before its line break
    want = newlinePrefix(text, start - (text[start - 2] === '\r' ? 2 : 1));
    // the client may have continued the bullet already
    const bullet = line.slice(end).match(/^[-*] +/)?.[0];
    if (bullet && want.endsWith(bullet)) {
      end += bullet.length;
    }
  } else if (ch === '}' && /^[ \t]*\}$/.test(line.slice(0, pos.character))) {
    want = closeIndent(text, offsetAt(text, pos));
  }
  if (want === undefined || want === line.slice(0, end)) {
    return [];
  }
  return [
    {
      range: { start: { line: pos.line, character: 0 }, end: { line: pos.line, character: end } },
      newText: want,
    },
  ];
}
