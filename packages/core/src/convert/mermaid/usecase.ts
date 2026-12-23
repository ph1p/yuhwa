/**
 * Mermaid `usecase-beta` → yuhwa actors, use cases and system boundaries.
 *
 * Actors use the `actor` shape, use cases are ellipses (or boxes for
 * `Id[Label]`), a `systemBoundary … end` becomes a group. Include and extend
 * become dashed edges labelled «include» and «extend», generalisation an
 * open-headed arrow. Notes become note nodes on a dotted line, JSON tables
 * become cards.
 */
import { words } from '../../core/lex.ts';
import { type GEdge, type GGroup, type GNode, Graph, joinOpen, metaOf } from './graph.ts';
import {
  type Converter,
  type Ctx,
  type Line,
  DIRECTION_RE,
  DIRECTIONS,
  cleanLabel,
  labelInside,
  quote,
  readLines,
  titleOf,
} from './util.ts';

const ID = String.raw`[A-Za-z0-9_]+`;
const LABEL = String.raw`\(${labelInside(String.raw`\)`)}\)|\[${labelInside(String.raw`\]`)}\]`;
/** an id with an optional label, metadata, stereotype and classes */
const ENTITY = String.raw`(${ID}|"[^"]*")(?:${LABEL})?(?:@\{([^}]*)\})?(?:\s*<<([^>]+)>>)?(?:\s*:::([\w-]+(?:,[\w-]+)*))?`;

const ENTITY_RE = new RegExp(`^${ENTITY}$`);
const ACTOR_RE = new RegExp(`^actor\\s+${ENTITY}$`);
const BOUNDARY_RE = new RegExp(`^systemBoundary\\s+${ENTITY}$`);
const META_RE = new RegExp(`^(${ID})@\\{(.*)\\}$`, 's');
const NOTE_RE = new RegExp(`^note\\s+for\\s+(${ID})\\s+("[^]*")$`);
const JSON_RE = new RegExp(`^json\\s+(${ID})@(\\{.*\\})\\s*(?::::([\\w-]+(?:,[\\w-]+)*))?$`, 's');
/** `A <op> B` with an optional edge id before the operator */
const REL_RE = new RegExp(`^(${ENTITY})\\s+(?:(${ID})@)?(${words()})\\s+(${ENTITY})$`);

const CLASSES: Record<string, string> = {
  'uc-actor': '[shape: actor, stroke: #475569]',
  'uc-case': '[shape: ellipse]',
  'uc-rect': '[shape: box]',
  'uc-note': '[shape: note]',
  'uc-json': '[caps]',
  'uc-boundary': '[fill: none]',
};

interface Op {
  arrow: string;
  label?: string;
  props: string[];
  swap?: boolean;
  /** include, extend, generalisation: the ends must be use cases or alike */
  uml?: boolean;
}

