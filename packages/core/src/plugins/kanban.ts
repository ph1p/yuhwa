/**
 * Kanban boards as a panel:
 *
 *   kanban sprint "Sprint 12" {
 *     Todo [gray]
 *       Write docs [owner: ana, priority: high]
 *       **Fix** login [red]
 *     Doing [blue, limit: 2]
 *       API v2 [ticket: MER-12]
 *         needs the new auth flow
 *     Done [green]
 *   }
 *
 * A line at the outer indent starts a column, an indented line adds a card to
 * it and deeper lines under a card are its details. Card props: a color, `owner`,
 * `ticket`, `priority: low|medium|high`; any other `key: value` shows as a chip.
 * `limit: n` on a column is its WIP limit: the count turns red above it.
 * Header props: `cards: compact` shows card titles only, `counts: hide` hides
 * the count badges (a column over its limit still turns red).
 *
 * Parts: a column by its title in lower case with `-` for spaces when that is
 * unique, else `c<n>`; cards are `k<n>`, counted over the whole board. Dragging
 * a column (`layout { sprint doing by 30 }`) adds room before it.
 */
import type {
  YuhwaPlugin,
  PanelCtx,
  PanelKind,
  Box,
  PanelHandle,
  PanelPart,
  PartChange,
  PartEdit,
  Props,
} from '../plugin.ts';
import { perPass, esc, f, inkColor, nodeInk, parseInline, startMeasure, tspans } from '../plugin.ts';
import { boardCardStyle, cardFields, readCard, renderBoardCard, rewriteBoardLine, splitBoardLine } from './board.ts';
import type { Block, Card } from './board.ts';
import { indentOf, slug } from './shared.ts';

interface Column extends Block {
  id: string;
  title: string;
  tone?: string;
  limit?: number;
  cards: Card[];
}

const skip = (l: string) => !l.trim();

