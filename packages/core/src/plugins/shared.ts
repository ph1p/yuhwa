/** Small helpers several panel plugins share. */
import type { PanelPart, Theme } from '../plugin.ts';
import { esc, f, inkColor, onlyColor, ramp, splitTrailingProps, unquote } from '../plugin.ts';

type PartAction = NonNullable<PanelPart['actions']>[number];

/** the moves item `k` of `n` has: up unless first, down unless last */
export const moveActions = (k: number, n: number): PartAction[] => [
  ...(k > 0 ? ['up' as const] : []),
  ...(k < n - 1 ? ['down' as const] : []),
];

/** the colors the branches of a tree (mind map, fishbone) take in turn */
export const BRANCH_PALETTE: string[] = [
  'blue',
  'green',
  'amber',
  'purple',
  'pink',
  'teal',
  'orange',
  'indigo',
  'cyan',
  'red',
  'lime',
];

/** the lexer's unquote, so panel plugins strip quotes the same way the core parser does */
export { unquote } from '../plugin.ts';

/** draws one line of plain text, centred on `y` */
export type Label = (
  x: number,
  y: number,
  text: string,
  anchor?: string,
  fill?: string,
  weight?: number,
  size?: number,
  /** more attributes for the `<text>` element */
  attrs?: string,
) => string;

/** a `Label` in the theme's text color at font size `fs` */
export const labeler =
  (T: Theme, fs: number): Label =>
  (x, y, text, anchor = 'start', fill = T.node.text, weight = 400, size = fs, attrs) =>
    `<text${attrs ? ` ${attrs}` : ''} x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}">${esc(text)}</text>`;

/** the opacity of each step a heat cell is shaded in, faint to full */
export const HEAT_STEPS: readonly number[] = [0.3, 0.45, 0.6, 0.8, 1];

/** the step (1 to `HEAT_STEPS.length`) a value takes on a 0 to `max` scale; 0 for nothing */
export function heatLevel(value: number, max: number): number {
  if (!(value > 0) || !(max > 0)) {
    return 0;
  }
  return Math.min(HEAT_STEPS.length, Math.max(1, Math.ceil((value / max) * HEAT_STEPS.length - 1e-9)));
}

/** a Markdown bullet before an outline line */
export const BULLET: RegExp = /^[-*+]\s+/;

/** the `- ` or `* ` before an item in a region body (cynefin, canvas) */
export const ITEM_BULLET: RegExp = /^[-*]\s+/;

/**
 * A `--- Name ---` section line in three parts that join back to it, or
 * undefined for any other line. Each end is matched on its own: one regex for
 * the whole line would retry every split of a long run of dashes.
 */
export function sectionParts(line: string): { open: string; name: string; close: string } | undefined {
  // a line of dashes only keeps its last three for `close`
  const open = line.match(/^\s*-{3,}?(?:(?=-{3}\s*$)|(?!-)\s*)/)?.[0];
  if (open === undefined) {
    return undefined;
  }
  const rest = line.slice(open.length);
  const closeStart = rest.search(/(?<!-)-{3,}\s*$/);
  if (closeStart < 0) {
    return undefined;
  }
  const name = rest.slice(0, closeStart).trimEnd();
  return { open, name, close: rest.slice(name.length) };
}

/** a bullet or a quoted line: always an item, even when it reads like a region name */
export const isItemLine = (core: string): boolean => ITEM_BULLET.test(core) || /^"[^"]*"$/.test(core);

/** an item line's text: no bullet, no quotes */
export const itemName = (core: string): string => unquote(core.replace(ITEM_BULLET, '').trim());

/** the color in a `[teal]` or `[color: teal]` group's inside, if that is all it holds */
export function colorOf(group: string): string | undefined {
  const [, props] = splitTrailingProps(`x [${group}]`, onlyColor);
  return props.color;
}

/** words in lines no wider than `max` (a word wider than that gets a line of its own) */
export function wrapWords(text: string, max: number, width: (line: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) {
    return [''];
  }
  // plain text measures as the sum of its words: add those up instead of
  // measuring every growing line; markup across words falls back to that
  const wordWidths = words.map(width);
  const space = width(' ');
  const additive =
    Math.abs(width(words.join(' ')) - wordWidths.reduce((sum, wordW) => sum + wordW, space * (words.length - 1))) <
    0.01;
  const out: string[] = [];
  let lineW = 0;
  words.forEach((word, k) => {
    const last = out[out.length - 1];
    const joined = last === undefined ? Infinity : additive ? lineW + space + wordWidths[k] : width(`${last} ${word}`);
    if (joined <= max) {
      out[out.length - 1] = `${last} ${word}`;
      lineW = joined;
    } else {
      out.push(word);
      lineW = wordWidths[k];
    }
  });
  return out;
}

