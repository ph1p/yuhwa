/**
 * Timelines as a panel:
 *
 *   timeline roadmap "Roadmap" {
 *     2025 Q1: Private beta
 *       40 design partners
 *     2025 Q2 [green]: **Launch**
 *     2025 Q4 [amber]: EU region
 *   }
 *
 * `when [color]: title`, then indented detail lines. A colon only splits
 * when a space follows it, so times like `12:30: deploy` work. Add
 * `[direction: down]` to the header to run top to bottom.
 *
 * Draggable parts (`layout { roadmap e3 by 40 }`): an event, by its `when` when
 * that is one word and unique, else `e<n>`, adds room before it along the axis.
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
} from '../plugin.ts';
import {
  perPass,
  esc,
  f,
  inkColor,
  nodeInk,
  parseInline,
  plainText,
  segsW,
  tspans,
  onlyColor,
  parseProps,
  setLineProp,
  splitTrailingProps,
  words,
} from '../plugin.ts';
import { isComment, maxOf, moveActions, padOf, paper, withIndices } from './shared.ts';

interface Event {
  when: string;
  title: string;
  tone?: string;
  details: string[];
}

/** what stands before the colon; blanks right before it belong to it */
const WHEN = String.raw`${words()}(?:\s+(?=:))?`;
const EVENT_RE = new RegExp(String.raw`^(${WHEN})(?:\s*\[([^\]]+)\])?:\s+(.*)$`);
const HEAD_RE = new RegExp(String.raw`^(\s*${WHEN})(?:\s*\[([^\]]*)\])?(:\s+.*)$`);

/** a detail line: indented under its event */
const isDetail = (raw: string) => /^\s/.test(raw);

function parseTimeline(body: string[], _props: unknown, warn: (i: number, msg: string) => void) {
  const events: Event[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    if (isDetail(raw)) {
      if (events.length) {
        events[events.length - 1].details.push(line);
      } else {
        warn(i, 'timeline: a detail line needs an event above it');
      }
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const match = core.match(EVENT_RE);
    if (match) {
      events.push({
        when: match[1].trim(),
        tone: tail.color ?? parseProps(match[2]).color,
        title: match[3],
        details: [],
      });
    } else {
      warn(i, `timeline: cannot read "${line}" (expected "when: title", or an indented detail under it)`);
    }
  });
  return events;
}

function eventParts(events: Event[]) {
  const seen = new Set<string>();
  return events.map((event, i) => {
    const id = !/\s/.test(event.when) && !seen.has(event.when) && !/^e\d+$/.test(event.when) ? event.when : `e${i + 1}`;
    seen.add(id);
    return id;
  });
}

/** body index of each event's `when: title` line */
function eventLines(body: string[]) {
  const out: number[] = [];
  body.forEach((raw, i) => {
    const line = raw.trim();
    // match the parser: trailing `[props]` come off before the event pattern
    if (line && !isComment(line) && !isDetail(raw) && EVENT_RE.test(splitTrailingProps(line, onlyColor)[0])) {
      out.push(i);
    }
  });
  return out;
}

/** each event's body span: its `when: title` line through its last detail line */
function eventBlocks(body: string[]) {
  const starts = eventLines(body);
  return starts.map((start, k) => {
    const stop = starts[k + 1] ?? body.length;
    let end = start + 1;
    for (let i = start + 1; i < stop; i++) {
      if (body[i].trim() && isDetail(body[i])) {
        end = i + 1;
      }
    }
    return { start, end };
  });
}

/** the event line with its `when` (group 1) or title (group 3) replaced, keeping indent and props */
function setEventText(line: string, group: 1 | 3, value: string) {
  const trimmed = line.trim();
  const match = withIndices(EVENT_RE).exec(splitTrailingProps(trimmed, onlyColor)[0]);
  const span = match?.indices?.[group];
  if (!span) {
    return null;
  }
  // `when` as matched keeps the blanks before `[props]`; write over the name only
  const [start, end] = group === 1 ? [span[0], span[0] + match[1].trimEnd().length] : span;
  return padOf(line) + trimmed.slice(0, start) + value + trimmed.slice(end);
}

const quiet = () => {};

/** the part id event `k` has once `body` is read again, when it reads back as `want` */
function idAfter(body: string[], k: number, want?: Partial<Event>): PartChange | null {
  const events = parseTimeline(body, null, quiet);
  const event = events[k];
  if (
    !event ||
    (want?.when !== undefined && event.when !== want.when) ||
    (want?.title !== undefined && event.title !== want.title)
  ) {
    return null;
  }
  return { body, id: eventParts(events)[k] };
}

/** a `when` for a new event: the year after a numeric last one, else `Next` */
function nextWhen(events: Event[]) {
  const last = events[events.length - 1]?.when;
  return last && /^\d+$/.test(last) ? `${Number(last) + 1}` : 'Next';
}

