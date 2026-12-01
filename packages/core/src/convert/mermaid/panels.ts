/**
 * Mermaid diagram types that map to one yuhwa panel: sequence, timeline,
 * gitGraph, pie, xychart, journey, mindmap, gantt, quadrantChart, kanban.
 */
import {
  type Converter,
  type Ctx,
  type Line,
  PALETTE,
  cleanLabel,
  common,
  oneLine,
  panel,
  panelId,
  pv,
  q,
  splitList,
  titleOf,
  toId,
} from './util.ts';
import { table } from '../../core/guard.ts';

interface TitleState {
  title?: string;
}

const SECTION_RE = /^section\s+(.*)$/;

/** a title line, else the front matter title */
function takeTitle(l: Line, state: TitleState): boolean {
  const t = titleOf(l.text);
  if (t === undefined) {
    return false;
  }
  state.title = t;
  return true;
}

/**
 * Hands every statement that is neither shared (comments, accessibility) nor a
 * title line to `read`, and warns about each one `read` does not recognise.
 */
function readStatements(lines: Line[], ctx: Ctx, state: TitleState, read: (l: Line) => boolean): void {
  for (const l of lines) {
    if (common(l, ctx) || takeTitle(l, state)) {
      continue;
    }
    if (!read(l)) {
      ctx.warn(l.line, `could not read "${l.text}"`);
    }
  }
}

/** `head [a, b]`, or just `head` without options */
function withOptions(head: string, options: string[]): string {
  return options.length ? `${head} [${options.join(', ')}]` : head;
}

/** pushes each non-empty detail as a `  - detail` row */
function pushDetails(body: string[], details: string[]): void {
  for (const detail of details.filter(Boolean)) {
    body.push(`  - ${detail}`);
  }
}

// ---------------------------------------------------------------- sequence

