/** Small helpers several panel plugins share. */
import type { PanelPart, Theme } from '../plugin.ts';
import { esc, f, inkColor, onlyColor, ramp, splitTrailingProps, unquote } from '../plugin.ts';

type PartAction = NonNullable<PanelPart['actions']>[number];

/** the moves item `k` of `n` has: up unless first, down unless last */
export const moveActions = (k: number, n: number): PartAction[] => [
  ...(k > 0 ? ['up' as const] : []),
  ...(k < n - 1 ? ['down' as const] : []),
];

/** the colours chart series and git branches take in turn */
export const SERIES_PALETTE: string[] = [
  'blue',
  'purple',
  'teal',
  'amber',
  'pink',
  'lime',
  'orange',
  'cyan',
  'indigo',
  'red',
  'green',
];

/** the colours the branches of a tree (mind map, fishbone) take in turn */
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
  s: string,
  anchor?: string,
  fill?: string,
  weight?: number,
  size?: number,
  /** more attributes for the `<text>` element */
  attrs?: string,
) => string;

/** a `Label` in the theme's text colour at font size `fs` */
export const labeler =
  (T: Theme, fs: number): Label =>
  (x, y, s, anchor = 'start', fill = T.node.text, weight = 400, size = fs, attrs) =>
    `<text${attrs ? ` ${attrs}` : ''} x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}">${esc(s)}</text>`;

/** the opacity of each step a heat cell is shaded in, faint to full */
export const HEAT_STEPS: readonly number[] = [0.3, 0.45, 0.6, 0.8, 1];

/** the step (1 to `HEAT_STEPS.length`) a value takes on a 0 to `max` scale; 0 for nothing */
export function heatLevel(v: number, max: number): number {
  if (!(v > 0) || !(max > 0)) {
    return 0;
  }
  return Math.min(HEAT_STEPS.length, Math.max(1, Math.ceil((v / max) * HEAT_STEPS.length - 1e-9)));
}

/** a Markdown bullet before an outline line */
export const BULLET: RegExp = /^[-*+]\s+/;

/** the `- ` or `* ` before an item in a region body (cynefin, canvas) */
export const ITEM_BULLET: RegExp = /^[-*]\s+/;

/** a bullet or a quoted line: always an item, even when it reads like a region name */
export const isItemLine = (core: string): boolean => ITEM_BULLET.test(core) || /^"[^"]*"$/.test(core);

/** an item line's text: no bullet, no quotes */
export const itemName = (core: string): string => unquote(core.replace(ITEM_BULLET, '').trim());

/** the colour in a `[teal]` or `[color: teal]` group's inside, if that is all it holds */
export function colorOf(group: string): string | undefined {
  const [, p] = splitTrailingProps(`x [${group}]`, onlyColor);
  return p.color;
}

/** words in lines no wider than `max` (a word wider than that gets a line of its own) */
export function wrapWords(text: string, max: number, width: (s: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) {
    return [''];
  }
  // plain text measures as the sum of its words: add those up instead of
  // measuring every growing line; markup across words falls back to that
  const ws = words.map(width);
  const space = width(' ');
  const additive = Math.abs(width(words.join(' ')) - ws.reduce((a, w) => a + w, space * (words.length - 1))) < 0.01;
  const out: string[] = [];
  let lineW = 0;
  words.forEach((word, k) => {
    const last = out[out.length - 1];
    const joined = last === undefined ? Infinity : additive ? lineW + space + ws[k] : width(`${last} ${word}`);
    if (joined <= max) {
      out[out.length - 1] = `${last} ${word}`;
      lineW = joined;
    } else {
      out.push(word);
      lineW = ws[k];
    }
  });
  return out;
}

/** every node of a tree in reading order (no recursion: a tree can be thousands of levels deep) */
export function walk<T extends { children: T[] }>(root: T): T[] {
  const out: T[] = [];
  const todo = [root];
  while (todo.length) {
    const n = todo.pop()!;
    out.push(n);
    for (let k = n.children.length - 1; k >= 0; k--) {
      todo.push(n.children[k]);
    }
  }
  return out;
}

/** an id for a part name: lowercase, markup dropped, runs of anything else become `-` */
export const slug = (s: string): string =>
  s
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
    const n = (lo + hi) >> 1;
    const cut = text.slice(0, n).trimEnd() + '…';
    if (fits(cut)) {
      best = cut;
      lo = n + 1;
    } else {
      hi = n - 1;
    }
  }
  return best;
}

/** the smallest value, or `init` when none is smaller; a loop, like maxOf */
export function minOf(values: Iterable<number>, init: number = Infinity): number {
  let m = init;
  for (const v of values) {
    if (v < m) {
      m = v;
    }
  }
  return m;
}

/** the largest value, or `init` when none is larger; a loop, since a spread overflows the stack on long lists */
/** the lowest and highest of `values`, or `empty` when there are none */
export function extent(values: number[], empty: [number, number] = [0, 1]): [number, number] {
  return values.length ? [minOf(values), maxOf(values)] : empty;
}

export function maxOf(values: Iterable<number>, init: number = -Infinity): number {
  let m = init;
  for (const v of values) {
    if (v > m) {
      m = v;
    }
  }
  return m;
}

