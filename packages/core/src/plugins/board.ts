import type { Box, Measure, PanelCtx, PanelPart, Props, Theme } from '../plugin.ts';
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
import { indentOf } from './shared.ts';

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
  hiddenProp?: string,
): Card {
  const { text, props } = splitBoardLine(line);
  const chips: Card['chips'] = [];
  for (const [key, value] of Object.entries(props)) {
    if (key === 'color' || key === hiddenProp) {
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
  const lead = line.match(/^\s*/)![0];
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

interface BoardCardStyle {
  fs: number;
  pad: number;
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
  const chipFs = fs * 0.76;
  const compact = ctx.props.cards === 'compact';
  const chipW = (chip: Card['chips'][number]) =>
    measure(chip.text, chipFs, 600, chip.mono || theme.mono) + chipFs * 1.1;
  // card text is start-anchored: size the card for a fallback font too
  const textMeasure = startMeasure(measure);
  const cardSize = (card: Card) => {
    if (compact) {
      return { w: segsW(parseInline(card.text), fs, theme.mono, textMeasure, 500), h: pad * 1.7 + fs * 1.2 };
    }
    const chipsWidth = card.chips.reduce((sum, chip) => sum + chipW(chip) + fs * 0.35, 0);
    const width = Math.max(
      segsW(parseInline(card.text), fs, theme.mono, textMeasure, 500),
      chipsWidth,
      ...card.details.map((detail) => segsW(parseInline(detail), fs * 0.88, theme.mono, textMeasure)),
    );
    const height = pad * 1.7 + fs * 1.2 + (card.chips.length ? fs * 1.5 : 0) + card.details.length * fs * 1.25;
    return { w: width, h: height };
  };
  const radius = Math.min(theme.radius, fs * 0.6);
  const headingW = (text: string, size: number) => segsW(parseInline(text), size, theme.mono, textMeasure, 700);
  return { fs, pad, cpad, cardGap, chipFs, chipW, compact, radius, textMeasure, headingW, cardSize };
}

/** a column or lane title: bold, start-anchored at `x` and centred on `y` */
export function boardHeading(text: string, x: number, y: number, size: number, color: string, theme: Theme): string {
  return `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(size)}" font-weight="700" xml:space="preserve">${tspans(parseInline(text), { ...nodeInk(theme), text: color }, theme)}</text>`;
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
    out.push(
      `<rect x="${f(box.x)}" y="${f(box.y + radius / 2)}" width="3.5" height="${f(box.h - radius)}" rx="1.75" fill="${inkColor(card.tone, theme, theme.accent)}"/>`,
    );
  }
  const textX = box.x + style.pad;
  let textY = box.y + style.pad + fs * 0.6;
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
