/**
 * Mermaid stateDiagram → yuhwa nodes and groups.
 *
 * Start, end, fork/join and choice pseudo-states become styled nodes through
 * classes that are only emitted when used. Composite states become groups;
 * edges to a composite go to its inner start (or first child), since yuhwa
 * edges connect nodes, not groups.
 */
import { type Converter, cleanLabel, cssProps, edgeLabel, oneLine, q, toId } from './util.ts';

const DIRECTIONS: Record<string, string> = { TD: 'down', TB: 'down', BT: 'up', LR: 'right', RL: 'left' };

type Kind = 'state' | 'start' | 'end' | 'fork' | 'choice' | 'note';

interface SNode {
  id: string;
  label?: string;
  kind: Kind;
  descs: string[];
  classes: string[];
  style?: string;
}

interface Box {
  id: string;
  label: string;
  /** node ids and child boxes in first-mention order */
  items: (string | Box)[];
  start?: string;
  end?: string;
}

const CLASS_OF: Partial<Record<Kind, string>> = {
  start: 'state-start',
  end: 'state-end',
  fork: 'state-bar',
  choice: 'state-choice',
};

export const state: Converter = (lines, ctx) => {
  const nodes = new Map<string, SNode>();
  const boxes = new Map<string, Box>();
  const root: Box = { id: '', label: '', items: [] };
  const stack: Box[] = [root];
  const edges: { from: string; to: string; label?: string; dotted?: boolean; line?: number }[] = [];
  const classDefs: string[] = [];
  let direction = 'down';
  let title = ctx.title;
  let notes = 0;
  const cur = () => stack[stack.length - 1];

  const node = (raw: string, kind: Kind = 'state'): SNode => {
    const id = toId(raw);
    let n = nodes.get(id);
    if (!n) {
      n = { id, kind, descs: [], classes: [] };
      if (id !== raw.trim()) n.label = cleanLabel(raw);
      nodes.set(id, n);
      if (!boxes.has(id)) cur().items.push(id);
    } else if (kind !== 'state') n.kind = kind;
    return n;
  };

  /** `[*]` in the current box, as its start or end node */
  const pseudo = (end: boolean): string => {
    const b = cur();
    const key = end ? 'end' : 'start';
    if (!b[key]) {
      const id = b.id ? `${b.id}_${key}` : key;
      b[key] = id;
      nodes.set(id, { id, label: '', kind: key, descs: [], classes: [] });
      b.items.push(id);
    }
    return b[key]!;
  };

  /** an endpoint name: `[*]`, `X:::cls` or a plain state */
  const endpoint = (raw: string, end: boolean): string => {
    if (raw === '[*]') return pseudo(end);
    const m = raw.match(/^(.+?)(?::::([\w-]+))?$/)!;
    if (boxes.has(toId(m[1]))) return toId(m[1]);
    const n = node(m[1]);
    if (m[2] && !n.classes.includes(m[2])) n.classes.push(m[2]);
    return n.id;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = l.text;
    const warn = (m: string) => ctx.warn(l.line, m);
    if (/^(accTitle|accDescr)\b/.test(t)) {
      ctx.warnOnce('acc', l.line, 'accessibility titles (accTitle, accDescr) are skipped');
      continue;
    }
    const tt = t.match(/^title\s*:?\s*(.*)$/);
    if (tt) {
      title = cleanLabel(tt[1]);
      continue;
    }
    const d = t.match(/^direction\s+(TD|TB|BT|LR|RL)$/i);
    if (d) {
      if (stack.length > 1) ctx.warnOnce('subdir', l.line, 'direction inside a composite state is skipped');
      else direction = DIRECTIONS[d[1].toUpperCase()];
      continue;
    }
    if (/^(hide empty description|scale\b)/.test(t)) continue;
    if (t === '}') {
      if (stack.length > 1) stack.pop();
      else warn('"}" without a composite state');
      continue;
    }
    if (t === '--') {
      ctx.warnOnce('conc', l.line, 'concurrent regions (--) are drawn as one region');
      continue;
    }
    const comp = t.match(/^state\s+(?:"([^"]*)"\s+as\s+)?([^\s{]+)\s*\{$/);
    if (comp) {
      const id = toId(comp[2]);
      // a state used before its block: the block replaces it
      if (nodes.delete(id)) for (const b of [root, ...boxes.values()]) b.items = b.items.filter((x) => x !== id);
      const box: Box = { id, label: comp[1] !== undefined ? cleanLabel(comp[1]) : comp[2], items: [] };
      boxes.set(id, box);
      cur().items.push(box);
      stack.push(box);
      continue;
    }
    const pk = t.match(/^state\s+(\S+)\s+<<(fork|join|choice)>>$/);
    if (pk) {
      node(pk[1], pk[2] === 'choice' ? 'choice' : 'fork').label = '';
      continue;
    }
    const as = t.match(/^state\s+"([^"]*)"\s+as\s+(\S+)$/);
    if (as) {
      node(as[2]).label = oneLine(as[1]);
      continue;
    }
    const sd = t.match(/^state\s+([^\s:]+)\s*(?::\s*(.*))?$/);
    if (sd) {
      const n = node(sd[1]);
      if (sd[2]) n.descs.push(oneLine(sd[2]));
      continue;
    }
    const cd = t.match(/^classDef\s+([\w,-]+)\s+(.*)$/);
    if (cd) {
      const props = cssProps(cd[2], warn);
      for (const name of cd[1].split(',')) classDefs.push(`.${name.trim()} [${props}]`);
      continue;
    }
    const cl = t.match(/^class\s+([\w,\s-]+?)\s+([\w-]+)$/);
    if (cl) {
      for (const name of cl[1].split(',')) node(name.trim()).classes.push(cl[2]);
      continue;
    }
    const sty = t.match(/^style\s+([\w-]+)\s+(.*)$/);
    if (sty) {
      node(sty[1]).style = cssProps(sty[2], warn);
      continue;
    }
    const note = t.match(/^note\s+(?:right of|left of|over)\s+([^:]+?)\s*(?::\s*(.*))?$/i);
    if (note) {
      let text = note[2];
      if (text === undefined) {
        const body: string[] = [];
        while (++i < lines.length && lines[i].text !== 'end note') body.push(lines[i].text);
        text = body.join('\n');
      }
      const target = endpoint(note[1].trim(), false);
      const id = `note${++notes}`;
      nodes.set(id, { id, label: cleanLabel(text), kind: 'note', descs: [], classes: [] });
      cur().items.push(id);
      edges.push({ from: id, to: target, dotted: true });
      continue;
    }
    const e = t.match(/^(\S+)\s*-->\s*(\S+?)\s*(?::\s*(.*))?$/);
    if (e) {
      const from = endpoint(e[1], false);
      const to = endpoint(e[2], true);
      edges.push({ from, to, label: e[3] ? oneLine(e[3]) : undefined, line: l.line });
      continue;
    }
    const desc = t.match(/^([^\s:]+)\s*:\s*(.*)$/);
    if (desc) {
      node(desc[1]).descs.push(oneLine(desc[2]));
      continue;
    }
    if (/^(click|link|callback)\b/.test(t)) {
      ctx.warnOnce('click', l.line, 'click handlers are skipped');
      continue;
    }
    // a bare name declares a state
    if (/^[\p{L}\p{N}_-]+$/u.test(t)) {
      node(t);
      continue;
    }
    warn(`could not read "${t}"`);
  }
  if (stack.length > 1) ctx.warn(lines[lines.length - 1]?.line ?? 1, 'composite state is missing "}"');

  // yuhwa edges connect nodes: an edge to a composite goes to its start inside
  for (const e of edges) {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (a || b) ctx.warnOnce('composite', e.line ?? 1, 'edges to a composite state attach to its start or end inside');
    if (a) e.from = a.end ?? lastNode(a) ?? e.from;
    if (b) e.to = b.start ?? firstNode(b) ?? e.to;
  }

  const used = new Set([...nodes.values()].map((n) => n.kind));
  const across = direction === 'right' || direction === 'left';
  const pseudoDefs: string[] = [];
  if (used.has('start'))
    pseudoDefs.push('.state-start [shape: circle, fill: slate-700, stroke: slate-700, width: 16, height: 16]');
  if (used.has('end'))
    pseudoDefs.push(
      '.state-end [shape: circle, fill: slate-700, stroke: slate-300, stroke-width: 3, width: 20, height: 20]',
    );
  if (used.has('fork'))
    pseudoDefs.push(
      `.state-bar [shape: box, fill: slate-700, stroke: slate-700, width: ${across ? 8 : 70}, height: ${across ? 70 : 8}]`,
    );
  if (used.has('choice')) pseudoDefs.push('.state-choice [shape: diamond, width: 28, height: 28]');

  const out: string[] = [];
  const emit = (b: Box, depth: number) => {
    const pad = '  '.repeat(depth);
    for (const it of b.items) {
      if (typeof it !== 'string') {
        out.push(`${pad}group ${it.id} ${q(it.label)} {`);
        emit(it, depth + 1);
        out.push(`${pad}}`);
        continue;
      }
      const n = nodes.get(it)!;
      const parts = [n.id];
      const label = n.label ?? n.id;
      if (label !== n.id || n.kind === 'note') parts.push(q(label));
      const cls = CLASS_OF[n.kind];
      if (cls) parts.push(`.${cls}`);
      for (const c of n.classes) parts.push(`.${c}`);
      const props: string[] = [];
      if (n.kind === 'note') props.push('shape: note');
      if (n.descs.length) props.push(`sub: ${q(n.descs.join(' / '))}`);
      if (n.style) props.push(n.style);
      if (props.length) parts.push(`[${props.join(', ')}]`);
      out.push(pad + parts.join(' '));
    }
  };
  emit(root, 0);
  if (edges.length) out.push('');
  for (const e of edges) {
    const arrow = e.dotted ? '..' : '->';
    out.push(`${e.from} ${arrow} ${e.to}${e.label ? ': ' + edgeLabel(e.label) : ''}`);
  }

  const head = [title ? `title: ${title}` : '', `direction: ${direction}`].filter(Boolean);
  const defs = [...pseudoDefs, ...classDefs];
  return [...head, ...(defs.length ? ['', ...defs] : []), '', ...out];
};

function firstNode(b: Box): string | undefined {
  for (const it of b.items) {
    const n = typeof it === 'string' ? it : (it.start ?? firstNode(it));
    if (n) return n;
  }
  return undefined;
}

function lastNode(b: Box): string | undefined {
  for (let i = b.items.length - 1; i >= 0; i--) {
    const it = b.items[i];
    const n = typeof it === 'string' ? it : (it.end ?? lastNode(it));
    if (n) return n;
  }
  return undefined;
}
