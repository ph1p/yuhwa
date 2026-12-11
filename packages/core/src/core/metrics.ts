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
export function frameOf(path: string[], padOn: (group: string, side: Side) => number): Pad {
  const frame = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const group of path) {
    frame.top += padOn(group, 'top');
    frame.right += padOn(group, 'right');
    frame.bottom += padOn(group, 'bottom');
    frame.left += padOn(group, 'left');
  }
  return frame;
}

/** how many outer groups two group paths share */
export function commonDepth(a: string[], b: string[]): number {
  let depth = 0;
  while (depth < a.length && depth < b.length && a[depth] === b[depth]) {
    depth++;
  }
  return depth;
}

/** these nodes bucketed by rank */
export function nodesByRank(ids: string[], nodes: Map<string, LaidNode>, rank: Map<string, number>): LaidNode[][] {
  const byRank = new Map<number, LaidNode[]>();
  for (const id of ids) {
    const node = nodes.get(id);
    if (node) {
      const nodeRank = rank.get(id)!;
      byRank.get(nodeRank)?.push(node) ?? byRank.set(nodeRank, [node]);
    }
  }
  return [...byRank.values()];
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
export function wrapText(text: string, max: number, width: (line: string) => number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    if (!(max > 0) || width(para) <= max) {
      lines.push(para);
      continue;
    }
    let line = '';
    for (const word of splitWords(para)) {
      const next = line ? `${line} ${word}` : word;
      if (line && width(next) > max) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines;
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
  const memo = (widthOf: (line: string) => number) => {
    const seen = new Map<string, number>();
    return (line: string) => seen.get(line) ?? (seen.set(line, widthOf(line)), seen.get(line)!);
  };
  const labelW = memo((line) => richW(line, fontSize, weight, mono, measure, caps, letterSpacing));
  const subW = memo((line) => richW(line, subSize, 400, mono, measure));
  const lines = wrapText(label, maxWidth, labelW);
  const subLines = sub ? wrapText(sub, maxWidth, subW) : [];
  // a `{size: …}` span makes every line of its block that tall
  const lineHeight = linesHeight(lines, fontSize);
  const subLineHeight = linesHeight(subLines, subSize, 1.35);
  const iconSize = Math.round(fontSize * 1.6);
  let width = 0;
  for (const line of lines) {
    width = Math.max(width, labelW(line));
  }
  for (const line of subLines) {
    width = Math.max(width, subW(line));
  }
  let height = lines.length * lineHeight + subLines.length * subLineHeight + (subLines.length ? 3 : 0);
  if (icon) {
    height += iconSize + 4;
    width = Math.max(width, iconSize);
  }
  return {
    lines,
    sub: subLines,
    icon,
    lineHeight,
    subSize,
    subLineHeight,
    iconSize,
    letterSpacing,
    caps,
    w: width,
    h: height,
  };
}

/** Sizes of the diagram title and subtitle; null when there is neither. */
export function titleBlock(diagram: Diagram, theme: Theme): { titleSize: number; subSize: number; h: number } | null {
  const { title, subtitle } = diagram.settings;
  if (!title && !subtitle) {
    return null;
  }
  const titleSize = theme.fontSize * 1.3;
  const subSize = theme.fontSize * 0.95;
  const height = (title ? titleSize * 1.3 : 0) + (subtitle ? subSize * 1.5 : 0) + 10;
  return { titleSize, subSize, h: height };
}
export const isHorizontal = (dir: Direction): boolean => dir === 'right' || dir === 'left';
export const even = (value: number, min = 0): number => Math.ceil(Math.max(value, min) / 2) * 2;
