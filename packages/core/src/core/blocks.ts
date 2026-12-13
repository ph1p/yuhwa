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
export function blockLine(parser: Parser, top: Ctx | undefined, raw: string, lineIndex: number): boolean {
  switch (top?.kind) {
    case 'body':
      return (bodyLine(parser, top, raw, lineIndex), true);
    case 'panel':
      return (panelLine(parser, top, raw, lineIndex), true);
    case 'layout':
      return (layoutLine(parser, raw, lineIndex), true);
    default:
      return false;
  }
}

/** node body: verbatim lines until a line that is only "}" */
function bodyLine(parser: Parser, top: Ctx, raw: string, lineIndex: number) {
  if (raw.trim() === '}') {
    parser.stack.pop();
    const node = parser.d.nodes.get(top.id!)!;
    node.body = dedent(top.lines!);
    node.bodyLines = [top.start!, lineIndex];
  } else {
    top.lines!.push(raw);
  }
}

/** panel body: verbatim too, handed to the panel plugin on close */
function panelLine(parser: Parser, top: Ctx, raw: string, lineIndex: number) {
  if (raw.trim() === '}') {
    parser.stack.pop();
    closePanel(parser, top, lineIndex);
  } else {
    // plugins never see comments
    top.lines!.push(raw.slice(0, lex(raw).codeEnd).trimEnd());
  }
}

