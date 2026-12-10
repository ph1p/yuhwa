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
const PROP_NAMES: Set<string> = new Set([...NODE_PROPS, ...EDGE_PROPS]);
const LABEL_WORDS: Set<string> = new Set(['label', 'name', 'title']);

/** group id "Label" [.class ...] [props] { ... }  |  group "Label" { ... } */
export function groupStmt(p: Parser, t: Tok[], raw: string, li: number): void {
  let k = 2;
  let id = t[1].value;
  if (t[1].kind === 'string') {
    // no id: derive one from the label
    id =
      t[1].value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'group';
    k = 1;
  }
  const g: GroupDecl = p.d.groups.get(id) ?? { id, label: id, props: {}, parent: currentGroup(p) };
  if (t[k]?.kind === 'string') {
    const s = t[k++];
    g.label = s.value;
    g.labelRef = { line: li, at: s.start, range: [s.start, s.end], id: k === 2 ? id : undefined };
  } else {
    g.labelRef ??= { line: li, at: t[1].end };
  }
  if (p.gen) {
    g.labelRef.generated = true;
  }
  while (t[k]?.kind === 'class') {
    useClass(p, t[k].value, li);
    (g.classes ??= []).push(t[k++].value);
  }
  const ref: SourceRef = { line: li, insertAt: t[k - 1].end, generated: p.gen || undefined };
  if (t[k]?.kind === 'props') {
    Object.assign(g.props, parseProps(t[k].value));
    ref.props = [t[k].start, t[k].end];
    k++;
  }
  g.ref = ref;
  p.lastDecl = { indent: declIndent(p, raw), targets: [g] };
  p.d.groups.set(id, g);
  if (t[k]?.value !== '{') {
    p.warn(li, `Expected "{" after group ${id}`, 'error');
    return;
  }
  k++;
  // inline members: group g "G" { a, b, c }
  const close = t.findIndex((x, idx) => idx >= k && x.value === '}');
  if (close >= 0) {
    ref.end = li;
    for (let j = k; j < close; j++) {
      if (t[j].kind === 'ident') {
        touchNode(p, t[j].value).group = id;
      } else if (t[j].value !== ',') {
        p.warn(
          li,
          `A one-line group lists ids only ("${t[j].value}" is ignored): declare labels and props inside a multi-line { } body`,
        );
        break;
      }
    }
    return;
  }
  p.stack.push({ kind: 'group', id });
}

/** .class [props]  |  .primary extends .svc [bold]: a class built on other classes  |  .class alone, props on lines below */
export function classStmt(p: Parser, t: Tok[], raw: string, li: number): void {
  const { classes } = p.d;
  const last = t[t.length - 1];
  const extended = t[1]?.value === 'extends';
  const bases = t.slice(extended ? 2 : 1).filter((x) => x.kind === 'class');
  if (extended && !bases.length) {
    return p.warn(li, `extends needs the class to build on, e.g. .${t[0].value} extends .svc`, 'error');
  }
  if (!extended && bases.length) {
    const list = bases.map((x) => '.' + x.value).join(', ');
    return p.warn(
      li,
      `Write .${t[0].value} extends ${list}${last.kind === 'props' ? ' [...]' : ''} to build on other classes`,
      'error',
    );
  }
  const base: Props = {};
  for (const x of bases) {
    if (!classes[x.value]) {
      // reported once the file is read: unknown, or defined further down
      p.classUses.push([x.value, li, t[0].value]);
    } else {
      Object.assign(base, classes[x.value]);
    }
  }
  classes[t[0].value] = { ...classes[t[0].value], ...base, ...(last.kind === 'props' ? parseProps(last.value) : {}) };
  (p.d.classLines ??= {})[t[0].value] = li;
  p.lastDecl = { indent: declIndent(p, raw), targets: [{ props: classes[t[0].value] }] };
}

