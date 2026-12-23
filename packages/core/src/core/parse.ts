/**
 * The parser: a line-based state machine. `parse` reads each line through
 * `step` (variables and components, see components.ts), then `statement`
 * picks the handler: blocks.ts for blocks and their lines, declare.ts for
 * nodes, edges, groups, classes and settings, imports.ts for import/export.
 * Checks that need the whole file run at the end (finish.ts).
 */
import { table } from './guard.ts';
import type { Component, Diagram } from './types.ts';
import { lex } from './lex.ts';
import { tooLong } from './limits.ts';
import { importFromAt } from './merge.ts';
import { PANELS, STATEMENTS } from './registry.ts';
import { blockLine, closeBlock, closeUnclosed, layoutStmt, panelStmt, themeColorStmt, themeStmt } from './blocks.ts';
import { SCOPE, componentLine, defBodyLine, substitute } from './components.ts';
import { classStmt, edgeStmt, groupStmt, nodeStmt, settingStmt } from './declare.ts';
import { finish } from './finish.ts';
import { HASH_COMMENT, PANEL_ALIASES, foreignHint, unknownPanelHint } from './foreign.ts';
import { applyGlobals, exportStmt, importStmt, loadGlobals, useThemeFile } from './imports.ts';
import { type ParseOptions, type Parser, THEME_KEY_NAMES, declIndent, emptyDiagram } from './state.ts';
import { isThemeColorLine } from './theme.ts';

// the parser's public surface keeps its old home
export { type OptionValue, type ParseOptions } from './state.ts';
export { KNOWN_SETTINGS, SETTING_HELP, SETTING_VALUES, STATEMENT_KEYWORDS } from './settings.ts';
export { PANELS, STATEMENTS } from './registry.ts';
export { isYuhwaPath, joinPath, KIT_FILE, nearestKit } from './path.ts';

export function parse(source: string, opts: ParseOptions = {}): Diagram {
  const diagram = emptyDiagram();
  const merged = (opts.seen ??= new Set());
  if (opts.file) {
    merged.add(opts.file);
  }
  const parser: Parser = {
    d: diagram,
    opts,
    lines: source.split(/\r?\n/),
    stack: [],
    merged,
    edgeCount: new Map(),
    exported: new Map(),
    hasExport: false,
    classUses: [],
    themeLines: new Map(),
    colorChecks: [],
    labelled: new Map(),
    layoutLines: new Map(),
    vars: (diagram.vars = table<string>({})),
    defs: (diagram.defs = table<Component>({})),
    used: (diagram.used = new Set<string>()),
    gen: false,
    depth: 0,
    expanded: 0,
    tooDeep: new Set(),
    lastDecl: null,
    warn: (line, message, severity = 'warning') =>
      diagram.diagnostics.push({ line: line + 1, message, severity, code: severity === 'error' ? 'syntax' : 'parse' }),
    step: (raw, lineIndex, done, scope) => step(parser, raw, lineIndex, done, scope),
    statement: (raw, lineIndex) => statement(parser, raw, lineIndex),
    parse,
  };
  SCOPE.set(parser.defs, parser.defs);
  const globals = opts.globals ?? loadGlobals(parser);
  if (globals) {
    parser.opts = { ...opts, globals };
    // settings belong to the diagram being drawn, not to the files it imports
    applyGlobals(parser, globals, !opts.globals);
  }
  // `--theme ./brand.yu`: read first, so the file's own themes may build on it
  const forced = opts.themeFile ? useThemeFile(parser, opts.themeFile, 0) : undefined;
  for (let lineIndex = 0; lineIndex < parser.lines.length; lineIndex++) {
    step(parser, parser.lines[lineIndex], lineIndex);
  }
  if (forced) {
    diagram.settings.theme = forced;
    parser.themeLine = undefined;
  }
  closeUnclosed(parser);
  finish(parser);
  return diagram;
}

/** one source line: variables, components, then the statement itself */
function step(
  parser: Parser,
  original: string,
  lineIndex: number,
  done = false,
  scope: Record<string, Component> = parser.defs,
) {
  const long = tooLong(original);
  if (long) {
    return void parser.warn(lineIndex, long, 'error');
  }
  // `//` is the only comment; a `#` line is most likely a comment from another language
  if (/^\s*#(\s|$)/.test(original)) {
    return void parser.warn(lineIndex, HASH_COMMENT, 'error');
  }
  const top = parser.stack[parser.stack.length - 1];
  if (top?.kind === 'def') {
    return defBodyLine(parser, top, original, lineIndex, scope);
  }
  const verbatim = top?.kind === 'body' || top?.kind === 'panel';
  if (!verbatim && top?.kind !== 'layout' && componentLine(parser, original, lineIndex, done, scope)) {
    return;
  }
  const raw =
    done || top?.kind === 'layout' || (!verbatim && /^\s*(import|export)\b/.test(original))
      ? original
      : substitute(parser, original, lineIndex, undefined, verbatim);
  const longNow = tooLong(raw);
  if (longNow) {
    return void parser.warn(lineIndex, longNow, 'error');
  }
  const wasGenerated = parser.gen;
  parser.gen ||= raw !== original;
  statement(parser, raw, lineIndex);
  parser.gen = wasGenerated;
}

