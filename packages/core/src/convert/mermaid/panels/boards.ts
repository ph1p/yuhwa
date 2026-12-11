/** Mermaid timeline, mindmap and kanban: diagrams of sections and items. */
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
import { indentTree } from '../../../plugins/shared.ts';
import { pushDetails, readStatements, SECTION_RE, type TitleState, withOptions } from './common.ts';

export const timeline: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  let tone: string | undefined;
  let sections = 0;

  const addEvent = (statement: Line, [when, title, ...details]: string[]) => {
    const toneOption = tone ? ` [${tone}]` : '';
    if (!title) {
      ctx.warn(statement.line, `event "${when}" has no text`);
      body.push(`${when}${toneOption}: ${when}`);
      return;
    }
    body.push(`${when}${toneOption}: ${title}`);
    pushDetails(body, details);
  };

  // a `: detail` line continues the event above it
  const addDetails = (statement: Line, parts: string[]) => {
    if (!body.length || body[body.length - 1].startsWith('//')) {
      ctx.warn(statement.line, `event detail "${statement.text}" has no event above it`);
      return;
    }
    pushDetails(body, parts.slice(1));
  };

  readStatements(lines, ctx, state, (statement) => {
    const section = statement.text.match(SECTION_RE);
    if (section) {
      tone = PALETTE[sections++ % PALETTE.length];
      ctx.warnOnce('section', statement.line, 'timeline sections become a color per section');
      body.push(`// ${oneLine(section[1])}`);
      return true;
    }
    const parts = statement.text.split(/\s*:\s*/).map((part) => oneLine(part));
    if (statement.text.startsWith(':')) {
      addDetails(statement, parts);
    } else {
      addEvent(statement, parts);
    }
    return true;
  });
  return panel('timeline', panelId(state.title, 'events'), state.title, [], body);
};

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
  let label = text;
  if (/:::/.test(label)) {
    ctx.warnOnce('mmclass', line, 'mindmap classes (:::) are skipped');
    label = label.replace(/\s*:::.*$/, '');
  }
  for (const [open, close, shape] of MM_SHAPES) {
    const openAt = label.indexOf(open);
    if (openAt < 0 || !label.endsWith(close) || label.length < openAt + open.length + close.length) {
      continue;
    }
    if (!/^[\w-]*$/.test(label.slice(0, openAt))) {
      continue;
    }
    if (!shape) {
      ctx.warnOnce('mmshape', line, 'cloud, bang and hexagon mindmap shapes use the default look');
    }
    return {
      text: cleanLabel(label.slice(openAt + open.length, label.length - close.length), true),
      shape: shape || undefined,
    };
  }
  return { text: cleanLabel(label, true) };
}

export const mindmap: Converter = (lines, ctx) => {
  const body: string[] = [];
  // indents of the open ancestors of the current line
  const ancestors = indentTree();
  let roots = 0;
  for (const statement of lines) {
    if (common(statement, ctx)) {
      continue;
    }
    if (statement.text.startsWith('::icon(')) {
      ctx.warnOnce('icon', statement.line, 'mindmap icons (::icon) are skipped');
      continue;
    }
    const depth = ancestors.enter(statement.indent);
    if (depth === 0 && roots++) {
      ctx.warn(statement.line, 'a mindmap has one root; this node starts a second tree');
    }
    const node = mindNode(statement.text, ctx, statement.line);
    const text = node.text.replace(/\s*\n\s*/g, ' ');
    body.push('  '.repeat(depth) + text + (node.shape ? ` [shape: ${node.shape}]` : ''));
  }
  return panel('mindmap', panelId(ctx.title, 'map'), ctx.title, ['sides: both'], body);
};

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
function kanbanItem(raw: string): { text: string; meta: Record<string, string> } {
  const meta: Record<string, string> = {};
  const at = raw.match(/@\{(.*)\}\s*$/);
  let label = at ? raw.slice(0, at.index).trim() : raw;
  if (at) {
    for (const match of at[1].matchAll(KANBAN_META_RE)) {
      meta[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  const bracketed = label.match(/^[\w-]*\[(.*)\]$/);
  if (bracketed) {
    label = bracketed[1];
  }
  return { text: oneLine(label, true), meta };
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
  for (const [key, value] of Object.entries(meta)) {
    if (!KNOWN_META.includes(key) && /^[\w-]+$/.test(key)) {
      props.push(`${key}: ${pv(value)}`);
    }
  }
  return props;
}

export const kanban: Converter = (lines, ctx) => {
  const body: string[] = [];
  const columnIndent = Math.min(
    ...lines.filter((statement) => !ACC_RE.test(statement.text)).map((statement) => statement.indent),
  );
  for (const statement of lines) {
    if (common(statement, ctx)) {
      continue;
    }
    const { text, meta } = kanbanItem(statement.text);
    if (statement.indent <= columnIndent) {
      body.push(text);
      continue;
    }
    body.push(withOptions(`  ${text}`, kanbanProps(meta, ctx, statement.line)));
  }
  return panel('kanban', panelId(ctx.title, 'board'), ctx.title, [], body);
};
