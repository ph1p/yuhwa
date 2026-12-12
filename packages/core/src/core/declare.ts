/** Declarations: nodes, edges, groups, classes and `key: value` lines (settings or props). */
import { didYouMean, EDGE_PROPS, GROUP_PROPS, NODE_PROPS } from './lint.ts';
import type { GroupDecl, Props, SourceRef } from './types.ts';
import { type Tok, KEYED_TAIL_RE, addNodeProps, nodeProps, parseProps, propKey, quote, unescape } from './lex.ts';
import { useThemeFile } from './imports.ts';
import { themeFilePath } from './path.ts';
import { KNOWN_SETTINGS, SETTING_NAMES, SETTING_VALUES } from './settings.ts';
import { parseEdgeStatement } from './statements.ts';
import { type Ctx, type Parser, currentGroup, declIndent, relabel, themeProp, touchNode, useClass } from './state.ts';
import { THEME_KEYS, isSettingThemeKey, themePair } from './theme.ts';

/** 1.x arrows and what 2.0 writes instead */
const OLD_ARROWS: Record<string, string> = { '..': 'a -- b [dotted]', '-': 'a -- b' };

/** prop names that, written alone at the top level, are a misplaced prop rather than a node id */
const PROP_NAMES = new Set([...NODE_PROPS, ...EDGE_PROPS]);
const LABEL_WORDS = new Set(['label', 'name', 'title']);

/** group id "Label" [.class ...] [props] { ... }  |  group "Label" { ... } */
export function groupStmt(parser: Parser, tokens: Tok[], raw: string, lineIndex: number): void {
  let index = 2;
  let id = tokens[1].value;
  if (tokens[1].kind === 'string') {
    // no id: derive one from the label
    id =
      tokens[1].value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'group';
    index = 1;
  }
  const group: GroupDecl = parser.d.groups.get(id) ?? { id, label: id, props: {}, parent: currentGroup(parser) };
  if (tokens[index]?.kind === 'string') {
    const labelToken = tokens[index++];
    group.label = labelToken.value;
    group.labelRef = {
      line: lineIndex,
      at: labelToken.start,
      range: [labelToken.start, labelToken.end],
      id: index === 2 ? id : undefined,
    };
  } else {
    group.labelRef ??= { line: lineIndex, at: tokens[1].end };
  }
  if (parser.gen) {
    group.labelRef.generated = true;
  }
  while (tokens[index]?.kind === 'class') {
    useClass(parser, tokens[index].value, lineIndex);
    (group.classes ??= []).push(tokens[index++].value);
  }
  const ref: SourceRef = { line: lineIndex, insertAt: tokens[index - 1].end, generated: parser.gen || undefined };
  if (tokens[index]?.kind === 'props') {
    Object.assign(group.props, parseProps(tokens[index].value));
    ref.props = [tokens[index].start, tokens[index].end];
    index++;
  }
  group.ref = ref;
  parser.lastDecl = { indent: declIndent(parser, raw), targets: [group] };
  parser.d.groups.set(id, group);
  if (tokens[index]?.value !== '{') {
    parser.warn(lineIndex, `Expected "{" after group ${id}`, 'error');
    return;
  }
  index++;
  // inline members: group g "G" { a, b, c }
  const close = tokens.findIndex((token, tokenIndex) => tokenIndex >= index && token.value === '}');
  if (close >= 0) {
    ref.end = lineIndex;
    for (let memberIndex = index; memberIndex < close; memberIndex++) {
      const member = tokens[memberIndex];
      if (member.kind === 'ident') {
        touchNode(parser, member.value).group = id;
      } else if (member.value !== ',') {
        parser.warn(
          lineIndex,
          `A one-line group lists ids only ("${member.value}" is ignored): declare labels and props inside a multi-line { } body`,
        );
        break;
      }
    }
    return;
  }
  parser.stack.push({ kind: 'group', id });
}