/**
 * One edit to the timeline body: an event's `when`, title or color; moving
 * it (with its details) past its neighbour; removing it with its details;
 * `add` with no part appends an event.
 */
function editTimeline(body: string[], edit: PartEdit, events: Event[]): PartChange | null {
  const blocks = eventBlocks(body);
  if (edit.op === 'add') {
    if (edit.id !== undefined) {
      return null;
    }
    const last = blocks[blocks.length - 1];
    const at = last ? last.end : body.length;
    const pad = last ? padOf(body[last.start]) : '';
    const out = [...body];
    out.splice(at, 0, `${pad}${nextWhen(events)}: New event`);
    return idAfter(out, blocks.length);
  }
  const k = eventParts(events).indexOf(edit.id);
  const block = blocks[k];
  if (!block) {
    return null;
  }
  if (edit.op === 'remove') {
    return { body: [...body.slice(0, block.start), ...body.slice(block.end)] };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const j = edit.op === 'up' ? k - 1 : k + 1;
    const other = blocks[j];
    if (!other) {
      return null;
    }
    const [first, second] = j < k ? [other, block] : [block, other];
    const out = [
      ...body.slice(0, first.start),
      ...body.slice(second.start, second.end),
      ...body.slice(first.end, second.start),
      ...body.slice(first.start, first.end),
      ...body.slice(second.end),
    ];
    return idAfter(out, j);
  }
  if (edit.op !== 'set') {
    return null;
  }
  const line = body[block.start];
  const value = edit.value?.trim() || null;
  let next: string | null = null;
  if (edit.key === 'color') {
    next = setLineProp(line, HEAD_RE, 'color', value, onlyColor);
  } else if (edit.key === 'when' || edit.key === 'text') {
    if (!value) {
      return null;
    }
    next = setEventText(line, edit.key === 'when' ? 1 : 3, value);
  }
  if (next === null || next === line) {
    return null;
  }
  const out = body.map((text, i) => (i === block.start ? next : text));
  const want = edit.key === 'when' ? { when: value! } : edit.key === 'text' ? { title: value! } : undefined;
  return idAfter(out, k, want);
}

function timelineParts(events: Event[]): PanelPart[] {
  return eventParts(events).map((id, i) => ({
    id,
    label: `${events[i].when}: ${events[i].title}`,
    kind: 'event',
    tone: events[i].tone,
    fields: { when: 'text', text: 'text' },
    values: { when: events[i].when, text: events[i].title },
    actions: [...moveActions(i, events.length), 'remove'],
  }));
}

const geometry = perPass(function geometry(events: Event[], ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.9;
  const vertical = props.direction === 'down';
  const textWidth = (text: string, size = fs, weight = 400) =>
    segsW(parseInline(text), size, theme.mono, measure, weight);
  const whenW = events.map((event) => measure(event.when, fs * 0.9, 600, theme.mono));
  const bodyW = events.map((event) =>
    maxOf(
      event.details.map((detail) => textWidth(detail, fs * 0.92)),
      textWidth(event.title, fs, 600),
    ),
  );
  const lines = events.map((event) => 1 + event.details.length);
  const parts = eventParts(events);
  // each event's step along the axis, plus the room a drag added before it
  const steps = vertical
    ? lines.map((count) => count * fs * 1.45 + fs * 1.2)
    : events.map((_, i) => Math.max(whenW[i], bodyW[i], fs * 7) + fs * 1.6);
  const gap = fs * (vertical ? 1.2 : 1.6);
  const at = [0];
  for (let i = 1; i < steps.length; i++) {
    at.push(at[i - 1] + steps[i - 1] + Math.max(-gap * 0.75, ctx.offsets[parts[i]]?.x ?? 0));
  }
  const end = events.length ? at[at.length - 1] + steps[steps.length - 1] - gap : 0;
  if (vertical) {
    const left = maxOf(whenW, 0) + 18;
    return { fs, vertical, left, at, parts, w: left + 22 + maxOf(bodyW, 0), h: end + fs * 0.6 };
  }
  return { fs, vertical, left: 0, at, parts, w: end, h: fs * 3.4 + maxOf(lines, 1) * fs * 1.45 };
});

