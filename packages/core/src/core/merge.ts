/** Imports: reading import lists, narrowing an imported diagram and merging it in. */
import { table } from './guard.ts';
import type { Diagram } from './types.ts';
import { emptyDiagram } from './state.ts';
import { type Tok, lex } from './lex.ts';

/** `import a, b as c, .svc from "path"` → names and path, or null after an error */
export function readImportList(
  t: Tok[],
  li: number,
  warn: (line: number, msg: string, sev?: 'error' | 'warning') => void,
): { path: string; names: [string, string][] } | null {
  const fail = (msg: string) => (warn(li, `${msg}: import a, b as c, .style from "./file.yu"`, 'error'), null);
  if (t[1]?.value === '{') {
    return fail('An import list takes no braces');
  }
  const fromAt = importFromAt(t);
  if (fromAt < 0) {
    return fail('Expected from "path" after the import list');
  }
  const names: [string, string][] = [];
  let k = 1;
  while (k < fromAt) {
    const x = t[k];
    if (x.value === ',') {
      k++;
      continue;
    }
    if (x.kind !== 'ident' && x.kind !== 'class') {
      return fail(`Unexpected "${x.value}" in import list`);
    }
    const name = x.kind === 'class' ? `.${x.value}` : x.value;
    let alias = name;
    k++;
    if (t[k]?.kind === 'ident' && t[k].value === 'as' && k < fromAt) {
      const aliasTok = t[k + 1];
      if (
        !aliasTok ||
        k + 1 >= fromAt ||
        (aliasTok.kind !== 'ident' && aliasTok.kind !== 'class') ||
        (aliasTok.kind === 'class') !== name.startsWith('.') ||
        aliasTok.value.startsWith('$') !== name.startsWith('$')
      ) {
        return fail(
          `"as" needs a new ${name.startsWith('.') ? 'class' : name.startsWith('$') ? 'variable' : 'name'} after "${name}"`,
        );
      }
      alias = aliasTok.kind === 'class' ? `.${aliasTok.value}` : aliasTok.value;
      k += 2;
    }
    names.push([name, alias]);
  }
  if (t.length > fromAt + 2) {
    return fail(`Unexpected "${t[fromAt + 2].value}" after import path`);
  }
  if (!names.length) {
    return fail('Empty import list');
  }
  return { path: t[fromAt + 1].value, names };
}

/**
 * What an importer gets from `sub`: everything, or only exported names, or the
 * names a selective import asks for (renamed by `as`). Groups bring their
 * members, edges come along when both ends do, classes when something uses them.
 */