const MSG_RE = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-]?)\s*(.+?)\s*:\s*(.*)$/;
const BLOCK_RE = /^(loop|alt|else|opt|par|and|critical|option|break)\b\s*(.*)$/;
const PARTICIPANT_RE = /^(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/;
const NOTE_RE = /^note\s+(?:right of|left of|over)\s+([^:]+?)\s*:\s*(.*)$/i;
const SEQUENCE_SKIPPED_RE = /^(activate|deactivate|create|destroy|box|link|links|properties|details)\b/;

/**
 * Maps Mermaid participant names to yuhwa ids. A participant is declared in
 * `body` the first time it gets a label, or when its id differs from its name.
 */
function participantIds(body: string[]) {
  const ids = new Map<string, string>();
  const declared = new Set<string>();
  return (raw: string, label?: string, actor = false): string => {
    const name = raw.trim();
    let id = ids.get(name);
    const fresh = !id;
    if (!id) {
      id = toId(name);
      ids.set(name, id);
    }
    if (label !== undefined || (fresh && id !== name)) {
      const keyword = actor ? 'actor' : 'participant';
      const text = label ?? name;
      if (!declared.has(id)) {
        body.push(text === id ? `${keyword} ${id}` : `${keyword} ${id} ${q(text)}`);
      }
      declared.add(id);
    }
    return id;
  };
}

/** warns about the parts of a message arrow yuhwa does not draw, returns the yuhwa arrow */
function sequenceArrow(arrow: string, activation: string, ctx: Ctx, line: number): string {
  if (activation) {
    ctx.warnOnce('act', line, 'activation markers (+/-) are skipped');
  }
  if (arrow.endsWith('x')) {
    ctx.warnOnce('cross', line, 'cross arrow ends (-x) are drawn as normal arrows');
  }
  if (arrow.startsWith('<<')) {
    ctx.warnOnce('bidi', line, 'two-way arrows (<<->>) are drawn one way');
  }
  return arrow.replace(/^<</, '').startsWith('--') ? '-->' : '->';
}

export const sequence: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  const participant = participantIds(body);
  let numbered = false;

  const readParticipant = (l: Line): boolean => {
    const m = l.text.match(PARTICIPANT_RE);
    if (!m) {
      return false;
    }
    const [, kind, rawName, alias] = m;
    let name = rawName;
    if (/@\{/.test(name)) {
      ctx.warnOnce('ptype', l.line, 'participant types (@{ "type": … }) are skipped');
      name = name.replace(/@\{.*$/, '');
    }
    participant(name, alias !== undefined ? oneLine(alias) : name.trim(), kind === 'actor');
    return true;
  };

  const readNote = (l: Line): boolean => {
    const m = l.text.match(NOTE_RE);
    if (!m) {
      return false;
    }
    const who = m[1].split(',').map((s) => participant(s));
    body.push(`note ${who.join(', ')}: ${oneLine(m[2])}`);
    return true;
  };

  const readBlock = (l: Line): boolean => {
    const m = l.text.match(BLOCK_RE);
    if (!m) {
      return false;
    }
    ctx.warnOnce('block', l.line, 'loop/alt/opt/par blocks become "--- … ---" dividers');
    body.push(`--- ${[m[1], oneLine(m[2])].filter(Boolean).join(' ')} ---`);
    return true;
  };

  const skipUnsupported = (l: Line): boolean => {
    if (/^rect\b/.test(l.text)) {
      ctx.warnOnce('rect', l.line, '"rect" highlight boxes are skipped');
      return true;
    }
    const m = l.text.match(SEQUENCE_SKIPPED_RE);
    if (!m) {
      return false;
    }
    ctx.warnOnce(m[1], l.line, `"${m[1]}" is not supported and was skipped`);
    return true;
  };

  const readMessage = (l: Line): boolean => {
    const m = l.text.match(MSG_RE);
    if (!m) {
      return false;
    }
    const [, from, arrow, activation, to, text] = m;
    const yuhwaArrow = sequenceArrow(arrow, activation, ctx, l.line);
    body.push(`${participant(from)} ${yuhwaArrow} ${participant(to)}: ${oneLine(text)}`);
    return true;
  };

  readStatements(lines, ctx, state, (l) => {
    if (l.text === 'autonumber' || l.text.startsWith('autonumber ')) {
      numbered = true;
      return true;
    }
    return (
      readParticipant(l) || readNote(l) || readBlock(l) || l.text === 'end' || skipUnsupported(l) || readMessage(l)
    );
  });
  return panel('sequence', panelId(state.title, 'seq'), state.title, numbered ? ['numbered'] : [], body);
};

// ---------------------------------------------------------------- timeline

export const timeline: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  let tone: string | undefined;
  let sections = 0;

  const addEvent = (l: Line, [when, title, ...details]: string[]): void => {
    const toneOption = tone ? ` [${tone}]` : '';
    if (!title) {
      ctx.warn(l.line, `event "${when}" has no text`);
      body.push(`${when}${toneOption}: ${when}`);
      return;
    }
    body.push(`${when}${toneOption}: ${title}`);
    pushDetails(body, details);
  };

  // a `: detail` line continues the event above it
  const addDetails = (l: Line, parts: string[]): void => {
    if (!body.length || body[body.length - 1].startsWith('//')) {
      ctx.warn(l.line, `event detail "${l.text}" has no event above it`);
      return;
    }
    pushDetails(body, parts.slice(1));
  };

  readStatements(lines, ctx, state, (l) => {
    const section = l.text.match(SECTION_RE);
    if (section) {
      tone = PALETTE[sections++ % PALETTE.length];
      ctx.warnOnce('section', l.line, 'timeline sections become a colour per section');
      body.push(`// ${oneLine(section[1])}`);
      return true;
    }
    const parts = l.text.split(/\s*:\s*/).map((p) => oneLine(p));
    if (l.text.startsWith(':')) {
      addDetails(l, parts);
    } else {
      addEvent(l, parts);
    }
    return true;
  });
  return panel('timeline', panelId(state.title, 'events'), state.title, [], body);
};

// ---------------------------------------------------------------- gitGraph

const ATTR_RE = /(\w+)\s*:\s*("[^"]*"|\S+)/g;
const COMMIT_RE = /^commit\b(.*)$/;
const BRANCH_RE = /^branch\s+("[^"]*"|\S+)(.*)$/;
const CHECKOUT_RE = /^(checkout|switch)\s+(.+)$/;
const MERGE_RE = /^merge\s+("[^"]*"|\S+)(.*)$/;
const CHERRY_PICK_RE = /^cherry-pick\b(.*)$/;

/** `key: value` and `key: "quoted value"` pairs */
function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(ATTR_RE)) {
    out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

const gitName = (s: string): string =>
  s
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_./-]/gu, '_')
    .replace(/^[^\p{L}\p{N}_]+/u, '');

