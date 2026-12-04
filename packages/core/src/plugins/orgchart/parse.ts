/** Org chart body: one person per line, indentation is who reports to whom. */
import type { Props } from '../../plugin.ts';
import { isColor, splitTrailingProps, unquote } from '../../plugin.ts';
import { BULLET, indentOf, indentTree, isComment, partId, pick } from '../shared.ts';

export const DIRECTIONS = ['down', 'right'] as const;
export const AVATARS = ['show', 'hide'] as const;

/** how many leaf reports sit side by side before they stack under their manager */
export const DEFAULT_WRAP = 4;

/** the props a person line takes */
const KNOWN = new Set(['role', 'color', 'assistant', 'dashed']);

/** a person nests this deep at most; deeper lines stay at the deepest level */
const MAX_DEPTH = 64;

export interface Person {
  id: string;
  name: string;
  role?: string;
  tone?: string;
  /** drawn beside the manager's stem, not in the level below */
  assistant: boolean;
  /** a vacancy or a contractor: a dashed card */
  dashed: boolean;
  /** the body line */
  line: number;
  /** the line's indentation and bullet, kept when the line is written again */
  lead: string;
  /** the props as written, for edits */
  props: Props;
  depth: number;
  children: Person[];
}

export interface Org {
  roots: Person[];
  /** every person in reading order */
  all: Person[];
  wrap: number;
  direction: (typeof DIRECTIONS)[number];
  avatars: boolean;
}

export function parseOrgchart(body: string[], props: Props, warn: (i: number, msg: string) => void): Org {
  const roots: Person[] = [];
  const all: Person[] = [];
  const seen = new Set<string>(['size']);
  const tree = indentTree<Person>();
  /** each person's indentation, to check a dedent against */
  const indents = new Map<Person, number>();
  let tooDeep = false;
  body.forEach((raw, i) => {
    if (!raw.trim() || isComment(raw)) {
      return;
    }
    const indent = indentOf(raw);
    let rest = raw.trimStart();
    const bullet = rest.match(BULLET);
    if (bullet) {
      rest = rest.slice(bullet[0].length);
    }
    const lead = raw.slice(0, raw.length - rest.length);
    const [core, own] = splitTrailingProps(rest.trim());
    const name = unquote(core);
    if (!name) {
      return;
    }
    for (const k of Object.keys(own)) {
      if (!KNOWN.has(k)) {
        warn(i, `orgchart: unknown prop "${k}" (role, a colour, assistant, dashed)`);
      }
    }
    if (own.color && !isColor(own.color)) {
      warn(i, `orgchart: "${own.color}" is not a colour`);
    }
    // close the people this line is not under; a dedent must land on a level written before
    let parent = tree.parent(indent);
    // the last line closed is the newest report of the parent (or the newest top-level person)
    const closed = (parent ? parent.children : roots).at(-1);
    if (closed && indents.get(closed)! > indent) {
      warn(
        i,
        `orgchart: "${name}" is indented inconsistently; it reports to the closest line above that is indented less`,
      );
    }
    if (tree.depth >= MAX_DEPTH) {
      if (!tooDeep) {
        warn(i, `orgchart: people nest at most ${MAX_DEPTH} levels deep`);
      }
      tooDeep = true;
      parent = tree.cut(MAX_DEPTH - 1);
    }
    const p: Person = {
      id: partId(name, seen, `p${all.length + 1}`, /^p\d+$/),
      name,
      role: own.role?.trim() || undefined,
      tone: own.color && isColor(own.color) ? own.color : undefined,
      assistant: own.assistant === 'true',
      dashed: own.dashed === 'true',
      line: i,
      lead,
      props: own,
      depth: tree.depth,
      children: [],
    };
    if (p.assistant && !parent) {
      warn(i, `orgchart: "${name}" is an assistant without a manager; indent it under one`);
      p.assistant = false;
    }
    (parent ? parent.children : roots).push(p);
    all.push(p);
    tree.push(indent, p);
    indents.set(p, indent);
  });
  for (const p of all) {
    if (p.assistant && p.children.length) {
      warn(p.line, `orgchart: the assistant "${p.name}" has reports, so it is drawn as a regular report`);
      p.assistant = false;
    }
  }
  const wrap = Number(props.wrap);
  if (props.wrap !== undefined && !(Number.isFinite(wrap) && wrap >= 1)) {
    warn(-1, `orgchart: wrap takes a whole number of 1 or more, not "${props.wrap}"`);
  }
  return {
    roots,
    all,
    wrap: Number.isFinite(wrap) && wrap >= 1 ? Math.floor(wrap) : DEFAULT_WRAP,
    direction: pick(props.direction, DIRECTIONS),
    avatars: pick(props.avatars, AVATARS) === 'show',
  };
}

/** `Ada Lovelace` → `AL`; the first letters of the first and last words */
export function initials(name: string): string {
  const words = name
    .replace(/[*_~`[\]()"]/g, '')
    .split(/\s+/)
    .filter((w) => /\p{L}|\p{N}/u.test(w));
  if (!words.length) {
    return '?';
  }
  const first = (w: string) => [...w].find((c) => /\p{L}|\p{N}/u.test(c)) ?? '';
  const out = words.length === 1 ? first(words[0]) : first(words[0]) + first(words[words.length - 1]);
  return out.toUpperCase();
}
