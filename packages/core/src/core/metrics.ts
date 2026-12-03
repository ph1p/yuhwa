/** Sizes and text blocks the layout steps share: group padding, rank lists and wrapped titles. */
import type { Diagram, Direction, LaidNode, Side } from './types.ts';
import type { Theme } from './theme.ts';
import type { Measure } from './measure.ts';
import type { Pad } from './style.ts';
import type { CardBlock } from './card.ts';
import { lineHeight as linesHeight, richW, splitWords } from './inline.ts';

export const GROUP_PAD = 18;
export const GROUP_HEADER = 26;

/** the frames around a box in these groups: what each group takes on each side (padding plus header) */
export function frameOf(path: string[], padOn: (g: string, side: Side) => number): Pad {
  const out = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const g of path) {
    out.top += padOn(g, 'top');
    out.right += padOn(g, 'right');
    out.bottom += padOn(g, 'bottom');
    out.left += padOn(g, 'left');
  }
  return out;
}

/** how many outer groups two group paths share */
export function commonDepth(a: string[], b: string[]): number {
  let c = 0;
  while (c < a.length && c < b.length && a[c] === b[c]) {
    c++;
  }
  return c;
}

/** these nodes bucketed by rank */
export function nodesByRank(ids: string[], nodes: Map<string, LaidNode>, rank: Map<string, number>): LaidNode[][] {
  const out = new Map<number, LaidNode[]>();
  for (const id of ids) {
    const n = nodes.get(id);
    if (n) {
      const r = rank.get(id)!;
      out.get(r)?.push(n) ?? out.set(r, [n]);
    }
  }
  return [...out.values()];
}

export interface TextBlock {
  lines: string[];
  sub: string[];
  icon?: string;
  lineHeight: number;
  subSize: number;
  subLineHeight: number;
  iconSize: number;
  /** letter spacing for `caps` labels */
  letterSpacing: number;
  /** `caps`: lines are upper-cased when drawn, so their markup survives */
  caps: boolean;
  /** set for nodes drawn as cards (a body or `meta`) */
  card?: CardBlock;
  w: number;
  h: number;
}

/** Break `text` into lines no wider than `max` px, at spaces; explicit `\n` breaks stay. */
export function wrapText(text: string, max: number, width: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (!(max > 0) || width(para) <= max) {
      out.push(para);
      continue;
    }
    let line = '';
    for (const word of splitWords(para)) {
      const next = line ? `${line} ${word}` : word;
      if (line && width(next) > max) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out;
}

export function textBlock(
  label: string,
  sub: string | undefined,
  icon: string | undefined,
  fontSize: number,
  weight: number,
  theme: Theme,
  measure: Measure,
  caps = false,
  /** wrap labels wider than this, px (0: never) */
  maxWidth = 0,
  /** the label is set in a monospace face */
  mono: boolean = theme.mono,
): TextBlock {
  const letterSpacing = caps ? fontSize * 0.1 : 0;
  const subSize = Math.round(fontSize * 0.82 * 10) / 10;
  // lines keep their markup and case; render applies both
  const memo = (w: (l: string) => number) => {
    const seen = new Map<string, number>();
    return (l: string) => seen.get(l) ?? (seen.set(l, w(l)), seen.get(l)!);
  };
  const labelW = memo((l) => richW(l, fontSize, weight, mono, measure, caps, letterSpacing));
  const subW = memo((l) => richW(l, subSize, 400, mono, measure));
  const lines = wrapText(label, maxWidth, labelW);
  const subLines = sub ? wrapText(sub, maxWidth, subW) : [];
  // a `{size: …}` span makes every line of its block that tall
  const lineHeight = linesHeight(lines, fontSize);
  const subLineHeight = linesHeight(subLines, subSize, 1.35);
  const iconSize = Math.round(fontSize * 1.6);
  let w = 0;
  for (const l of lines) {
    w = Math.max(w, labelW(l));
  }
  for (const l of subLines) {
    w = Math.max(w, subW(l));
  }
  let h = lines.length * lineHeight + subLines.length * subLineHeight + (subLines.length ? 3 : 0);
  if (icon) {
    h += iconSize + 4;
    w = Math.max(w, iconSize);
  }
  return { lines, sub: subLines, icon, lineHeight, subSize, subLineHeight, iconSize, letterSpacing, caps, w, h };
}

/** Sizes of the diagram title and subtitle; null when there is neither. */
export function titleBlock(d: Diagram, theme: Theme): { titleSize: number; subSize: number; h: number } | null {
  const { title, subtitle } = d.settings;
  if (!title && !subtitle) {
    return null;
  }
  const titleSize = theme.fontSize * 1.3;
  const subSize = theme.fontSize * 0.95;
  const h = (title ? titleSize * 1.3 : 0) + (subtitle ? subSize * 1.5 : 0) + 10;
  return { titleSize, subSize, h };
}
export const isHorizontal = (dir: Direction): boolean => dir === 'right' || dir === 'left';
export const even = (n: number, min = 0): number => Math.ceil(Math.max(n, min) / 2) * 2;
