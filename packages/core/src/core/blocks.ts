/**
 * Blocks that hold other lines: panels, `theme name { … }`, `layout { … }` and
 * node bodies. The statement that opens each, the lines inside it, and the
 * checks for blocks still open at the end of the file.
 */
import { errorText, ownerOf } from './guard.ts';
import { dedent } from './inline.ts';
import type { LabelRef, PanelDecl, Props, SourceRef } from './types.ts';
import { type Tok, lex, parseProps, unquote } from './lex.ts';
import { PANELS } from './registry.ts';
import { parseLayoutLine } from './statements.ts';
import { type Ctx, type Parser, THEME_KEY_NAMES, defineTheme, themeProp } from './state.ts';

/** a line inside an open body, panel, theme or layout block; false when the top block is none of them */
export function blockLine(p: Parser, top: Ctx | undefined, raw: string, li: number): boolean {
  switch (top?.kind) {
    case 'body':
      return (bodyLine(p, top, raw, li), true);
    case 'panel':
      return (panelLine(p, top, raw, li), true);
    case 'theme':
      return (themeBodyLine(p, top, raw, li), true);
    case 'layout':
      return (layoutLine(p, raw, li), true);
    default:
      return false;
  }
}

/** node body: verbatim lines until a line that is only "}" */
function bodyLine(p: Parser, top: Ctx, raw: string, li: number): void {
  if (raw.trim() === '}') {
    p.stack.pop();
    const n = p.d.nodes.get(top.id!)!;
    n.body = dedent(top.lines!);
    n.bodyLines = [top.start!, li];
  } else {
    top.lines!.push(raw);
  }
}

/** panel body: verbatim too, handed to the panel plugin on close */
function panelLine(p: Parser, top: Ctx, raw: string, li: number): void {
  if (raw.trim() === '}') {
    p.stack.pop();
    closePanel(p, top, li);
  } else {
    // plugins never see comments
    top.lines!.push(raw.slice(0, lex(raw).codeEnd).trimEnd());
  }
}

/** hand a panel's body to its plugin; `end` is the line of its "}" (or the last line when it is missing) */
function closePanel(p: Parser, top: Ctx, end: number): void {
  const panel = top.panel!;
  const lead = top.lines!.findIndex((l) => l.trim());
  panel.body = dedent(top.lines!);
  panel.lines = [top.start!, end];
  // comment lines never reach the body: find where it sits in the source, so
  // warnings point at the right line and editors can write it back in place
  const code = p.gen ? [] : p.lines.slice(top.start! + 1, end).map((l) => l.slice(0, lex(l).codeEnd).trimEnd());
  const first = Math.max(
    0,
    code.findIndex((l) => l.trim()),
  );
  if (!p.gen && dedent([...code]).join('\n') === panel.body.join('\n')) {
    panel.bodyAt = top.start! + 1 + first;
  }
  const at = panel.bodyAt ?? top.start! + 1 + Math.max(0, lead);
  try {
    panel.data = PANELS.get(panel.kind)!.parse(panel.body, panel.props, (i, msg) =>
      p.warn(i < 0 ? top.start! : at + i, msg),
    );
  } catch (e) {
    const who = ownerOf('panel', panel.kind);
    p.warn(
      top.start!,
      `${who ? `plugin "${who}": ` : ''}${panel.kind} panel failed to parse: ${errorText(e)}`,
      'error',
    );
    panel.failed = true;
  }
}

/** theme body: `key: value` lines */
function themeBodyLine(p: Parser, top: Ctx, raw: string, li: number): void {
  const code = raw.slice(0, lex(raw).codeEnd).trim();
  if (!code) {
    return;
  }
  if (code === '}') {
    p.stack.pop();
    defineTheme(p, top.id!, top.props!, top.start!);
    return;
  }
  const m = code.match(/^([A-Za-z][\w-]*)\s*:\s*(.*)$/);
  if (!m) {
    return void p.warn(li, `Expected "key: value" in theme ${top.id} (keys: ${THEME_KEY_NAMES.join(', ')})`, 'error');
  }
  themeProp(p, top.props!, m[1].toLowerCase(), unquote(m[2].trim()), li);
}

function layoutLine(p: Parser, raw: string, li: number): void {
  const code = raw.slice(0, lex(raw).codeEnd).trim();
  if (!code) {
    return;
  }
  if (code.startsWith('}')) {
    p.stack.pop();
    p.d.layoutBlock![1] = li;
    return;
  }
  p.layoutLines.set(code.split(/\s+/)[0], li);
  parseLayoutLine(code, li, p.d, p.warn);
}

