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
 * a column (`layout { sprint doing by 30 }`) adds room before it; dragging a
 * card moves its lines to the column and place it is dropped in.
 */
import type {
  YuhwaPlugin,
  PanelCtx,
  PanelEditing,
  PanelKind,
  Box,
  PanelHandle,
  PanelPart,
  PartChange,
  PartEdit,
  Point,
  Props,
} from '../plugin.ts';
import { perPass, esc, f, inkColor, plainText } from '../plugin.ts';
import {
  blockMove,
  boardCardStyle,
  boardHeading,
  cardFields,
  cardInFlight,
  childIndent,
  dragFaded,
  dropSlot,
  moveBlock,
  readCard,
  renderBoardCard,
  rewriteBoardLine,
  setBoardProp,
  spanDistance,
  splitBoardLine,
} from './board.ts';
import type { Block, Card } from './board.ts';
import { indentOf, moveActions, slug } from './shared.ts';

interface Column extends Block {
  id: string;
  title: string;
  tone?: string;
  limit?: number;
  cards: Card[];
}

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
  const base = Math.min(...body.filter((line) => line.trim()).map(indentOf));
  let card: Card | undefined;
  let cardIndent = 0;
  let cardCount = 0;
  const seen = new Set<string>();
  body.forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    const indent = indentOf(raw);
    const col = cols[cols.length - 1];
    if (indent > base && card && indent > cardIndent) {
      card.details.push(line);
      card.end = col.end = lineIndex + 1;
      return;
    }
    if (indent > base) {
      if (!col) {
        return warn(lineIndex, `kanban: "${line}" is indented like a card but has no column above it`);
      }
      card = readCard(`k${++cardCount}`, line, lineIndex, (message) => warn(lineIndex, `kanban: ${message}`));
      cardIndent = indent;
      col.cards.push(card);
      col.end = lineIndex + 1;
      return;
    }
    const { text, props } = splitBoardLine(line);
    const limit = readLimit(props.limit);
    if (props.limit !== undefined && limit === undefined) {
      warn(lineIndex, `kanban: limit expects a number of 0 or more, got "${props.limit}"`);
    }
    let id = slug(text);
    if (!id || seen.has(id) || /^[ck]\d+$/.test(id)) {
      id = `c${cols.length + 1}`;
    }
    seen.add(id);
    cols.push({
      id,
      start: lineIndex,
      end: lineIndex + 1,
      title: text,
      tone: props.color,
      limit,
      cards: [],
    });
    card = undefined;
  });
  return cols;
}

