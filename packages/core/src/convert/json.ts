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
import { settingValue } from './mermaid/util.ts';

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

// keys and class names go into the source as they are: anything that is not a
// plain name could end the statement and start another, so it is reported instead
function props(bag: PropBag, skip: string[], errors: string[]) {
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(bag)) {
    if (skip.includes(key) || value === undefined || value === null) {
      continue;
    }
    if (!KEY_RE.test(key)) {
      errors.push(`prop name ${JSON.stringify(key)} must use only letters, digits, "_" and "-"`);
      continue;
    }
    values[key] = typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  const serialized = serializeProps(values);
  return serialized ? ` [${serialized}]` : '';
}

const isObj = (value: unknown): value is PropBag => !!value && typeof value === 'object' && !Array.isArray(value);
const classes = (value: unknown, errors: string[]) =>
  (Array.isArray(value) ? value : value ? [value] : [])
    .filter(
      (name) =>
        (typeof name === 'string' && CLASS_RE.test(name)) ||
        (errors.push(`class name ${JSON.stringify(name)} is not a valid name`), false),
    )
    .map((name) => ` .${name}`)
    .join('');
const list = (value: string | string[]) => (Array.isArray(value) ? value : [value]);

export function fromJSON(input: DiagramJSON | string): JsonResult {
  const errors: string[] = [];
  let json: DiagramJSON;
  try {
    json = typeof input === 'string' ? JSON.parse(input) : input;
  } catch (error) {
    return { source: '', errors: [`Invalid JSON: ${(error as Error).message}`] };
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { source: '', errors: ['JSON diagram must be an object'] };
  }

  /** `json[key]` when it is an array of objects; anything else is reported and skipped */
  const items = <T>(key: 'groups' | 'nodes' | 'edges'): T[] => {
    const value: unknown = json[key];
    if (value === undefined || value === null) {
      return [];
    }
    if (!Array.isArray(value)) {
      return (errors.push(`"${key}" must be an array`), []);
    }
    return value.filter((item, index) => isObj(item) || (errors.push(`${key}[${index}] must be an object`), false));
  };
  const bag = (key: 'settings' | 'classes'): PropBag => {
    const value: unknown = json[key];
    if (value === undefined || value === null || isObj(value)) {
      return value ?? {};
    }
    errors.push(`"${key}" must be an object`);
    return {};
  };

  const out: string[] = [];
  const settings = { ...bag('settings') };
  for (const key of ['title', 'direction', 'theme'] as const) {
    if (json[key] !== undefined) {
      settings[key] = json[key];
    }
  }
  for (const [key, value] of Object.entries(settings)) {
    if (!KEY_RE.test(key)) {
      errors.push(`setting name ${JSON.stringify(key)} must use only letters, digits, "_" and "-"`);
    } else if (typeof value === 'object' && value !== null) {
      errors.push(`setting "${key}" must be a string, number or boolean`);
    } else {
      out.push(`${key}: ${settingValue(String(value))}`);
    }
  }
  if (out.length) {
    out.push('');
  }

  const classDefs = Object.entries(bag('classes'));
  for (const [name, classProps] of classDefs) {
    if (!CLASS_RE.test(name)) {
      errors.push(`class name ${JSON.stringify(name)} is not a valid name`);
    } else if (isObj(classProps)) {
      out.push(`.${name}${props(classProps, [], errors)}`);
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

  type Group = NonNullable<DiagramJSON['groups']>[number];
  type Node = NonNullable<DiagramJSON['nodes']>[number];
  type Edge = NonNullable<DiagramJSON['edges']>[number];

  const nodeLine = (node: Node, pad: string) => {
    const head = `${node.id}${node.label !== undefined ? ' ' + quote(String(node.label)) : ''}${classes(node.class, errors)}${props(node, ['id', 'label', 'group', 'class', 'body'], errors)}`;
    const body =
      node.body === undefined ? [] : Array.isArray(node.body) ? node.body.map(String) : String(node.body).split('\n');
    if (!body.length) {
      return pad + head;
    }
    if (body.some((line) => line.trim() === '}')) {
      errors.push(`node "${node.id}" body must not contain a line that is only "}"`);
    }
    return [
      `${pad}${head} {`,
      ...body.filter((line) => line.trim() !== '}').map((line) => `${pad}  ${line}`),
      `${pad}}`,
    ].join('\n');
  };

  const groupIds = new Set<string>();
  const groups = items<Group>('groups').filter((group) => {
    if (!checkId(group.id, 'group')) {
      return false;
    }
    if (groupIds.has(group.id)) {
      errors.push(`group "${group.id}" is declared twice; the second was skipped`);
      return false;
    }
    groupIds.add(group.id);
    return true;
  });
  const nodes = items<Node>('nodes').filter((node) => checkId(node.id, 'node'));
  for (const node of nodes) {
    if (node.group && !groupIds.has(node.group) && checkId(node.group, 'group')) {
      (groups.push({ id: node.group }), groupIds.add(node.group));
    }
  }

  const emitted = new Set<string>();
  const emitGroup = (groupId: string | undefined, depth: number) => {
    const pad = '  '.repeat(depth);
    for (const node of nodes.filter((candidate) => (candidate.group || undefined) === groupId)) {
      out.push(nodeLine(node, pad));
    }
    for (const group of groups.filter((candidate) => (candidate.parent || undefined) === groupId)) {
      out.push(
        `${pad}group ${group.id}${group.label !== undefined ? ' ' + quote(String(group.label)) : ''}${classes(group.class, errors)}${props(group, ['id', 'label', 'parent', 'class'], errors)} {`,
      );
      emitted.add(group.id);
      emitGroup(group.id, depth + 1);
      out.push(`${pad}}`);
    }
  };
  for (const group of groups) {
    if (group.parent && !groupIds.has(group.parent)) {
      errors.push(`group "${group.id}" has unknown parent "${group.parent}"`);
    }
  }
  emitGroup(undefined, 0);
  // a group whose parents loop back round is never reached from the top level
  const parentOf = new Map(groups.map((group) => [group.id, group.parent || undefined]));
  for (const group of groups.filter((candidate) => !emitted.has(candidate.id))) {
    const seen = new Set<string>();
    let current: string | undefined = group.id;
    while (current !== undefined && groupIds.has(current) && !seen.has(current)) {
      seen.add(current);
      current = parentOf.get(current);
    }
    if (current !== undefined && seen.has(current)) {
      errors.push(`group "${group.id}" is nested in itself through "parent"; it was skipped with its nodes`);
    }
  }
  if (nodes.length || groups.length) {
    out.push('');
  }

  for (const edge of items<Edge>('edges')) {
    if (edge.from === undefined || edge.to === undefined || !list(edge.from).length || !list(edge.to).length) {
      errors.push(`edge ${JSON.stringify(edge)} needs "from" and "to"`);
      continue;
    }
    const from = list(edge.from).filter((id) => checkId(id, 'edge.from'));
    const to = list(edge.to).filter((id) => checkId(id, 'edge.to'));
    if (!from.length || !to.length) {
      continue;
    }
    const arrow = edge.arrow ?? '->';
    if (!ARROWS.has(arrow)) {
      errors.push(`edge arrow "${arrow}" must be one of ${[...ARROWS].join(' ')}`);
    }
    const tail = `${edge.label !== undefined ? ' ' + quote(String(edge.label)) : ''}${classes(edge.class, errors)}${props(edge, ['from', 'to', 'label', 'arrow', 'class'], errors)}`;
    out.push(`${from.join(', ')} ${ARROWS.has(arrow) ? arrow : '->'} ${to.join(', ')}${tail ? ':' + tail : ''}`);
  }
  return { source: out.join('\n').replace(/\n+$/, '') + '\n', errors };
}
