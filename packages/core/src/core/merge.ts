/** Imports: reading import lists, narrowing an imported diagram and merging it in. */
import { table } from './guard.ts';
import type { Diagram } from './types.ts';
import { emptyDiagram } from './state.ts';
import { type Tok, lex } from './lex.ts';

/** `import a, b as c, .svc from "path"` → names and path, or null after an error */
export function readImportList(
  tokens: Tok[],
  lineIndex: number,
  warn: (line: number, msg: string, severity?: 'error' | 'warning') => void,
): { path: string; names: [string, string][] } | null {
  const fail = (msg: string) => (warn(lineIndex, `${msg}: import a, b as c, .style from "./file.yu"`, 'error'), null);
  if (tokens[1]?.value === '{') {
    return fail('An import list takes no braces');
  }
  const fromAt = importFromAt(tokens);
  if (fromAt < 0) {
    return fail('Expected from "path" after the import list');
  }
  const names: [string, string][] = [];
  let index = 1;
  while (index < fromAt) {
    const token = tokens[index];
    if (token.value === ',') {
      index++;
      continue;
    }
    if (token.kind !== 'ident' && token.kind !== 'class') {
      return fail(`Unexpected "${token.value}" in import list`);
    }
    const name = token.kind === 'class' ? `.${token.value}` : token.value;
    let alias = name;
    index++;
    if (tokens[index]?.kind === 'ident' && tokens[index].value === 'as' && index < fromAt) {
      const aliasTok = tokens[index + 1];
      if (
        !aliasTok ||
        index + 1 >= fromAt ||
        (aliasTok.kind !== 'ident' && aliasTok.kind !== 'class') ||
        (aliasTok.kind === 'class') !== name.startsWith('.') ||
        aliasTok.value.startsWith('$') !== name.startsWith('$')
      ) {
        return fail(
          `"as" needs a new ${name.startsWith('.') ? 'class' : name.startsWith('$') ? 'variable' : 'name'} after "${name}"`,
        );
      }
      alias = aliasTok.kind === 'class' ? `.${aliasTok.value}` : aliasTok.value;
      index += 2;
    }
    names.push([name, alias]);
  }
  if (tokens.length > fromAt + 2) {
    return fail(`Unexpected "${tokens[fromAt + 2].value}" after import path`);
  }
  if (!names.length) {
    return fail('Empty import list');
  }
  return { path: tokens[fromAt + 1].value, names };
}

/**
 * What an importer gets from `sub`: everything, or only exported names, or the
 * names a selective import asks for (renamed by `as`). Groups bring their
 * members, edges come along when both ends do, classes when something uses them.
 */
