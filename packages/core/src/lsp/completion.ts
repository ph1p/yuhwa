/** Completion: settings, props and their values, ids, keywords, import paths. */
import {
  lex,
  serializeProps,
  PANELS,
  KNOWN_SETTINGS,
  SETTING_HELP,
  NODE_PROPS,
  EDGE_PROPS,
  GROUP_PROPS,
  PANEL_PROPS,
  THEME_KEYS,
  themeNames,
} from '../index.ts';
import type { CompletionItem, CompletionItemKind, Position } from 'vscode-languageserver-types';
import { SPAN_KEYS, spanKey } from '../core/inline.ts';
import { ALIGN_SIDES, ALIGN_SIDES_HINT } from '../core/align.ts';
import { layoutEdgeName } from '../core/merge.ts';
import { type Analysis, ALL_PROPS, HEAD_KEYWORDS, declAbove, declProps, inThemeBlock, range } from './analysis.ts';
import {
  COLOR_LINE_INFO,
  SIDES,
  colorNames,
  openSpan,
  propInfo,
  propValues,
  settingValues,
  statementKind,
  themeValues,
} from './values.ts';

const ITEM = { Function: 3, Variable: 6, Class: 7, Module: 9, Property: 10, Value: 12, Keyword: 14, File: 17 } as const;

/** relative import path from one file to another */
function relPath(from: string | undefined, to: string) {
  const fromDirs = (from ?? '').split('/').slice(0, -1);
  const toParts = to.split('/');
  let shared = 0;
  while (shared < fromDirs.length && shared < toParts.length - 1 && fromDirs[shared] === toParts[shared]) {
    shared++;
  }
  const up = fromDirs.slice(shared).map(() => '..');
  return (up.length ? up.join('/') + '/' : './') + toParts.slice(shared).join('/');
}