/** the relationship operator between the two ends */
function operator(op: string): Op | undefined {
  let match = op.match(/^\.\.>\s*:\s*(include|extend)$/);
  if (match) {
    return { arrow: '-->', label: `«${match[1]}»`, props: [], uml: true };
  }
  if (op === '--|>') {
    return { arrow: '->', props: ['head: open'], uml: true };
  }
  const ends: Record<string, string[]> = {
    '--o': ['head: dot'],
    'o--': ['tail: dot'],
    '--x': ['head: bar'],
    'x--': ['tail: bar'],
  };
  if (ends[op]) {
    return { arrow: '--', props: ends[op] };
  }
  match = op.match(/^--\s*("[^"]*")\s*(-{2,})>$/);
  if (match) {
    return { arrow: '->', label: cleanLabel(match[1]), props: length(match[2].length) };
  }
  match = op.match(/^(<?)(-{2,})(>?)$/);
  if (match && !(match[1] && match[3])) {
    return { arrow: match[1] || match[3] ? '->' : '--', props: length(match[2].length), swap: Boolean(match[1]) };
  }
  return undefined;
}

/** `--->` asks for one more rank than `-->` */
const length = (dashes: number): string[] => (dashes > 2 ? [`length: ${dashes - 1}`] : []);

export const usecase: Converter = (lines, ctx) => {
  const graph = new Graph();
  graph.settings.push('direction: right');
  if (ctx.title) {
    graph.settings.unshift(`title: ${quote(ctx.title)}`);
  }
  const edgeIds = new Map<string, GEdge>();
  let boundary: GGroup | undefined;
  let notes = 0;

  const tag = (target: GNode | GGroup, cls: string) => {
    if (!target.classes.includes(cls)) {
      target.classes.unshift(cls);
    }
  };

  /** metadata on an actor, use case or boundary */
  const meta = (target: GNode | GGroup, body: string, line: Line) => {
    for (const [key, value] of metaOf(body)) {
      if (key === 'type' && value === 'package') {
        ctx.warnOnce('uc-package', line.line, 'package boundaries are drawn without their title tab');
      } else if (key === 'type' && value === 'rect') {
        // the default boundary
      } else if (key === 'type') {
        ctx.warnOnce(`uc-type:${value}`, line.line, `actor type "${value}" is drawn as a plain actor`);
      } else if (key === 'business') {
        ctx.warnOnce('uc-business', line.line, 'business actors and use cases are drawn as plain ones');
      } else if (key === 'icon') {
        ctx.warnOnce('uc-icon', line.line, 'actor icons have no equivalent and were dropped');
      } else {
        ctx.warn(line.line, `metadata "${key}" has no equivalent and was skipped`);
      }
    }
  };

  /** declares (or refines) an actor or use case from an ENTITY match */
  const entity = (match: RegExpMatchArray, line: Line, actor = false, offset = 1) => {
    const [raw, round, square, body, stereo, classes] = match.slice(offset, offset + 6);
    const quoted = raw.startsWith('"');
    const name = quoted ? cleanLabel(raw).replace(/\W/g, '_') : raw;
    const known = graph.has(name);
    const node = graph.node(name, known ? undefined : boundary?.id);
    if (known && boundary && !node.group) {
      node.group = boundary.id;
    }
    if (actor) {
      node.classes = node.classes.filter((className) => !className.startsWith('uc-'));
      tag(node, 'uc-actor');
    } else if (square !== undefined) {
      tag(node, 'uc-rect');
    } else if (!node.classes.some((className) => className.startsWith('uc-'))) {
      tag(node, 'uc-case');
    }
    const label = round ?? square ?? (quoted ? raw : undefined);
    if (label !== undefined) {
      node.label = cleanLabel(label);
    } else {
      node.label ??= name;
    }
    if (body) {
      meta(node, body, line);
    }
    if (stereo) {
      node.props.push(`sub: ${quote(`«${stereo.trim()}»`)}`);
    }
    if (classes) {
      node.classes.push(...classes.split(','));
    }
    return node;
  };

  const read = (line: Line) => {
    const text = line.text;
    if (text === 'end') {
      if (!boundary) {
        ctx.warn(line.line, 'unmatched "end" was skipped');
      }
      boundary = undefined;
      return true;
    }
    const title = titleOf(text);
    if (title !== undefined) {
      graph.settings.unshift(`title: ${quote(title)}`);
      return true;
    }
    const dir = text.match(DIRECTION_RE);
    if (dir) {
      graph.settings[graph.settings.findIndex((setting) => setting.startsWith('direction:'))] =
        `direction: ${DIRECTIONS[dir[1].toUpperCase()]}`;
      return true;
    }
    const actor = text.match(ACTOR_RE);
    if (actor) {
      entity(actor, line, true);
      return true;
    }
    const system = text.match(BOUNDARY_RE);
    if (system) {
      if (boundary) {
        ctx.warn(line.line, 'boundaries do not nest; this one was read at the top level');
      }
      const [, raw, round, square, body, stereo, classes] = system;
      const quoted = raw.startsWith('"');
      const group = graph.group(quoted ? cleanLabel(raw).replace(/\W/g, '_') : raw);
      const label = round ?? square ?? (quoted ? raw : undefined);
      group.label = label !== undefined ? cleanLabel(label) : group.id;
      tag(group, 'uc-boundary');
      if (body) {
        meta(group, body, line);
      }
      if (stereo) {
        ctx.warn(line.line, 'boundary stereotypes are skipped');
      }
      if (classes) {
        group.classes.push(...classes.split(','));
      }
      boundary = group;
      return true;
    }
    const note = text.match(NOTE_RE);
    if (note) {
      const id = `note${++notes}`;
      const node = graph.node(id);
      node.label = cleanLabel(note[2]);
      tag(node, 'uc-note');
      if (!graph.has(note[1])) {
        entity(note[1].match(ENTITY_RE)!, line);
      }
      graph.edge(id, graph.id(note[1]), '--', undefined, ['dotted']);
      return true;
    }
    const json = text.match(JSON_RE);
    if (json) {
      jsonCard(graph, json, line, ctx);
      return true;
    }
    const metaLine = text.match(META_RE);
    if (metaLine) {
      const [, id, body] = metaLine;
      const edge = edgeIds.get(id);
      if (edge) {
        const metadata = metaOf(body);
        const animate = metadata.get('animate') ?? (metadata.has('animation') ? 'true' : undefined);
        if (animate === 'true') {
          edge.props.push('flow');
        }
        return true;
      }
      const target = graph.groups.get(graph.id(id)) ?? (graph.has(id) ? graph.node(id) : undefined);
      if (!target) {
        ctx.warn(line.line, `metadata for unknown "${id}" was skipped`);
        return true;
      }
      meta(target, body, line);
      return true;
    }
    const relation = text.match(REL_RE);
    const op = relation && operator(relation[9]);
    if (relation && op) {
      if (boundary) {
        ctx.warn(line.line, 'relationships belong at the top level; this one was read there');
      }
      const was = boundary;
      boundary = undefined;
      let from = entity(relation, line, false, 2);
      let to = entity(relation, line, false, 11);
      boundary = was;
      if (op.swap) {
        [from, to] = [to, from];
      }
      const edge = graph.edge(from.id, to.id, op.arrow, op.label, [...op.props]);
      if (relation[8]) {
        edgeIds.set(relation[8], edge);
      }
      return true;
    }
    if (/^(classDef|class|style)\s/.test(text)) {
      const style = text.match(/^style\s+(\S+)/);
      if (style && edgeIds.has(style[1])) {
        ctx.warnOnce('uc-edge-style', line.line, 'styles on edges are skipped');
        return true;
      }
      return graph.styling(line, ctx);
    }
    const plain = text.match(ENTITY_RE);
    if (plain) {
      entity(plain, line);
      return true;
    }
    return false;
  };

  readLines({ lines: joinOpen(lines), index: 0 }, ctx, read);
  if (boundary) {
    ctx.warn(lines.at(-1)?.line ?? 1, `boundary "${boundary.label}" was not closed with "end"`);
  }
  return graph.emit(CLASSES, 'before');
};

/** `json id@{ … }` → a card with one `path || value` line per leaf */
function jsonCard(graph: Graph, match: RegExpMatchArray, line: Line, ctx: Ctx) {
  const [, id, body, classes] = match;
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    ctx.warn(line.line, `json "${id}" is not valid JSON and was skipped`);
    return;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    ctx.warn(line.line, `json "${id}" must be an object and was skipped`);
    return;
  }
  const rows: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (value && typeof value === 'object') {
      const entries = Array.isArray(value)
        ? value.map((item, index) => [`[${index}]`, item] as const)
        : Object.entries(value);
      if (!entries.length) {
        rows.push(`${path} || ${Array.isArray(value) ? '[]' : '{}'}`);
      }
      for (const [key, item] of entries) {
        walk(item, Array.isArray(value) ? `${path}${key}` : path ? `${path}.${key}` : key);
      }
    } else {
      rows.push(`${path} || ${typeof value === 'string' ? value : JSON.stringify(value)}`);
    }
  };
  walk(data, '');
  const node = graph.node(id);
  node.label = id;
  node.classes.push('uc-json', ...(classes ? classes.split(',') : []));
  node.body.push(...rows);
}