/** a line that is only "}" outside a verbatim block */
export function closeBlock(p: Parser, li: number): void {
  if (!p.stack.length) {
    p.warn(li, 'Unmatched "}"', 'error');
  } else {
    const top = p.stack.pop()!;
    const g = top.kind === 'group' ? p.d.groups.get(top.id!) : undefined;
    if (g?.ref) {
      g.ref.end = li;
    }
  }
  p.lastDecl = null;
}

/** theme brand [base: midnight] {   |   theme brand [base: midnight, accent: red] */
export function themeStmt(p: Parser, t: Tok[], li: number): void {
  if (p.stack.length) {
    p.warn(li, 'theme must be at the top level', 'error');
  }
  const props: Props = {};
  let k = 2;
  if (t[k]?.kind === 'props') {
    for (const [key, v] of Object.entries(parseProps(t[k].value, false))) {
      themeProp(p, props, key, v, li);
    }
    k++;
  }
  if (t[k]?.value === '{') {
    k++;
    if (t[k]?.value === '}') {
      k++;
    } else if (k === t.length) {
      return void p.stack.push({ kind: 'theme', id: t[1].value, start: li, props });
    }
  }
  if (k < t.length) {
    p.warn(li, `Unexpected "${t[k].value}" in theme ${t[1].value}`, 'error');
  }
  defineTheme(p, t[1].value, props, li);
}

/** sequence id "Title" [props] {  — a panel drawn by a plugin */
export function panelStmt(p: Parser, t: Tok[], li: number): void {
  const kind = t[0].value;
  let k = 1;
  const id = t[k]?.kind === 'ident' ? t[k++].value : `${kind}${p.d.panels.length + 1}`;
  const labelRef: LabelRef | undefined = p.gen
    ? undefined
    : t[k]?.kind === 'string'
      ? { line: li, at: t[k].start, range: [t[k].start, t[k].end] }
      : { line: li, at: t[k - 1].end };
  const label = t[k]?.kind === 'string' ? t[k++].value : undefined;
  const ref: SourceRef = { line: li, insertAt: t[k - 1].end };
  let props: Props = {};
  if (t[k]?.kind === 'props') {
    props = parseProps(t[k].value);
    ref.props = [t[k].start, t[k].end];
    k++;
  }
  // the flag `vertical` is the old spelling of `direction: down`
  if (props.vertical !== undefined && props.direction === undefined && props.vertical !== 'false') {
    props.direction = 'down';
  }
  delete props.vertical;
  if (k !== t.length - 1) {
    p.warn(li, `Unexpected "${t[k].value}" in ${kind} header`, 'error');
  }
  if (p.stack.length) {
    p.warn(li, `${kind} must be at the top level`, 'error');
  }
  const panel: PanelDecl = {
    kind,
    id,
    label,
    props,
    body: [],
    data: undefined,
    ref: p.gen ? undefined : ref,
    labelRef,
  };
  p.d.panels.push(panel);
  p.stack.push({ kind: 'panel', id, start: li, lines: [], panel });
}

/** layout { ... } */
export function layoutStmt(p: Parser, t: Tok[], li: number): void {
  if (p.stack.length) {
    p.warn(li, 'layout block must be at top level', 'error');
  }
  p.d.layoutBlock = [li, li];
  if (t[2]?.value === '}') {
    return;
  }
  p.stack.push({ kind: 'layout' });
}

/** blocks still open at the end of the file */
export function closeUnclosed(p: Parser): void {
  const last = p.lines.length - 1;
  for (const ctx of p.stack) {
    if (ctx.kind === 'group') {
      p.warn(last, `Group "${ctx.id}" is missing "}"`, 'error');
    } else if (ctx.kind === 'body') {
      p.warn(ctx.start!, `Body of "${ctx.id}" is missing a closing "}" line`, 'error');
    } else if (ctx.kind === 'panel') {
      p.warn(ctx.start!, `${ctx.panel!.kind} "${ctx.id}" is missing a closing "}" line`, 'error');
      // still parse what is there: layout and render expect every panel to have its data
      closePanel(p, ctx, last);
    } else if (ctx.kind === 'def') {
      p.warn(ctx.start!, `def ${ctx.id}() is missing "}"`, 'error');
    } else if (ctx.kind === 'theme') {
      p.warn(ctx.start!, `theme ${ctx.id} is missing "}"`, 'error');
    } else {
      p.warn(last, 'layout block is missing "}"', 'error');
    }
  }
}