/** .class [props]  |  .primary extends .svc [bold]: a class built on other classes  |  .class alone, props on lines below */
export function classStmt(parser: Parser, tokens: Tok[], raw: string, lineIndex: number): void {
  const { classes } = parser.d;
  const last = tokens[tokens.length - 1];
  const extended = tokens[1]?.value === 'extends';
  const bases = tokens.slice(extended ? 2 : 1).filter((token) => token.kind === 'class');
  if (extended && !bases.length) {
    return parser.warn(
      lineIndex,
      `extends needs the class to build on, e.g. .${tokens[0].value} extends .svc`,
      'error',
    );
  }
  if (!extended && bases.length) {
    const list = bases.map((token) => '.' + token.value).join(', ');
    return parser.warn(
      lineIndex,
      `Write .${tokens[0].value} extends ${list}${last.kind === 'props' ? ' [...]' : ''} to build on other classes`,
      'error',
    );
  }
  const base: Props = {};
  for (const token of bases) {
    if (!classes[token.value]) {
      // reported once the file is read: unknown, or defined further down
      parser.classUses.push([token.value, lineIndex, tokens[0].value]);
    } else {
      Object.assign(base, classes[token.value]);
    }
  }
  classes[tokens[0].value] = {
    ...classes[tokens[0].value],
    ...base,
    ...(last.kind === 'props' ? parseProps(last.value) : {}),
  };
  (parser.d.classLines ??= {})[tokens[0].value] = lineIndex;
  parser.lastDecl = { indent: declIndent(parser, raw), targets: [{ props: classes[tokens[0].value] }] };
}

