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
export { type ParseOptions } from './state.ts';
export { KNOWN_SETTINGS, SETTING_HELP, SETTING_VALUES, STATEMENT_KEYWORDS } from './settings.ts';
export { PANELS, STATEMENTS } from './registry.ts';
export { isYuhwaPath, joinPath, KIT_FILE, nearestKit } from './path.ts';

export function parse(source: string, opts: ParseOptions = {}): Diagram {
  const d = emptyDiagram();
  const merged = (opts.seen ??= new Set());
  if (opts.file) {
    merged.add(opts.file);
  }
  const p: Parser = {
    d,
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
    vars: (d.vars = table<string>({})),
    defs: (d.defs = table<Component>({})),
    used: (d.used = new Set<string>()),
    gen: false,
    depth: 0,
    expanded: 0,
    tooDeep: new Set(),
    lastDecl: null,
    warn: (line, message, severity = 'warning') =>
      d.diagnostics.push({ line: line + 1, message, severity, code: severity === 'error' ? 'syntax' : 'parse' }),
    step: (raw, li, done, scope) => step(p, raw, li, done, scope),
    statement: (raw, li) => statement(p, raw, li),
    parse,
  };
  SCOPE.set(p.defs, p.defs);
  const globals = opts.globals ?? loadGlobals(p);
  if (globals) {
    p.opts = { ...opts, globals };
    // settings belong to the diagram being drawn, not to the files it imports
    applyGlobals(p, globals, !opts.globals);
  }
  // `--theme ./brand.yu`: read first, so the file's own themes may build on it
  const forced = opts.themeFile ? useThemeFile(p, opts.themeFile, 0) : undefined;
  for (let li = 0; li < p.lines.length; li++) {
    step(p, p.lines[li], li);
  }
  if (forced) {
    d.settings.theme = forced;
    p.themeLine = undefined;
  }
  closeUnclosed(p);
  finish(p);
  return d;
}

/** one source line: variables, components, then the statement itself */
function step(p: Parser, raw0: string, li: number, done = false, scope: Record<string, Component> = p.defs): void {
  // `//` is the only comment; a `#` line is most likely a comment from another language
  if (/^\s*#(\s|$)/.test(raw0)) {
    return void p.warn(li, HASH_COMMENT, 'error');
  }
  const top = p.stack[p.stack.length - 1];
  if (top?.kind === 'def') {
    return defBodyLine(p, top, raw0, li, scope);
  }
  const verbatim = top?.kind === 'body' || top?.kind === 'panel';
  if (!verbatim && top?.kind !== 'layout' && componentLine(p, raw0, li, done, scope)) {
    return;
  }
  const raw =
    done || top?.kind === 'layout' || (!verbatim && /^\s*(import|export)\b/.test(raw0))
      ? raw0
      : substitute(p, raw0, li, undefined, verbatim);
  const was = p.gen;
  p.gen ||= raw !== raw0;
  statement(p, raw, li);
  p.gen = was;
}

/** one line after substitution: picks the handler; the order of the checks matters */
function statement(p: Parser, raw: string, li: number): void {
  const top = p.stack[p.stack.length - 1];
  if (blockLine(p, top, raw, li)) {
    return;
  }

  const { tokens: t, codeEnd } = lex(raw);
  if (!t.length) {
    return;
  }

  // habits from Mermaid: say what to write instead of misreading the line
  const foreign = foreignHint(t, raw);
  if (foreign) {
    return void p.warn(li, foreign, 'error');
  }

  if (t[0].kind === 'punct' && t[0].value === '}') {
    return closeBlock(p, li);
  }

  const head = t[0].kind === 'ident' ? t[0].value : undefined;
  // `import a, b as c from "./x.yu"`: names, then `from` and the path
  const selective = head === 'import' && t[1]?.kind !== 'string' && importFromAt(t) > 0;
  if (head === 'import' && (t[1]?.kind === 'string' || t.length === 1 || selective)) {
    return importStmt(p, t, li, selective);
  }
  if (head === 'export' && t.length > 1 && t[1].kind !== 'arrow' && t[1].value !== ':') {
    return exportStmt(p, t, raw, li);
  }

  // a statement a plugin registered: `legend …`, `note …`
  const stmt = head !== undefined ? STATEMENTS.get(head) : undefined;
  if (stmt && t[1]?.kind !== 'arrow' && t[1]?.value !== ':' && t[1]?.value !== ',') {
    return void stmt.parse(raw.slice(t[0].end, codeEnd).trim(), p.d, {
      line: li,
      warn: (msg: string, sev?: 'error' | 'warning') => p.warn(li, msg, sev),
    });
  }

  if (
    head === 'theme' &&
    t[1]?.kind === 'ident' &&
    (t.length === 2 || t[2]?.kind === 'props' || t[2]?.value === '{' || t[2]?.value === 'extends')
  ) {
    return themeStmt(p, t, raw, li);
  }

  const underTheme = p.lastDecl?.theme && declIndent(p, raw) > p.lastDecl.indent;
  // `  color brand: #f97316` under a theme: a color name of its own
  if (underTheme && isThemeColorLine(t)) {
    return themeColorStmt(p, t, raw, li, codeEnd);
  }
  // under `theme brand extends paper` only `key: value` lines belong
  if (underTheme && t[1]?.value !== ':') {
    return void p.warn(
      li,
      `Expected "key: value" or "color NAME: VALUE" in theme ${p.lastDecl!.theme} (keys: ${THEME_KEY_NAMES.join(', ')})`,
      'error',
    );
  }

  const opensBlock = t[t.length - 1].value === '{';
  if (
    head !== undefined &&
    t.length > 2 &&
    !PANELS.has(head) &&
    t[1].kind === 'ident' &&
    opensBlock &&
    head !== 'group' &&
    head !== 'layout'
  ) {
    const alias = PANEL_ALIASES.get(head);
    if (alias && !alias.line) {
      // `treeview t {`: read the body as the panel it names, so its lines do not spill into the diagram
      p.warn(li, unknownPanelHint(t), 'error');
      return panelStmt(p, [{ ...t[0], value: alias.kind }, ...t.slice(1)], li);
    }
    p.warn(li, unknownPanelHint(t));
  }

  if (
    head !== undefined &&
    PANELS.has(head) &&
    opensBlock &&
    (t[1]?.kind === 'ident' || t[1]?.kind === 'string' || t[1]?.kind === 'props' || t[1]?.value === '{')
  ) {
    return panelStmt(p, t, li);
  }

  if (head === 'layout' && t[1]?.value === '{') {
    return layoutStmt(p, t, li);
  }

  if (head === 'group' && (t[1]?.kind === 'ident' || (t[1]?.kind === 'string' && t.some((x) => x.value === '{')))) {
    return groupStmt(p, t, raw, li);
  }

  const last = t[t.length - 1];
  if (
    t[0].kind === 'class' &&
    t.slice(1, -1).every((x, k) => x.kind === 'class' || (k === 0 && x.value === 'extends') || x.value === ',') &&
    (last.kind === 'props' || last.kind === 'class')
  ) {
    return classStmt(p, t, raw, li);
  }

  if (head !== undefined && t[1]?.kind === 'punct' && t[1].value === ':') {
    return settingStmt(p, t, raw, li, codeEnd, top);
  }

  if (t.some((x) => x.kind === 'arrow')) {
    return edgeStmt(p, t, raw, li, codeEnd);
  }

  nodeStmt(p, t, raw, li);
}
