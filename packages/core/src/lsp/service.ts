/**
 * The yuhwa language service: plain functions from source text (and a
 * position) to LSP results. It does no I/O and knows no transport, so the same
 * code runs in a Node language server, in a Web Worker or straight in a page.
 */
import type {
  CompletionItem,
  Diagnostic,
  DocumentHighlight,
  DocumentSymbol,
  FoldingRange,
  Hover,
  Position,
  Range,
  SemanticTokens,
  TextEdit,
} from 'vscode-languageserver-types';
import { lex, joinPath, PANELS } from '../index.ts';
import { format, diffEdits, formatPage, onTypeEdits } from './format.ts';
import { tidy } from '../core/tidy.ts';
import { type Analysis, HEAD_KEYWORDS, analyze, findQuoted, occAt, range, tokAt } from './analysis.ts';
import { completion } from './completion.ts';
import { hover } from './hover.ts';
import { semanticTokens } from './tokens.ts';
import { folding, symbols } from './symbols.ts';

export { SEMANTIC_LEGEND } from './tokens.ts';

// numeric LSP enums, written out so the service needs no runtime dependency
const SEVERITY = { error: 1, warning: 2 } as const;
const HINT = 4;
const UNNECESSARY = 1;

export interface ServiceOptions {
  /** Source of an imported file by its resolved path, as for `parse`; undefined when missing. */
  resolve?: (path: string) => string | undefined;
  /** Paths of the `.yu` files an import may name, for completing import paths. */
  files?: () => string[];
  /** Path of the kit a file shares (see `Options.kit`), such as the nearest `yuhwa.kit.yu`. */
  kit?: (file: string | undefined) => string | undefined;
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
    const a = analyze(text, file, this.opts.resolve, this.opts.kit?.(file));
    if (this.cache.size > 16) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    this.cache.set(cacheKey, a);
    return a;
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
      ...(d.code ? { code: d.code } : {}),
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
        ...(d.code ? { code: d.code } : {}),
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

  // ---- completion and hover -----------------------------------------------------

  completion(text: string, p: Position, file?: string): CompletionItem[] {
    return completion(this.analyze(text, file), p, file, this.opts.files);
  }

  hover(text: string, p: Position, file?: string): Hover | null {
    return hover(this.analyze(text, file), p);
  }

  // ---- navigation -------------------------------------------------------------------

  definition(text: string, p: Position, file?: string): Target | null {
    const a = this.analyze(text, file);
    const t = tokAt(a, p);
    if (t?.kind === 'string' && a.toks[p.line][0]?.value === 'import') {
      return { file: joinPath(file, t.value), range: range(0, 0, 0) };
    }
    const o = occAt(a, p);
    if (!o) {
      return null;
    }
    const target = a.decl.get(o.key) ?? a.occ.find((x) => x.key === o.key)!;
    return { range: range(target.line, target.start, target.end) };
  }

  references(text: string, p: Position, file?: string, includeDeclaration = true): Range[] {
    const a = this.analyze(text, file);
    const o = occAt(a, p);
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
    return semanticTokens(this.analyze(text, file));
  }

  highlights(text: string, p: Position, file?: string): DocumentHighlight[] {
    const a = this.analyze(text, file);
    const o = occAt(a, p);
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
    const o = occAt(a, p);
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
    const o = occAt(a, p);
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
    return symbols(this.analyze(text, file));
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
    return folding(this.analyze(text, file));
  }
}
