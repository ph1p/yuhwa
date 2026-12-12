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
import type { SharedOptions } from '../core/state.ts';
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
  /** What a file shares, such as the nearest project config's settings and kit; wins over `kit`. */
  shared?: (file: string | undefined) => SharedOptions;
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

  private analyze(text: string, file?: string) {
    const cacheKey = `${file ?? ''}\0${text}`;
    const hit = this.cache.get(cacheKey);
    if (hit) {
      return hit;
    }
    const analysis = analyze(text, file, this.opts.resolve, {
      kit: this.opts.kit?.(file),
      ...this.opts.shared?.(file),
    });
    if (this.cache.size > 16) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    this.cache.set(cacheKey, analysis);
    return analysis;
  }

  diagnostics(text: string, file?: string): Diagnostic[] {
    const analysis = this.analyze(text, file);
    const clampLine = (line: number) => Math.min(Math.max(line - 1, 0), analysis.lines.length - 1);
    const found = analysis.diagram.diagnostics.map((diagnostic): Diagnostic => ({
      range: this.narrow(analysis, clampLine(diagnostic.line), diagnostic.message),
      message: diagnostic.message,
      severity: SEVERITY[diagnostic.severity],
      source: 'yuhwa',
      ...(diagnostic.code ? { code: diagnostic.code } : {}),
    }));
    // `yuhwa lint` findings: hints, and unused definitions fade out
    for (const finding of tidy(text, analysis.diagram, analysis.toks)) {
      const lineIndex = clampLine(finding.line);
      const line = analysis.lines[lineIndex];
      found.push({
        range: range(lineIndex, line.length - line.trimStart().length, line.trimEnd().length),
        message: finding.message,
        severity: HINT,
        source: 'yuhwa lint',
        ...(finding.code ? { code: finding.code } : {}),
        ...(finding.code?.startsWith('unused-') ? { tags: [UNNECESSARY] } : {}),
      });
    }
    return found;
  }

  /** Messages name only a line; point at the quoted word they complain about when it is there. */
  private narrow(analysis: Analysis, lineIndex: number, message: string) {
    const line = analysis.lines[lineIndex] ?? '';
    const { codeEnd } = lex(line);
    const start = Math.max(0, line.search(/\S/));
    const end = Math.max(start, line.slice(0, codeEnd).trimEnd().length);
    // `./other.yu:3: …` describes a line of the imported file
    const quoted = /^\S+\.(yu|yuhwa):\d+:/i.test(message) ? undefined : message.match(/"([^"\n]+)"/)?.[1];
    const at = quoted
      ? findQuoted(line.slice(0, codeEnd), quoted, /prop|unknown|expects|did you mean/i.test(message))
      : -1;
    return at >= 0 ? range(lineIndex, at, at + quoted!.length) : range(lineIndex, start, end);
  }

  /** Quick fixes: apply a diagnostic's `did you mean "…"` suggestion. */
  fixes(text: string, diagnostics: Diagnostic[]): Fix[] {
    const out: Fix[] = [];
    const lines = text.split(/\r?\n/);
    for (const diagnostic of diagnostics) {
      const message = typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value;
      const match = message.match(/"([^"\n]+)".*\(did you mean "([^"\n]+)"\?\)/);
      if (!match) {
        continue;
      }
      const { line, character } = diagnostic.range.start;
      const at = lines[line]?.indexOf(match[1], character) ?? -1;
      if (at < 0) {
        continue;
      }
      out.push({
        title: `Change "${match[1]}" to "${match[2]}"`,
        edits: [{ range: range(line, at, at + match[1].length), newText: match[2] }],
        diagnostic,
      });
    }
    return out;
  }

  completion(text: string, position: Position, file?: string): CompletionItem[] {
    return completion(this.analyze(text, file), position, file, this.opts.files);
  }

  hover(text: string, position: Position, file?: string): Hover | null {
    return hover(this.analyze(text, file), position);
  }

  definition(text: string, position: Position, file?: string): Target | null {
    const analysis = this.analyze(text, file);
    const tok = tokAt(analysis, position);
    if (tok?.kind === 'string' && analysis.toks[position.line][0]?.value === 'import') {
      return { file: joinPath(file, tok.value), range: range(0, 0, 0) };
    }
    const mention = occAt(analysis, position);
    if (!mention) {
      return null;
    }
    const target = analysis.decl.get(mention.key) ?? analysis.occ.find((other) => other.key === mention.key)!;
    return { range: range(target.line, target.start, target.end) };
  }

  references(text: string, position: Position, file?: string, includeDeclaration = true): Range[] {
    const analysis = this.analyze(text, file);
    const mention = occAt(analysis, position);
    if (!mention) {
      return [];
    }
    const decl = analysis.decl.get(mention.key);
    return analysis.occ
      .filter((other) => other.key === mention.key && (includeDeclaration || other !== decl))
      .map((other) => range(other.line, other.start, other.end));
  }

  /** Semantic tokens for the whole file, encoded the LSP way (see `SEMANTIC_LEGEND`). */
  semanticTokens(text: string, file?: string): SemanticTokens {
    return semanticTokens(this.analyze(text, file));
  }

  highlights(text: string, position: Position, file?: string): DocumentHighlight[] {
    const analysis = this.analyze(text, file);
    const mention = occAt(analysis, position);
    if (!mention) {
      return [];
    }
    const decl = analysis.decl.get(mention.key);
    return analysis.occ
      .filter((other) => other.key === mention.key)
      .map((other) => ({ range: range(other.line, other.start, other.end), kind: other === decl ? 3 : 2 }));
  }

  /** The name under the cursor and whether it can be renamed here. */
  prepareRename(
    text: string,
    position: Position,
    file?: string,
  ): { range: Range; placeholder: string } | { error: string } {
    const analysis = this.analyze(text, file);
    const mention = occAt(analysis, position);
    if (!mention) {
      return { error: 'Not a node, group, panel or class name' };
    }
    const reason = this.blocked(analysis, mention.key);
    if (reason) {
      return { error: reason };
    }
    return { range: range(mention.line, mention.start, mention.end), placeholder: mention.key };
  }

  /** Edits that rename the node, group, panel or class under the cursor everywhere in this file. */
  rename(text: string, position: Position, newName: string, file?: string): TextEdit[] | { error: string } {
    const analysis = this.analyze(text, file);
    const mention = occAt(analysis, position);
    if (!mention) {
      return { error: 'Not a node, group, panel or class name' };
    }
    const reason = this.blocked(analysis, mention.key);
    if (reason) {
      return { error: reason };
    }
    const isClass = mention.key.startsWith('.');
    const name = isClass && !newName.startsWith('.') ? '.' + newName : newName;
    const toks = lex(name).tokens;
    if (
      toks.length !== 1 ||
      toks[0].end !== name.length ||
      toks[0].kind !== (isClass ? 'class' : 'ident') ||
      name[0] === '$'
    ) {
      return { error: `"${newName}" is not a valid ${isClass ? 'class name' : 'id'}` };
    }
    if (HEAD_KEYWORDS.has(name) || PANELS.has(name)) {
      return { error: `"${name}" is a keyword` };
    }
    if (name !== mention.key && analysis.kinds.has(name)) {
      return { error: `"${name}" already exists` };
    }
    return analysis.occ
      .filter((other) => other.key === mention.key)
      .map((other) => ({ range: range(other.line, other.start, other.end), newText: name }));
  }

  private blocked(analysis: Analysis, key: string) {
    if (analysis.decl.has(key)) {
      return undefined;
    }
    const node = analysis.diagram.nodes.get(key);
    const group = analysis.diagram.groups.get(key);
    if (group?.labelRef?.id) {
      return `Group "${key}" takes its id from its label: give it an id first`;
    }
    if (node?.ref?.generated || group?.ref?.generated) {
      return `"${key}" comes from a variable or component`;
    }
    // mentioned here but declared nowhere in this file: an import owns it
    if (analysis.diagram.imports?.length && !(node?.implicit && !node.ref)) {
      return `"${key}" is declared in an imported file`;
    }
    return undefined;
  }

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