/** the id, tag and type options shared by commits and merges */
function commitOptions(a: Record<string, string>): string[] {
  const options: string[] = [];
  if (a.id) {
    options.push(`id: ${pv(gitName(a.id))}`);
  }
  if (a.tag) {
    options.push(`tag: ${pv(a.tag)}`);
  }
  const type = a.type?.toUpperCase();
  if (type === 'HIGHLIGHT') {
    options.push('highlight');
  } else if (type === 'REVERSE') {
    options.push('reverse');
  }
  return options;
}

/** panel props for the `LR`/`TB`/`BT` header word */
function gitDirection(lines: Line[], ctx: Ctx): string[] {
  const direction = ctx.header.match(/^\s*(LR|TB|BT)\s*:?/)?.[1];
  if (direction === 'BT') {
    ctx.warn(lines[0]?.line ?? 1, 'bottom-to-top git graphs are drawn top to bottom');
  }
  return direction === 'TB' || direction === 'BT' ? ['direction: down'] : [];
}

export const git: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const props = gitDirection(lines, ctx);
  const body: string[] = [];

  const readCherryPick = (l: Line, a: Record<string, string>): void => {
    if (a.parent) {
      ctx.warnOnce('parent', l.line, 'cherry-pick "parent" is skipped');
    }
    if (a.tag) {
      ctx.warnOnce('cptag', l.line, 'cherry-pick "tag" is skipped');
    }
    if (!a.id) {
      ctx.warn(l.line, 'cherry-pick needs an id');
    } else {
      body.push(`cherry-pick ${gitName(a.id)}`);
    }
  };

  readStatements(lines, ctx, state, (l) => {
    const t = l.text;
    let m: RegExpMatchArray | null;
    if ((m = t.match(COMMIT_RE))) {
      const a = attrs(m[1]);
      body.push(withOptions(a.msg ? `commit ${q(a.msg)}` : 'commit', commitOptions(a)));
    } else if ((m = t.match(BRANCH_RE))) {
      const order = attrs(m[2]).order;
      body.push(withOptions(`branch ${gitName(m[1])}`, order ? [`order: ${order}`] : []));
    } else if ((m = t.match(CHECKOUT_RE))) {
      body.push(`${m[1]} ${gitName(m[2])}`);
    } else if ((m = t.match(MERGE_RE))) {
      body.push(withOptions(`merge ${gitName(m[1])}`, commitOptions(attrs(m[2]))));
    } else if ((m = t.match(CHERRY_PICK_RE))) {
      readCherryPick(l, attrs(m[1]));
    } else {
      return false;
    }
    return true;
  });
  return panel('git', panelId(state.title, 'history'), state.title, props, body);
};

// ---------------------------------------------------------------- pie

const PIE_SLICE_RE = /^("[^"]*"|'[^']*'|[^:]+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/;

/** a chart row label, quoted when it would confuse the row syntax */
const chartLabel = (s: string): string => (/[[\]:]|^"/.test(s) ? q(s) : s);

export const pie: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const headerTitle = ctx.header.replace(/\bshowData\b/, '').trim();
  if (headerTitle) {
    state.title = titleOf(headerTitle) ?? state.title;
  }
  const body: string[] = [];
  readStatements(lines, ctx, state, (l) => {
    if (l.text === 'showData') {
      return true;
    }
    const m = l.text.match(PIE_SLICE_RE);
    if (m) {
      body.push(`${chartLabel(oneLine(m[1]))}: ${m[2]}`);
    }
    return !!m;
  });
  return panel('chart', panelId(state.title, 'pie'), state.title, ['type: pie'], body);
};

