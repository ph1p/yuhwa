/**
 * JSON → yuhwa source.
 *
 * For programs and tool-calling models that prefer structured data. The JSON
 * is turned into regular yuhwa text, so the editor, the layout block and
 * all diagnostics work the same way.
 *
 * {
 *   "title": "Checkout", "direction": "right", "theme": "paper",
 *   "classes": { "svc": { "color": "blue" } },
 *   "groups": [{ "id": "core", "label": "Core", "color": "blue" }],
 *   "nodes": [{ "id": "api", "label": "API", "group": "core", "class": "svc", "shape": "pill" }],
 *   "edges": [{ "from": "api", "to": ["db", "cache"], "label": "SQL", "arrow": "-->", "flow": true }]
 * }
 *
 * Any key that is not structural is a prop. Settings may also go in "settings".
 */
import { quote, serializeProps } from '../core/lex.ts';

type Scalar = string | number | boolean;
type PropBag = Record<string, unknown>;

export interface DiagramJSON {
  title?: string;
  direction?: 'right' | 'down' | 'left' | 'up';
  theme?: string;
  settings?: Record<string, Scalar>;
  classes?: Record<string, Record<string, Scalar>>;
  groups?: ({ id: string; label?: string; parent?: string; class?: string | string[] } & PropBag)[];
  nodes?: ({
    id: string;
    label?: string;
    group?: string;
    class?: string | string[];
    body?: string | string[];
  } & PropBag)[];
  edges?: ({
    from: string | string[];
    to: string | string[];
    label?: string;
    arrow?: string;
    class?: string | string[];
  } & PropBag)[];
}

export interface JsonResult {
  source: string;
  errors: string[];
}

const ARROWS = new Set(['->', '-->', '..>', '=>', '<->', '<-->', '<..>', '<=>', '--', '==']);
const ID_RE = /^[\p{L}_][\p{L}\p{N}_]*(?:-[\p{L}\p{N}_]+)*$/u;
const CLASS_RE = /^[\p{L}_][\p{L}\p{N}_-]*$/u;
const KEY_RE = /^[\p{L}_][\p{L}\p{N}_-]*$/u;
const q = quote;