/** every node of a tree in reading order (no recursion: a tree can be thousands of levels deep) */
export function walk<T extends { children: T[] }>(root: T): T[] {
  const out: T[] = [];
  const todo = [root];
  while (todo.length) {
    const node = todo.pop()!;
    out.push(node);
    for (let k = node.children.length - 1; k >= 0; k--) {
      todo.push(node.children[k]);
    }
  }
  return out;
}

/** an id for a part name: lowercase, markup dropped, runs of anything else become `-` */
export const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[*~`{}[\]]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * a part id for `name`: its slug, or `fallback` when the slug is empty, taken
 * or `reserved` (the shape of the fallback ids); recorded in `seen`
 */
export function partId(name: string, seen: Set<string>, fallback: string, reserved: RegExp): string {
  let id = slug(name);
  if (!id || seen.has(id) || reserved.test(id)) {
    id = fallback;
  }
  seen.add(id);
  return id;
}

/**
 * the longest cut of `text` (at least `min` characters, then `…`) that `fits`,
 * or '' when none does; a binary search, since each try measures text
 */
export function ellipsize(text: string, fits: (cut: string) => boolean, min = 1): string {
  let best = '';
  let lo = min;
  let hi = text.length - 1;
  while (lo <= hi) {
    const length = (lo + hi) >> 1;
    const cut = text.slice(0, length).trimEnd() + '…';
    if (fits(cut)) {
      best = cut;
      lo = length + 1;
    } else {
      hi = length - 1;
    }
  }
  return best;
}

/** the smallest value, or `init` when none is smaller; a loop, like maxOf */
export function minOf(values: Iterable<number>, init: number = Infinity): number {
  let min = init;
  for (const value of values) {
    if (value < min) {
      min = value;
    }
  }
  return min;
}

/** the lowest and highest of `values`, or `empty` when there are none */
export function extent(values: number[], empty: [number, number] = [0, 1]): [number, number] {
  return values.length ? [minOf(values), maxOf(values)] : empty;
}

/** children as `tree`-style lines (`├── name`), nested by `children` */
export function treeLines<Item extends { children: Item[] }>(
  children: Item[],
  label: (item: Item) => string,
  ascii: boolean,
  lead = '',
): string[] {
  const [branch, last, pipe] = ascii ? ['|-- ', '`-- ', '|   '] : ['├── ', '└── ', '│   '];
  return children.flatMap((child, index) => {
    const isLast = index === children.length - 1;
    return [
      lead + (isLast ? last : branch) + label(child),
      ...treeLines(child.children, label, ascii, lead + (isLast ? '    ' : pipe)),
    ];
  });
}

/** the largest value, or `init` when none is larger; a loop, since a spread overflows the stack on long lists */
export function maxOf(values: Iterable<number>, init: number = -Infinity): number {
  let max = init;
  for (const value of values) {
    if (value > max) {
      max = value;
    }
  }
  return max;
}

/**
 * a comment line in a panel body: `//`, `#` or Mermaid's `%%` (the parser
 * strips `//` comments already; editors pass the raw lines)
 */
export const isComment = (line: string): boolean => /^(\/\/|#|%%)/.test(line.trimStart());

/** how deep a body line is indented, a tab counting as two spaces */
export const indentOf = (raw: string): number => raw.match(/^\s*/)![0].replace(/\t/g, '  ').length;

/**
 * Nests body lines by indentation: a line goes under the last line before it
 * that is indented less. The first `keep` levels are never popped, so a tree
 * with one root keeps it.
 */
export function indentTree<T>(keep = 0) {
  const stack: { indent: number; node: T }[] = [];
  return {
    /** the node a line at `indent` goes under, or undefined at the top level */
    parent(indent: number): T | undefined {
      while (stack.length > keep && stack[stack.length - 1].indent >= indent) {
        stack.pop();
      }
      return stack[stack.length - 1]?.node;
    },
    push(indent: number, node: T): void {
      stack.push({ indent, node });
    },
    /** opens a line at `indent` under its parent and returns its depth (0 at the top level) */
    enter(indent: number, node?: T): number {
      this.parent(indent);
      stack.push({ indent, node: node as T });
      return stack.length - 1;
    },
    /** how many lines are open above the next one */
    get depth(): number {
      return stack.length;
    },
    /** keeps only the outer `depth` levels; returns the new innermost node */
    cut(depth: number): T | undefined {
      stack.length = depth;
      return stack[depth - 1]?.node;
    },
  };
}

/** `value` when it is one of `list` (an enum prop), else `fallback` */
export const pick = <T extends string>(value: string | undefined, list: readonly T[], fallback: T = list[0]): T =>
  list.includes(value as T) ? (value as T) : fallback;

/** how `formatNumber` writes a value */
export interface NumberFormat {
  /** appended, or put in front when it is a currency sign */
  unit?: string;
  /** `thousands` groups digits, `compact` writes 1.2k, `percent` the share of `total` */
  format?: 'plain' | 'thousands' | 'compact' | 'percent';
  /** fixed decimals; else up to 2 (1 for compact and percent) */
  decimals?: number;
  /** what `percent` divides by */
  total?: number;
}

const round = (value: number, digits = 2) => Number(value.toFixed(digits));
const COMPACT: [number, string][] = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'k'],
];

