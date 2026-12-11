import type { Box, PanelCtx, PanelPart, Props } from '../plugin.ts';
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
export function splitBoardLine(s: string): { text: string; props: Props } {
  const [text, props] = splitTrailingProps(s);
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
  for (const [k, v] of Object.entries(props)) {
    if (k === 'color' || k === hiddenProp) {
      continue;
    }
    if (k === 'owner') {
      chips.push({ text: `@${v}` });
    } else if (k === 'ticket') {
      chips.push({ text: v, mono: true, tone: 'blue' });
    } else if (k === 'priority') {
      if (!Object.hasOwn(PRIORITY, v)) {
        warn(`priority "${v}" (use low, medium or high)`);
      }
      chips.push({ text: v, tone: Object.hasOwn(PRIORITY, v) ? PRIORITY[v] : 'gray' });
    } else {
      chips.push({ text: v === 'true' ? k : `${k}: ${v}` });
    }
  }
  return { id, start, end: -1, text, tone: props.color, chips, details: [], props };
}

/** a line's text and props, rewritten; the color goes first, bare */
export function rewriteBoardLine(line: string, fn: (text: string, props: Props) => string): string {
  const lead = line.match(/^\s*/)![0];
  const [head, p] = splitTrailingProps(line);
  const text = head.slice(lead.length).trim();
  const t = fn(text, p);
  const { color, ...rest } = p;
  const s = serializeProps(color ? { color, ...rest } : rest);
  return `${lead}${t}${s ? ` [${s}]` : ''}`;
}

interface BoardCardStyle {
  fs: number;
  pad: number;
  cpad: number;
  cardGap: number;
  chipFs: number;
  chipW(chip: Card['chips'][number]): number;
  compact: boolean;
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
  const chipW = (c: Card['chips'][number]) => measure(c.text, chipFs, 600, c.mono || theme.mono) + chipFs * 1.1;
  // card text is start-anchored: size the card for a fallback font too
  const textM = startMeasure(measure);
  const cardSize = (k: Card) => {
    if (compact) {
      return { w: segsW(parseInline(k.text), fs, theme.mono, textM, 500), h: pad * 1.7 + fs * 1.2 };
    }
    const chipsW = k.chips.reduce((a, c) => a + chipW(c) + fs * 0.35, 0);
    const w = Math.max(
      segsW(parseInline(k.text), fs, theme.mono, textM, 500),
      chipsW,
      ...k.details.map((d) => segsW(parseInline(d), fs * 0.88, theme.mono, textM)),
    );
    const h = pad * 1.7 + fs * 1.2 + (k.chips.length ? fs * 1.5 : 0) + k.details.length * fs * 1.25;
    return { w, h };
  };
  return { fs, pad, cpad, cardGap, chipFs, chipW, compact, cardSize };
}

export function renderBoardCard(k: Card, { x: cx, y: cy, w: cw, h }: Box, G: BoardCardStyle, ctx: PanelCtx): string {
  const T = ctx.theme;
  const { fs } = G;
  const ink = nodeInk(T);
  const r = Math.min(T.radius, fs * 0.6);
  const out: string[] = [];
  const tc = k.tone ? T.tone(k.tone) : undefined;
  out.push(
    `<rect x="${f(cx)}" y="${f(cy)}" width="${f(cw)}" height="${f(h)}" rx="${f(r)}" fill="${T.node.fill}" stroke="${tc?.stroke ?? T.node.stroke}"/>`,
  );
  if (k.tone) {
    out.push(
      `<rect x="${f(cx)}" y="${f(cy + r / 2)}" width="3.5" height="${f(h - r)}" rx="1.75" fill="${inkColor(k.tone, T, T.accent)}"/>`,
    );
  }
  let ty = cy + G.pad + fs * 0.6;
  out.push(
    `<text x="${f(cx + G.pad)}" y="${f(ty)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="500" xml:space="preserve">${tspans(parseInline(k.text), ink, T)}</text>`,
  );
  ty += fs * 0.6;
  for (const d of G.compact ? [] : k.details) {
    ty += fs * 1.25;
    out.push(
      `<text x="${f(cx + G.pad)}" y="${f(ty - fs * 0.6)}" dominant-baseline="central" font-size="${f(fs * 0.88)}" xml:space="preserve">${tspans(parseInline(d), ink, T, true)}</text>`,
    );
  }
  if (k.chips.length && !G.compact) {
    let chx = cx + G.pad;
    const chy = ty + fs * 0.85;
    for (const ch of k.chips) {
      const w = G.chipW(ch);
      const ct = ch.tone ? T.tone(ch.tone) : undefined;
      out.push(
        `<rect x="${f(chx)}" y="${f(chy - G.chipFs * 0.75)}" width="${f(w)}" height="${f(G.chipFs * 1.5)}" rx="${f(G.chipFs * 0.75)}" fill="${ct?.fill ?? T.group.fill}" stroke="${ct?.stroke ?? T.node.stroke}" stroke-width="0.8"/>`,
        `<text x="${f(chx + w / 2)}" y="${f(chy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(G.chipFs)}" font-weight="600"${ch.mono ? ' font-family="ui-monospace, SFMono-Regular, Menlo, monospace"' : ''} fill="${ct?.text ?? T.node.sub}">${esc(ch.text)}</text>`,
      );
      chx += w + fs * 0.35;
    }
  }
  return out.join('');
}

export const cardFields: NonNullable<PanelPart['fields']> = {
  owner: 'text',
  ticket: 'text',
  priority: ['', 'low', 'medium', 'high'],
};
