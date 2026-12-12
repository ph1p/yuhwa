/**
 * The parts of the Language Server Protocol's types that yuhwa's language
 * service reads and returns. They match `vscode-languageserver-types`, so
 * values pass straight to and from a vscode-languageserver connection, but the
 * published types do not carry that package's whole protocol.
 */

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Location {
  uri: string;
  range: Range;
}

export interface TextEdit {
  range: Range;
  newText: string;
}

export interface WorkspaceEdit {
  changes?: { [uri: string]: TextEdit[] };
}

export interface MarkupContent {
  kind: 'plaintext' | 'markdown';
  value: string;
}

/** 1 error, 2 warning, 3 information, 4 hint */
export type DiagnosticSeverity = 1 | 2 | 3 | 4;

/** 1 unnecessary, 2 deprecated */
export type DiagnosticTag = 1 | 2;

export interface Diagnostic {
  range: Range;
  /** markup only from a client that supports it; yuhwa writes plain text */
  message: string | MarkupContent;
  severity?: DiagnosticSeverity;
  code?: number | string;
  source?: string;
  tags?: DiagnosticTag[];
}

export interface Hover {
  contents: MarkupContent;
  range?: Range;
}

/** the LSP `CompletionItemKind` numbers, 1 (text) to 25 (type parameter) */
export type CompletionItemKind =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25;

export interface CompletionItem {
  label: string;
  kind?: CompletionItemKind;
  detail?: string;
  documentation?: string | MarkupContent;
  sortText?: string;
  filterText?: string;
  insertText?: string;
  textEdit?: TextEdit;
}

/** the LSP `SymbolKind` numbers, 1 (file) to 26 (type parameter) */
export type SymbolKind =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25
  | 26;

export interface DocumentSymbol {
  name: string;
  detail?: string;
  kind: SymbolKind;
  range: Range;
  selectionRange: Range;
  children?: DocumentSymbol[];
}

export interface DocumentHighlight {
  range: Range;
  /** 1 text, 2 read, 3 write */
  kind?: 1 | 2 | 3;
}

export interface FoldingRange {
  startLine: number;
  endLine: number;
  startCharacter?: number;
  endCharacter?: number;
  kind?: 'comment' | 'imports' | 'region';
}

export interface SemanticTokens {
  resultId?: string;
  data: number[];
}

export interface Command {
  title: string;
  command: string;
  arguments?: unknown[];
}

export interface CodeAction {
  title: string;
  kind?: string;
  diagnostics?: Diagnostic[];
  isPreferred?: boolean;
  edit?: WorkspaceEdit;
  command?: Command;
}