export function narrow(sub: Diagram, wanted: [string, string][] | undefined, fail: (msg: string) => void): Diagram {
  const exp = sub.exports;
  if (!wanted && !exp) {
    return sub;
  }
  const isOpen = (name: string) => !exp || exp.includes(name);
  const rename = new Map<string, string>();
  const names = new Set<string>();
  const panelIds = new Set(sub.panels.map((p) => p.id));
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
        fail(`no "${name}" to import${exp?.length ? ` (exports: ${exp.join(', ')})` : ''}`);
      } else if (!isOpen(name)) {
        fail(`"${name}" is not exported (exports: ${exp!.join(', ') || 'none'})`);
      } else {
        names.add(name);
        if (alias !== name) {
          rename.set(name, alias);
        }
      }
    }
  } else {
    for (const x of exp!) {
      names.add(x);
    }
  }

  const inPicked = (group: string | undefined): boolean => {
    for (let g = group; g; g = sub.groups.get(g)?.parent) {
      if (names.has(g)) {
        return true;
      }
    }
    return false;
  };
  const out = emptyDiagram();
  const id = (x: string) => rename.get(x)?.replace(/^\./, '') ?? x;
  const cls = (c: string) => rename.get(`.${c}`)?.slice(1) ?? c;
  const used = new Set<string>();
  for (const g of sub.groups.values()) {
    if (names.has(g.id) || inPicked(g.parent)) {
      out.groups.set(id(g.id), {
        ...g,
        id: id(g.id),
        parent: g.parent && out.groups.has(id(g.parent)) ? id(g.parent) : undefined,
        classes: g.classes?.map(cls),
      });
      g.classes?.forEach((c) => used.add(c));
    }
  }
  const picked = (node: string) => names.has(node) || inPicked(sub.nodes.get(node)?.group);
  for (const n of sub.nodes.values()) {
    if (picked(n.id)) {
      const group = n.group && out.groups.has(id(n.group)) ? id(n.group) : undefined;
      out.nodes.set(id(n.id), { ...n, id: id(n.id), group, classes: n.classes.map(cls) });
      n.classes.forEach((c) => used.add(c));
    }
  }
  for (const e of sub.edges) {
    if (picked(e.from) && picked(e.to)) {
      // a renamed end renames the key too, so layout lines address the new ids
      const key = id(e.from) + '->' + id(e.to) + (e.key.match(/#\d+$/)?.[0] ?? '');
      out.edges.push({ ...e, key, from: id(e.from), to: id(e.to), classes: e.classes?.map(cls) });
      e.classes?.forEach((c) => used.add(c));
    }
  }
  for (const p of sub.panels) {
    if (names.has(p.id)) {
      out.panels.push({ ...p, id: id(p.id) });
    }
  }
  // a picked component brings the classes its body names
  for (const [k, def] of Object.entries(sub.defs ?? {})) {
    if (names.has(k)) {
      for (const l of def.body) {
        for (const x of lex(l).tokens) {
          if (x.kind === 'class') {
            used.add(x.value);
          }
        }
      }
    }
  }
  // shared settings: all of them for a plain import, the named ones otherwise
  out.sharedSettings = (sub.sharedSettings ?? []).filter((k) => !wanted || names.has(k));
  for (const k of out.sharedSettings) {
    out.settings[k] = sub.settings[k];
  }
  for (const [c, props] of Object.entries(sub.classes)) {
    if (names.has(`.${c}`) || used.has(c)) {
      out.classes[cls(c)] = props;
    }
  }
  out.vars = {};
  for (const [k, v] of Object.entries(sub.vars ?? {})) {
    if (names.has(`$${k}`)) {
      out.vars[(rename.get(`$${k}`) ?? `$${k}`).slice(1)] = v;
    }
  }
  out.defs = {};
  for (const [k, v] of Object.entries(sub.defs ?? {})) {
    if (names.has(k)) {
      out.defs[rename.get(k) ?? k] = v;
    }
  }
  out.themes = sub.themes;
  return out;
}

/** `a->b` for the first edge between two nodes, then `a->b#2`, `a->b#3`, … */
export function edgeKey(edgeCount: Map<string, number>, from: string, to: string): string {
  const base = nthEdgeKey(from, to);
  const n = (edgeCount.get(base) ?? 0) + 1;
  edgeCount.set(base, n);
  return nthEdgeKey(from, to, n);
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
export const importFromAt = (t: Tok[]): number =>
  t.findIndex((x, k) => k > 1 && x.kind === 'ident' && x.value === 'from' && t[k + 1]?.kind === 'string');

/**
 * Merge an imported diagram into `d`. Things `d` already has keep their
 * values; imported declarations carry no source refs, so editors write
 * overrides into the importing file instead of the imported one.
 */
export function mergeDiagram(d: Diagram, sub: Diagram, edgeCount: Map<string, number>): void {
  // settings belong to their file; only shared ones (`export theme: …`) come along
  for (const k of sub.sharedSettings ?? []) {
    if (!(k in d.settings) && k in sub.settings) {
      d.settings[k] = sub.settings[k];
    }
  }
  for (const [c, props] of Object.entries(sub.classes)) {
    d.classes[c] = { ...props, ...d.classes[c] };
  }
  for (const g of sub.groups.values()) {
    if (!d.groups.has(g.id)) {
      d.groups.set(g.id, { ...g, props: { ...g.props }, ref: undefined, labelRef: undefined });
    }
  }
  for (const n of sub.nodes.values()) {
    const own = d.nodes.get(n.id);
    if (!own) {
      d.nodes.set(n.id, {
        ...n,
        props: { ...n.props },
        classes: [...n.classes],
        ref: undefined,
        labelRef: undefined,
        bodyLines: undefined,
      });
      continue;
    }
    if (own.implicit && !n.implicit) {
      own.label = n.label;
      own.implicit = false;
    }
    own.props = { ...n.props, ...own.props };
    for (const c of n.classes) {
      if (!own.classes.includes(c)) {
        own.classes.push(c);
      }
    }
    own.group ??= n.group;
    if (!own.body && n.body) {
      own.body = n.body;
    }
  }
  for (const e of sub.edges) {
    d.edges.push({ ...e, key: edgeKey(edgeCount, e.from, e.to), ref: undefined, labelRef: undefined });
  }
  for (const p of sub.panels) {
    d.panels.push({ ...p, lines: undefined, ref: undefined, labelRef: undefined });
  }
  for (const [k, v] of Object.entries(sub.data ?? {})) {
    if (!(k in (d.data ??= {}))) {
      d.data[k] = v;
    }
  }
  if (sub.layout.ranks?.length) {
    (d.layout.ranks ??= []).push(...sub.layout.ranks);
  }
  if (sub.layout.aligns?.length) {
    (d.layout.aligns ??= []).push(...sub.layout.aligns);
  }
  for (const [k, v] of Object.entries(sub.vars ?? {})) {
    (d.vars ??= {})[k] ??= v;
  }
  for (const [k, v] of Object.entries(sub.defs ?? {})) {
    (d.defs ??= {})[k] ??= v;
  }
  for (const [k, v] of Object.entries(sub.themes ?? {})) {
    (d.themes ??= table({}))[k] ??= v;
  }
}
