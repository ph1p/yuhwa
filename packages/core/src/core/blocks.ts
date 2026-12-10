/**
 * Blocks that hold other lines: panels, `layout { … }` and
 * node bodies. The statement that opens each, the lines inside it, and the
 * checks for blocks still open at the end of the file.
 */
import { errorText, ownerOf } from './guard.ts';
import { dedent } from './inline.ts';
import type { LabelRef, PanelDecl, Props, SourceRef } from './types.ts';
import { type Tok, lex, parseProps, unquote } from './lex.ts';
import { PANELS } from './registry.ts';
import { PANEL_PROPS } from './lint.ts';
import { parseLayoutLine } from './statements.ts';
import { type Ctx, type Parser, declIndent, defineTheme, themeProp } from './state.ts';
import {
  COLOR_NAME_RE,
  colorShadeKey,
  isColor,
  isNamedColor,
  isTone,
  paletteShades,
  themeColorNames,
} from './theme.ts';
import { SHAPE_KINDS } from './extend.ts';
import { CURVES } from './settings.ts';

/** a line inside an open body, panel or layout block; false when the top block is none of them */
export function blockLine(p: Parser, top: Ctx | undefined, raw: string, li: number): boolean {
  switch (top?.kind) {
    case 'body':
      return (bodyLine(p, top, raw, li), true);
    case 'panel':
      return (panelLine(p, top, raw, li), true);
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
  const skipped = takePropLines(panel, panel.bodyAt);
  // the first line of the body after the prop lines
  const at = (panel.bodyAt ?? top.start! + 1 + Math.max(0, lead)) + skipped;
  if (panel.bodyAt !== undefined) {
    panel.bodyAt = at;
  }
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

/**
 * The prop lines at the top of a panel body (`unit: ms`, `type: pie`): a line
 * at the body's own indent whose key is a panel prop. They become the panel's
 * props and leave the body with the blank lines after them; the first other
 * line starts the items. Returns how many lines were taken.
 */
function takePropLines(panel: PanelDecl, bodyAt: number | undefined): number {
  const kind = PANELS.get(panel.kind);
  const keys = new Set([...PANEL_PROPS, ...Object.keys(kind?.options ?? {})]);
  const fromBody: Props = {};
  let taken = 0;
  for (const line of panel.body) {
    const m = line.match(/^([a-z][\w-]*)\s*:\s*(.*)$/);
    if (line.trim() && !(m && keys.has(m[1]))) {
      break;
    }
    if (m) {
      fromBody[m[1]] = unquote(m[2].trim());
      // where it sits, so an editor changes the line instead of the header
      if (bodyAt !== undefined && panel.ref) {
        (panel.ref.propLines ??= {})[m[1]] = bodyAt + taken;
      }
    }
    taken++;
  }
  if (taken) {
    panel.body = panel.body.slice(taken);
    panel.props = fromBody;
  }
  return taken;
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
    if (!p.lastDecl?.braced) {
      p.warn(li, 'Unmatched "}"', 'error');
    }
  } else {
    const top = p.stack.pop()!;
    const g = top.kind === 'group' ? p.d.groups.get(top.id!) : undefined;
    if (g?.ref) {
      g.ref.end = li;
    }
  }
  p.lastDecl = null;
}

/**
 * `  color brand: #f97316` under a theme: a color name for `[brand]`,
 * `fill: brand-200` and the theme's own keys. The value is one color (its
 * shade 500), a color name to copy, or eleven colors from 50 to 950.
 */
export function themeColorStmt(p: Parser, t: Tok[], raw: string, li: number, codeEnd: number): void {
  const name = t[1]?.kind === 'ident' ? t[1].value : '';
  const value = raw.slice(t[2].end, codeEnd).trim();
  const props = p.lastDecl!.targets[0].props;
  const variable = value.includes('$');
  const shadeKey = colorShadeKey(`color ${name}`);
  if (shadeKey) {
    // `color brand-700: #9a3412` sets one shade of a color the theme names or a built-in one
    const names = themeColorNames(p.d.themes);
    if (!isTone(shadeKey.name) && !names.has(shadeKey.name) && !(`color ${shadeKey.name}` in props)) {
      p.warn(li, `Unknown color "${shadeKey.name}": define it first with color ${shadeKey.name}: …`);
    } else if (!variable && !isColor(value) && !isNamedColor(value, names)) {
      p.warn(li, `color ${name} takes one color: #9a3412, orange-700`);
    }
    props[`color ${name}`] = value;
    return;
  }
  if (!COLOR_NAME_RE.test(name)) {
    const level = name.match(/-(\d+)$/)?.[1];
    return p.warn(
      li,
      level
        ? `${level} is no shade level: the levels are 50, 100 … 900, 950`
        : `color takes a lowercase name, e.g. color brand: #f97316`,
      'error',
    );
  }
  if (SHAPE_KINDS.has(name) || CURVES.has(name)) {
    return p.warn(
      li,
      `"${name}" is a ${SHAPE_KINDS.has(name) ? 'shape' : 'curve'}: [${name}] would not read as a color, pick another name`,
    );
  }
  if (!value || (!variable && !paletteShades(value) && !isNamedColor(value, themeColorNames(p.d.themes)))) {
    p.warn(
      li,
      `color ${name} takes one color (#f97316, orange-600), a color name to copy (orange) or eleven colors from 50 to 950`,
    );
  }
  props[`color ${name}`] = value;
}

/**
 * `theme brand extends midnight [accent: #f97316]`, with more keys on the
 * indented lines below it; braces are an error
 */
export function themeStmt(p: Parser, t: Tok[], raw: string, li: number): void {
  if (p.stack.length) {
    p.warn(li, 'theme must be at the top level', 'error');
  }
  const props: Props = {};
  let k = 2;
  if (t[k]?.value === 'extends') {
    if (t[k + 1]?.kind !== 'ident') {
      return p.warn(li, `extends needs the theme to start from, e.g. theme ${t[1].value} extends paper`, 'error');
    }
    props.base = t[k + 1].value;
    k += 2;
  }
  if (t[k]?.kind === 'props') {
    for (const [key, v] of Object.entries(parseProps(t[k].value))) {
      themeProp(p, props, key, v, li);
    }
    k++;
  }
  // braces are an error, but the theme is still read and its closing `}` swallowed
  const braced = t[k]?.value === '{';
  if (braced) {
    p.warn(
      li,
      `A theme takes no braces: theme ${t[1].value}${props.base ? ` extends ${props.base}` : ''}, then one key: value per indented line`,
      'error',
    );
    k++;
  }
  if (k < t.length) {
    p.warn(li, `Unexpected "${t[k].value}" in theme ${t[1].value}`, 'error');
  }
  defineTheme(p, t[1].value, props, li);
  // indented `key: value` lines below add to it: defineTheme keeps this object
  p.lastDecl = { indent: declIndent(p, raw), targets: [{ props }], theme: t[1].value, braced };
}

/** sequence id "Title" {  — a panel drawn by a plugin; its props are the first lines of the body */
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
  if (t[k]?.kind === 'props') {
    // the body is still read, so its lines do not spill into the diagram
    const first = Object.entries(parseProps(t[k++].value))[0];
    p.warn(
      li,
      `A panel takes its props as the first lines of its body: ${kind} ${id} {, then ${first ? `${first[0]}: ${first[1]}` : 'key: value'}`,
      'error',
    );
  }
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
    props: {},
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
    } else {
      p.warn(last, 'layout block is missing "}"', 'error');
    }
  }
}
