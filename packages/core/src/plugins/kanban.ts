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

const skip = (line: string) => !line.trim();

/** a WIP limit, or undefined when blank or not a number of 0 or more */
function readLimit(value: string | undefined) {
  if (value === undefined || !value.trim()) {
    return undefined;
  }
  const limit = Number(value);
  return Number.isFinite(limit) && limit >= 0 ? limit : undefined;
}

function parseKanban(body: string[], _props: Props, warn: (i: number, msg: string) => void) {
  const cols: Column[] = [];
  const base = Math.min(...body.filter((line) => !skip(line)).map(indentOf));
  let card: Card | undefined;
  let cardIndent = 0;
  let cardCount = 0;
  let last = -1;
  const seen = new Set<string>();
  const close = (block: Block | undefined, end: number) => {
    if (block && block.end < 0) {
      block.end = end;
    }
  };
  body.forEach((raw, i) => {
    if (skip(raw)) {
      return;
    }
    const line = raw.trim();
    const indent = indentOf(raw);
    const prev = last;
    last = i;
    if (indent > base && card && indent > cardIndent) {
      card.details.push(line);
      return;
    }
    if (indent > base) {
      const col = cols[cols.length - 1];
      if (!col) {
        return warn(i, `kanban: "${line}" is indented like a card but has no column above it`);
      }
      close(card, prev + 1);
      card = readCard(`k${++cardCount}`, line, i, (message) => warn(i, `kanban: ${message}`));
      cardIndent = indent;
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
  const columnIndex = cols.findIndex((column) => column.id === edit.id);
  const col = cols[columnIndex];
  const ownerIndex = col ? -1 : cols.findIndex((column) => column.cards.some((entry) => entry.id === edit.id));
  const owner = cols[ownerIndex];
  const cardIndex = owner ? owner.cards.findIndex((entry) => entry.id === edit.id) : -1;
  const card = owner?.cards[cardIndex];
  const part = col ?? card;
  const lines = (block: Block) => body.slice(block.start, block.end);
  /** where a new card line in `column` goes, indented like its cards */
  const cardPad = (column: Column) =>
    ' '.repeat(column.cards[0] ? indentOf(body[column.cards[0].start]) : indentOf(body[column.start]) + 2);
  /** body with `block` cut out and `add` put in at `at` (an index into the body before the cut) */
  const move = (block: Block, at: number, add = lines(block)) => {
    const out = [...body];
    if (at >= block.end) {
      out.splice(at, 0, ...add);
      out.splice(block.start, block.end - block.start);
    } else {
      out.splice(block.start, block.end - block.start);
      out.splice(at, 0, ...add);
    }
    return out;
  };
  /** the new body, with the id of the part now at `spot` (ids follow position) */
  const done = (out: string[], spot?: Spot): PartChange => {
    if (!spot) {
      return { body: out };
    }
    const column = parseKanban(out, {}, () => {})[spot[0]];
    return {
      body: out,
      id: spot[1] === undefined ? column?.id : column?.cards[spot[1] < 0 ? column.cards.length - 1 : spot[1]]?.id,
    };
  };
  const here: Spot = col ? [columnIndex] : [ownerIndex, cardIndex];
  switch (edit.op) {
    case 'set': {
      if (!part) {
        return null;
      }
      const { key, value } = edit;
      if (card && key === 'column') {
        const targetIndex = cols.findIndex((column) => column.id === value);
        const to = cols[targetIndex];
        if (!to || to === owner) {
          return null;
        }
        const pad = cardPad(to);
        const from = indentOf(body[card.start]);
        const add = lines(card).map((line) => (line.trim() ? pad + line.slice(Math.min(from, indentOf(line))) : line));
        return done(move(card, to.end, add), [targetIndex, -1]);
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
      out[part.start] = rewriteBoardLine(body[part.start], (current, props) => {
        if (key === 'text') {
          return text || current;
        }
        if (value === null || value === '') {
          delete props[key];
        } else {
          props[key] = value;
        }
        return current;
      });
      const change = done(out, here);
      // text that would read back as something else (`b [red]` turns into a color)
      // is refused rather than written
      if (text) {
        const column = parseKanban(out, {}, () => {})[here[0]];
        const now = here[1] === undefined ? column?.title : column?.cards[here[1]]?.text;
        if (now !== text) {
          return null;
        }
      }
      return change;
    }
    case 'up':
    case 'down': {
      const list: Block[] = col ? cols : (owner?.cards ?? []);
      const i = col ? columnIndex : cardIndex;
      const j = edit.op === 'up' ? i - 1 : i + 1;
      if (!part || !list[j]) {
        return null;
      }
      return done(move(part, edit.op === 'up' ? list[j].start : list[j].end), col ? [j] : [ownerIndex, j]);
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
      return done(out, [columnIndex, -1]);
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
  const textMeasure = startMeasure(measure);
  const sizes = cols.map((column) => column.cards.map(cardSize));
  const badge = (column: Column) =>
    column.limit !== undefined ? `${column.cards.length}/${column.limit}` : `${column.cards.length}`;
  const colW = Math.max(
    fs * 11,
    ...cols.map(
      (column) =>
        textMeasure(column.title, fs, 700, theme.mono) +
        (counts ? measure(badge(column), fs * 0.8, 600, theme.mono) + fs * 1.1 : 0) +
        fs * 2.1,
    ),
    ...sizes.flat().map((size) => size.w + pad * 2 + cpad * 2),
  );
  const at: number[] = [];
  let x = 0;
  cols.forEach((column, i) => {
    if (i) {
      x += gap + Math.max(-gap * 0.7, ctx.offsets[column.id]?.x ?? 0);
    }
    at.push(x);
    x += colW;
  });
  const colH = Math.max(
    fs * 7,
    ...sizes.map((columnSizes) => headH + columnSizes.reduce((sum, size) => sum + size.h + cardGap, 0) + cpad),
  );
  return { ...style, headH, sizes, badge, colW, at, w: x, h: colH, counts };
});

function renderKanban(cols: Column[], box: Box, ctx: PanelCtx) {
  if (!cols.length) {
    return '';
  }
  const theme = ctx.theme;
  const layout = geometry(cols, ctx);
  const { fs } = layout;
  const out: string[] = [];
  const ink = nodeInk(theme);
  const radius = Math.min(theme.radius, fs * 0.6);
  const red = inkColor('red', theme, theme.accent);
  cols.forEach((column, i) => {
    const x = box.x + layout.at[i];
    const y = box.y;
    const columnTone = column.tone ? theme.groupTone(column.tone) : undefined;
    const over = column.limit !== undefined && column.cards.length > column.limit;
    out.push(
      `<rect x="${f(x)}" y="${f(y)}" width="${f(layout.colW)}" height="${f(layout.h)}" rx="${f(radius + 2)}" fill="${columnTone?.fill ?? theme.group.fill}" stroke="${over ? red : (columnTone?.stroke ?? theme.group.stroke)}" stroke-width="${over ? 2 : 1}"/>`,
    );
    const headY = y + layout.headH / 2;
    out.push(
      `<circle cx="${f(x + layout.cpad + fs * 0.35)}" cy="${f(headY)}" r="${f(fs * 0.32)}" fill="${inkColor(column.tone, theme, theme.node.sub)}"/>`,
      `<text x="${f(x + layout.cpad + fs * 1.05)}" y="${f(headY)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="700" xml:space="preserve">${tspans(parseInline(column.title), { ...ink, text: columnTone?.text ?? theme.node.text }, theme)}</text>`,
    );
    if (layout.counts) {
      const badgeText = layout.badge(column);
      const badgeWidth = ctx.measure(badgeText, fs * 0.8, 600, theme.mono) + fs * 0.9;
      const badgeX = x + layout.colW - layout.cpad - badgeWidth;
      out.push(
        `<rect x="${f(badgeX)}" y="${f(headY - fs * 0.6)}" width="${f(badgeWidth)}" height="${f(fs * 1.2)}" rx="${f(fs * 0.6)}" fill="${over ? red : theme.node.fill}" stroke="${over ? red : theme.node.stroke}"/>`,
        `<text x="${f(badgeX + badgeWidth / 2)}" y="${f(headY)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.8)}" font-weight="600" fill="${over ? (theme.dark ? '#000' : '#fff') : theme.node.sub}">${esc(badgeText)}</text>`,
      );
    }
    let cardY = y + layout.headH;
    column.cards.forEach((card, j) => {
      const size = layout.sizes[i][j];
      const cardX = x + layout.cpad;
      const cardWidth = layout.colW - layout.cpad * 2;
      out.push(renderBoardCard(card, { x: cardX, y: cardY, w: cardWidth, h: size.h }, layout, ctx));
      cardY += size.h + layout.cardGap;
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
    const layout = geometry(cols, ctx);
    return { w: layout.w, h: layout.h };
  },
  render: renderKanban,
  parts(cols) {
    const colIds = cols.map((column) => column.id);
    return cols.flatMap((column): PanelPart[] => [
      {
        id: column.id,
        label: column.title,
        kind: 'column',
        tone: column.tone,
        fields: { text: 'text', limit: 'number' },
        values: { text: column.title, ...(column.limit !== undefined && { limit: String(column.limit) }) },
        actions: ['up', 'down', 'remove', 'add'],
        adds: 'card',
      },
      ...column.cards.map((card): PanelPart => ({
        id: card.id,
        label: card.text,
        kind: 'card',
        tone: card.tone,
        fields: {
          text: 'text',
          column: colIds,
          ...cardFields,
        },
        values: { text: card.text, column: column.id, ...card.props },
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
    const layout = geometry(cols, ctx);
    return cols.slice(1).map((column, index): PanelHandle => ({
      part: column.id,
      x: box.x + layout.at[index + 1],
      y: box.y + layout.headH / 2,
      axis: 'x',
      title: `move ${column.title}`,
    }));
  },
};

export const kanban: YuhwaPlugin = {
  name: 'kanban',
  panels: [kanbanKind],
};