/** `id: Label [props]` or `id: {props}` read as `id "Label" [props]`; false when it is not one */
function keyedNode(parser: Parser, tokens: Tok[], raw: string, lineIndex: number, codeEnd: number) {
  const rest = raw.slice(tokens[1].end, codeEnd).trim();
  if (tokens[0].kind !== 'ident' || !rest) {
    return false;
  }
  let decl: string;
  const braces = rest.match(/^\{(.*)\}$/s);
  if (braces) {
    decl = `[${braces[1].trim()}]`;
  } else if (/^["']/.test(rest)) {
    decl = rest;
  } else {
    const match = rest.match(KEYED_TAIL_RE)!;
    decl = `${quote(match[1].trim())}${match[2]}${match[3] ? ` ${match[3]}` : ''}`;
  }
  const wasGenerated = parser.gen;
  parser.gen = true;
  parser.statement(`${raw.match(/^\s*/)![0]}${tokens[0].value} ${decl}`, lineIndex);
  parser.gen = wasGenerated;
  return true;
}

/** key: value — a setting, or a prop of the declaration above or the enclosing group */
export function settingStmt(
  parser: Parser,
  tokens: Tok[],
  raw: string,
  lineIndex: number,
  codeEnd: number,
  top?: Ctx,
): void {
  const key = propKey(tokens[0].value);
  let value = raw.slice(tokens[1].end, codeEnd).trim();
  if (/^(["']).*\1$/.test(value)) {
    value = unescape(value.slice(1, -1));
  }
  // indented under a declaration: a prop of it; directly inside a group: a prop of the group
  const deeper = parser.lastDecl && declIndent(parser, raw) > parser.lastDecl.indent ? parser.lastDecl.targets : null;
  if (deeper && parser.lastDecl!.theme) {
    // `  accent: #8b5cf6` under `theme brand extends paper`
    return themeProp(parser, deeper[0].props, tokens[0].value.toLowerCase(), value, lineIndex);
  }
  const group = top?.kind === 'group' ? parser.d.groups.get(top.id!) : undefined;
  // `api: Orders API` (the YAML / D2 habit) declares a node when the key is
  // no setting or group prop, nor a typo of one
  const known = group ? GROUP_PROPS : SETTING_NAMES;
  const isKnown = KNOWN_SETTINGS.has(key) || known.includes(key);
  // label, name and title are words of their own, never a typo of `lane` or `lanes`
  const typo = isKnown || LABEL_WORDS.has(key) ? '' : didYouMean(key, known);
  if (!deeper && !group && !isKnown && (key in THEME_KEYS || key === 'dark')) {
    // `node-fill: red`: theme keys live in a theme; `dark: ocean` is the second name in theme:
    parser.warn(
      lineIndex,
      key === 'dark'
        ? `Name the light and the dark theme in theme:, e.g. theme: ${themePair(parser.d.settings.theme || 'paper')[0]}, ${value}`
        : `${key} is a theme key: set it in a theme, e.g. theme brand extends paper [${key}: ${value}], then theme: brand`,
    );
    return;
  }
  const ownLine = !deeper || deeper[0] === group;
  if (ownLine && !isKnown && !typo && !PROP_NAMES.has(key) && keyedNode(parser, tokens, raw, lineIndex, codeEnd)) {
    return;
  }
  const targets = deeper ?? (group ? [group] : null);
  if (targets) {
    for (const target of targets) {
      target.props[key] = value || 'true';
      if (target.ref && !parser.gen) {
        (target.ref.propLines ??= {})[key] = lineIndex;
      }
    }
    return;
  }
  if (parser.stack.length) {
    parser.warn(lineIndex, `Setting "${key}" should be at the top level`);
  }
  if (!KNOWN_SETTINGS.has(key)) {
    // only typos and empty values get here: `api: Orders` became a node above
    const hint = PROP_NAMES.has(key)
      ? `. "${key}" is a prop: put it in brackets after a node, e.g. a [${key}: ${value || '…'}]`
      : `. For a node write ${tokens[0].value} "Label"`;
    parser.warn(lineIndex, `Unknown setting "${key}"${(group ? didYouMean(key, SETTING_NAMES) : typo) || hint}`);
    return;
  }
  if (key === 'theme' && /\[.*\]\s*$/.test(value)) {
    return parser.warn(
      lineIndex,
      'theme: takes theme names only: write each theme key as a setting of its own, e.g. accent: violet',
      'error',
    );
  }
  if (isSettingThemeKey(key)) {
    // `accent: violet`: a key of the diagram's theme, on both its sides
    themeProp(parser, parser.d.settings, key, value, lineIndex);
    return;
  }
  if (key === 'theme') {
    // `theme: ./brand` (or ./brand.yu) uses the theme that file defines; `theme: a, b` is a light and a dark one
    value = value
      .split(',')
      .map((part) => part.trim())
      .map((name) => {
        const themeFile = themeFilePath(name);
        return (themeFile && useThemeFile(parser, themeFile, lineIndex)) || name;
      })
      .join(', ');
    // checked at the end: the file may define it further down
    parser.themeLine = lineIndex;
  }
  const allowed = key === 'theme' ? undefined : SETTING_VALUES[key];
  if (allowed && value && !value.includes('$') && !allowed.includes(value)) {
    parser.warn(
      lineIndex,
      `Unknown ${key} "${value}"${didYouMean(value, allowed) || ` (use one of: ${allowed.join(', ')})`}`,
    );
  }
  parser.d.settings[key] = value;
}

export function edgeStmt(parser: Parser, tokens: Tok[], raw: string, lineIndex: number, codeEnd: number): void {
  const { d: diagram } = parser;
  const edgesBefore = diagram.edges.length;
  parseEdgeStatement(
    tokens,
    lineIndex,
    raw.slice(0, codeEnd),
    diagram,
    (id) => touchNode(parser, id),
    parser.edgeCount,
    parser.warn,
    (node, token, line, onEdge) => relabel(parser, node, token, line, onEdge),
    (className, line) => useClass(parser, className, line),
  );
  parser.lastDecl = { indent: declIndent(parser, raw), targets: diagram.edges.slice(edgesBefore) };
  if (!parser.gen) {
    return;
  }
  for (const edge of diagram.edges.slice(edgesBefore)) {
    if (edge.ref) {
      edge.ref.generated = true;
    }
    if (edge.labelRef) {
      edge.labelRef.generated = true;
    }
  }
  for (const token of tokens) {
    if (token.kind === 'ident') {
      const node = diagram.nodes.get(token.value);
      if (node?.ref?.line === lineIndex) {
        node.ref.generated = true;
      }
      if (node?.labelRef?.line === lineIndex) {
        node.labelRef.generated = true;
      }
    }
  }
}

/** node declarations: id "Label" .cls [props]  (several per line allowed) */
export function nodeStmt(parser: Parser, tokens: Tok[], raw: string, lineIndex: number): void {
  let index = 0;
  let sep = true;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token.kind === 'punct' && token.value === ',') {
      index++;
      sep = true;
      continue;
    }
    // `Web Server` / `subgraph X`: words without a comma are a label or a foreign keyword
    if (!sep && token.kind === 'ident') {
      const words = [tokens[index - 1].value];
      while (tokens[index]?.kind === 'ident') {
        words.push(tokens[index++].value);
      }
      const labelText = words.join(' ');
      const keyword = words[0].toLowerCase();
      parser.warn(
        lineIndex,
        keyword === 'subgraph' || keyword === 'end'
          ? `"${words[0]}" is Mermaid syntax: write group id "Label" { ... }`
          : `"${labelText}" looks like a label: write ${words.join('_').toLowerCase()} "${labelText}" (or separate nodes with commas)`,
        'error',
      );
      break;
    }
    if (
      token.kind === 'punct' &&
      token.value === '{' &&
      index === tokens.length - 1 &&
      index > 0 &&
      tokens[index - 1].kind !== 'punct'
    ) {
      // `id "Label" [props] {` opens a body for the node before it
      const prev = tokens
        .slice(0, index)
        .reverse()
        .find((candidate) => candidate.kind === 'ident');
      parser.stack.push({ kind: 'body', id: prev!.value, start: lineIndex, lines: [] });
      break;
    }
    if (token.kind !== 'ident') {
      // `a .. b`, `a - b`: 1.x arrows
      const arrow = OLD_ARROWS[token.value];
      parser.warn(
        lineIndex,
        arrow ? `"${token.value}" is no arrow: write ${arrow}` : `Unexpected "${token.value}"`,
        'error',
      );
      break;
    }
    sep = false;
    const node = touchNode(parser, token.value);
    node.implicit = false;
    const groupId = currentGroup(parser);
    if (groupId && node.group && node.group !== groupId) {
      parser.warn(
        lineIndex,
        `"${token.value}" is already in group "${node.group}": a node lives in one group, so it moves to "${groupId}"`,
      );
    }
    if (groupId) {
      node.group = groupId;
    }
    index++;
    if (tokens[index]?.kind === 'string') {
      relabel(parser, node, tokens[index++], lineIndex, false);
    } else {
      node.labelRef ??= { line: lineIndex, at: token.end, generated: parser.gen || undefined };
    }
    while (tokens[index]?.kind === 'class') {
      const className = tokens[index++].value;
      useClass(parser, className, lineIndex);
      if (!node.classes.includes(className)) {
        node.classes.push(className);
      }
    }
    const ref: SourceRef = { line: lineIndex, insertAt: tokens[index - 1].end, generated: parser.gen || undefined };
    if (tokens[index]?.kind === 'props') {
      addNodeProps(node, nodeProps(tokens[index], node.id, lineIndex, parser.warn), lineIndex);
      ref.props = [tokens[index].start, tokens[index].end];
      index++;
    }
    node.ref = ref;
    parser.lastDecl = { indent: declIndent(parser, raw), targets: [node] };
  }
}
