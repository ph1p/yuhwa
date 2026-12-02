/** Mermaid timeline, journey, mindmap and kanban: diagrams of sections and items. */
import {
  ACC_RE,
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
} from '../util.ts';
import { table } from '../../../core/guard.ts';
import { chartLabel, pushDetails, readStatements, SECTION_RE, type TitleState, withOptions } from './common.ts';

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
  const columnIndent = Math.min(...lines.filter((l) => !ACC_RE.test(l.text)).map((l) => l.indent));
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