// ---------------------------------------------------------------- xychart

const X_AXIS_RE = /^x-axis\b\s*(?:"[^"]*"|[^\s[]+)?\s*(.*)$/;
const SERIES_RE = /^(bar|line)\b\s*(?:"[^"]*")?\s*(\[.*\])\s*$/;

interface Series {
  type: 'bar' | 'line';
  values: string[];
  line: number;
}

/** one chart panel per series, since a yuhwa chart plots one series */
function seriesCharts(series: Series[], categories: string[], horizontal: boolean, title?: string): string[] {
  const base = panelId(title, 'xy');
  if (!series.length) {
    return panel('chart', base, title, ['type: column'], []);
  }
  const out: string[] = [];
  series.forEach((s, k) => {
    const body = s.values.map((v, i) => `${chartLabel(categories[i] ?? String(i + 1))}: ${v}`);
    const type = s.type === 'line' ? 'line' : horizontal ? 'bar' : 'column';
    if (k) {
      out.push('');
    }
    out.push(...panel('chart', k ? `${base}${k + 1}` : base, title, [`type: ${type}`], body));
  });
  return out;
}

export const xychart: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  let categories: string[] = [];
  const series: Series[] = [];
  readStatements(lines, ctx, state, (l) => {
    const xAxis = l.text.match(X_AXIS_RE);
    if (xAxis) {
      const rest = xAxis[1].trim();
      if (rest.startsWith('[')) {
        categories = splitList(rest).map((c) => oneLine(c));
      } else {
        ctx.warnOnce('xrange', l.line, 'a numeric x-axis range becomes 1, 2, 3, …');
      }
      return true;
    }
    if (/^y-axis\b/.test(l.text)) {
      ctx.warnOnce('yaxis', l.line, 'the y-axis title and range are skipped; the chart scales to the data');
      return true;
    }
    const s = l.text.match(SERIES_RE);
    if (s) {
      series.push({ type: s[1] as Series['type'], values: splitList(s[2]), line: l.line });
    }
    return !!s;
  });
  if (series.length > 1) {
    ctx.warn(series[1].line, 'each xychart series becomes its own chart; yuhwa charts plot one series');
  }
  return seriesCharts(series, categories, /\bhorizontal\b/.test(ctx.header), state.title);
};

// ---------------------------------------------------------------- journey

const JOURNEY_TASK_RE = /^(.+?)\s*:\s*(\d+(?:\.\d+)?)\s*(?::\s*(.*))?$/;

/** red for unhappy scores (≤ 2), amber in between, green from 4 */
const scoreTone = (score: number): string => (score <= 2 ? 'red' : score < 4 ? 'amber' : 'green');

export const journey: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  readStatements(lines, ctx, state, (l) => {
    const section = l.text.match(SECTION_RE);
    if (section) {
      body.push(`// ${oneLine(section[1])}`);
      return true;
    }
    const m = l.text.match(JOURNEY_TASK_RE);
    if (!m) {
      return false;
    }
    const [, task, score, actors] = m;
    if (actors) {
      ctx.warnOnce('actors', l.line, 'journey actors are skipped; scores become a column chart');
    }
    body.push(`${chartLabel(oneLine(task))} [${scoreTone(Number(score))}]: ${score}`);
    return true;
  });
  return panel('chart', panelId(state.title, 'journey'), state.title, ['type: column'], body);
};

// ---------------------------------------------------------------- mindmap

// opening, closing, yuhwa shape ('' = keep the default look)
const MM_SHAPES: [string, string, string][] = [
  ['((', '))', 'circle'],
  ['))', '((', ''],
  ['{{', '}}', ''],
  ['(', ')', 'pill'],
  ['[', ']', 'box'],
  [')', '(', ''],
];

