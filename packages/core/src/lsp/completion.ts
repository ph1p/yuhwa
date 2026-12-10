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
function relPath(from: string | undefined, to: string): string {
  const a = (from ?? '').split('/').slice(0, -1);
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) {
    i++;
  }
  const up = a.slice(i).map(() => '..');
  return (up.length ? up.join('/') + '/' : './') + b.slice(i).join('/');
}

/** `files` lists the `.yu` files an import may name. */
export function completion(a: Analysis, p: Position, file?: string, files?: () => string[]): CompletionItem[] {
  const d = a.diagram;
  const line = a.lines[p.line] ?? '';
  const before = line.slice(0, p.character);
  const word = before.match(/[\p{L}\p{N}_-]*$/u)![0];
  const wordStart = p.character - word.length;
  const edit = (newText: string) => ({ range: range(p.line, wordStart, p.character), newText });
  const item = (label: string, kind: CompletionItemKind, detail?: string, insert = label): CompletionItem => ({
    label,
    kind,
    detail,
    textEdit: edit(insert),
  });
  const values = (vs: string[]) => vs.map((v) => item(v, ITEM.Value));
  const themeKeyItems = () => Object.entries(THEME_KEYS).map(([k, { info }]) => item(k, ITEM.Property, info, `${k}: `));
  // a theme body line also names a color of its own
  const themeLineItems = () => [...themeKeyItems(), item('color', ITEM.Keyword, COLOR_LINE_INFO, 'color ')];
  const nodes = () =>
    [...d.nodes.values()].map((n) => item(n.id, ITEM.Variable, n.label !== n.id ? n.label : undefined));
  const ends = () => [...nodes(), ...d.panels.map((x) => item(x.id, ITEM.Module, x.kind))];
  // what `align` lines up: a side first, then node and group ids
  const alignIds = () => [
    ...nodes(),
    ...[...d.groups.values()].map((g) => item(g.id, ITEM.Module, g.label || 'group')),
  ];
  const propItems = (key: string, panel?: string) =>
    !panel && key === 'align' ? [...values(ALIGN_SIDES), ...alignIds()] : values(propValues(key, panel, d));

  const toks = lex(line).tokens;
  const spec = openSpan(before);
  // a style span: in a string, a panel body line, or a card body line
  const brace = before.length - (spec?.length ?? 0) - 1;
  const inString = toks.some((t) => t.kind === 'string' && t.start < brace && brace < t.end);
  if (spec !== undefined && (inString || a.opaque[p.line])) {
    const seg = spec.split(',').pop()!;
    const colon = seg.indexOf(':');
    if (colon >= 0) {
      const key = seg.slice(0, colon).trim().toLowerCase();
      const k = spanKey(key);
      return values(k ? SPAN_KEYS[k].values : []);
    }
    return Object.entries(SPAN_KEYS).map(([k, { info, flag }]) => item(k, ITEM.Property, info, flag ? k : `${k}: `));
  }
  if (a.opaque[p.line]) {
    return [];
  }
  const tok = toks.find((t) => t.start < p.character && p.character < t.end);
  // an unclosed `[` or `"` swallows the rest of the line
  const open = toks.find(
    (t) =>
      (t.kind === 'props' || t.kind === 'string') &&
      t.start < p.character &&
      p.character === t.end &&
      t.end === line.length,
  );
  const inside = tok ?? (open && !/["'\]]$/.test(line.slice(open.start + 1)) ? open : undefined);

  if (inside?.kind === 'string') {
    if (toks[0]?.value !== 'import' || !files) {
      return [];
    }
    const r = range(p.line, inside.start + 1, p.character);
    return files()
      .filter((f) => f !== file)
      .map((f) => relPath(file, f))
      .map((rel) => ({ label: rel, kind: ITEM.File, textEdit: { range: r, newText: rel } }));
  }

  if (inside?.kind === 'props') {
    const seg = line
      .slice(inside.start + 1, p.character)
      .split(/[,;]/)
      .pop()!;
    const kind = statementKind(toks, inside);
    const panel = kind.startsWith('panel:') ? kind.slice(6) : undefined;
    const colon = seg.indexOf(':');
    if (colon >= 0) {
      const key = seg.slice(0, colon).trim().toLowerCase();
      if (kind === 'theme') {
        return values(themeValues(key, d));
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
    return [...new Set(keys)].map((k) => item(k, ITEM.Property, propInfo(k, panel), `${k}: `));
  }
  if (inside) {
    return [];
  }

  // `.cls`
  if (/(^|[\s,:])\.$/.test(before.slice(0, wordStart))) {
    return Object.entries(d.classes).map(([c, props]) => item(c, ITEM.Class, serializeProps(props) || undefined));
  }

  // `color NAME: |` in a theme body: a color, or a color name to copy
  if (/^\s*color\s+[\w-]+\s*:\s*[\p{L}\p{N}_-]*$/u.test(before) && inThemeBlock(a, p.line)) {
    return values(colorNames(d));
  }
  // `key: value` lines: settings at the top, props below a statement
  const kv = before.match(/^(\s*)(?:export\s+)?([\w-]+)\s*:\s*[\p{L}\p{N}_-]*$/u);
  if (kv && !toks.some((t) => t.kind === 'arrow')) {
    const key = kv[2].toLowerCase();
    if (a.depth[p.line] === 0 && declAbove(a, p.line) < 0) {
      return values(settingValues(key, d));
    }
    if (inThemeBlock(a, p.line)) {
      return values(themeValues(key, d));
    }
    return propItems(key, a.panelProps.get(p.line));
  }

  const [ls, le] = d.layoutBlock ?? [-1, -1];
  const lineStart = !before.slice(0, wordStart).trim();
  if (p.line > ls && p.line < le) {
    if (lineStart) {
      return [
        ...ends(),
        ...[...new Set(d.edges.map((e) => layoutEdgeName(e.key)))].map((k) => item(k, ITEM.Variable, 'edge')),
        item('rank', ITEM.Keyword, 'keep nodes in one rank: rank: a, b, c'),
        item('align', ITEM.Keyword, `line up nodes or groups: align ${ALIGN_SIDES_HINT}: a, b, c`),
      ];
    }
    const prev = toks.filter((t) => t.end <= wordStart);
    const listed = prev.some((t) => t.value === ':');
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
    return (edge ? ['via', 'exit', 'enter', 'label', 'edge'] : ['at', 'size', 'by']).map((k) => item(k, ITEM.Keyword));
  }

  // `theme brand extends |`: the theme to start from; `theme brand |`: the keyword
  const head = toks.filter((t) => t.end <= wordStart);
  const themeAt = head[0]?.value === 'export' ? 1 : 0;
  if (head[themeAt]?.value === 'theme' && head[themeAt + 1]?.kind === 'ident') {
    if (head.length === themeAt + 3 && head[themeAt + 2].value === 'extends') {
      return values(themeNames(d.themes).filter((name) => name !== head[themeAt + 1].value));
    }
    if (head.length === themeAt + 2) {
      return [item('extends', ITEM.Keyword, 'start from another theme: theme brand extends paper')];
    }
  }
  // `.primary extends |`: the classes to build on; `.primary |`: the keyword
  const classAt = themeAt;
  if (head[classAt]?.kind === 'class' && head.length === classAt + 2 && head[classAt + 1].value === 'extends') {
    return Object.entries(d.classes)
      .filter(([name]) => name !== head[classAt].value)
      .map(([name, props]) => item('.' + name, ITEM.Class, serializeProps(props) || undefined));
  }
  if (
    head[classAt]?.kind === 'class' &&
    head.length === classAt + 1 &&
    /^\s*(?:export\s+)?\.[\w-]+\s+$/.test(before.slice(0, wordStart))
  ) {
    return [item('extends', ITEM.Keyword, 'build on other classes: .primary extends .svc [bold]')];
  }
  if (lineStart && inThemeBlock(a, p.line)) {
    return themeLineItems();
  }
  if (lineStart) {
    const out = ends();
    const decl = a.depth[p.line] === 0 ? declAbove(a, p.line) : -1;
    if (decl >= 0) {
      // indented under a declaration: its props, or another statement
      for (const k of new Set(declProps(a, decl))) {
        out.push(item(k, ITEM.Property, propInfo(k), `${k}: `));
      }
    } else if (a.depth[p.line] === 0) {
      out.push(
        ...[...KNOWN_SETTINGS].map((k) =>
          item(k, ITEM.Property, SETTING_HELP[k] ?? 'setting (whole diagram)', `${k}: `),
        ),
      );
      for (const k of HEAD_KEYWORDS) {
        out.push(item(k, ITEM.Keyword));
      }
      for (const [k, kind] of PANELS) {
        out.push(item(k, ITEM.Module, kind.syntax ?? 'panel'));
      }
      for (const name of Object.keys(d.defs ?? {})) {
        out.push(item(name, ITEM.Function, 'component', `${name}(`));
      }
    } else {
      out.push(item('group', ITEM.Keyword));
    }
    return out;
  }

  // mid-statement: node ids, unless this is the text of an edge label
  let arrow = false;
  for (const t of toks) {
    if (t.end > wordStart) {
      break;
    }
    if (t.kind === 'arrow') {
      arrow = true;
    } else if (t.kind === 'punct' && t.value === ':' && arrow) {
      return [];
    }
  }
  if (toks[0]?.value === 'def' || toks[0]?.value === 'import') {
    return [];
  }
  return ends();
}
