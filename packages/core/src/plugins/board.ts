import type { Box, Measure, PanelCtx, PanelPart, Point, Props, Theme } from '../plugin.ts';
import {
  esc,
  f,
  inkColor,
  nodeInk,
  parseInline,
  segsW,
  serializeProps,
  splitTrailingProps,
  startMeasure,
  tspans,
} from '../plugin.ts';
import { indentOf, padOf } from './shared.ts';

/** where a part sits in the body: its first line and one past its last non-blank line */
export interface Block {
  start: number;
  end: number;
}

export interface Card extends Block {
  id: string;
  text: string;
  tone?: string;
  chips: { text: string; tone?: string; mono?: boolean }[];
  details: string[];
  /** the card's own props, as written */
  props: Props;
}

const PRIORITY: Record<string, string> = { high: 'red', medium: 'amber', low: 'gray' };

/** `text [props]` → text and props */
export function splitBoardLine(line: string): { text: string; props: Props } {
  const [text, props] = splitTrailingProps(line);
  return { text: text.trim(), props };
}

export function readCard(
  id: string,
  line: string,
  start: number,
  warn: (message: string) => void,
  /** props the card keeps but shows no chip for */
  hidden: readonly string[] = [],
): Card {
  const { text, props } = splitBoardLine(line);
  const chips: Card['chips'] = [];
  for (const [key, value] of Object.entries(props)) {
    if (key === 'color' || hidden.includes(key)) {
      continue;
    }
    if (key === 'owner') {
      chips.push({ text: `@${value}` });
    } else if (key === 'ticket') {
      chips.push({ text: value, mono: true, tone: 'blue' });
    } else if (key === 'priority') {
      const known = Object.hasOwn(PRIORITY, value);
      if (!known) {
        warn(`priority "${value}" (use low, medium or high)`);
      }
      chips.push({ text: value, tone: known ? PRIORITY[value] : 'gray' });
    } else {
      chips.push({ text: value === 'true' ? key : `${key}: ${value}` });
    }
  }
  return { id, start, end: start + 1, text, tone: props.color, chips, details: [], props };
}

/** a line's text and props, rewritten; the color goes first, bare */
export function rewriteBoardLine(line: string, change: (text: string, props: Props) => string): string {
  const lead = padOf(line);
  const [head, props] = splitTrailingProps(line);
  const newText = change(head.slice(lead.length).trim(), props);
  const { color, ...rest } = props;
  const serialized = serializeProps(color ? { color, ...rest } : rest);
  return `${lead}${newText}${serialized ? ` [${serialized}]` : ''}`;
}

/** a line with prop `key` set to `value`, or removed when `value` is empty */
export function setBoardProp(line: string, key: string, value: string | null | undefined): string {
  return rewriteBoardLine(line, (text, props) => {
    if (value) {
      props[key] = value;
    } else {
      delete props[key];
    }
    return text;
  });
}

/** the indent for a new child line under `parent`: its first child's, else the parent's plus 2 */
export function childIndent(body: string[], parent: Block, firstChild?: Block): string {
  return ' '.repeat(firstChild ? indentOf(body[firstChild.start]) : indentOf(body[parent.start]) + 2);
}

/** body with `block` cut out and `add` put in at `at` (an index into the body before the cut), and where it now starts */
export function moveBlock(
  body: string[],
  block: Block,
  at: number,
  add: string[] = body.slice(block.start, block.end),
): { body: string[]; start: number } {
  const out = [...body];
  const length = block.end - block.start;
  if (at >= block.end) {
    out.splice(at, 0, ...add);
    out.splice(block.start, length);
    return { body: out, start: at - length };
  }
  out.splice(block.start, length);
  out.splice(at, 0, ...add);
  return { body: out, start: at };
}

/** how far `value` lies outside the span `size` long from `start`: 0 inside it */
export function spanDistance(value: number, start: number, size: number): number {
  return value < start ? start - value : value > start + size ? value - start - size : 0;
}

/**
 * where a card dropped with its centre at `y` lands among `boxes` (the other
 * cards of its cell, top to bottom): before the first whose centre is below
 * it, and the top edge of that slot; `emptyY` when the cell is empty
 */
export function dropSlot(boxes: Box[], y: number, gap: number, emptyY: number): { k: number; y: number } {
  const { k, at } = slotAmong(
    boxes.map((box) => ({ start: box.y, size: box.h })),
    y,
    gap,
    emptyY,
  );
  return { k, y: at };
}