function mindNode(text: string, ctx: Ctx, line: number): { text: string; shape?: string } {
  let t = text;
  if (/:::/.test(t)) {
    ctx.warnOnce('mmclass', line, 'mindmap classes (:::) are skipped');
    t = t.replace(/\s*:::.*$/, '');
  }
  for (const [open, close, shape] of MM_SHAPES) {
    const i = t.indexOf(open);
    if (i < 0 || !t.endsWith(close) || t.length < i + open.length + close.length) {
      continue;
    }
    if (!/^[\w-]*$/.test(t.slice(0, i))) {
      continue;
    }
    if (!shape) {
      ctx.warnOnce('mmshape', line, 'cloud, bang and hexagon mindmap shapes use the default look');
    }
    return { text: cleanLabel(t.slice(i + open.length, t.length - close.length), true), shape: shape || undefined };
  }
  return { text: cleanLabel(t, true) };
}

export const mindmap: Converter = (lines, ctx) => {
  const body: string[] = [];
  // indents of the open ancestors of the current line
  const ancestors: number[] = [];
  let roots = 0;
  for (const l of lines) {
    if (common(l, ctx)) {
      continue;
    }
    if (l.text.startsWith('::icon(')) {
      ctx.warnOnce('icon', l.line, 'mindmap icons (::icon) are skipped');
      continue;
    }
    while (ancestors.length && ancestors[ancestors.length - 1] >= l.indent) {
      ancestors.pop();
    }
    const depth = ancestors.length;
    ancestors.push(l.indent);
    if (depth === 0 && roots++) {
      ctx.warn(l.line, 'a mindmap has one root; this node starts a second tree');
    }
    const node = mindNode(l.text, ctx, l.line);
    const text = node.text.replace(/\s*\n\s*/g, ' ');
    body.push('  '.repeat(depth) + text + (node.shape ? ` [shape: ${node.shape}]` : ''));
  }
  return panel('mindmap', panelId(ctx.title, 'map'), ctx.title, ['layout: both'], body);
};

// ---------------------------------------------------------------- gantt

const TAGS = new Set(['done', 'active', 'crit', 'milestone']);
const GANTT_SKIP =
  /^(axisFormat|tickInterval|excludes|includes|weekday|weekend|todayMarker|inclusiveEndDates|topAxis|displayMode|click)\b/;
const GANTT_TASK_RE = /^([^:]+?)\s*:\s*(.*)$/;
const GANTT_LENGTH_RE = /^(\d+(?:\.\d+)?)(ms|s|m|h|d|w)$/;

interface GanttTask {
  l: Line;
  label: string;
  items: string[];
}

/**
 * Pass 1: every task line with its comma-separated fields, plus the ids
 * Mermaid gives, so generated ones do not collide.
 */
function ganttTasks(lines: Line[]): { tasks: GanttTask[]; taken: Set<string> } {
  const taken = new Set<string>();
  const tasks: GanttTask[] = [];
  for (const l of lines) {
    const m = l.text.match(GANTT_TASK_RE);
    if (!m || /^(title|dateFormat|section)\b/.test(l.text) || GANTT_SKIP.test(l.text)) {
      continue;
    }
    const items = m[2]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    tasks.push({ l, label: m[1], items });
    const fields = items.filter((i) => !TAGS.has(i));
    if (fields.length === 3) {
      taken.add(toId(fields[0]));
    }
  }
  return { tasks, taken };
}

/** `t1`, `t2`, … skipping ids already taken */
function idGenerator(taken: Set<string>): () => string {
  let n = 0;
  return () => {
    let id: string;
    do {
      id = `t${++n}`;
    } while (taken.has(id));
    return id;
  };
}

/** a task length; minutes and seconds round up to 1h */
function ganttLength(s: string, ctx: Ctx, line: number): string {
  const m = s.match(GANTT_LENGTH_RE);
  if (!m || ['h', 'd', 'w'].includes(m[2])) {
    return s;
  }
  ctx.warnOnce('mins', line, 'minute and second lengths are rounded up to 1h');
  return '1h';
}

