/**
 * Mermaid `usecase-beta` → yuhwa actors, use cases and system boundaries.
 *
 * Actors use the `actor` shape, use cases are ellipses (or boxes for
 * `Id[Label]`), a `systemBoundary … end` becomes a group. Include and extend
 * become dashed edges labelled «include» and «extend», generalisation an
 * open-headed arrow. Notes become note nodes on a dotted line, JSON tables
 * become cards.
 */
import { type GEdge, type GGroup, type GNode, Graph, joinOpen, metaOf } from './graph.ts';
import {
  type Converter,
  type Ctx,
  type Line,
  DIRECTION_RE,
  DIRECTIONS,
  cleanLabel,
  q,
  readLines,
  titleOf,
} from './util.ts';

const ID = String.raw`[A-Za-z0-9_]+`;
const LABEL = String.raw`\(\s*("[^"]*"|[^)]*)\s*\)|\[\s*("[^"]*"|[^\]]*)\s*\]`;
/** an id with an optional label, metadata, stereotype and classes */
const ENTITY = String.raw`(${ID}|"[^"]*")(?:${LABEL})?(?:@\{([^}]*)\})?\s*(?:<<([^>]+)>>)?\s*(?::::([\w-]+(?:,[\w-]+)*))?`;

const ENTITY_RE = new RegExp(`^${ENTITY}$`);
const ACTOR_RE = new RegExp(`^actor\\s+${ENTITY}$`);
const BOUNDARY_RE = new RegExp(`^systemBoundary\\s+${ENTITY}$`);
const META_RE = new RegExp(`^(${ID})@\\{(.*)\\}$`, 's');
const NOTE_RE = new RegExp(`^note\\s+for\\s+(${ID})\\s+("[^]*")$`);
const JSON_RE = new RegExp(`^json\\s+(${ID})@(\\{.*\\})\\s*(?::::([\\w-]+(?:,[\\w-]+)*))?$`, 's');
/** `A <op> B` with an optional edge id before the operator */
const REL_RE = new RegExp(`^(${ENTITY})\\s+(?:(${ID})@)?(\\S.*?)\\s+(${ENTITY})$`);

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
  let m = op.match(/^\.\.>\s*:\s*(include|extend)$/);
  if (m) {
    return { arrow: '-->', label: `«${m[1]}»`, props: [], uml: true };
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
  m = op.match(/^--\s*("[^"]*")\s*(-{2,})>$/);
  if (m) {
    return { arrow: '->', label: cleanLabel(m[1]), props: length(m[2].length) };
  }
  m = op.match(/^(<?)(-{2,})(>?)$/);
  if (m && !(m[1] && m[3])) {
    return { arrow: m[1] || m[3] ? '->' : '--', props: length(m[2].length), swap: Boolean(m[1]) };
  }
  return undefined;
}

/** `--->` asks for one more rank than `-->` */
const length = (dashes: number): string[] => (dashes > 2 ? [`length: ${dashes - 1}`] : []);

export const usecase: Converter = (lines, ctx) => {
  const g = new Graph();
  g.settings.push('direction: right');
  if (ctx.title) {
    g.settings.unshift(`title: ${q(ctx.title)}`);
  }
  const edgeIds = new Map<string, GEdge>();
  let boundary: GGroup | undefined;
  let notes = 0;

  const tag = (n: GNode | GGroup, cls: string) => {
    if (!n.classes.includes(cls)) {
      n.classes.unshift(cls);
    }
  };

  /** metadata on an actor, use case or boundary */
  const meta = (n: GNode | GGroup, body: string, l: Line) => {
    for (const [key, value] of metaOf(body)) {
      if (key === 'type' && value === 'package') {
        ctx.warnOnce('uc-package', l.line, 'package boundaries are drawn without their title tab');
      } else if (key === 'type' && value === 'rect') {
        // the default boundary
      } else if (key === 'type') {
        ctx.warnOnce(`uc-type:${value}`, l.line, `actor type "${value}" is drawn as a plain actor`);
      } else if (key === 'business') {
        ctx.warnOnce('uc-business', l.line, 'business actors and use cases are drawn as plain ones');
      } else if (key === 'icon') {
        ctx.warnOnce('uc-icon', l.line, 'actor icons have no equivalent and were dropped');
      } else {
        ctx.warn(l.line, `metadata "${key}" has no equivalent and was skipped`);
      }
    }
  };

  /** declares (or refines) an actor or use case from an ENTITY match */
  const entity = (m: RegExpMatchArray, l: Line, actor = false, offset = 1): GNode => {
    const [raw, round, square, body, stereo, classes] = m.slice(offset, offset + 6);
    const quoted = raw.startsWith('"');
    const name = quoted ? cleanLabel(raw).replace(/\W/g, '_') : raw;
    const known = g.has(name);
    const n = g.node(name, known ? undefined : boundary?.id);
    if (known && boundary && !n.group) {
      n.group = boundary.id;
    }
    if (actor) {
      n.classes = n.classes.filter((c) => !c.startsWith('uc-'));
      tag(n, 'uc-actor');
    } else if (square !== undefined) {
      tag(n, 'uc-rect');
    } else if (!n.classes.some((c) => c.startsWith('uc-'))) {
      tag(n, 'uc-case');
    }
    const label = round ?? square ?? (quoted ? raw : undefined);
    if (label !== undefined) {
      n.label = cleanLabel(label);
    } else {
      n.label ??= name;
    }
    if (body) {
      meta(n, body, l);
    }
    if (stereo) {
      n.props.push(`sub: ${q(`«${stereo.trim()}»`)}`);
    }
    if (classes) {
      n.classes.push(...classes.split(','));
    }
    return n;
  };

  const read = (l: Line): boolean => {
    const text = l.text;
    if (text === 'end') {
      if (!boundary) {
        ctx.warn(l.line, 'unmatched "end" was skipped');
      }
      boundary = undefined;
      return true;
    }
    const title = titleOf(text);
    if (title !== undefined) {
      g.settings.unshift(`title: ${q(title)}`);
      return true;
    }
    const dir = text.match(DIRECTION_RE);
    if (dir) {
      g.settings[g.settings.findIndex((s) => s.startsWith('direction:'))] =
        `direction: ${DIRECTIONS[dir[1].toUpperCase()]}`;
      return true;
    }
    const actor = text.match(ACTOR_RE);
    if (actor) {
      entity(actor, l, true);
      return true;
    }
    const sys = text.match(BOUNDARY_RE);
    if (sys) {
      if (boundary) {
        ctx.warn(l.line, 'boundaries do not nest; this one was read at the top level');
      }
      const [, raw, round, square, body, stereo, classes] = sys;
      const quoted = raw.startsWith('"');
      const grp = g.group(quoted ? cleanLabel(raw).replace(/\W/g, '_') : raw);
      const label = round ?? square ?? (quoted ? raw : undefined);
      grp.label = label !== undefined ? cleanLabel(label) : grp.id;
      tag(grp, 'uc-boundary');
      if (body) {
        meta(grp, body, l);
      }
      if (stereo) {
        ctx.warn(l.line, 'boundary stereotypes are skipped');
      }
      if (classes) {
        grp.classes.push(...classes.split(','));
      }
      boundary = grp;
      return true;
    }
    const note = text.match(NOTE_RE);
    if (note) {
      const id = `note${++notes}`;
      const n = g.node(id);
      n.label = cleanLabel(note[2]);
      tag(n, 'uc-note');
      if (!g.has(note[1])) {
        entity(note[1].match(ENTITY_RE)!, l);
      }
      g.edge(id, g.id(note[1]), '--', undefined, ['dotted']);
      return true;
    }
    const json = text.match(JSON_RE);
    if (json) {
      jsonCard(g, json, l, ctx);
      return true;
    }
    const metaLine = text.match(META_RE);
    if (metaLine) {
      const [, id, body] = metaLine;
      const edge = edgeIds.get(id);
      if (edge) {
        const m = metaOf(body);
        const animate = m.get('animate') ?? (m.has('animation') ? 'true' : undefined);
        if (animate === 'true') {
          edge.props.push('animate');
        }
        return true;
      }
      const target = g.groups.get(g.id(id)) ?? (g.has(id) ? g.node(id) : undefined);
      if (!target) {
        ctx.warn(l.line, `metadata for unknown "${id}" was skipped`);
        return true;
      }
      meta(target, body, l);
      return true;
    }
    const rel = text.match(REL_RE);
    const op = rel && operator(rel[9]);
    if (rel && op) {
      if (boundary) {
        ctx.warn(l.line, 'relationships belong at the top level; this one was read there');
      }
      const was = boundary;
      boundary = undefined;
      let a = entity(rel, l, false, 2);
      let b = entity(rel, l, false, 11);
      boundary = was;
      if (op.swap) {
        [a, b] = [b, a];
      }
      const edge = g.edge(a.id, b.id, op.arrow, op.label, [...op.props]);
      if (rel[8]) {
        edgeIds.set(rel[8], edge);
      }
      return true;
    }
    if (/^(classDef|class|style)\s/.test(text)) {
      const style = text.match(/^style\s+(\S+)/);
      if (style && edgeIds.has(style[1])) {
        ctx.warnOnce('uc-edge-style', l.line, 'styles on edges are skipped');
        return true;
      }
      return g.styling(l, ctx);
    }
    const plain = text.match(ENTITY_RE);
    if (plain) {
      entity(plain, l);
      return true;
    }
    return false;
  };

  readLines({ lines: joinOpen(lines), index: 0 }, ctx, read);
  if (boundary) {
    ctx.warn(lines.at(-1)?.line ?? 1, `boundary "${boundary.label}" was not closed with "end"`);
  }
  return g.emit(CLASSES, 'before');
};

/** `json id@{ … }` → a card with one `path || value` line per leaf */
function jsonCard(g: Graph, m: RegExpMatchArray, l: Line, ctx: Ctx): void {
  const [, id, body, classes] = m;
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    ctx.warn(l.line, `json "${id}" is not valid JSON and was skipped`);
    return;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    ctx.warn(l.line, `json "${id}" must be an object and was skipped`);
    return;
  }
  const rows: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (v && typeof v === 'object') {
      const entries = Array.isArray(v) ? v.map((x, i) => [`[${i}]`, x] as const) : Object.entries(v);
      if (!entries.length) {
        rows.push(`${path} || ${Array.isArray(v) ? '[]' : '{}'}`);
      }
      for (const [k, x] of entries) {
        walk(x, Array.isArray(v) ? `${path}${k}` : path ? `${path}.${k}` : k);
      }
    } else {
      rows.push(`${path} || ${typeof v === 'string' ? v : JSON.stringify(v)}`);
    }
  };
  walk(data, '');
  const n = g.node(id);
  n.label = id;
  n.classes.push('uc-json', ...(classes ? classes.split(',') : []));
  n.body.push(...rows);
}