/** a value as panels print it: rounded, formatted, with its unit (a currency sign goes in front) */
export function formatNumber(value: number, options: NumberFormat = {}): string {
  const { format = 'plain', decimals, total = 0, unit = '' } = options;
  let text: string;
  if (format === 'percent') {
    text = `${total ? (decimals === undefined ? round((value / total) * 100, 1) : ((value / total) * 100).toFixed(decimals)) : 0}%`;
  } else if (format === 'compact') {
    const step = COMPACT.find(([threshold]) => Math.abs(value) >= threshold);
    const scaled = step ? value / step[0] : value;
    text = (decimals === undefined ? String(round(scaled, 1)) : scaled.toFixed(decimals)) + (step?.[1] ?? '');
  } else if (Math.abs(value) >= 1e15) {
    text = String(value);
  } else if (format === 'thousands') {
    const rounded = decimals === undefined ? round(value) : Number(value.toFixed(decimals));
    text = rounded.toLocaleString('en-US', {
      minimumFractionDigits: decimals ?? 0,
      maximumFractionDigits: decimals ?? 2,
    });
  } else {
    text = decimals === undefined ? String(round(value)) : value.toFixed(decimals);
  }
  return /^[$€£¥₹₩]$/.test(unit) ? `${unit}${text}` : `${text}${unit}`;
}

/** the end of `body`'s content up to `to`: the last line that is not blank, plus one, but not below `min` */
export function contentEnd(body: string[], to: number = body.length, min: number = 0): number {
  while (to > min && !body[to - 1].trim()) {
    to--;
  }
  return to;
}

/** a line's leading whitespace */
export const padOf = (line: string): string => line.match(/^\s*/)![0];

/** the paper color behind a panel, for strokes that separate marks */
export const paper = (T: Theme): string => (T.background === 'none' ? T.node.fill : T.background);

const INDICES = new Map<RegExp, RegExp>();

/** `re` with match indices (the `d` flag), compiled once */
export function withIndices(re: RegExp): RegExp {
  let compiled = INDICES.get(re);
  if (!compiled) {
    compiled = re.hasIndices ? re : new RegExp(re.source, `${re.flags}d`);
    INDICES.set(re, compiled);
  }
  return compiled;
}

/**
 * `line` with match groups of `re` replaced, matched on its trimmed text, or
 * on the part of it `split` returns, the rest kept after; `subs` may read the
 * match first. Null when it does not match.
 */
export function replaceGroups(
  line: string,
  re: RegExp,
  subs: Record<number, string> | ((match: RegExpExecArray) => Record<number, string>),
  split: (text: string) => string = (text) => text,
): string | null {
  const trimmed = line.trim();
  const core = split(trimmed);
  const match = withIndices(re).exec(core);
  if (!match?.indices) {
    return null;
  }
  let out = core;
  const spans = Object.entries(typeof subs === 'function' ? subs(match) : subs)
    .map(([group, sub]) => [match.indices![Number(group)], sub] as const)
    .filter((span): span is readonly [[number, number], string] => !!span[0])
    .sort((a, b) => b[0][0] - a[0][0]);
  for (const [[start, end], sub] of spans) {
    out = out.slice(0, start) + sub + out.slice(end);
  }
  // the blanks after the code stay too: a trailing comment may follow them
  return padOf(line) + out + trimmed.slice(core.length) + line.slice(line.trimEnd().length);
}

/** a comma list where a `"quoted, item"` keeps its commas; items trimmed, empty ones dropped */
export function splitList(list: string): string[] {
  return [...list.matchAll(/\s*("(?:[^"\\]|\\.)*"|[^,]+)\s*(?:,|$)/g)]
    .map((match) => unquote(match[1]).trim())
    .filter(Boolean);
}

/** a light area in `tone` (a region, a block), else the node fill */
export function softFill(tone: string | undefined, T: Theme): string {
  return (tone && (T.tone(tone)?.fill ?? ramp(tone, T.dark ? 900 : 50))) || T.node.fill;
}

/** a card or sticky note in `tone`: fill, stroke and text, else the theme's node colors */
export function chipColors(tone: string | undefined, T: Theme): { fill: string; stroke: string; text: string } {
  if (!tone) {
    return { fill: T.node.fill, stroke: T.node.stroke, text: T.node.text };
  }
  const toneColors = T.tone(tone);
  return {
    fill: toneColors?.fill ?? ramp(tone, T.dark ? 800 : 100) ?? T.node.fill,
    stroke: toneColors?.stroke ?? inkColor(tone, T, T.node.stroke),
    text: toneColors?.text ?? T.node.text,
  };
}