/** a task start, with `after a b` ids mapped to their yuhwa ids */
function ganttStart(s: string, idMap: Map<string, string>): string {
  return s.replace(
    /^after\s+(.*)$/,
    (_, ids: string) =>
      'after ' +
      ids
        .split(/\s+/)
        .map((x) => idMap.get(x) ?? toId(x))
        .join(' '),
  );
}

export const gantt: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const { tasks, taken } = ganttTasks(lines);
  const nextId = idGenerator(taken);
  const idMap = new Map<string, string>();
  const body: string[] = [];
  let taskIndex = 0;
  let first = true;

  /** `id, start, end`, `start, end` or `end` (tags removed) */
  const taskFields = (fields: string[]): { id: string; from?: string; to?: string } => {
    if (fields.length >= 3) {
      return { id: toId(fields[0]), from: fields[1], to: fields[2] };
    }
    if (fields.length === 2) {
      return { id: nextId(), from: fields[0], to: fields[1] };
    }
    return { id: nextId(), to: fields[0] };
  };

  /** a task line as `id "label" [tags]: start, length` */
  const readTask = (l: Line, task: GanttTask): void => {
    const tags = task.items.filter((i) => TAGS.has(i));
    const fields = task.items.filter((i) => !TAGS.has(i));
    const { id, from, to: end } = taskFields(fields);
    if (fields.length >= 3) {
      idMap.set(fields[0], id);
    }
    if (fields.length > 3) {
      ctx.warn(l.line, `extra task fields "${fields.slice(3).join(', ')}" are skipped`);
    }
    if (first && !from) {
      ctx.warn(l.line, 'the first task has no start date');
    }
    first = false;
    let to = end;
    if (to?.startsWith('until ')) {
      ctx.warnOnce('until', l.line, '"until" ends become a 1d length');
      to = '1d';
    }
    if (to) {
      to = ganttLength(to, ctx, l.line);
    }
    const start = from ? ganttStart(from, idMap) : '';
    const value = (tags.includes('milestone') ? [start] : [start, to ?? '']).filter(Boolean).join(', ');
    const head = [id, q(oneLine(task.label)), tags.length ? `[${tags.join(', ')}]` : ''].filter(Boolean).join(' ');
    body.push(value ? `${head}: ${value}` : head);
  };

  readStatements(lines, ctx, state, (l) => {
    const t = l.text;
    const dateFormat = t.match(/^dateFormat\s+(.*)$/);
    if (dateFormat) {
      if (!/^YYYY-MM-DD( HH:mm)?$/.test(dateFormat[1].trim())) {
        ctx.warn(l.line, `dateFormat "${dateFormat[1].trim()}" is kept as written; yuhwa reads YYYY-MM-DD dates`);
      }
      return true;
    }
    if (GANTT_SKIP.test(t)) {
      const keyword = t.split(/\s+/)[0];
      ctx.warnOnce(keyword, l.line, `"${keyword}" is not supported and was skipped`);
      return true;
    }
    const section = t.match(SECTION_RE);
    if (section) {
      body.push(`--- ${oneLine(section[1])} ---`);
      return true;
    }
    const task = tasks[taskIndex];
    if (!task || task.l !== l) {
      return false;
    }
    taskIndex++;
    readTask(l, task);
    return true;
  });
  return panel('gantt', panelId(state.title, 'plan'), state.title, [], body);
};

// ---------------------------------------------------------------- quadrant

const QUADRANT_AXIS_RE = /^([xy])-axis\s+(.*)$/;
const QUADRANT_LABEL_RE = /^quadrant-([1-4])\s+(.*)$/;
const QUADRANT_POINT_RE = /^(.+?)(?::::[\w-]+)?\s*:\s*\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]\s*(.*)$/;
const HEX_COLOR_RE = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;

/** `name [#color]: x, y`; radius, stroke and classes are skipped */
function quadrantPoint(l: Line, m: RegExpMatchArray, ctx: Ctx): string {
  const [, name, x, y, style] = m;
  const a = attrs(style.replace(/,/g, ' '));
  if (/:::/.test(l.text)) {
    ctx.warnOnce('qclass', l.line, 'quadrant point classes are skipped');
  }
  if (a.radius || a['stroke-color'] || a['stroke-width']) {
    ctx.warnOnce('qstyle', l.line, 'point radius and stroke are skipped');
  }
  const color = a.color && HEX_COLOR_RE.test(a.color) ? ` [${a.color}]` : '';
  return `${oneLine(name)}${color}: ${x}, ${y}`;
}