export function narrow(sub: Diagram, wanted: [string, string][] | undefined, fail: (msg: string) => void): Diagram {
  const exported = sub.exports;
  if (!wanted && !exported) {
    return sub;
  }
  const isOpen = (name: string) => !exported || exported.includes(name);
  const rename = new Map<string, string>();
  const names = new Set<string>();
  const panelIds = new Set(sub.panels.map((panel) => panel.id));
  if (wanted) {
    for (const [name, alias] of wanted) {
      const id = name.replace(/^\./, '');
      // a shared setting: `import theme from "./kit.yu"`
      if (sub.sharedSettings?.includes(name) && !sub.nodes.has(name) && !sub.groups.has(name)) {
        if (alias !== name) {
          fail(`a setting keeps its name: import ${name} from …`);
        } else {
          names.add(name);
        }
        continue;
      }
      const exists = name.startsWith('.')
        ? id in sub.classes
        : name.startsWith('$')
          ? name.slice(1) in (sub.vars ?? {})
          : sub.nodes.has(id) || sub.groups.has(id) || panelIds.has(id) || id in (sub.defs ?? {});
      // themes are definitions like classes: every import brings them, so naming one is fine
      if (!exists && name in (sub.themes ?? {})) {
        continue;
      }
      if (!exists) {
        fail(`no "${name}" to import${exported?.length ? ` (exports: ${exported.join(', ')})` : ''}`);
      } else if (!isOpen(name)) {
        fail(`"${name}" is not exported (exports: ${exported!.join(', ') || 'none'})`);
      } else {
        names.add(name);
        if (alias !== name) {
          rename.set(name, alias);
        }
      }
    }
  } else {
    for (const name of exported!) {
      names.add(name);
    }
  }

  const inPicked = (group: string | undefined) => {
    for (let groupId = group; groupId; groupId = sub.groups.get(groupId)?.parent) {
      if (names.has(groupId)) {
        return true;
      }
    }
    return false;
  };
  const out = emptyDiagram();
  const newId = (name: string) => rename.get(name)?.replace(/^\./, '') ?? name;
  const newClass = (className: string) => rename.get(`.${className}`)?.slice(1) ?? className;
  const used = new Set<string>();
  for (const group of sub.groups.values()) {
    if (names.has(group.id) || inPicked(group.parent)) {
      out.groups.set(newId(group.id), {
        ...group,
        id: newId(group.id),
        parent: group.parent && out.groups.has(newId(group.parent)) ? newId(group.parent) : undefined,
        classes: group.classes?.map(newClass),
      });
      group.classes?.forEach((className) => used.add(className));
    }
  }
  const picked = (node: string) => names.has(node) || inPicked(sub.nodes.get(node)?.group);
  for (const node of sub.nodes.values()) {
    if (picked(node.id)) {
      const group = node.group && out.groups.has(newId(node.group)) ? newId(node.group) : undefined;
      out.nodes.set(newId(node.id), { ...node, id: newId(node.id), group, classes: node.classes.map(newClass) });
      node.classes.forEach((className) => used.add(className));
    }
  }
  for (const edge of sub.edges) {
    if (picked(edge.from) && picked(edge.to)) {
      // a renamed end renames the key too, so layout lines address the new ids
      const key = newId(edge.from) + '->' + newId(edge.to) + (edge.key.match(/#\d+$/)?.[0] ?? '');
      out.edges.push({
        ...edge,
        key,
        from: newId(edge.from),
        to: newId(edge.to),
        classes: edge.classes?.map(newClass),
      });
      edge.classes?.forEach((className) => used.add(className));
    }
  }
  for (const panel of sub.panels) {
    if (names.has(panel.id)) {
      out.panels.push({ ...panel, id: newId(panel.id) });
    }
  }
  // a picked component brings the classes its body names
  for (const [name, def] of Object.entries(sub.defs ?? {})) {
    if (names.has(name)) {
      for (const line of def.body) {
        for (const token of lex(line).tokens) {
          if (token.kind === 'class') {
            used.add(token.value);
          }
        }
      }
    }
  }
  // shared settings: all of them for a plain import, the named ones otherwise
  out.sharedSettings = (sub.sharedSettings ?? []).filter((setting) => !wanted || names.has(setting));
  for (const setting of out.sharedSettings) {
    out.settings[setting] = sub.settings[setting];
  }
  for (const [className, props] of Object.entries(sub.classes)) {
    if (names.has(`.${className}`) || used.has(className)) {
      out.classes[newClass(className)] = props;
    }
  }
  out.vars = {};
  for (const [name, value] of Object.entries(sub.vars ?? {})) {
    if (names.has(`$${name}`)) {
      out.vars[(rename.get(`$${name}`) ?? `$${name}`).slice(1)] = value;
    }
  }
  out.defs = {};
  for (const [name, component] of Object.entries(sub.defs ?? {})) {
    if (names.has(name)) {
      out.defs[rename.get(name) ?? name] = component;
    }
  }
  out.themes = sub.themes;
  return out;
}

/** `a->b` for the first edge between two nodes, then `a->b#2`, `a->b#3`, … */
export function edgeKey(edgeCount: Map<string, number>, from: string, to: string): string {
  const base = nthEdgeKey(from, to);
  const count = (edgeCount.get(base) ?? 0) + 1;
  edgeCount.set(base, count);
  return nthEdgeKey(from, to, count);
}

/** the key of the nth edge from `from` to `to`: `a->b`, then `a->b#2` */
export const nthEdgeKey = (from: string, to: string, nth = 1): string =>
  nth > 1 ? `${from}->${to}#${nth}` : `${from}->${to}`;

/** an edge key as a `layout { }` line names it: `a -> b`, or `a -> b edge 2` */
export function layoutEdgeName(key: string): string {
  const match = key.match(/^(.+?)->(.+?)(?:#(\d+))?$/);
  if (!match) {
    return key;
  }
  const nth = Number(match[3] ?? 1);
  return `${match[1]} -> ${match[2]}${nth > 1 ? ` edge ${nth}` : ''}`;
}

/** where `from "path"` starts in an import line (`import a, b as c from "./x.yu"`), or -1 */
export const importFromAt = (tokens: Tok[]): number =>
  tokens.findIndex(
    (token, index) =>
      index > 1 && token.kind === 'ident' && token.value === 'from' && tokens[index + 1]?.kind === 'string',
  );

/**
 * Merge an imported diagram into `diagram`. Things `diagram` already has keep their
 * values; imported declarations carry no source refs, so editors write
 * overrides into the importing file instead of the imported one. Panels
 * have no overrides: `PanelDecl.home` names the file that holds them.
 */
export function mergeDiagram(diagram: Diagram, sub: Diagram, edgeCount: Map<string, number>): void {
  // settings belong to their file; only shared ones (`export theme: …`) come along
  for (const setting of sub.sharedSettings ?? []) {
    if (!(setting in diagram.settings) && setting in sub.settings) {
      diagram.settings[setting] = sub.settings[setting];
    }
  }
  for (const [className, props] of Object.entries(sub.classes)) {
    diagram.classes[className] = { ...props, ...diagram.classes[className] };
  }
  for (const group of sub.groups.values()) {
    if (!diagram.groups.has(group.id)) {
      diagram.groups.set(group.id, { ...group, props: { ...group.props }, ref: undefined, labelRef: undefined });
    }
  }
  for (const node of sub.nodes.values()) {
    const own = diagram.nodes.get(node.id);
    if (!own) {
      diagram.nodes.set(node.id, {
        ...node,
        props: { ...node.props },
        classes: [...node.classes],
        ref: undefined,
        labelRef: undefined,
        bodyLines: undefined,
      });
      continue;
    }
    if (own.implicit && !node.implicit) {
      own.label = node.label;
      own.implicit = false;
    }
    own.props = { ...node.props, ...own.props };
    for (const className of node.classes) {
      if (!own.classes.includes(className)) {
        own.classes.push(className);
      }
    }
    own.group ??= node.group;
    if (!own.body && node.body) {
      own.body = node.body;
    }
  }
  for (const edge of sub.edges) {
    diagram.edges.push({ ...edge, key: edgeKey(edgeCount, edge.from, edge.to), ref: undefined, labelRef: undefined });
  }
  for (const panel of sub.panels) {
    diagram.panels.push({ ...panel, lines: undefined, ref: undefined, labelRef: undefined });
  }
  for (const [key, value] of Object.entries(sub.data ?? {})) {
    if (!(key in (diagram.data ??= {}))) {
      diagram.data[key] = value;
    }
  }
  if (sub.layout.ranks?.length) {
    (diagram.layout.ranks ??= []).push(...sub.layout.ranks);
  }
  if (sub.layout.aligns?.length) {
    (diagram.layout.aligns ??= []).push(...sub.layout.aligns);
  }
  for (const [name, value] of Object.entries(sub.vars ?? {})) {
    (diagram.vars ??= {})[name] ??= value;
  }
  for (const [name, component] of Object.entries(sub.defs ?? {})) {
    (diagram.defs ??= {})[name] ??= component;
  }
  for (const [name, theme] of Object.entries(sub.themes ?? {})) {
    (diagram.themes ??= table({}))[name] ??= theme;
  }
}