/**
 * a comment line in a panel body: `//`, `#` or Mermaid's `%%` (the parser
 * strips `//` comments already; editors pass the raw lines)
 */
export const isComment = (line: string): boolean => /^(\/\/|#|%%)/.test(line.trimStart());

/** a series' own tone, else the `k`th palette colour */
export const seriesTone = (tone: string | undefined, k: number): string =>
  tone ?? SERIES_PALETTE[k % SERIES_PALETTE.length];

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

/** `v` when it is one of `list` (an enum prop), else `fallback` */
export const pick = <T extends string>(v: string | undefined, list: readonly T[], fallback: T = list[0]): T =>
  list.includes(v as T) ? (v as T) : fallback;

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

const round = (x: number, d = 2) => Number(x.toFixed(d));
const COMPACT: [number, string][] = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'k'],
];

/** a value as panels print it: rounded, formatted, with its unit (a currency sign goes in front) */
export function formatNumber(v: number, o: NumberFormat = {}): string {
  const { format = 'plain', decimals: dec, total = 0, unit = '' } = o;
  let s: string;
  if (format === 'percent') {
    s = `${total ? (dec === undefined ? round((v / total) * 100, 1) : ((v / total) * 100).toFixed(dec)) : 0}%`;
  } else if (format === 'compact') {
    const step = COMPACT.find(([n]) => Math.abs(v) >= n);
    const x = step ? v / step[0] : v;
    s = (dec === undefined ? String(round(x, 1)) : x.toFixed(dec)) + (step?.[1] ?? '');
  } else if (Math.abs(v) >= 1e15) {
    s = String(v);
  } else if (format === 'thousands') {
    const n = dec === undefined ? round(v) : Number(v.toFixed(dec));
    s = n.toLocaleString('en-US', { minimumFractionDigits: dec ?? 0, maximumFractionDigits: dec ?? 2 });
  } else {
    s = dec === undefined ? String(round(v)) : v.toFixed(dec);
  }
  return /^[$€£¥₹₩]$/.test(unit) ? `${unit}${s}` : `${s}${unit}`;
}

/** a line's leading whitespace */
/** the end of `body`'s content up to `to`: the last line that is not blank, plus one, but not below `min` */
export function contentEnd(body: string[], to: number = body.length, min: number = 0): number {
  while (to > min && !body[to - 1].trim()) {
    to--;
  }
  return to;
}

export const padOf = (line: string): string => line.match(/^\s*/)![0];

/** the paper colour behind a panel, for strokes that separate marks */
export const paper = (T: Theme): string => (T.background === 'none' ? T.node.fill : T.background);

const INDICES = new Map<RegExp, RegExp>();

/** `re` with match indices (the `d` flag), compiled once */
export function withIndices(re: RegExp): RegExp {
  let d = INDICES.get(re);
  if (!d) {
    d = re.hasIndices ? re : new RegExp(re.source, `${re.flags}d`);
    INDICES.set(re, d);
  }
  return d;
}

/**
 * `line` with match groups of `re` replaced, matched on its trimmed text, or
 * on the part of it `split` returns, the rest kept after; `subs` may read the
 * match first. Null when it does not match.
 */
export function replaceGroups(
  line: string,
  re: RegExp,
  subs: Record<number, string> | ((m: RegExpExecArray) => Record<number, string>),
  split: (t: string) => string = (t) => t,
): string | null {
  const t = line.trim();
  const core = split(t);
  const m = withIndices(re).exec(core);
  if (!m?.indices) {
    return null;
  }
  let out = core;
  const spans = Object.entries(typeof subs === 'function' ? subs(m) : subs)
    .map(([k, v]) => [m.indices![Number(k)], v] as const)
    .filter((x): x is readonly [[number, number], string] => !!x[0])
    .sort((a, b) => b[0][0] - a[0][0]);
  for (const [[a, b], v] of spans) {
    out = out.slice(0, a) + v + out.slice(b);
  }
  // the blanks after the code stay too: a trailing comment may follow them
  return padOf(line) + out + t.slice(core.length) + line.slice(line.trimEnd().length);
}

/** a comma list where a `"quoted, item"` keeps its commas; items trimmed, empty ones dropped */
export function splitList(s: string): string[] {
  return [...s.matchAll(/\s*("(?:[^"\\]|\\.)*"|[^,]+)\s*(?:,|$)/g)].map((m) => unquote(m[1]).trim()).filter(Boolean);
}

/** a light area in `tone` (a region, a block), else the node fill */
export function softFill(tone: string | undefined, T: Theme): string {
  return (tone && (T.tone(tone)?.fill ?? ramp(tone, T.dark ? 900 : 50))) || T.node.fill;
}

/** a card or sticky note in `tone`: fill, stroke and text, else the theme's node colours */
export function chipColors(tone: string | undefined, T: Theme): { fill: string; stroke: string; text: string } {
  if (!tone) {
    return { fill: T.node.fill, stroke: T.node.stroke, text: T.node.text };
  }
  const tc = T.tone(tone);
  return {
    fill: tc?.fill ?? ramp(tone, T.dark ? 800 : 100) ?? T.node.fill,
    stroke: tc?.stroke ?? inkColor(tone, T, T.node.stroke),
    text: tc?.text ?? T.node.text,
  };
}