/**
 * the place among `others`, spans along one axis in order, for a part centred
 * at `centre`: before the `k`-th, with the gap between them at `at` (`empty`
 * when there are none)
 */
export function slotAmong(
  others: { start: number; size: number }[],
  centre: number,
  gap: number,
  empty: number,
): { k: number; at: number } {
  const k = others.filter((other) => other.start + other.size / 2 < centre).length;
  const last = others[others.length - 1];
  const at = k < others.length ? others[k].start - gap / 2 : last ? last.start + last.size + gap / 2 : empty;
  return { k, at };
}

/** the accent bar that marks where a dragged part drops */
export function dropBar(box: Box, ctx: PanelCtx): string {
  return `<rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" rx="1.5" fill="${ctx.theme.accent}"/>`;
}

/** a dragged part drawn over the rest */
export const inFlight = (drawn: string) => `<g opacity="0.92">${drawn}</g>`;

/**
 * the lines of `block` indented to `pad`, and the body index to put them at:
 * before the `k`-th of `others`, after the last of them, else at `fallback`
 */
export function blockMove(
  body: string[],
  block: Block,
  pad: string,
  others: Block[],
  k: number,
  fallback: number,
): { add: string[]; at: number } {
  const from = indentOf(body[block.start]);
  const add = body
    .slice(block.start, block.end)
    .map((line) => (line.trim() ? pad + line.slice(Math.min(from, indentOf(line))) : line));
  const at = k < others.length ? others[k].start : others.length ? others[others.length - 1].end : fallback;
  return { add, at };
}

/** a card being dragged in an editor stays behind, faded, while a copy follows the pointer */
export function dragFaded(drawn: string, ctx: PanelCtx, id: string): string {
  return ctx.offsets[id] ? `<g opacity="0.35">${drawn}</g>` : drawn;
}

/** the card in flight, `offset` away from `from`, and the bar of the slot it drops into */
export function cardInFlight(
  card: Card,
  from: Box,
  offset: Point,
  slot: { x: number; y: number; w: number } | null,
  style: BoardCardStyle,
  ctx: PanelCtx,
): string {
  const bar = slot ? dropBar({ ...slot, y: slot.y - 1.5, h: 3 }, ctx) : '';
  const moved = { ...from, x: from.x + offset.x, y: from.y + offset.y };
  return bar + inFlight(renderBoardCard(card, moved, style, ctx));
}

export interface BoardCardStyle {
  fs: number;
  pad: number;
  /** the room above a card's text, and below it */
  inset: number;
  cpad: number;
  cardGap: number;
  chipFs: number;
  chipW(chip: Card['chips'][number]): number;
  compact: boolean;
  radius: number;
  /** start-anchored text width, sized for a fallback font too */
  textMeasure: Measure;
  /** the width of a `boardHeading` at `size` */
  headingW(text: string, size: number): number;
  cardSize(card: Card): { w: number; h: number };
}

export function boardCardStyle(ctx: PanelCtx): BoardCardStyle {
  const { theme, measure } = ctx;
  const fs = ctx.fs * 0.88;
  const pad = fs * 0.7;
  const cpad = fs * 0.6;
  const cardGap = fs * 0.55;
  const inset = pad * 0.85;
  const chipFs = fs * 0.76;
  const compact = ctx.props.cards === 'compact';
  const chipW = (chip: Card['chips'][number]) =>
    measure(chip.text, chipFs, 600, chip.mono || theme.mono) + chipFs * 1.1;
  // card text is start-anchored: size the card for a fallback font too
  const textMeasure = startMeasure(measure);
  const cardSize = (card: Card) => {
    if (compact) {
      return { w: segsW(parseInline(card.text), fs, theme.mono, textMeasure, 500), h: inset * 2 + fs * 1.2 };
    }
    const chipsWidth = card.chips.reduce((sum, chip) => sum + chipW(chip) + fs * 0.35, 0);
    const width = Math.max(
      segsW(parseInline(card.text), fs, theme.mono, textMeasure, 500),
      chipsWidth,
      ...card.details.map((detail) => segsW(parseInline(detail), fs * 0.88, theme.mono, textMeasure)),
    );
    const height = inset * 2 + fs * 1.2 + (card.chips.length ? fs * 1.5 : 0) + card.details.length * fs * 1.25;
    return { w: width, h: height };
  };
  const radius = Math.min(theme.radius, fs * 0.6);
  const headingW = (text: string, size: number) => segsW(parseInline(text), size, theme.mono, textMeasure, 700);
  return { fs, pad, inset, cpad, cardGap, chipFs, chipW, compact, radius, textMeasure, headingW, cardSize };
}