// keys and class names go into the source as they are: anything that is not a
// plain name could end the statement and start another, so it is reported instead
function props(bag: PropBag, skip: string[], errors: string[]): string {
  const p: Record<string, string> = {};
  for (const [k, v] of Object.entries(bag)) {
    if (skip.includes(k) || v === undefined || v === null) {
      continue;
    }
    if (!KEY_RE.test(k)) {
      errors.push(`prop name ${JSON.stringify(k)} must use only letters, digits, "_" and "-"`);
      continue;
    }
    p[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  const s = serializeProps(p);
  return s ? ` [${s}]` : '';
}

const isObj = (v: unknown): v is PropBag => !!v && typeof v === 'object' && !Array.isArray(v);
const classes = (c: unknown, errors: string[]) =>
  (Array.isArray(c) ? c : c ? [c] : [])
    .filter(
      (x) =>
        (typeof x === 'string' && CLASS_RE.test(x)) ||
        (errors.push(`class name ${JSON.stringify(x)} is not a valid name`), false),
    )
    .map((x) => ` .${x}`)
    .join('');
const list = (v: string | string[]) => (Array.isArray(v) ? v : [v]);

export function fromJSON(input: DiagramJSON | string): JsonResult {
  const errors: string[] = [];
  let j: DiagramJSON;
  try {
    j = typeof input === 'string' ? JSON.parse(input) : input;
  } catch (e) {
    return { source: '', errors: [`Invalid JSON: ${(e as Error).message}`] };
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) {
    return { source: '', errors: ['JSON diagram must be an object'] };
  }

  /** `j[key]` when it is an array of objects; anything else is reported and skipped */
  const items = <T>(key: 'groups' | 'nodes' | 'edges'): T[] => {
    const v: unknown = j[key];
    if (v === undefined || v === null) {
      return [];
    }
    if (!Array.isArray(v)) {
      return (errors.push(`"${key}" must be an array`), []);
    }
    return v.filter((x, i) => isObj(x) || (errors.push(`${key}[${i}] must be an object`), false));
  };
  const bag = (key: 'settings' | 'classes'): PropBag => {
    const v: unknown = j[key];
    if (v === undefined || v === null || isObj(v)) {
      return v ?? {};
    }
    errors.push(`"${key}" must be an object`);
    return {};
  };

  const out: string[] = [];
  const settings: Record<string, unknown> = { ...bag('settings') };
  for (const k of ['title', 'direction', 'theme'] as const) {
    if (j[k] !== undefined) {
      settings[k] = j[k];
    }
  }
  for (const [k, v] of Object.entries(settings)) {
    if (!KEY_RE.test(k)) {
      errors.push(`setting name ${JSON.stringify(k)} must use only letters, digits, "_" and "-"`);
    } else {
      out.push(`${k}: ${/[\n\r"'{}]|\s\/\/|^\s|\s$/.test(String(v)) ? q(String(v)) : String(v)}`);
    }
  }
  if (out.length) {
    out.push('');
  }

  const classDefs = Object.entries(bag('classes'));
  for (const [name, p] of classDefs) {
    if (!CLASS_RE.test(name)) {
      errors.push(`class name ${JSON.stringify(name)} is not a valid name`);
    } else if (isObj(p)) {
      out.push(`.${name}${props(p, [], errors)}`);
    } else {
      errors.push(`class "${name}" must be an object of props`);
    }
  }
  if (classDefs.length) {
    out.push('');
  }

  const checkId = (id: unknown, what: string): id is string => {
    if (typeof id === 'string' && ID_RE.test(id)) {
      return true;
    }
    errors.push(`${what} id ${JSON.stringify(id)} must start with a letter and use only letters, digits, "_" and "-"`);
    return false;
  };

  const nodeLine = (n: NonNullable<DiagramJSON['nodes']>[number], pad: string) => {
    const head = `${n.id}${n.label !== undefined ? ' ' + q(String(n.label)) : ''}${classes(n.class, errors)}${props(n, ['id', 'label', 'group', 'class', 'body'], errors)}`;
    const body = n.body === undefined ? [] : Array.isArray(n.body) ? n.body.map(String) : String(n.body).split('\n');
    if (!body.length) {
      return pad + head;
    }
    if (body.some((l) => l.trim() === '}')) {
      errors.push(`node "${n.id}" body must not contain a line that is only "}"`);
    }
    return [`${pad}${head} {`, ...body.filter((l) => l.trim() !== '}').map((l) => `${pad}  ${l}`), `${pad}}`].join(
      '\n',
    );
  };

  type Group = NonNullable<DiagramJSON['groups']>[number];
  type Node = NonNullable<DiagramJSON['nodes']>[number];
  type Edge = NonNullable<DiagramJSON['edges']>[number];
  const groups = items<Group>('groups').filter((g) => checkId(g.id, 'group'));
  const groupIds = new Set(groups.map((g) => g.id));
  const nodes = items<Node>('nodes').filter((n) => checkId(n.id, 'node'));
  for (const n of nodes) {
    if (n.group && !groupIds.has(n.group) && checkId(n.group, 'group')) {
      (groups.push({ id: n.group }), groupIds.add(n.group));
    }
  }

  const emitGroup = (gid: string | undefined, depth: number) => {
    const pad = '  '.repeat(depth);
    for (const n of nodes.filter((x) => (x.group || undefined) === gid)) {
      out.push(nodeLine(n, pad));
    }
    for (const g of groups.filter((x) => (x.parent || undefined) === gid)) {
      out.push(
        `${pad}group ${g.id}${g.label !== undefined ? ' ' + q(String(g.label)) : ''}${classes(g.class, errors)}${props(g, ['id', 'label', 'parent', 'class'], errors)} {`,
      );
      emitGroup(g.id, depth + 1);
      out.push(`${pad}}`);
    }
  };
  for (const g of groups) {
    if (g.parent && !groupIds.has(g.parent)) {
      errors.push(`group "${g.id}" has unknown parent "${g.parent}"`);
    }
  }
  emitGroup(undefined, 0);
  if (nodes.length || groups.length) {
    out.push('');
  }

  for (const e of items<Edge>('edges')) {
    if (e.from === undefined || e.to === undefined) {
      errors.push(`edge ${JSON.stringify(e)} needs "from" and "to"`);
      continue;
    }
    const from = list(e.from).filter((x) => checkId(x, 'edge.from'));
    const to = list(e.to).filter((x) => checkId(x, 'edge.to'));
    if (!from.length || !to.length) {
      continue;
    }
    const arrow = e.arrow ?? '->';
    if (!ARROWS.has(arrow)) {
      errors.push(`edge arrow "${arrow}" must be one of ${[...ARROWS].join(' ')}`);
    }
    const tail = `${e.label !== undefined ? ' ' + q(String(e.label)) : ''}${classes(e.class, errors)}${props(e, ['from', 'to', 'label', 'arrow', 'class'], errors)}`;
    out.push(`${from.join(', ')} ${ARROWS.has(arrow) ? arrow : '->'} ${to.join(', ')}${tail ? ':' + tail : ''}`);
  }
  return { source: out.join('\n').replace(/\n+$/, '') + '\n', errors };
}