/** `files` lists the `.yu` files an import may name. */
export function completion(
  analysis: Analysis,
  position: Position,
  file?: string,
  files?: () => string[],
): CompletionItem[] {
  const diagram = analysis.diagram;
  const line = analysis.lines[position.line] ?? '';
  const before = line.slice(0, position.character);
  const word = before.match(/[\p{L}\p{N}_-]*$/u)![0];
  const wordStart = position.character - word.length;
  const edit = (newText: string) => ({ range: range(position.line, wordStart, position.character), newText });
  const item = (label: string, kind: CompletionItemKind, detail?: string, insert = label): CompletionItem => ({
    label,
    kind,
    detail,
    textEdit: edit(insert),
  });
  const values = (list: string[]) => list.map((value) => item(value, ITEM.Value));
  const themeKeyItems = () =>
    Object.entries(THEME_KEYS).map(([key, { info }]) => item(key, ITEM.Property, info, `${key}: `));
  // a theme body line also names a color of its own
  const themeLineItems = () => [...themeKeyItems(), item('color', ITEM.Keyword, COLOR_LINE_INFO, 'color ')];
  const nodes = () =>
    [...diagram.nodes.values()].map((node) =>
      item(node.id, ITEM.Variable, node.label !== node.id ? node.label : undefined),
    );
  const ends = () => [...nodes(), ...diagram.panels.map((panel) => item(panel.id, ITEM.Module, panel.kind))];
  // what `align` lines up: a side first, then node and group ids
  const alignIds = () => [
    ...nodes(),
    ...[...diagram.groups.values()].map((group) => item(group.id, ITEM.Module, group.label || 'group')),
  ];
  const propItems = (key: string, panel?: string) =>
    !panel && key === 'align' ? [...values(ALIGN_SIDES), ...alignIds()] : values(propValues(key, panel, diagram));

  const toks = lex(line).tokens;
  const spec = openSpan(before);
  // a style span: in a string, a panel body line, or a card body line
  const brace = before.length - (spec?.length ?? 0) - 1;
  const inString = toks.some((tok) => tok.kind === 'string' && tok.start < brace && brace < tok.end);
  if (spec !== undefined && (inString || analysis.opaque[position.line])) {
    const seg = spec.split(',').pop()!;
    const colon = seg.indexOf(':');
    if (colon >= 0) {
      const key = seg.slice(0, colon).trim().toLowerCase();
      const spanName = spanKey(key);
      return values(spanName ? SPAN_KEYS[spanName].values : []);
    }
    return Object.entries(SPAN_KEYS).map(([key, { info, flag }]) =>
      item(key, ITEM.Property, info, flag ? key : `${key}: `),
    );
  }
  if (analysis.opaque[position.line]) {
    return [];
  }
  const tok = toks.find((tok) => tok.start < position.character && position.character < tok.end);
  // an unclosed `[` or `"` swallows the rest of the line
  const open = toks.find(
    (tok) =>
      (tok.kind === 'props' || tok.kind === 'string') &&
      tok.start < position.character &&
      position.character === tok.end &&
      tok.end === line.length,
  );
  const inside = tok ?? (open && !/["'\]]$/.test(line.slice(open.start + 1)) ? open : undefined);

  if (inside?.kind === 'string') {
    if (toks[0]?.value !== 'import' || !files) {
      return [];
    }
    const pathRange = range(position.line, inside.start + 1, position.character);
    return files()
      .filter((other) => other !== file)
      .map((other) => relPath(file, other))
      .map((rel) => ({ label: rel, kind: ITEM.File, textEdit: { range: pathRange, newText: rel } }));
  }

  if (inside?.kind === 'props') {
    const seg = line
      .slice(inside.start + 1, position.character)
      .split(/[,;]/)
      .pop()!;
    const kind = statementKind(toks, inside);
    const panel = kind.startsWith('panel:') ? kind.slice(6) : undefined;
    const colon = seg.indexOf(':');
    if (colon >= 0) {
      const key = seg.slice(0, colon).trim().toLowerCase();
      if (kind === 'theme') {
        return values(themeValues(key, diagram));
      }
      return propItems(key, panel);
    }
    if (kind === 'theme') {
      return themeKeyItems();
    }
    const keys =
      kind === 'edge'
        ? EDGE_PROPS
        : kind === 'group'
          ? GROUP_PROPS
          : kind === 'class'
            ? ALL_PROPS
            : panel
              ? [...Object.keys(PANELS.get(panel)?.options ?? {}), ...PANEL_PROPS]
              : NODE_PROPS;
    return [...new Set(keys)].map((key) => item(key, ITEM.Property, propInfo(key, panel), `${key}: `));
  }
  if (inside) {
    return [];
  }

  // `.cls`
  if (/(^|[\s,:])\.$/.test(before.slice(0, wordStart))) {
    return Object.entries(diagram.classes).map(([cls, props]) =>
      item(cls, ITEM.Class, serializeProps(props) || undefined),
    );
  }

  // `color NAME: |` in a theme body: a color, or a color name to copy
  if (/^\s*color\s+[\w-]+\s*:\s*[\p{L}\p{N}_-]*$/u.test(before) && inThemeBlock(analysis, position.line)) {
    return values(colorNames(diagram));
  }
  // `key: value` lines: settings at the top, props below a statement
  const keyValue = before.match(/^(\s*)(?:export\s+)?([\w-]+)\s*:\s*[\p{L}\p{N}_-]*$/u);
  if (keyValue && !toks.some((tok) => tok.kind === 'arrow')) {
    const key = keyValue[2].toLowerCase();
    if (analysis.depth[position.line] === 0 && declAbove(analysis, position.line) < 0) {
      return values(settingValues(key, diagram));
    }
    if (inThemeBlock(analysis, position.line)) {
      return values(themeValues(key, diagram));
    }
    return propItems(key, analysis.panelProps.get(position.line));
  }

  const [layoutStart, layoutEnd] = diagram.layoutBlock ?? [-1, -1];
  const lineStart = !before.slice(0, wordStart).trim();
  if (position.line > layoutStart && position.line < layoutEnd) {
    if (lineStart) {
      return [
        ...ends(),
        ...[...new Set(diagram.edges.map((edge) => layoutEdgeName(edge.key)))].map((name) =>
          item(name, ITEM.Variable, 'edge'),
        ),
        item('rank', ITEM.Keyword, 'keep nodes in one rank: rank: analysis, b, c'),
        item('align', ITEM.Keyword, `line up nodes or groups: align ${ALIGN_SIDES_HINT}: analysis, b, c`),
      ];
    }
    const prev = toks.filter((tok) => tok.end <= wordStart);
    const listed = prev.some((tok) => tok.value === ':');
    if (prev[0]?.value === 'rank') {
      return listed ? nodes() : [];
    }
    if (prev[0]?.value === 'align') {
      return listed ? alignIds() : values(ALIGN_SIDES);
    }
    const last = prev[prev.length - 1]?.value;
    if (last === 'exit' || last === 'enter') {
      return values(SIDES);
    }
    const edge = prev[1]?.kind === 'arrow';
    return (edge ? ['via', 'exit', 'enter', 'label', 'edge'] : ['at', 'size', 'by']).map((keyword) =>
      item(keyword, ITEM.Keyword),
    );
  }

  // `theme brand extends |`: the theme to start from; `theme brand |`: the keyword
  const head = toks.filter((tok) => tok.end <= wordStart);
  const headAt = head[0]?.value === 'export' ? 1 : 0;
  if (head[headAt]?.value === 'theme' && head[headAt + 1]?.kind === 'ident') {
    if (head.length === headAt + 3 && head[headAt + 2].value === 'extends') {
      return values(themeNames(diagram.themes).filter((name) => name !== head[headAt + 1].value));
    }
    if (head.length === headAt + 2) {
      return [item('extends', ITEM.Keyword, 'start from another theme: theme brand extends paper')];
    }
  }
  // `.primary extends |`: the classes to build on; `.primary |`: the keyword
  if (head[headAt]?.kind === 'class' && head.length === headAt + 2 && head[headAt + 1].value === 'extends') {
    return Object.entries(diagram.classes)
      .filter(([name]) => name !== head[headAt].value)
      .map(([name, props]) => item('.' + name, ITEM.Class, serializeProps(props) || undefined));
  }
  if (
    head[headAt]?.kind === 'class' &&
    head.length === headAt + 1 &&
    /^\s*(?:export\s+)?\.[\w-]+\s+$/.test(before.slice(0, wordStart))
  ) {
    return [item('extends', ITEM.Keyword, 'build on other classes: .primary extends .svc [bold]')];
  }
  if (lineStart && inThemeBlock(analysis, position.line)) {
    return themeLineItems();
  }
  if (lineStart) {
    const out = ends();
    const decl = analysis.depth[position.line] === 0 ? declAbove(analysis, position.line) : -1;
    if (decl >= 0) {
      // indented under a declaration: its props, or another statement
      for (const prop of new Set(declProps(analysis, decl))) {
        out.push(item(prop, ITEM.Property, propInfo(prop), `${prop}: `));
      }
    } else if (analysis.depth[position.line] === 0) {
      out.push(
        ...[...KNOWN_SETTINGS].map((setting) =>
          item(setting, ITEM.Property, SETTING_HELP[setting] ?? 'setting (whole diagram)', `${setting}: `),
        ),
      );
      for (const keyword of HEAD_KEYWORDS) {
        out.push(item(keyword, ITEM.Keyword));
      }
      for (const [name, kind] of PANELS) {
        out.push({
          ...item(name, ITEM.Module, kind.title ?? kind.syntax ?? 'panel'),
          documentation: kind.description,
        });
      }
      for (const name of Object.keys(diagram.defs ?? {})) {
        out.push(item(name, ITEM.Function, 'component', `${name}(`));
      }
    } else {
      out.push(item('group', ITEM.Keyword));
    }
    return out;
  }

  // mid-statement: node ids, unless this is the text of an edge label
  let arrow = false;
  for (const tok of toks) {
    if (tok.end > wordStart) {
      break;
    }
    if (tok.kind === 'arrow') {
      arrow = true;
    } else if (tok.kind === 'punct' && tok.value === ':' && arrow) {
      return [];
    }
  }
  if (toks[0]?.value === 'def' || toks[0]?.value === 'import') {
    return [];
  }
  return ends();
}
