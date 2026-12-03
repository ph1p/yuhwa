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
const lead = (l: string) => l.match(/^\s*/)![0].length;
const leadTabs = (l: string) => l.match(/^[ \t]*/)![0].length;

/** `[open, close]` spans a block with lines of its own: `… {`, the body, `}` */
const ownLines = (lines: string[], r?: [number, number]): r is [number, number] =>
  !!r && r[1] > r[0] && /\{\s*(\/\/.*)?$/.test(lines[r[0]] ?? '') && lines[r[1]]?.trim() === '}';

/** line ranges `[open, close]` whose inner lines are kept as they are */
function verbatimBlocks(text: string, lines: string[]): [number, number][] {
  const d = parse(text);
  const out: [number, number][] = [];
  const add = (r?: [number, number]) => {
    // generated panels (from a def) point at the call line: skip them
    if (ownLines(lines, r)) {
      out.push(r);
    }
  };
  for (const p of d.panels) {
    add(p.lines);
  }
  for (const n of d.nodes.values()) {
    add(n.bodyLines);
  }
  return out;
}

/**
 * Lets panel kinds with a `format` lay out their bodies. The indent is fixed
 * later, with the other panel bodies.
 */
function formatBodies(lines: string[]): string[] {
  const d = parse(lines.join('\n'));
  const out = [...lines];
  // from the bottom up, so the line numbers above stay right
  for (const p of [...d.panels].reverse()) {
    const kind = registry.panels.get(p.kind);
    const body = kind?.format && ownLines(lines, p.lines) && kind.format(p.body, p.props);
    if (body) {
      const [s, e] = p.lines!;
      out.splice(s + 1, e - s - 1, ...body.map((l) => (l ? INDENT + l : '')));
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
  for (const [s, e] of verbatimBlocks(text, lines)) {
    for (let i = s + 1; i < e; i++) {
      verbatim.set(i, s);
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
    for (const b of blockBraces(toks)) {
      if (b === '{') {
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
  lines.forEach((l, i) => {
    level.push(0);
    // after a closed block nothing above counts as a declaration any more
    const closed = closes[i] && parent[i];
    if (closed) {
      stacks.delete(parent[closed.open]?.open ?? -1);
    }
    if (verbatim.has(i) || !l.trim() || closes[i] || parent[i]?.def) {
      return;
    }
    const k = parent[i]?.open ?? -1;
    const st = stacks.get(k) ?? [];
    stacks.set(k, st);
    const w = lead(l);
    if (!code[i]) {
      // a comment takes the level of the code it sits at or above
      level[i] = Math.max(0, st.filter((x) => x <= w).length - 1);
      return;
    }
    while (st.length && st[st.length - 1] > w) {
      st.pop();
    }
    if (!st.length || st[st.length - 1] < w) {
      st.push(w);
    }
    level[i] = st.length - 1;
  });

  const indentOf: number[] = []; // new indent width, per line
  const out: string[] = [];
  // the cut shared by all lines of a kept block, like `dedent` takes it
  const cuts = new Map<number, number>();
  const cutOf = (open: number, from: number) => {
    let c = cuts.get(open);
    if (c === undefined) {
      c = Infinity;
      for (let j = from; verbatim.get(j) === open; j++) {
        if (lines[j].trim()) {
          c = Math.min(c, leadTabs(lines[j]));
        }
      }
      cuts.set(open, (c = Number.isFinite(c) ? c : 0));
    }
    return c;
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
    const p = parent[i];
    const base = p ? indentOf[p.open] + (closes[i] ? 0 : INDENT.length) : 0;
    let width = base;
    if (raw && !closes[i]) {
      if (p?.def) {
        let c = defCut.get(p.open);
        if (c === undefined) {
          c = Infinity;
          for (let j = i; j < lines.length; j++) {
            if (parent[j] === p && lines[j].trim() && !closes[j]) {
              c = Math.min(c, lead(lines[j]));
            }
          }
          defCut.set(p.open, (c = Number.isFinite(c) ? c : 0));
        }
        width = base + Math.max(0, lead(raw) - c);
      } else {
        width = base + level[i] * INDENT.length;
      }
    }
    indentOf.push(width);
    out.push(raw ? ' '.repeat(width) + raw.trimStart() : '');
  }

  // one blank line at most, none at the ends
  const kept: string[] = [];
  for (const [i, l] of out.entries()) {
    const blank = !l;
    const inBody = verbatim.has(i);
    if (blank && !inBody && (!kept.length || kept[kept.length - 1] === '')) {
      continue;
    }
    kept.push(l);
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
  for (const b of pageBlocks(md, languages).reverse()) {
    const body = lines.slice(b.line, b.end - 1);
    const cr = body.some((l) => l.endsWith('\r')) ? '\r' : '';
    const indent = lines[b.line - 1].match(/^ */)![0];
    const inner = body.map((l) => l.replace(/\r$/, ''));
    const strip = indent && inner.every((l) => !l.trim() || l.startsWith(indent)) ? indent.length : 0;
    const source = inner.map((l) => l.slice(strip)).join('\n');
    const out = format(source).replace(/\n+$/, '');
    if (out === source) {
      continue;
    }
    changed.unshift(b);
    const next = out ? out.split('\n').map((l) => (l && strip ? indent + l : l) + cr) : [];
    lines.splice(b.line, body.length, ...next);
  }
  return { text: lines.join('\n'), changed };
}

/** One edit that turns `a` into `b`, covering only what differs. */
export function diffEdits(a: string, b: string): TextEdit[] {
  if (a === b) {
    return [];
  }
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) {
    p++;
  }
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) {
    q++;
  }
  return [{ range: { start: positionAt(a, p), end: positionAt(a, a.length - q) }, newText: b.slice(p, b.length - q) }];
}

/** LSP position of an offset. */
export function positionAt(text: string, offset: number): Position {
  const before = text.slice(0, offset).split('\n');
  return { line: before.length - 1, character: before[before.length - 1].length };
}

/** Offset of an LSP position (UTF-16 code units, as JS strings count). */
export function offsetAt(text: string, p: Position): number {
  let off = 0;
  for (let line = 0; line < p.line; line++) {
    const nl = text.indexOf('\n', off);
    if (nl < 0) {
      return text.length;
    }
    off = nl + 1;
  }
  const end = text.indexOf('\n', off);
  const lineEnd = end < 0 ? text.length : end;
  return Math.min(off + Math.max(0, p.character), lineEnd);
}

/** Apply one `didChange` content change: a range edit, or the whole text when it has no range. */
export function applyChange(text: string, change: { text: string; range?: Range }): string {
  if (!change.range) {
    return change.text;
  }
  const a = offsetAt(text, change.range.start);
  const b = Math.max(a, offsetAt(text, change.range.end));
  return text.slice(0, a) + change.text + text.slice(b);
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
  for (const b of blockBraces(lex(before).tokens)) {
    open = Math.max(0, open + (b === '{' ? 1 : -1));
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
    for (const b of blockBraces(lex(line).tokens).reverse()) {
      depth += b === '}' ? 1 : -1;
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
  const map = (p: number, anchor: boolean) => {
    let q = p;
    for (const [s, d] of shifts) {
      if (d > 0 && (p > s || (p === s && !anchor))) {
        q += d;
      } else if (d < 0 && p >= s) {
        q -= Math.min(-d, p - s);
      }
    }
    return q;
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