/** one line after substitution: picks the handler; the order of the checks matters */
function statement(parser: Parser, raw: string, lineIndex: number) {
  const top = parser.stack[parser.stack.length - 1];
  if (blockLine(parser, top, raw, lineIndex)) {
    return;
  }

  const { tokens, codeEnd } = lex(raw);
  if (!tokens.length) {
    return;
  }

  // habits from Mermaid: say what to write instead of misreading the line
  const foreign = foreignHint(tokens, raw);
  if (foreign) {
    return void parser.warn(lineIndex, foreign, 'error');
  }

  if (tokens[0].kind === 'punct' && tokens[0].value === '}') {
    return closeBlock(parser, lineIndex);
  }

  const head = tokens[0].kind === 'ident' ? tokens[0].value : undefined;
  // `import a, b as c from "./x.yu"`: names, then `from` and the path
  const selective = head === 'import' && tokens[1]?.kind !== 'string' && importFromAt(tokens) > 0;
  if (head === 'import' && (tokens[1]?.kind === 'string' || tokens.length === 1 || selective)) {
    return importStmt(parser, tokens, lineIndex, selective);
  }
  if (head === 'export' && tokens.length > 1 && tokens[1].kind !== 'arrow' && tokens[1].value !== ':') {
    return exportStmt(parser, tokens, raw, lineIndex);
  }

  // a statement a plugin registered: `legend …`, `note …`
  const stmt = head !== undefined ? STATEMENTS.get(head) : undefined;
  if (stmt && tokens[1]?.kind !== 'arrow' && tokens[1]?.value !== ':' && tokens[1]?.value !== ',') {
    return void stmt.parse(raw.slice(tokens[0].end, codeEnd).trim(), parser.d, {
      line: lineIndex,
      warn: (msg: string, severity?: 'error' | 'warning') => parser.warn(lineIndex, msg, severity),
    });
  }

  if (
    head === 'theme' &&
    tokens[1]?.kind === 'ident' &&
    (tokens.length === 2 || tokens[2]?.kind === 'props' || tokens[2]?.value === '{' || tokens[2]?.value === 'extends')
  ) {
    return themeStmt(parser, tokens, raw, lineIndex);
  }

  const underTheme = parser.lastDecl?.theme && declIndent(parser, raw) > parser.lastDecl.indent;
  // `  color brand: #f97316` under a theme: a color name of its own
  if (underTheme && isThemeColorLine(tokens)) {
    return themeColorStmt(parser, tokens, raw, lineIndex, codeEnd);
  }
  // under `theme brand extends paper` only `key: value` lines belong
  if (underTheme && tokens[1]?.value !== ':') {
    return void parser.warn(
      lineIndex,
      `Expected "key: value" or "color NAME: VALUE" in theme ${parser.lastDecl!.theme} (keys: ${THEME_KEY_NAMES.join(', ')})`,
      'error',
    );
  }

  const opensBlock = tokens[tokens.length - 1].value === '{';
  if (
    head !== undefined &&
    tokens.length > 2 &&
    !PANELS.has(head) &&
    tokens[1].kind === 'ident' &&
    opensBlock &&
    head !== 'group' &&
    head !== 'layout'
  ) {
    const alias = PANEL_ALIASES.get(head);
    if (alias && !alias.line) {
      // `treeview t {`: read the body as the panel it names, so its lines do not spill into the diagram
      parser.warn(lineIndex, unknownPanelHint(tokens), 'error');
      return panelStmt(parser, [{ ...tokens[0], value: alias.kind }, ...tokens.slice(1)], lineIndex);
    }
    parser.warn(lineIndex, unknownPanelHint(tokens));
  }

  if (
    head !== undefined &&
    PANELS.has(head) &&
    opensBlock &&
    (tokens[1]?.kind === 'ident' ||
      tokens[1]?.kind === 'string' ||
      tokens[1]?.kind === 'props' ||
      tokens[1]?.value === '{')
  ) {
    return panelStmt(parser, tokens, lineIndex);
  }

  if (head === 'layout' && tokens[1]?.value === '{') {
    return layoutStmt(parser, tokens, lineIndex);
  }

  if (
    head === 'group' &&
    (tokens[1]?.kind === 'ident' || (tokens[1]?.kind === 'string' && tokens.some((token) => token.value === '{')))
  ) {
    return groupStmt(parser, tokens, raw, lineIndex);
  }

  const last = tokens[tokens.length - 1];
  if (
    tokens[0].kind === 'class' &&
    tokens
      .slice(1, -1)
      .every(
        (token, index) => token.kind === 'class' || (index === 0 && token.value === 'extends') || token.value === ',',
      ) &&
    (last.kind === 'props' || last.kind === 'class')
  ) {
    return classStmt(parser, tokens, raw, lineIndex);
  }

  if (head !== undefined && tokens[1]?.kind === 'punct' && tokens[1].value === ':') {
    return settingStmt(parser, tokens, raw, lineIndex, codeEnd, top);
  }

  if (tokens.some((token) => token.kind === 'arrow')) {
    return edgeStmt(parser, tokens, raw, lineIndex, codeEnd);
  }

  nodeStmt(parser, tokens, raw, lineIndex);
}