/** a column or lane title: bold, start-anchored at `x` and centred on `y` */
export function boardHeading(text: string, x: number, y: number, size: number, color: string, theme: Theme): string {
  return `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(size)}" font-weight="700" xml:space="preserve">${tspans(parseInline(text), { ...nodeInk(theme), text: color }, theme)}</text>`;
}

/**
 * the left side of a 1px outline drawn thick, as CSS draws a wide
 * `border-left` on a rounded box: the strip covers the outline's corners and
 * tapers into the top and bottom edges, so color and outline read as one line
 */
export function accentEdge(box: Box, radius: number, width = 4): string {
  const outerX = box.x - 0.5;
  const outerTop = box.y - 0.5;
  const outerBottom = box.y + box.h + 0.5;
  const outerRadius = radius + 0.5;
  const innerX = box.x + width - 0.5;
  const innerTop = box.y + 0.5;
  const innerBottom = box.y + box.h - 0.5;
  const cornerEnd = box.x + radius;
  const outer = `A${f(outerRadius)},${f(outerRadius)} 0 0 0`;
  const start = `M${f(Math.max(cornerEnd, innerX))},${f(outerTop)} H${f(cornerEnd)} ${outer} ${f(outerX)},${f(outerTop + outerRadius)} V${f(outerBottom - outerRadius)} ${outer} ${f(cornerEnd)},${f(outerBottom)}`;
  if (innerX >= cornerEnd) {
    return `${start} H${f(innerX)} Z`;
  }
  // the inside of the corner: an ellipse from the strip's width to the outline's
  const inner = `A${f(cornerEnd - innerX)},${f(radius - 0.5)} 0 0 1`;
  return `${start} V${f(innerBottom)} ${inner} ${f(innerX)},${f(box.y + box.h - radius)} V${f(box.y + radius)} ${inner} ${f(cornerEnd)},${f(innerTop)} Z`;
}

export function renderBoardCard(card: Card, box: Box, style: BoardCardStyle, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const { fs, radius } = style;
  const ink = nodeInk(theme);
  const out: string[] = [];
  const cardTone = card.tone ? theme.tone(card.tone) : undefined;
  out.push(
    `<rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" rx="${f(radius)}" fill="${theme.node.fill}" stroke="${cardTone?.stroke ?? theme.node.stroke}"/>`,
  );
  if (card.tone) {
    out.push(`<path d="${accentEdge(box, radius)}" fill="${inkColor(card.tone, theme, theme.accent)}"/>`);
  }
  const textX = box.x + style.pad;
  let textY = box.y + style.inset + fs * 0.6;
  out.push(
    `<text x="${f(textX)}" y="${f(textY)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="500" xml:space="preserve">${tspans(parseInline(card.text), ink, theme)}</text>`,
  );
  textY += fs * 0.6;
  for (const detail of style.compact ? [] : card.details) {
    textY += fs * 1.25;
    out.push(
      `<text x="${f(textX)}" y="${f(textY - fs * 0.6)}" dominant-baseline="central" font-size="${f(fs * 0.88)}" xml:space="preserve">${tspans(parseInline(detail), ink, theme, true)}</text>`,
    );
  }
  if (card.chips.length && !style.compact) {
    let chipX = textX;
    const chipY = textY + fs * 0.85;
    for (const chip of card.chips) {
      const chipWidth = style.chipW(chip);
      const chipTone = chip.tone ? theme.tone(chip.tone) : undefined;
      out.push(
        `<rect x="${f(chipX)}" y="${f(chipY - style.chipFs * 0.75)}" width="${f(chipWidth)}" height="${f(style.chipFs * 1.5)}" rx="${f(style.chipFs * 0.75)}" fill="${chipTone?.fill ?? theme.group.fill}" stroke="${chipTone?.stroke ?? theme.node.stroke}" stroke-width="0.8"/>`,
        `<text x="${f(chipX + chipWidth / 2)}" y="${f(chipY)}" dominant-baseline="central" text-anchor="middle" font-size="${f(style.chipFs)}" font-weight="600"${chip.mono ? ' font-family="ui-monospace, SFMono-Regular, Menlo, monospace"' : ''} fill="${chipTone?.text ?? theme.node.sub}">${esc(chip.text)}</text>`,
      );
      chipX += chipWidth + fs * 0.35;
    }
  }
  return out.join('');
}

export const cardFields: NonNullable<PanelPart['fields']> = {
  owner: 'text',
  ticket: 'text',
  priority: ['', 'low', 'medium', 'high'],
};