function editKanban(body: string[], edit: PartEdit, cols: Column[]): PartChange | null {
  const groups: (Column | Card)[][] = [cols, ...cols.map((column) => column.cards)];
  const siblings = groups.find((group) => group.some((sibling) => sibling.id === edit.id));
  const index = siblings?.findIndex((sibling) => sibling.id === edit.id) ?? -1;
  const part = siblings?.[index];
  const col = siblings === cols ? (part as Column) : undefined;
  const owner = col ? undefined : cols.find((column) => column.cards.some((entry) => entry.id === edit.id));
  /** the part starting at `start` once `out` is parsed again (ids follow position) */
  const find = (out: string[], start: number) => {
    const next = parseKanban(out, {}, () => {});
    return [...next, ...next.flatMap((column) => column.cards)].find((found) => found.start === start);
  };
  const done = (out: string[], start: number): PartChange => ({ body: out, id: find(out, start)?.id });
  switch (edit.op) {
    case 'set': {
      if (!part) {
        return null;
      }
      const { key, value } = edit;
      if (owner && key === 'column') {
        const to = cols.find((column) => column.id === value);
        if (!to || to === owner) {
          return null;
        }
        return moveCard(body, cols, part as Card, to, to.cards.length);
      }
      const ok = key === 'text' || key === 'color' || (owner ? Object.hasOwn(cardFields, key) : key === 'limit');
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
      out[part.start] =
        key === 'text'
          ? rewriteBoardLine(body[part.start], (current) => text || current)
          : setBoardProp(body[part.start], key, value);
      const next = find(out, part.start);
      // text that would read back as something else (`b [red]` turns into a color)
      // is refused rather than written
      if (text && (next && 'title' in next ? next.title : next?.text) !== text) {
        return null;
      }
      return { body: out, id: next?.id };
    }
    case 'up':
    case 'down': {
      const other = siblings?.[edit.op === 'up' ? index - 1 : index + 1];
      if (!part || !other) {
        return null;
      }
      const moved = moveBlock(body, part, edit.op === 'up' ? other.start : other.end);
      return done(moved.body, moved.start);
    }
    case 'remove': {
      if (!part) {
        return null;
      }
      const out = [...body];
      out.splice(part.start, part.end - part.start);
      return { body: out };
    }
    case 'add': {
      const out = [...body];
      if (edit.id === undefined) {
        const pad = cols[0] ? indentOf(body[cols[0].start]) : 0;
        const at = cols.length ? cols[cols.length - 1].end : body.length;
        out.splice(at, 0, ' '.repeat(pad) + 'New column');
        return done(out, at);
      }
      if (!col) {
        return null;
      }
      out.splice(col.end, 0, childIndent(body, col, col.cards[0]) + 'New card');
      return done(out, col.end);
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
  const sizes = cols.map((column) => column.cards.map(cardSize));
  const badge = (column: Column) =>
    column.limit !== undefined ? `${column.cards.length}/${column.limit}` : `${column.cards.length}`;
  const colW = Math.max(
    fs * 11,
    ...cols.map(
      (column) =>
        style.headingW(column.title, fs) +
        (counts ? measure(badge(column), fs * 0.8, 600, theme.mono) + fs * 1.1 : 0) +
        fs * 2.1,
    ),
    ...sizes.flat().map((size) => size.w + pad * 2 + cpad * 2),
  );
  const at: number[] = [];
  let x = 0;
  cols.forEach((column, columnIndex) => {
    if (columnIndex) {
      x += gap + Math.max(-gap * 0.7, ctx.offsets[column.id]?.x ?? 0);
    }
    at.push(x);
    x += colW;
  });
  const colH = Math.max(
    fs * 7,
    ...sizes.map((columnSizes) => headH + columnSizes.reduce((sum, size) => sum + size.h + cardGap, 0) + cpad),
  );
  // where each card is drawn, relative to the panel, by column
  const cards = cols.map((column, columnIndex) => {
    let cardY = headH;
    return column.cards.map((_card, cardIndex): Box => {
      const box = { x: at[columnIndex] + cpad, y: cardY, w: colW - cpad * 2, h: sizes[columnIndex][cardIndex].h };
      cardY += box.h + cardGap;
      return box;
    });
  });
  return { ...style, headH, badge, colW, at, cards, w: x, h: colH, counts };
});

type KanbanGeometry = ReturnType<typeof geometry>;

/** where a dragged card lands: column `column`, at place `k` among its other cards */
interface CardDrop {
  column: number;
  k: number;
  /** the slot's top edge, relative to the panel */
  y: number;
}

/**
 * the drop of the card at `from` (column, place) moved `offset` away: into
 * the column under its centre (or the nearest one), before the first card
 * whose centre is below it. Null when that is where it already is.
 */
function cardDrop(cols: Column[], layout: KanbanGeometry, from: [number, number], offset: Point): CardDrop | null {
  const [fromColumn, fromIndex] = from;
  const box = layout.cards[fromColumn]?.[fromIndex];
  if (!box) {
    return null;
  }
  const x = box.x + box.w / 2 + offset.x;
  const y = box.y + box.h / 2 + offset.y;
  let column = 0;
  layout.at.forEach((left, columnIndex) => {
    if (spanDistance(x, left, layout.colW) < spanDistance(x, layout.at[column], layout.colW)) {
      column = columnIndex;
    }
  });
  const others = layout.cards[column].filter((_box, cardIndex) => column !== fromColumn || cardIndex !== fromIndex);
  const slot = dropSlot(others, y, layout.cardGap, layout.headH);
  return column === fromColumn && slot.k === fromIndex ? null : { column, ...slot };
}

/** the body with `card` moved to place `k` among the other cards of `to`, indented as its cards are */
function moveCard(body: string[], cols: Column[], card: Card, to: Column, k: number): PartChange | null {
  const owner = cols.find((column) => column.cards.includes(card));
  if (!owner) {
    return null;
  }
  const others = to.cards.filter((other) => other !== card);
  const pad = childIndent(body, to, others[0] ?? (to === owner ? card : undefined));
  const { add, at } = blockMove(body, card, pad, others, k, to.start + 1);
  const moved = moveBlock(body, card, at, add);
  const next = parseKanban(moved.body, {}, () => {});
  return {
    body: moved.body,
    id: next.flatMap((column) => column.cards).find((found) => found.start === moved.start)?.id,
  };
}

function renderKanban(cols: Column[], box: Box, ctx: PanelCtx) {
  if (!cols.length) {
    return '';
  }
  const theme = ctx.theme;
  const layout = geometry(cols, ctx);
  const { fs, radius } = layout;
  const out: string[] = [];
  const red = inkColor('red', theme, theme.accent);
  cols.forEach((column, columnIndex) => {
    const x = box.x + layout.at[columnIndex];
    const y = box.y;
    const columnTone = column.tone ? theme.groupTone(column.tone) : undefined;
    const over = column.limit !== undefined && column.cards.length > column.limit;
    out.push(
      `<rect x="${f(x)}" y="${f(y)}" width="${f(layout.colW)}" height="${f(layout.h)}" rx="${f(radius + 2)}" fill="${columnTone?.fill ?? theme.group.fill}" stroke="${over ? red : (columnTone?.stroke ?? theme.group.stroke)}" stroke-width="${over ? 2 : 1}"/>`,
    );
    const headY = y + layout.headH / 2;
    out.push(
      `<circle cx="${f(x + layout.cpad + fs * 0.35)}" cy="${f(headY)}" r="${f(fs * 0.32)}" fill="${inkColor(column.tone, theme, theme.node.sub)}"/>`,
      boardHeading(column.title, x + layout.cpad + fs * 1.05, headY, fs, columnTone?.text ?? theme.node.text, theme),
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
    column.cards.forEach((card, cardIndex) => {
      const cardBox = layout.cards[columnIndex][cardIndex];
      const drawn = renderBoardCard(card, { ...cardBox, x: box.x + cardBox.x, y: box.y + cardBox.y }, layout, ctx);
      out.push(dragFaded(drawn, ctx, card.id));
    });
  });
  out.push(...dragPreview(cols, layout, box, ctx));
  return out.join('');
}

/** the card in flight and the slot it drops into, for a drag in progress in an editor */
function dragPreview(cols: Column[], layout: KanbanGeometry, box: Box, ctx: PanelCtx): string[] {
  const out: string[] = [];
  cols.forEach((column, columnIndex) =>
    column.cards.forEach((card, cardIndex) => {
      const offset = ctx.offsets[card.id];
      if (!offset) {
        return;
      }
      const drop = cardDrop(cols, layout, [columnIndex, cardIndex], offset);
      const slot = drop && {
        x: box.x + layout.at[drop.column] + layout.cpad,
        y: box.y + drop.y,
        w: layout.colW - layout.cpad * 2,
      };
      const from = layout.cards[columnIndex][cardIndex];
      out.push(cardInFlight(card, { ...from, x: box.x + from.x, y: box.y + from.y }, offset, slot, layout, ctx));
    }),
  );
  return out;
}

const EXAMPLE = `kanban sprint "Sprint 12" {
  Todo [gray]
    Write docs [owner: ana, priority: high]
    **Fix** login [red]
  Doing [blue, limit: 2]
    API v2 [ticket: MER-12]
      needs the new auth flow
  Done [green]
    Ship 1.0
}`;

/** each column as a heading with its count, each card a bullet with its chips and details */
function kanbanText(columns: Column[], opts: { ascii: boolean }): string[] {
  const bullet = opts.ascii ? '-' : '•';
  return columns.flatMap((column) => {
    const count = column.limit === undefined ? `${column.cards.length}` : `${column.cards.length}/${column.limit}`;
    const over = column.limit !== undefined && column.cards.length > column.limit ? ' OVER LIMIT' : '';
    const lines = [`${plainText(column.title)} (${count})${over}`];
    for (const card of column.cards) {
      const chips = card.chips.length ? ` [${card.chips.map((chip) => chip.text).join(', ')}]` : '';
      lines.push(`  ${bullet} ${plainText(card.text)}${chips}`);
      lines.push(...card.details.map((detail) => `      ${plainText(detail)}`));
    }
    return lines;
  });
}

export const kanbanKind: PanelKind<Column[]> = {
  name: 'kanban',
  title: 'Kanban board',
  description: 'Cards in columns, with owners, priorities and limits.',
  keywords: [],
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
  example: EXAMPLE,
  text: kanbanText,
  measure(cols, ctx) {
    if (!cols.length) {
      return { w: 0, h: 0 };
    }
    const layout = geometry(cols, ctx);
    return { w: layout.w, h: layout.h };
  },
  render: renderKanban,
};

/** The editor's half of {@link kanbanKind}: drag handles and part edits. */
export const kanbanEditing: PanelEditing<Column[]> = {
  parts(cols) {
    const colIds = cols.map((column) => column.id);
    return cols.flatMap((column, columnIndex): PanelPart[] => [
      {
        id: column.id,
        label: column.title,
        kind: 'column',
        tone: column.tone,
        fields: { text: 'text', limit: 'number' },
        values: { text: column.title, ...(column.limit !== undefined && { limit: String(column.limit) }) },
        actions: [...moveActions(columnIndex, cols.length), 'remove', 'add'],
        adds: 'card',
      },
      ...column.cards.map((card, cardIndex): PanelPart => ({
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
        actions: [...moveActions(cardIndex, column.cards.length), 'remove'],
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
    const gaps = cols.slice(1).map((column, index): PanelHandle => ({
      part: column.id,
      x: box.x + layout.at[index + 1],
      y: box.y + layout.headH / 2,
      axis: 'x',
      title: `move ${column.title}`,
    }));
    // each card is a grip: dropped in a column it moves there, before the card below the drop
    const cards = cols.flatMap((column, columnIndex) =>
      column.cards.map((card, cardIndex): PanelHandle => {
        const at = layout.cards[columnIndex][cardIndex];
        return {
          part: card.id,
          x: box.x + at.x + at.w / 2,
          y: box.y + at.y + at.h / 2,
          title: `move ${card.text}`,
          areas: [{ ...at, x: box.x + at.x, y: box.y + at.y }],
          editPosition(body, offset) {
            const drop = cardDrop(cols, layout, [columnIndex, cardIndex], offset);
            return drop && (moveCard(body, cols, card, cols[drop.column], drop.k)?.body ?? null);
          },
        };
      }),
    );
    return [...gaps, ...cards];
  },
};

export const kanban: YuhwaPlugin = {
  name: 'kanban',
  description: 'Adds the kanban board panel.',
  panels: [kanbanKind],
};