export const quadrant: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  readStatements(lines, ctx, state, (l) => {
    const t = l.text;
    let m: RegExpMatchArray | null;
    if ((m = t.match(QUADRANT_AXIS_RE))) {
      const [low, high] = m[2].split(/\s*-->\s*/).map((s) => oneLine(s));
      body.push(`${m[1]}-axis ${low}${high ? ` -> ${high}` : ''}`);
    } else if ((m = t.match(QUADRANT_LABEL_RE))) {
      body.push(`q${m[1]}: ${oneLine(m[2])}`);
    } else if (/^classDef\b/.test(t)) {
      ctx.warnOnce('qclass', l.line, 'quadrant point classes are skipped');
    } else if ((m = t.match(QUADRANT_POINT_RE))) {
      body.push(quadrantPoint(l, m, ctx));
    } else {
      return false;
    }
    return true;
  });
  return panel('quadrant', panelId(state.title, 'matrix'), state.title, [], body);
};

// ---------------------------------------------------------------- kanban

const PRIORITY: Record<string, string> = table({
  'very high': 'high',
  high: 'high',
  medium: 'medium',
  low: 'low',
  'very low': 'low',
});
const KANBAN_META_RE = /([\w-]+)\s*:\s*('[^']*'|"[^"]*"|[^,]+)/g;
const KNOWN_META = ['assigned', 'ticket', 'priority'];

/** an item's text and its `@{ key: value }` metadata */
function kanbanItem(t: string): { text: string; meta: Record<string, string> } {
  const meta: Record<string, string> = {};
  const at = t.match(/@\{(.*)\}\s*$/);
  let s = at ? t.slice(0, at.index).trim() : t;
  if (at) {
    for (const m of at[1].matchAll(KANBAN_META_RE)) {
      meta[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  const bracketed = s.match(/^[\w-]*\[(.*)\]$/);
  if (bracketed) {
    s = bracketed[1];
  }
  return { text: oneLine(s, true), meta };
}

/** card props from kanban metadata: owner, ticket, priority, then the rest as chips */
function kanbanProps(meta: Record<string, string>, ctx: Ctx, line: number): string[] {
  const props: string[] = [];
  if (meta.assigned) {
    props.push(`owner: ${pv(meta.assigned)}`);
  }
  if (meta.ticket) {
    props.push(`ticket: ${pv(meta.ticket)}`);
  }
  if (meta.priority) {
    const priority = PRIORITY[meta.priority.toLowerCase()];
    if (!priority) {
      ctx.warn(line, `priority "${meta.priority}" is skipped`);
    } else {
      if (/very/i.test(meta.priority)) {
        ctx.warnOnce('very', line, '"Very High" and "Very Low" priorities become high and low');
      }
      props.push(`priority: ${priority}`);
    }
  }
  // other fields show as chips
  for (const [k, v] of Object.entries(meta)) {
    if (!KNOWN_META.includes(k) && /^[\w-]+$/.test(k)) {
      props.push(`${k}: ${pv(v)}`);
    }
  }
  return props;
}

export const kanban: Converter = (lines, ctx) => {
  const body: string[] = [];
  const columnIndent = Math.min(...lines.filter((l) => !/^(accTitle|accDescr)\b/.test(l.text)).map((l) => l.indent));
  for (const l of lines) {
    if (common(l, ctx)) {
      continue;
    }
    const { text, meta } = kanbanItem(l.text);
    if (l.indent <= columnIndent) {
      body.push(text);
      continue;
    }
    body.push(withOptions(`  - ${text}`, kanbanProps(meta, ctx, l.line)));
  }
  return panel('kanban', panelId(ctx.title, 'board'), ctx.title, [], body);
};
