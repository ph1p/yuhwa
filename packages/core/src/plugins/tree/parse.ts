/** Tree body: one item per line, indentation is what sits under what. */
import type { Props } from '../../plugin.ts';
import { isColor, splitTrailingProps, unquote } from '../../plugin.ts';
import { BULLET, indentOf, indentTree, isComment, partId, pick } from '../shared.ts';

export const DIRECTIONS = ['down', 'right'] as const;
export const AVATARS = ['show', 'hide'] as const;

/** how many leaf children sit side by side before they stack under their parent */
export const DEFAULT_WRAP = 4;

/** the props an item line takes */
const KNOWN = new Set(['sub', 'color', 'aside', 'dashed']);

/** an item nests this deep at most; deeper lines stay at the deepest level */
const MAX_DEPTH = 64;

export interface TreeItem {
  id: string;
  name: string;
  sub?: string;
  tone?: string;
  /** drawn beside the parent's stem, not in the level below */
  aside: boolean;
  /** a vacancy or a contractor: a dashed card */
  dashed: boolean;
  /** the body line */
  line: number;
  /** the line's indentation and bullet, kept when the line is written again */
  lead: string;
  /** the props as written, for edits */
  props: Props;
  depth: number;
  children: TreeItem[];
}

export interface Tree {
  roots: TreeItem[];
  /** every item in reading order */
  all: TreeItem[];
  wrap: number;
  direction: (typeof DIRECTIONS)[number];
  avatars: boolean;
}

/**
 * `kind` names the panel in warnings; `avatarDefault` is what `avatars` falls
 * back to (a tree hides them, an orgchart shows them)
 */
export function parseTree(
  body: string[],
  props: Props,
  warn: (i: number, msg: string) => void,
  kind = 'tree',
  avatarDefault: (typeof AVATARS)[number] = 'hide',
): Tree {
  const roots: TreeItem[] = [];
  const all: TreeItem[] = [];
  const seen = new Set<string>(['size']);
  const nesting = indentTree<TreeItem>();
  /** each item's indentation, to check a dedent against */
  const indents = new Map<TreeItem, number>();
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
    for (const key of Object.keys(own)) {
      if (!KNOWN.has(key)) {
        warn(i, `${kind}: unknown prop "${key}" (sub, a color, aside, dashed)`);
      }
    }
    if (own.color && !isColor(own.color)) {
      warn(i, `${kind}: "${own.color}" is not a color`);
    }
    // close the items this line is not under; a dedent must land on a level written before
    let parent = nesting.parent(indent);
    // the last line closed is the newest child of the parent (or the newest top-level item)
    const closed = (parent ? parent.children : roots).at(-1);
    if (closed && indents.get(closed)! > indent) {
      warn(
        i,
        `${kind}: "${name}" is indented inconsistently; it sits under the closest line above that is indented less`,
      );
    }
    if (nesting.depth >= MAX_DEPTH) {
      if (!tooDeep) {
        warn(i, `${kind}: items nest at most ${MAX_DEPTH} levels deep`);
      }
      tooDeep = true;
      parent = nesting.cut(MAX_DEPTH - 1);
    }
    const item: TreeItem = {
      id: partId(name, seen, `p${all.length + 1}`, /^p\d+$/),
      name,
      sub: own.sub?.trim() || undefined,
      tone: own.color && isColor(own.color) ? own.color : undefined,
      aside: own.aside === 'true',
      dashed: own.dashed === 'true',
      line: i,
      lead,
      props: own,
      depth: nesting.depth,
      children: [],
    };
    if (item.aside && !parent) {
      warn(i, `${kind}: "${name}" is an aside without a parent; indent it under one`);
      item.aside = false;
    }
    (parent ? parent.children : roots).push(item);
    all.push(item);
    nesting.push(indent, item);
    indents.set(item, indent);
  });
  for (const item of all) {
    if (item.aside && item.children.length) {
      warn(item.line, `${kind}: the aside "${item.name}" has children, so it is drawn as a regular child`);
      item.aside = false;
    }
  }
  const wrap = Number(props.wrap);
  if (props.wrap !== undefined && !(Number.isFinite(wrap) && wrap >= 1)) {
    warn(-1, `${kind}: wrap takes a whole number of 1 or more, not "${props.wrap}"`);
  }
  return {
    roots,
    all,
    wrap: Number.isFinite(wrap) && wrap >= 1 ? Math.floor(wrap) : DEFAULT_WRAP,
    direction: pick(props.direction, DIRECTIONS),
    avatars: pick(props.avatars, AVATARS, avatarDefault) === 'show',
  };
}

/** `Ada Lovelace` → `AL`; the first letters of the first and last words */
export function initials(name: string): string {
  const words = name
    .replace(/[*_~`[\]()"]/g, '')
    .split(/\s+/)
    .filter((word) => /\p{L}|\p{N}/u.test(word));
  if (!words.length) {
    return '?';
  }
  const first = (word: string) => [...word].find((char) => /\p{L}|\p{N}/u.test(char)) ?? '';
  const out = words.length === 1 ? first(words[0]) : first(words[0]) + first(words[words.length - 1]);
  return out.toUpperCase();
}