function renderTimeline(events: Event[], box: Box, ctx: PanelCtx) {
  if (!events.length) {
    return '';
  }
  const theme = ctx.theme;
  const geo = geometry(events, ctx);
  const { fs } = geo;
  const ink = nodeInk(theme);
  const axis = theme.group.stroke;
  const out: string[] = [];
  const dot = (x: number, y: number, event: Event) => {
    const color = inkColor(event.tone, theme, theme.accent);
    return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(fs * 0.42)}" fill="${paper(theme)}" stroke="${color}" stroke-width="2.5"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(fs * 0.18)}" fill="${color}"/>`;
  };
  const text = (x: number, y: number, source: string, size: number, weight: number, anchor: string, muted: boolean) =>
    `<text x="${f(x)}" y="${f(y)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${f(size)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} xml:space="preserve">${tspans(parseInline(source), ink, theme, muted)}</text>`;
  if (geo.vertical) {
    const ax = box.x + geo.left;
    out.push(
      `<path d="M${f(ax)},${f(box.y + fs * 0.5)}V${f(box.y + geo.h - fs * 0.5)}" stroke="${axis}" stroke-width="2" stroke-linecap="round"/>`,
    );
    events.forEach((event, i) => {
      const y = box.y + fs * 0.5 + geo.at[i];
      out.push(
        `<text x="${f(ax - 16)}" y="${f(y)}" dominant-baseline="central" text-anchor="end" font-size="${f(fs * 0.9)}" font-weight="600" fill="${inkColor(event.tone, theme, theme.node.sub)}">${esc(event.when)}</text>`,
      );
      out.push(dot(ax, y, event));
      out.push(text(ax + 20, y, event.title, fs, 600, 'start', false));
      event.details.forEach((detail, k) =>
        out.push(text(ax + 20, y + (k + 1) * fs * 1.45, detail, fs * 0.92, 400, 'start', true)),
      );
    });
    return out.join('');
  }
  const ay = box.y + fs * 1.9;
  out.push(
    `<path d="M${f(box.x)},${f(ay)}H${f(box.x + box.w)}" stroke="${axis}" stroke-width="2" stroke-linecap="round"/>`,
  );
  events.forEach((event, i) => {
    const x = box.x + geo.at[i];
    out.push(
      `<text x="${f(x)}" y="${f(box.y + fs * 0.5)}" dominant-baseline="central" font-size="${f(fs * 0.9)}" font-weight="600" fill="${inkColor(event.tone, theme, theme.node.sub)}">${esc(event.when)}</text>`,
    );
    out.push(dot(x + fs * 0.42, ay, event));
    out.push(text(x, ay + fs * 1.55, event.title, fs, 600, 'start', false));
    event.details.forEach((detail, k) =>
      out.push(text(x, ay + fs * 1.55 + (k + 1) * fs * 1.45, detail, fs * 0.92, 400, 'start', true)),
    );
  });
  return out.join('');
}

const TIMELINE_EXAMPLE = `timeline roadmap "Roadmap" {
  direction: right
  2025 Q1: Private beta
    40 design partners
  2025 Q2 [green]: **Launch**
    public docs
    pricing
  2025 Q4 [amber]: EU region
}`;

function timelineText(events: Event[], opts: { ascii: boolean }): string[] {
  const [bullet, detailBullet] = opts.ascii ? ['*', '-'] : ['●', '·'];
  const whenWidth = maxOf(
    events.map((event) => plainText(event.when).length),
    0,
  );
  const rows: string[] = [];
  for (const event of events) {
    rows.push(`${plainText(event.when).padEnd(whenWidth)}  ${bullet} ${plainText(event.title)}`);
    for (const detail of event.details) {
      rows.push(`${' '.repeat(whenWidth + 2)}  ${detailBullet} ${plainText(detail)}`);
    }
  }
  return rows;
}

export const timelineKind: PanelKind<Event[]> = {
  name: 'timeline',
  title: 'Timeline',
  description: 'Events in time order, with detail lines under each.',
  guide:
    '`when [color]: title`, then indented detail lines under it. The colon needs a space after it, so `12:30: deploy` works.',
  layoutParts: 'an event by its one-word `when`, else `e<n>`, adds room before it',
  syntax: 'timeline id "Title" { direction: down; 2025 Q1: Launch }',
  options: { direction: ['right', 'down'] },
  help: { direction: 'run left to right (default) or top to bottom' },
  example: TIMELINE_EXAMPLE,
  text: timelineText,
  parse: parseTimeline,
  measure(events, ctx) {
    if (!events.length) {
      return { w: 0, h: 0 };
    }
    const geo = geometry(events, ctx);
    return { w: geo.w, h: geo.h };
  },
  render: renderTimeline,
};

/** The editor's half of {@link timelineKind}: drag handles and part edits. */
export const timelineEditing: PanelEditing<Event[]> = {
  parts: timelineParts,
  editPart: editTimeline,
  adds: 'event',
  handles(events, box, ctx) {
    if (!events.length) {
      return [];
    }
    const geo = geometry(events, ctx);
    return events.slice(1).map((event, k): PanelHandle =>
      geo.vertical
        ? {
            part: geo.parts[k + 1],
            x: box.x + geo.left,
            y: box.y + ctx.fs * 0.45 + geo.at[k + 1],
            axis: 'y',
            title: `move ${event.when}`,
          }
        : {
            part: geo.parts[k + 1],
            x: box.x + geo.at[k + 1] + geo.fs * 0.42,
            y: box.y + geo.fs * 1.9,
            axis: 'x',
            title: `move ${event.when}`,
          },
    );
  },
};

export const timeline: YuhwaPlugin = {
  name: 'timeline',
  description: 'Adds the timeline panel.',
  panels: [timelineKind],
};
