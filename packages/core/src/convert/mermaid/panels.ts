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

/** a title line, else the front matter title */
function takeTitle(l: Line, state: { title?: string }): boolean {
  const t = titleOf(l.text);
  if (t === undefined) return false;
  state.title = t;
  return true;
}

// ---------------------------------------------------------------- sequence

const MSG_RE = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-]?)\s*(.+?)\s*:\s*(.*)$/;
const BLOCK_RE = /^(loop|alt|else|opt|par|and|critical|option|break)\b\s*(.*)$/;

export const sequence: Converter = (lines, ctx) => {
  const st: { title?: string } = { title: ctx.title };
  const body: string[] = [];
  const ids = new Map<string, string>();
  const declared = new Set<string>();
  let numbered = false;

  const pid = (raw: string, label?: string, actor = false): string => {
    const name = raw.trim();
    let id = ids.get(name);
    const fresh = !id;
    if (!id) {
      id = toId(name);
      ids.set(name, id);
    }
    if (label !== undefined || (fresh && id !== name)) {
      const kw = actor ? 'actor' : 'participant';
      const text = label ?? name;
      if (!declared.has(id)) body.push(text === id ? `${kw} ${id}` : `${kw} ${id} ${q(text)}`);
      declared.add(id);
    }
    return id;
  };

  for (const l of lines) {
    const t = l.text;
    if (common(l, ctx) || takeTitle(l, st)) continue;
    if (t === 'autonumber' || t.startsWith('autonumber ')) {
      numbered = true;
      continue;
    }
    const p = t.match(/^(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/);
    if (p) {
      let name = p[2];
      if (/@\{/.test(name)) {
        ctx.warnOnce('ptype', l.line, 'participant types (@{ "type": … }) are skipped');
        name = name.replace(/@\{.*$/, '');
      }
      pid(name, p[3] !== undefined ? oneLine(p[3]) : name.trim(), p[1] === 'actor');
      continue;
    }
    const n = t.match(/^note\s+(?:right of|left of|over)\s+([^:]+?)\s*:\s*(.*)$/i);
    if (n) {
      const who = n[1].split(',').map((s) => pid(s));
      body.push(`note ${who.join(', ')}: ${oneLine(n[2])}`);
      continue;
    }
    const b = t.match(BLOCK_RE);
    if (b) {
      ctx.warnOnce('block', l.line, 'loop/alt/opt/par blocks become "--- … ---" dividers');
      body.push(`--- ${[b[1], oneLine(b[2])].filter(Boolean).join(' ')} ---`);
      continue;
    }
    if (t === 'end') continue;
    if (/^rect\b/.test(t)) {
      ctx.warnOnce('rect', l.line, '"rect" highlight boxes are skipped');
      continue;
    }
    const kw = t.match(/^(activate|deactivate|create|destroy|box|link|links|properties|details)\b/);
    if (kw) {
      ctx.warnOnce(kw[1], l.line, `"${kw[1]}" is not supported and was skipped`);
      continue;
    }
    const m = t.match(MSG_RE);
    if (m) {
      const [, from, arrow, act, to, text] = m;
      if (act) ctx.warnOnce('act', l.line, 'activation markers (+/-) are skipped');
      if (arrow.endsWith('x')) ctx.warnOnce('cross', l.line, 'cross arrow ends (-x) are drawn as normal arrows');
      if (arrow.startsWith('<<')) ctx.warnOnce('bidi', l.line, 'two-way arrows (<<->>) are drawn one way');
      const a = arrow.replace(/^<</, '').startsWith('--') ? '-->' : '->';
      body.push(`${pid(from)} ${a} ${pid(to)}: ${oneLine(text)}`);
      continue;
    }
    ctx.warn(l.line, `could not read "${t}"`);
  }
  return panel('sequence', panelId(st.title, 'seq'), st.title, numbered ? ['numbered'] : [], body);
};

// ---------------------------------------------------------------- timeline

export const timeline: Converter = (lines, ctx) => {
  const st: { title?: string } = { title: ctx.title };
  const body: string[] = [];
  let tone: string | undefined;
  let sections = 0;
  for (const l of lines) {
    const t = l.text;
    if (common(l, ctx) || takeTitle(l, st)) continue;
    const s = t.match(/^section\s+(.*)$/);
    if (s) {
      tone = PALETTE[sections++ % PALETTE.length];
      ctx.warnOnce('section', l.line, 'timeline sections become a colour per section');
      body.push(`// ${oneLine(s[1])}`);
      continue;
    }
    const parts = t.split(/\s*:\s*/).map((p) => oneLine(p));
    if (t.startsWith(':')) {
      if (!body.length || body[body.length - 1].startsWith('//')) {
        ctx.warn(l.line, `event detail "${t}" has no event above it`);
        continue;
      }
      for (const d of parts.slice(1).filter(Boolean)) body.push(`  - ${d}`);
      continue;
    }
    const [when, title, ...rest] = parts;
    if (!title) {
      ctx.warn(l.line, `event "${when}" has no text`);
      body.push(`${when}${tone ? ` [${tone}]` : ''}: ${when}`);
      continue;
    }
    body.push(`${when}${tone ? ` [${tone}]` : ''}: ${title}`);
    for (const d of rest.filter(Boolean)) body.push(`  - ${d}`);
  }
  return panel('timeline', panelId(st.title, 'events'), st.title, [], body);
};

// ---------------------------------------------------------------- gitGraph

const ATTR_RE = /(\w+)\s*:\s*("[^"]*"|\S+)/g;

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(ATTR_RE)) out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  return out;
}

const gitName = (s: string): string =>
  s
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_./-]/gu, '_')
    .replace(/^[^\p{L}\p{N}_]+/u, '');