/** a WIP limit, or undefined when blank or not a number of 0 or more */
function readLimit(v: string | undefined): number | undefined {
  if (v === undefined || !v.trim()) {
    return undefined;
  }
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function parseKanban(body: string[], _props: Props, warn: (i: number, msg: string) => void): Column[] {
  const cols: Column[] = [];
  const base = Math.min(...body.filter((l) => !skip(l)).map(indentOf));
  let card: Card | undefined;
  let cardIndent = 0;
  let k = 0;
  let last = -1;
  const seen = new Set<string>();
  const close = (b: Block | undefined, end: number) => {
    if (b && b.end < 0) {
      b.end = end;
    }
  };
  body.forEach((raw, i) => {
    if (skip(raw)) {
      return;
    }
    const line = raw.trim();
    const ind = indentOf(raw);
    const prev = last;
    last = i;
    if (ind > base && card && ind > cardIndent) {
      card.details.push(line);
      return;
    }
    if (ind > base) {
      const col = cols[cols.length - 1];
      if (!col) {
        return warn(i, `kanban: "${line}" is indented like a card but has no column above it`);
      }
      close(card, prev + 1);
      card = readCard(`k${++k}`, line, i, (message) => warn(i, `kanban: ${message}`));
      cardIndent = ind;
      col.cards.push(card);
      return;
    }
    close(card, prev + 1);
    close(cols[cols.length - 1], prev + 1);
    const { text, props } = splitBoardLine(line);
    const limit = readLimit(props.limit);
    if (props.limit !== undefined && limit === undefined) {
      warn(i, `kanban: limit expects a number of 0 or more, got "${props.limit}"`);
    }
    let id = slug(text);
    if (!id || seen.has(id) || /^[ck]\d+$/.test(id)) {
      id = `c${cols.length + 1}`;
    }
    seen.add(id);
    cols.push({
      id,
      start: i,
      end: -1,
      title: text,
      tone: props.color,
      limit,
      cards: [],
    });
    card = undefined;
  });
  close(card, last + 1);
  close(cols[cols.length - 1], last + 1);
  return cols;
}

/** where the part is afterwards: a column index and, for a card, its index in that column */
type Spot = [col: number, card?: number];

function editKanban(body: string[], edit: PartEdit, cols: Column[]): PartChange | null {
  const ci = cols.findIndex((c) => c.id === edit.id);
  const col = cols[ci];
  const oi = col ? -1 : cols.findIndex((c) => c.cards.some((k) => k.id === edit.id));
  const owner = cols[oi];
  const ki = owner ? owner.cards.findIndex((k) => k.id === edit.id) : -1;
  const card = owner?.cards[ki];
  const part = col ?? card;
  const lines = (b: Block) => body.slice(b.start, b.end);
  /** where a new card line in `c` goes, indented like its cards */
  const cardPad = (c: Column) =>
    ' '.repeat(c.cards[0] ? indentOf(body[c.cards[0].start]) : indentOf(body[c.start]) + 2);
  /** body with `b` cut out and `add` put in at `at` (an index into the body before the cut) */
  const move = (b: Block, at: number, add = lines(b)) => {
    const out = [...body];
    if (at >= b.end) {
      out.splice(at, 0, ...add);
      out.splice(b.start, b.end - b.start);
    } else {
      out.splice(b.start, b.end - b.start);
      out.splice(at, 0, ...add);
    }
    return out;
  };
  /** the new body, with the id of the part now at `spot` (ids follow position) */
  const done = (out: string[], spot?: Spot): PartChange => {
    if (!spot) {
      return { body: out };
    }
    const c = parseKanban(out, {}, () => {})[spot[0]];
    return { body: out, id: spot[1] === undefined ? c?.id : c?.cards[spot[1] < 0 ? c.cards.length - 1 : spot[1]]?.id };
  };
  const here: Spot = col ? [ci] : [oi, ki];
  switch (edit.op) {
    case 'set': {
      if (!part) {
        return null;
      }
      const { key, value } = edit;
      if (card && key === 'column') {
        const ti = cols.findIndex((c) => c.id === value);
        const to = cols[ti];
        if (!to || to === owner) {
          return null;
        }
        const pad = cardPad(to);
        const from = indentOf(body[card.start]);
        const add = lines(card).map((l) => (l.trim() ? pad + l.slice(Math.min(from, indentOf(l))) : l));
        return done(move(card, to.end, add), [ti, -1]);
      }
      const ok = key === 'text' || key === 'color' || (card ? Object.hasOwn(cardFields, key) : key === 'limit');
      if (!ok) {
        return null;
      }
      if (value && /[\r\n]/.test(value)) {
        return null;
      }
      if (key === 'limit' && value && readLimit(value) === undefined) {
        return null;
      }
      const text = key === 'text' ? value?.trim() : undefined;
      const out = [...body];
      out[part.start] = rewriteBoardLine(body[part.start], (t, p) => {
        if (key === 'text') {
          return text || t;
        }
        if (value === null || value === '') {
          delete p[key];
        } else {
          p[key] = value;
        }
        return t;
      });
      const change = done(out, here);
      // text that would read back as something else (`b [red]` turns into a color)
      // is refused rather than written
      if (text) {
        const c = parseKanban(out, {}, () => {})[here[0]];
        const now = here[1] === undefined ? c?.title : c?.cards[here[1]]?.text;
        if (now !== text) {
          return null;
        }
      }
      return change;
    }
    case 'up':
    case 'down': {
      const list: Block[] = col ? cols : (owner?.cards ?? []);
      const i = col ? ci : ki;
      const j = edit.op === 'up' ? i - 1 : i + 1;
      if (!part || !list[j]) {
        return null;
      }
      return done(move(part, edit.op === 'up' ? list[j].start : list[j].end), col ? [j] : [oi, j]);
    }
    case 'remove': {
      if (!part) {
        return null;
      }
      const out = [...body];
      out.splice(part.start, part.end - part.start);
      return done(out);
    }
    case 'add': {
      const out = [...body];
      if (edit.id === undefined) {
        const pad = cols[0] ? indentOf(body[cols[0].start]) : 0;
        out.splice(cols.length ? cols[cols.length - 1].end : body.length, 0, ' '.repeat(pad) + 'New column');
        return done(out, [cols.length]);
      }
      if (!col) {
        return null;
      }
      out.splice(col.end, 0, cardPad(col) + 'New card');
      return done(out, [ci, -1]);
    }
  }
}

const geometry = perPass(function geometry(cols: Column[], ctx: PanelCtx) {
  const { theme, measure } = ctx;
  const style = boardCardStyle(ctx);
  const { fs, pad, cpad, cardGap, cardSize } = style;
  const gap = fs * 0.9;
  const headH = fs * 2.4;
  const counts = ctx.props.counts !== 'hide';
  const textM = startMeasure(measure);
  const sizes = cols.map((c) => c.cards.map(cardSize));
  const badge = (c: Column) => (c.limit !== undefined ? `${c.cards.length}/${c.limit}` : `${c.cards.length}`);
  const colW = Math.max(
    fs * 11,
    ...cols.map(
      (c) =>
        textM(c.title, fs, 700, theme.mono) +
        (counts ? measure(badge(c), fs * 0.8, 600, theme.mono) + fs * 1.1 : 0) +
        fs * 2.1,
    ),
    ...sizes.flat().map((s) => s.w + pad * 2 + cpad * 2),
  );
  const at: number[] = [];
  let x = 0;
  cols.forEach((c, i) => {
    if (i) {
      x += gap + Math.max(-gap * 0.7, ctx.offsets[c.id]?.x ?? 0);
    }
    at.push(x);
    x += colW;
  });
  const colH = Math.max(fs * 7, ...sizes.map((s) => headH + s.reduce((a, b) => a + b.h + cardGap, 0) + cpad));
  return { ...style, headH, sizes, badge, colW, at, w: x, h: colH, counts };
});

function renderKanban(cols: Column[], box: Box, ctx: PanelCtx): string {
  if (!cols.length) {
    return '';
  }
  const T = ctx.theme;
  const G = geometry(cols, ctx);
  const { fs } = G;
  const out: string[] = [];
  const ink = nodeInk(T);
  const r = Math.min(T.radius, fs * 0.6);
  const red = inkColor('red', T, T.accent);
  cols.forEach((c, i) => {
    const x = box.x + G.at[i];
    const y = box.y;
    const gt = c.tone ? T.groupTone(c.tone) : undefined;
    const over = c.limit !== undefined && c.cards.length > c.limit;
    out.push(
      `<rect x="${f(x)}" y="${f(y)}" width="${f(G.colW)}" height="${f(G.h)}" rx="${f(r + 2)}" fill="${gt?.fill ?? T.group.fill}" stroke="${over ? red : (gt?.stroke ?? T.group.stroke)}" stroke-width="${over ? 2 : 1}"/>`,
    );
    const hy = y + G.headH / 2;
    out.push(
      `<circle cx="${f(x + G.cpad + fs * 0.35)}" cy="${f(hy)}" r="${f(fs * 0.32)}" fill="${inkColor(c.tone, T, T.node.sub)}"/>`,
      `<text x="${f(x + G.cpad + fs * 1.05)}" y="${f(hy)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(c.title), { ...ink, text: gt?.text ?? T.node.text }, T)}</text>`,
    );
    if (G.counts) {
      const b = G.badge(c);
      const bw = ctx.measure(b, fs * 0.8, 600, T.mono) + fs * 0.9;
      const bx = x + G.colW - G.cpad - bw;
      out.push(
        `<rect x="${f(bx)}" y="${f(hy - fs * 0.6)}" width="${f(bw)}" height="${f(fs * 1.2)}" rx="${f(fs * 0.6)}" fill="${over ? red : T.node.fill}" stroke="${over ? red : T.node.stroke}"/>`,
        `<text x="${f(bx + bw / 2)}" y="${f(hy)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.8)}" font-weight="600" fill="${over ? (T.dark ? '#000' : '#fff') : T.node.sub}">${esc(b)}</text>`,
      );
    }
    let cy = y + G.headH;
    c.cards.forEach((k, j) => {
      const s = G.sizes[i][j];
      const cx = x + G.cpad;
      const cw = G.colW - G.cpad * 2;
      out.push(renderBoardCard(k, { x: cx, y: cy, w: cw, h: s.h }, G, ctx));
      cy += s.h + G.cardGap;
    });
  });
  return out.join('');
}

export const kanbanKind: PanelKind<Column[]> = {
  name: 'kanban',
  aliases: { board: '' },
  guide:
    'a line at the outer indent is a column `Todo [color, limit: 3]`, an indented line `text [owner: ana, ticket: X-1, priority: low|medium|high, color]` a card, deeper lines its details.',
  layoutParts: 'a column by its title (lower case, `-` for spaces), else `c<n>`, adds room before it',
  syntax: 'kanban id "Title" { Todo [gray]\n  Write docs [owner: ana] }',
  options: { cards: ['full', 'compact'], counts: ['show', 'hide'] },
  help: {
    cards: 'full cards, or compact: titles only, no chips or details',
    counts: 'the card count (and WIP limit) badge on each column',
  },
  parse: parseKanban,
  measure(cols, ctx) {
    if (!cols.length) {
      return { w: 0, h: 0 };
    }
    const G = geometry(cols, ctx);
    return { w: G.w, h: G.h };
  },
  render: renderKanban,
  parts(cols) {
    const colIds = cols.map((c) => c.id);
    return cols.flatMap((c): PanelPart[] => [
      {
        id: c.id,
        label: c.title,
        kind: 'column',
        tone: c.tone,
        fields: { text: 'text', limit: 'number' },
        values: { text: c.title, ...(c.limit !== undefined && { limit: String(c.limit) }) },
        actions: ['up', 'down', 'remove', 'add'],
        adds: 'card',
      },
      ...c.cards.map((k): PanelPart => ({
        id: k.id,
        label: k.text,
        kind: 'card',
        tone: k.tone,
        fields: {
          text: 'text',
          column: colIds,
          ...cardFields,
        },
        values: { text: k.text, column: c.id, ...k.props },
        actions: ['up', 'down', 'remove'] as PanelPart['actions'],
      })),
    ]);
  },
  editPart: editKanban,
  adds: 'column',
  handles(cols, box, ctx) {
    if (!cols.length) {
      return [];
    }
    const G = geometry(cols, ctx);
    return cols.slice(1).map((c, k): PanelHandle => ({
      part: c.id,
      x: box.x + G.at[k + 1],
      y: box.y + G.headH / 2,
      axis: 'x',
      title: `move ${c.title}`,
    }));
  },
};

export const kanban: YuhwaPlugin = {
  name: 'kanban',
  panels: [kanbanKind],
};