/** hand a panel's body to its plugin; `end` is the line of its "}" (or the last line when it is missing) */
function closePanel(parser: Parser, top: Ctx, end: number) {
  const panel = top.panel!;
  const lead = top.lines!.findIndex((line) => line.trim());
  panel.body = dedent(top.lines!);
  panel.lines = [top.start!, end];
  // comment lines never reach the body: find where it sits in the source, so
  // warnings point at the right line and editors can write it back in place
  const code = parser.gen
    ? []
    : parser.lines.slice(top.start! + 1, end).map((line) => line.slice(0, lex(line).codeEnd).trimEnd());
  const first = Math.max(
    0,
    code.findIndex((line) => line.trim()),
  );
  if (!parser.gen && dedent([...code]).join('\n') === panel.body.join('\n')) {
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
      parser.warn(i < 0 ? top.start! : at + i, msg),
    );
  } catch (error) {
    const owner = ownerOf('panel', panel.kind);
    parser.warn(
      top.start!,
      `${owner ? `plugin "${owner}": ` : ''}${panel.kind} panel failed to parse: ${errorText(error)}`,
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
function takePropLines(panel: PanelDecl, bodyAt: number | undefined) {
  const kind = PANELS.get(panel.kind);
  const keys = new Set([...PANEL_PROPS, ...Object.keys(kind?.options ?? {})]);
  const fromBody: Props = {};
  let taken = 0;
  for (const line of panel.body) {
    const match = line.match(/^([a-z][\w-]*)\s*:\s*(.*)$/);
    if (line.trim() && !(match && keys.has(match[1]))) {
      break;
    }
    if (match) {
      fromBody[match[1]] = unquote(match[2].trim());
      // where it sits, so an editor changes the line instead of the header
      if (bodyAt !== undefined && panel.ref) {
        (panel.ref.propLines ??= {})[match[1]] = bodyAt + taken;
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

function layoutLine(parser: Parser, raw: string, lineIndex: number) {
  const code = raw.slice(0, lex(raw).codeEnd).trim();
  if (!code) {
    return;
  }
  if (code.startsWith('}')) {
    parser.stack.pop();
    parser.d.layoutBlock![1] = lineIndex;
    return;
  }
  parser.layoutLines.set(code.split(/\s+/)[0], lineIndex);
  parseLayoutLine(code, lineIndex, parser.d, parser.warn);
}

/** a line that is only "}" outside a verbatim block */
export function closeBlock(parser: Parser, lineIndex: number): void {
  if (!parser.stack.length) {
    if (!parser.lastDecl?.braced) {
      parser.warn(lineIndex, 'Unmatched "}"', 'error');
    }
  } else {
    const top = parser.stack.pop()!;
    const group = top.kind === 'group' ? parser.d.groups.get(top.id!) : undefined;
    if (group?.ref) {
      group.ref.end = lineIndex;
    }
  }
  parser.lastDecl = null;
}

/**
 * `  color brand: #f97316` under a theme: a color name for `[brand]`,
 * `fill: brand-200` and the theme's own keys. The value is one color (its
 * shade 500), a color name to copy, or eleven colors from 50 to 950.
 */
export function themeColorStmt(parser: Parser, tokens: Tok[], raw: string, lineIndex: number, codeEnd: number): void {
  const name = tokens[1]?.kind === 'ident' ? tokens[1].value : '';
  const value = raw.slice(tokens[2].end, codeEnd).trim();
  const props = parser.lastDecl!.targets[0].props;
  const variable = value.includes('$');
  const shadeKey = colorShadeKey(`color ${name}`);
  if (shadeKey) {
    // `color brand-700: #9a3412` sets one shade of a color the theme names or a built-in one
    const names = themeColorNames(parser.d.themes);
    if (!isTone(shadeKey.name) && !names.has(shadeKey.name) && !(`color ${shadeKey.name}` in props)) {
      parser.warn(lineIndex, `Unknown color "${shadeKey.name}": define it first with color ${shadeKey.name}: …`);
    } else if (!variable && !isColor(value) && !isNamedColor(value, names)) {
      parser.warn(lineIndex, `color ${name} takes one color: #9a3412, orange-700`);
    }
    props[`color ${name}`] = value;
    return;
  }
  if (!COLOR_NAME_RE.test(name)) {
    const level = name.match(/-(\d+)$/)?.[1];
    return parser.warn(
      lineIndex,
      level
        ? `${level} is no shade level: the levels are 50, 100 … 900, 950`
        : `color takes a lowercase name, e.g. color brand: #f97316`,
      'error',
    );
  }
  if (SHAPE_KINDS.has(name) || CURVES.has(name)) {
    return parser.warn(
      lineIndex,
      `"${name}" is a ${SHAPE_KINDS.has(name) ? 'shape' : 'curve'}: [${name}] would not read as a color, pick another name`,
    );
  }
  if (!value || (!variable && !paletteShades(value) && !isNamedColor(value, themeColorNames(parser.d.themes)))) {
    parser.warn(
      lineIndex,
      `color ${name} takes one color (#f97316, orange-600), a color name to copy (orange) or eleven colors from 50 to 950`,
    );
  }
  props[`color ${name}`] = value;
}

/**
 * `theme brand extends midnight [accent: #f97316]`, with more keys on the
 * indented lines below it; braces are an error
 */
export function themeStmt(parser: Parser, tokens: Tok[], raw: string, lineIndex: number): void {
  if (parser.stack.length) {
    parser.warn(lineIndex, 'theme must be at the top level', 'error');
  }
  const props: Props = {};
  let index = 2;
  if (tokens[index]?.value === 'extends') {
    if (tokens[index + 1]?.kind !== 'ident') {
      return parser.warn(
        lineIndex,
        `extends needs the theme to start from, e.g. theme ${tokens[1].value} extends paper`,
        'error',
      );
    }
    props.base = tokens[index + 1].value;
    index += 2;
  }
  if (tokens[index]?.kind === 'props') {
    for (const [key, value] of Object.entries(parseProps(tokens[index].value))) {
      themeProp(parser, props, key, value, lineIndex);
    }
    index++;
  }
  // braces are an error, but the theme is still read and its closing `}` swallowed
  const braced = tokens[index]?.value === '{';
  if (braced) {
    parser.warn(
      lineIndex,
      `A theme takes no braces: theme ${tokens[1].value}${props.base ? ` extends ${props.base}` : ''}, then one key: value per indented line`,
      'error',
    );
    index++;
  }
  if (index < tokens.length) {
    parser.warn(lineIndex, `Unexpected "${tokens[index].value}" in theme ${tokens[1].value}`, 'error');
  }
  defineTheme(parser, tokens[1].value, props, lineIndex);
  // indented `key: value` lines below add to it: defineTheme keeps this object
  parser.lastDecl = { indent: declIndent(parser, raw), targets: [{ props }], theme: tokens[1].value, braced };
}

/** sequence id "Title" {  — a panel drawn by a plugin; its props are the first lines of the body */
export function panelStmt(parser: Parser, tokens: Tok[], lineIndex: number): void {
  const kind = tokens[0].value;
  let index = 1;
  const id = tokens[index]?.kind === 'ident' ? tokens[index++].value : `${kind}${parser.d.panels.length + 1}`;
  const labelRef: LabelRef | undefined = parser.gen
    ? undefined
    : tokens[index]?.kind === 'string'
      ? { line: lineIndex, at: tokens[index].start, range: [tokens[index].start, tokens[index].end] }
      : { line: lineIndex, at: tokens[index - 1].end };
  const label = tokens[index]?.kind === 'string' ? tokens[index++].value : undefined;
  const ref: SourceRef = { line: lineIndex, insertAt: tokens[index - 1].end };
  if (tokens[index]?.kind === 'props') {
    // the body is still read, so its lines do not spill into the diagram
    const first = Object.entries(parseProps(tokens[index++].value))[0];
    parser.warn(
      lineIndex,
      `A panel takes its props as the first lines of its body: ${kind} ${id} {, then ${first ? `${first[0]}: ${first[1]}` : 'key: value'}`,
      'error',
    );
  }
  if (index !== tokens.length - 1) {
    parser.warn(lineIndex, `Unexpected "${tokens[index].value}" in ${kind} header`, 'error');
  }
  if (parser.stack.length) {
    parser.warn(lineIndex, `${kind} must be at the top level`, 'error');
  }
  const panel: PanelDecl = {
    kind,
    id,
    label,
    props: {},
    body: [],
    data: undefined,
    ref: parser.gen ? undefined : ref,
    labelRef,
  };
  parser.d.panels.push(panel);
  parser.stack.push({ kind: 'panel', id, start: lineIndex, lines: [], panel });
}

/** layout { ... } */
export function layoutStmt(parser: Parser, tokens: Tok[], lineIndex: number): void {
  if (parser.stack.length) {
    parser.warn(lineIndex, 'layout block must be at top level', 'error');
  }
  parser.d.layoutBlock = [lineIndex, lineIndex];
  if (tokens[2]?.value === '}') {
    return;
  }
  parser.stack.push({ kind: 'layout' });
}

/** blocks still open at the end of the file */
export function closeUnclosed(parser: Parser): void {
  const last = parser.lines.length - 1;
  for (const ctx of parser.stack) {
    if (ctx.kind === 'group') {
      parser.warn(last, `Group "${ctx.id}" is missing "}"`, 'error');
    } else if (ctx.kind === 'body') {
      parser.warn(ctx.start!, `Body of "${ctx.id}" is missing a closing "}" line`, 'error');
    } else if (ctx.kind === 'panel') {
      parser.warn(ctx.start!, `${ctx.panel!.kind} "${ctx.id}" is missing a closing "}" line`, 'error');
      // still parse what is there: layout and render expect every panel to have its data
      closePanel(parser, ctx, last);
    } else if (ctx.kind === 'def') {
      parser.warn(ctx.start!, `def ${ctx.id}() is missing "}"`, 'error');
    } else {
      parser.warn(last, 'layout block is missing "}"', 'error');
    }
  }
}