/** `id: Label [props]` or `id: {props}` read as `id "Label" [props]`; false when it is not one */
function keyedNode(p: Parser, t: Tok[], raw: string, li: number, codeEnd: number): boolean {
  const rest = raw.slice(t[1].end, codeEnd).trim();
  if (t[0].kind !== 'ident' || !rest) {
    return false;
  }
  let decl: string;
  const braces = rest.match(/^\{(.*)\}$/s);
  if (braces) {
    decl = `[${braces[1].trim()}]`;
  } else if (/^["']/.test(rest)) {
    decl = rest;
  } else {
    const m = rest.match(KEYED_TAIL_RE)!;
    decl = `${quote(m[1].trim())}${m[2]}${m[3] ? ` ${m[3]}` : ''}`;
  }
  const was = p.gen;
  p.gen = true;
  p.statement(`${raw.match(/^\s*/)![0]}${t[0].value} ${decl}`, li);
  p.gen = was;
  return true;
}

/** key: value — a setting, or a prop of the declaration above or the enclosing group */
export function settingStmt(p: Parser, t: Tok[], raw: string, li: number, codeEnd: number, top?: Ctx): void {
  const key = propKey(t[0].value);
  let value = raw.slice(t[1].end, codeEnd).trim();
  if (/^(["']).*\1$/.test(value)) {
    value = unescape(value.slice(1, -1));
  }
  // indented under a declaration: a prop of it; directly inside a group: a prop of the group
  const deeper = p.lastDecl && declIndent(p, raw) > p.lastDecl.indent ? p.lastDecl.targets : null;
  if (deeper && p.lastDecl!.theme) {
    // `  accent: #8b5cf6` under `theme brand extends paper`
    return themeProp(p, deeper[0].props, t[0].value.toLowerCase(), value, li);
  }
  const grp = top?.kind === 'group' ? p.d.groups.get(top.id!) : undefined;
  // `api: Orders API` (the YAML / D2 habit) declares a node when the key is
  // no setting or group prop, nor a typo of one
  const known = grp ? GROUP_PROPS : SETTING_NAMES;
  const isKnown = KNOWN_SETTINGS.has(key) || known.includes(key);
  // label, name and title are words of their own, never a typo of `lane` or `lanes`
  const typo = isKnown || LABEL_WORDS.has(key) ? '' : didYouMean(key, known);
  if (!deeper && !grp && !isKnown && (key in THEME_KEYS || key === 'dark')) {
    // `node-fill: red`: theme keys live in a theme; `dark: ocean` is the second name in theme:
    p.warn(
      li,
      key === 'dark'
        ? `Name the light and the dark theme in theme:, e.g. theme: ${themePair(p.d.settings.theme || 'paper')[0]}, ${value}`
        : `${key} is a theme key: set it in a theme, e.g. theme brand extends paper [${key}: ${value}], then theme: brand`,
    );
    return;
  }
  const ownLine = !deeper || deeper[0] === grp;
  if (ownLine && !isKnown && !typo && !PROP_NAMES.has(key) && keyedNode(p, t, raw, li, codeEnd)) {
    return;
  }
  const targets = deeper ?? (grp ? [grp] : null);
  if (targets) {
    for (const x of targets) {
      x.props[key] = value || 'true';
      if (x.ref && !p.gen) {
        (x.ref.propLines ??= {})[key] = li;
      }
    }
    return;
  }
  if (p.stack.length) {
    p.warn(li, `Setting "${key}" should be at the top level`);
  }
  if (!KNOWN_SETTINGS.has(key)) {
    // only typos and empty values get here: `api: Orders` became a node above
    const hint = PROP_NAMES.has(key)
      ? `. "${key}" is a prop: put it in brackets after a node, e.g. a [${key}: ${value || '…'}]`
      : `. For a node write ${t[0].value} "Label"`;
    p.warn(li, `Unknown setting "${key}"${(grp ? didYouMean(key, SETTING_NAMES) : typo) || hint}`);
    return;
  }
  if (key === 'theme' && /\[.*\]\s*$/.test(value)) {
    return p.warn(
      li,
      'theme: takes theme names only: write each theme key as a setting of its own, e.g. accent: violet',
      'error',
    );
  }
  if (isSettingThemeKey(key)) {
    // `accent: violet`: a key of the diagram's theme, on both its sides
    themeProp(p, p.d.settings, key, value, li);
    return;
  }
  if (key === 'theme') {
    // `theme: ./brand` (or ./brand.yu) uses the theme that file defines; `theme: a, b` is a light and a dark one
    value = value
      .split(',')
      .map((part) => part.trim())
      .map((name) => {
        const themeFile = themeFilePath(name);
        return (themeFile && useThemeFile(p, themeFile, li)) || name;
      })
      .join(', ');
    // checked at the end: the file may define it further down
    p.themeLine = li;
  }
  const allowed = key === 'theme' ? undefined : SETTING_VALUES[key];
  if (allowed && value && !value.includes('$') && !allowed.includes(value)) {
    p.warn(li, `Unknown ${key} "${value}"${didYouMean(value, allowed) || ` (use one of: ${allowed.join(', ')})`}`);
  }
  p.d.settings[key] = value;
}

export function edgeStmt(p: Parser, t: Tok[], raw: string, li: number, codeEnd: number): void {
  const { d } = p;
  const ne = d.edges.length;
  parseEdgeStatement(
    t,
    li,
    raw.slice(0, codeEnd),
    d,
    (id) => touchNode(p, id),
    p.edgeCount,
    p.warn,
    (n, tok, line, onEdge) => relabel(p, n, tok, line, onEdge),
    (c, line) => useClass(p, c, line),
  );
  p.lastDecl = { indent: declIndent(p, raw), targets: d.edges.slice(ne) };
  if (!p.gen) {
    return;
  }
  for (const e of d.edges.slice(ne)) {
    if (e.ref) {
      e.ref.generated = true;
    }
    if (e.labelRef) {
      e.labelRef.generated = true;
    }
  }
  for (const x of t) {
    if (x.kind === 'ident') {
      const n = d.nodes.get(x.value);
      if (n?.ref?.line === li) {
        n.ref.generated = true;
      }
      if (n?.labelRef?.line === li) {
        n.labelRef.generated = true;
      }
    }
  }
}

/** node declarations: id "Label" .cls [props]  (several per line allowed) */
export function nodeStmt(p: Parser, t: Tok[], raw: string, li: number): void {
  let k = 0;
  let sep = true;
  while (k < t.length) {
    const tk = t[k];
    if (tk.kind === 'punct' && tk.value === ',') {
      k++;
      sep = true;
      continue;
    }
    // `Web Server` / `subgraph X`: words without a comma are a label or a foreign keyword
    if (!sep && tk.kind === 'ident') {
      const words = [t[k - 1].value];
      while (t[k]?.kind === 'ident') {
        words.push(t[k++].value);
      }
      const lbl = words.join(' ');
      const kw = words[0].toLowerCase();
      p.warn(
        li,
        kw === 'subgraph' || kw === 'end'
          ? `"${words[0]}" is Mermaid syntax: write group id "Label" { ... }`
          : `"${lbl}" looks like a label: write ${words.join('_').toLowerCase()} "${lbl}" (or separate nodes with commas)`,
        'error',
      );
      break;
    }
    if (tk.kind === 'punct' && tk.value === '{' && k === t.length - 1 && k > 0 && t[k - 1].kind !== 'punct') {
      // `id "Label" [props] {` opens a body for the node before it
      const prev = t
        .slice(0, k)
        .reverse()
        .find((x) => x.kind === 'ident');
      p.stack.push({ kind: 'body', id: prev!.value, start: li, lines: [] });
      break;
    }
    if (tk.kind !== 'ident') {
      // `a .. b`, `a - b`: 1.x arrows
      const arrow = OLD_ARROWS[tk.value];
      p.warn(li, arrow ? `"${tk.value}" is no arrow: write ${arrow}` : `Unexpected "${tk.value}"`, 'error');
      break;
    }
    sep = false;
    const n = touchNode(p, tk.value);
    n.implicit = false;
    const grp = currentGroup(p);
    if (grp && n.group && n.group !== grp) {
      p.warn(li, `"${tk.value}" is already in group "${n.group}": a node lives in one group, so it moves to "${grp}"`);
    }
    if (grp) {
      n.group = grp;
    }
    k++;
    if (t[k]?.kind === 'string') {
      relabel(p, n, t[k++], li, false);
    } else {
      n.labelRef ??= { line: li, at: tk.end, generated: p.gen || undefined };
    }
    while (t[k]?.kind === 'class') {
      const c = t[k++].value;
      useClass(p, c, li);
      if (!n.classes.includes(c)) {
        n.classes.push(c);
      }
    }
    const ref: SourceRef = { line: li, insertAt: t[k - 1].end, generated: p.gen || undefined };
    if (t[k]?.kind === 'props') {
      addNodeProps(n, nodeProps(t[k], n.id, li, p.warn), li);
      ref.props = [t[k].start, t[k].end];
      k++;
    }
    n.ref = ref;
    p.lastDecl = { indent: declIndent(p, raw), targets: [n] };
  }
}