export const git: Converter = (lines, ctx) => {
  const st: { title?: string } = { title: ctx.title };
  const props: string[] = [];
  const dir = ctx.header.match(/^\s*(LR|TB|BT)\s*:?/);
  if (dir?.[1] === 'TB' || dir?.[1] === 'BT') props.push('direction: down');
  if (dir?.[1] === 'BT') ctx.warn(lines[0]?.line ?? 1, 'bottom-to-top git graphs are drawn top to bottom');
  const body: string[] = [];
  const typeProp = (a: Record<string, string>, opts: string[]) => {
    const ty = a.type?.toUpperCase();
    if (ty === 'HIGHLIGHT') opts.push('highlight');
    else if (ty === 'REVERSE') opts.push('reverse');
  };
  for (const l of lines) {
    const t = l.text;
    if (common(l, ctx) || takeTitle(l, st)) continue;
    const c = t.match(/^commit\b(.*)$/);
    if (c) {
      const a = attrs(c[1]);
      const opts: string[] = [];
      if (a.id) opts.push(`id: ${pv(gitName(a.id))}`);
      if (a.tag) opts.push(`tag: ${pv(a.tag)}`);
      typeProp(a, opts);
      body.push(['commit', a.msg ? q(a.msg) : '', opts.length ? `[${opts.join(', ')}]` : ''].filter(Boolean).join(' '));
      continue;
    }
    const br = t.match(/^branch\s+("[^"]*"|\S+)(.*)$/);
    if (br) {
      const a = attrs(br[2]);
      body.push(`branch ${gitName(br[1])}${a.order ? ` [order: ${a.order}]` : ''}`);
      continue;
    }
    const co = t.match(/^(checkout|switch)\s+(.+)$/);
    if (co) {
      body.push(`${co[1]} ${gitName(co[2])}`);
      continue;
    }
    const mg = t.match(/^merge\s+("[^"]*"|\S+)(.*)$/);
    if (mg) {
      const a = attrs(mg[2]);
      const opts: string[] = [];
      if (a.id) opts.push(`id: ${pv(gitName(a.id))}`);
      if (a.tag) opts.push(`tag: ${pv(a.tag)}`);
      typeProp(a, opts);
      body.push(`merge ${gitName(mg[1])}${opts.length ? ` [${opts.join(', ')}]` : ''}`);
      continue;
    }
    const cp = t.match(/^cherry-pick\b(.*)$/);
    if (cp) {
      const a = attrs(cp[1]);
      if (a.parent) ctx.warnOnce('parent', l.line, 'cherry-pick "parent" is skipped');
      if (a.tag) ctx.warnOnce('cptag', l.line, 'cherry-pick "tag" is skipped');
      if (!a.id) ctx.warn(l.line, 'cherry-pick needs an id');
      else body.push(`cherry-pick ${gitName(a.id)}`);
      continue;
    }
    ctx.warn(l.line, `could not read "${t}"`);
  }
  return panel('git', panelId(st.title, 'history'), st.title, props, body);
};

// ---------------------------------------------------------------- pie

/** a chart row label, quoted when it would confuse the row syntax */
const chartLabel = (s: string): string => (/[[\]:]|^"/.test(s) ? q(s) : s);

export const pie: Converter = (lines, ctx) => {
  const st: { title?: string } = { title: ctx.title };
  const ht = ctx.header.replace(/\bshowData\b/, '').trim();
  if (ht) st.title = titleOf(ht) ?? st.title;
  const body: string[] = [];
  for (const l of lines) {
    if (common(l, ctx) || takeTitle(l, st) || l.text === 'showData') continue;
    const m = l.text.match(/^("[^"]*"|'[^']*'|[^:]+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (m) body.push(`${chartLabel(oneLine(m[1]))}: ${m[2]}`);
    else ctx.warn(l.line, `could not read "${l.text}"`);
  }
  return panel('chart', panelId(st.title, 'pie'), st.title, ['type: pie'], body);
};

// ---------------------------------------------------------------- xychart

export const xychart: Converter = (lines, ctx) => {
  const st: { title?: string } = { title: ctx.title };
  const horizontal = /\bhorizontal\b/.test(ctx.header);
  let cats: string[] = [];
  const series: { type: 'bar' | 'line'; values: string[]; line: number }[] = [];
  for (const l of lines) {
    const t = l.text;
    if (common(l, ctx) || takeTitle(l, st)) continue;
    const x = t.match(/^x-axis\b\s*(?:"[^"]*"|[^\s[]+)?\s*(.*)$/);
    if (x) {
      const rest = x[1].trim();
      if (rest.startsWith('[')) cats = splitList(rest).map((c) => oneLine(c));
      else ctx.warnOnce('xrange', l.line, 'a numeric x-axis range becomes 1, 2, 3, …');
      continue;
    }
    if (/^y-axis\b/.test(t)) {
      ctx.warnOnce('yaxis', l.line, 'the y-axis title and range are skipped; the chart scales to the data');
      continue;
    }
    const s = t.match(/^(bar|line)\b\s*(?:"[^"]*")?\s*(\[.*\])\s*$/);
    if (s) {
      series.push({ type: s[1] as 'bar' | 'line', values: splitList(s[2]), line: l.line });
      continue;
    }
    ctx.warn(l.line, `could not read "${t}"`);
  }
  if (series.length > 1)
    ctx.warn(series[1].line, 'each xychart series becomes its own chart; yuhwa charts plot one series');
  const base = panelId(st.title, 'xy');
  const out: string[] = [];
  series.forEach((s, k) => {
    const body = s.values.map((v, i) => `${chartLabel(cats[i] ?? String(i + 1))}: ${v}`);
    const type = s.type === 'line' ? 'line' : horizontal ? 'bar' : 'column';
    if (k) out.push('');
    out.push(...panel('chart', k ? `${base}${k + 1}` : base, st.title, [`type: ${type}`], body));
  });
  if (!series.length) out.push(...panel('chart', base, st.title, ['type: column'], []));
  return out;
};

// ---------------------------------------------------------------- journey

export const journey: Converter = (lines, ctx) => {
  const st: { title?: string } = { title: ctx.title };
  const body: string[] = [];
  for (const l of lines) {
    const t = l.text;
    if (common(l, ctx) || takeTitle(l, st)) continue;
    const s = t.match(/^section\s+(.*)$/);
    if (s) {
      body.push(`// ${oneLine(s[1])}`);
      continue;
    }
    const m = t.match(/^(.+?)\s*:\s*(\d+(?:\.\d+)?)\s*(?::\s*(.*))?$/);
    if (m) {
      if (m[3]) ctx.warnOnce('actors', l.line, 'journey actors are skipped; scores become a column chart');
      const v = Number(m[2]);
      const tone = v <= 2 ? 'red' : v < 4 ? 'amber' : 'green';
      body.push(`${chartLabel(oneLine(m[1]))} [${tone}]: ${m[2]}`);
      continue;
    }
    ctx.warn(l.line, `could not read "${t}"`);
  }
  return panel('chart', panelId(st.title, 'journey'), st.title, ['type: column'], body);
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
    if (i < 0 || !t.endsWith(close) || t.length < i + open.length + close.length) continue;
    if (!/^[\w-]*$/.test(t.slice(0, i))) continue;
    if (!shape) ctx.warnOnce('mmshape', line, 'cloud, bang and hexagon mindmap shapes use the default look');
    return { text: cleanLabel(t.slice(i + open.length, t.length - close.length), true), shape: shape || undefined };
  }
  return { text: cleanLabel(t, true) };
}

export const mindmap: Converter = (lines, ctx) => {
  const body: string[] = [];
  const stack: number[] = [];
  let roots = 0;
  for (const l of lines) {
    if (common(l, ctx)) continue;
    if (l.text.startsWith('::icon(')) {
      ctx.warnOnce('icon', l.line, 'mindmap icons (::icon) are skipped');
      continue;
    }
    while (stack.length && stack[stack.length - 1] >= l.indent) stack.pop();
    const depth = stack.length;
    stack.push(l.indent);
    if (depth === 0 && roots++) ctx.warn(l.line, 'a mindmap has one root; this node starts a second tree');
    const n = mindNode(l.text, ctx, l.line);
    const text = n.text.replace(/\s*\n\s*/g, ' ');
    body.push('  '.repeat(depth) + text + (n.shape ? ` [shape: ${n.shape}]` : ''));
  }
  return panel('mindmap', panelId(ctx.title, 'map'), ctx.title, ['layout: both'], body);
};

// ---------------------------------------------------------------- gantt

const TAGS = new Set(['done', 'active', 'crit', 'milestone']);
const GANTT_SKIP =
  /^(axisFormat|tickInterval|excludes|includes|weekday|weekend|todayMarker|inclusiveEndDates|topAxis|displayMode|click)\b/;

export const gantt: Converter = (lines, ctx) => {
  const st: { title?: string } = { title: ctx.title };
  // pass 1: ids Mermaid gives, so generated ones do not collide
  const taken = new Set<string>();
  const parsed: { l: Line; label: string; items: string[] }[] = [];
  for (const l of lines) {
    const m = l.text.match(/^([^:]+?)\s*:\s*(.*)$/);
    if (!m || /^(title|dateFormat|section)\b/.test(l.text) || GANTT_SKIP.test(l.text)) continue;
    const items = m[2]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    parsed.push({ l, label: m[1], items });
    const rest = items.filter((i) => !TAGS.has(i));
    if (rest.length === 3) taken.add(toId(rest[0]));
  }
  const idMap = new Map<string, string>();
  let n = 0;
  const fresh = () => {
    let id: string;
    do id = `t${++n}`;
    while (taken.has(id));
    return id;
  };
  const dur = (s: string, line: number): string => {
    const m = s.match(/^(\d+(?:\.\d+)?)(ms|s|m|h|d|w)$/);
    if (!m || ['h', 'd', 'w'].includes(m[2])) return s;
    ctx.warnOnce('mins', line, 'minute and second lengths are rounded up to 1h');
    return '1h';
  };
  const start = (s: string): string =>
    s.replace(
      /^after\s+(.*)$/,
      (_, ids: string) =>
        'after ' +
        ids
          .split(/\s+/)
          .map((x) => idMap.get(x) ?? toId(x))
          .join(' '),
    );

  const body: string[] = [];
  let pi = 0;
  let first = true;
  for (const l of lines) {
    const t = l.text;
    if (common(l, ctx) || takeTitle(l, st)) continue;
    const df = t.match(/^dateFormat\s+(.*)$/);
    if (df) {
      if (!/^YYYY-MM-DD( HH:mm)?$/.test(df[1].trim()))
        ctx.warn(l.line, `dateFormat "${df[1].trim()}" is kept as written; yuhwa reads YYYY-MM-DD dates`);
      continue;
    }
    if (GANTT_SKIP.test(t)) {
      const k = t.split(/\s+/)[0];
      ctx.warnOnce(k, l.line, `"${k}" is not supported and was skipped`);
      continue;
    }
    const s = t.match(/^section\s+(.*)$/);
    if (s) {
      body.push(`--- ${oneLine(s[1])} ---`);
      continue;
    }
    const p = parsed[pi];
    if (!p || p.l !== l) {
      ctx.warn(l.line, `could not read "${t}"`);
      continue;
    }
    pi++;
    const tags = p.items.filter((i) => TAGS.has(i));
    const rest = p.items.filter((i) => !TAGS.has(i));
    let id: string;
    let from: string | undefined;
    let to: string | undefined;
    if (rest.length >= 3) [id, from, to] = [toId(rest[0]), rest[1], rest[2]];
    else if (rest.length === 2) [id, from, to] = [fresh(), rest[0], rest[1]];
    else [id, to] = [fresh(), rest[0]];
    if (rest.length >= 3) idMap.set(rest[0], id);
    if (rest.length > 3) ctx.warn(l.line, `extra task fields "${rest.slice(3).join(', ')}" are skipped`);
    if (first && !from) ctx.warn(l.line, 'the first task has no start date');
    first = false;
    if (to?.startsWith('until ')) {
      ctx.warnOnce('until', l.line, '"until" ends become a 1d length');
      to = '1d';
    }
    if (to) to = dur(to, l.line);
    const milestone = tags.includes('milestone');
    const fields = milestone ? [from ? start(from) : ''] : [from ? start(from) : '', to ?? ''];
    const value = fields.filter(Boolean).join(', ');
    const head = [id, q(oneLine(p.label)), tags.length ? `[${tags.join(', ')}]` : ''].filter(Boolean).join(' ');
    body.push(value ? `${head}: ${value}` : head);
  }
  return panel('gantt', panelId(st.title, 'plan'), st.title, [], body);
};

// ---------------------------------------------------------------- quadrant

export const quadrant: Converter = (lines, ctx) => {
  const st: { title?: string } = { title: ctx.title };
  const body: string[] = [];
  for (const l of lines) {
    const t = l.text;
    if (common(l, ctx) || takeTitle(l, st)) continue;
    const ax = t.match(/^([xy])-axis\s+(.*)$/);
    if (ax) {
      const [lo, hi] = ax[2].split(/\s*-->\s*/).map((s) => oneLine(s));
      body.push(`${ax[1]}-axis ${lo}${hi ? ` -> ${hi}` : ''}`);
      continue;
    }
    const qd = t.match(/^quadrant-([1-4])\s+(.*)$/);
    if (qd) {
      body.push(`q${qd[1]}: ${oneLine(qd[2])}`);
      continue;
    }
    if (/^classDef\b/.test(t)) {
      ctx.warnOnce('qclass', l.line, 'quadrant point classes are skipped');
      continue;
    }
    const pt = t.match(/^(.+?)(?::::[\w-]+)?\s*:\s*\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]\s*(.*)$/);
    if (pt) {
      const a = attrs(pt[4].replace(/,/g, ' '));
      if (/:::/.test(t)) ctx.warnOnce('qclass', l.line, 'quadrant point classes are skipped');
      if (a.radius || a['stroke-color'] || a['stroke-width'])
        ctx.warnOnce('qstyle', l.line, 'point radius and stroke are skipped');
      const color = a.color && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(a.color) ? ` [${a.color}]` : '';
      body.push(`${oneLine(pt[1])}${color}: ${pt[2]}, ${pt[3]}`);
      continue;
    }
    ctx.warn(l.line, `could not read "${t}"`);
  }
  return panel('quadrant', panelId(st.title, 'matrix'), st.title, [], body);
};

// ---------------------------------------------------------------- kanban

const PRIORITY: Record<string, string> = table({
  'very high': 'high',
  high: 'high',
  medium: 'medium',
  low: 'low',
  'very low': 'low',
});

function kanbanItem(t: string): { text: string; meta: Record<string, string> } {
  const meta: Record<string, string> = {};
  const at = t.match(/@\{(.*)\}\s*$/);
  let s = at ? t.slice(0, at.index).trim() : t;
  if (at)
    for (const m of at[1].matchAll(/([\w-]+)\s*:\s*('[^']*'|"[^"]*"|[^,]+)/g))
      meta[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  const b = s.match(/^[\w-]*\[(.*)\]$/);
  if (b) s = b[1];
  return { text: oneLine(s, true), meta };
}

export const kanban: Converter = (lines, ctx) => {
  const body: string[] = [];
  const outer = Math.min(...lines.filter((l) => !/^(accTitle|accDescr)\b/.test(l.text)).map((l) => l.indent));
  for (const l of lines) {
    if (common(l, ctx)) continue;
    const { text, meta } = kanbanItem(l.text);
    if (l.indent <= outer) {
      body.push(text);
      continue;
    }
    const props: string[] = [];
    if (meta.assigned) props.push(`owner: ${pv(meta.assigned)}`);
    if (meta.ticket) props.push(`ticket: ${pv(meta.ticket)}`);
    if (meta.priority) {
      const p = PRIORITY[meta.priority.toLowerCase()];
      if (!p) ctx.warn(l.line, `priority "${meta.priority}" is skipped`);
      else {
        if (/very/i.test(meta.priority))
          ctx.warnOnce('very', l.line, '"Very High" and "Very Low" priorities become high and low');
        props.push(`priority: ${p}`);
      }
    }
    // other fields show as chips
    for (const [k, v] of Object.entries(meta))
      if (!['assigned', 'ticket', 'priority'].includes(k) && /^[\w-]+$/.test(k)) props.push(`${k}: ${pv(v)}`);
    body.push(`  - ${text}${props.length ? ` [${props.join(', ')}]` : ''}`);
  }
  return panel('kanban', panelId(ctx.title, 'board'), ctx.title, [], body);
};
