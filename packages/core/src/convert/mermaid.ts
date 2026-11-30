/**
 * Mermaid → yuhwa source.
 *
 * Language models write Mermaid by habit, and many docs already contain it.
 * Flowcharts convert to nodes and edges (shapes, all link kinds, link text,
 * chains, `&` fan-out, subgraphs, classDef/class/:::, style). State, class and
 * ER diagrams convert to nodes, cards and groups; sequence, timeline, gitGraph,
 * pie, xychart, journey, mindmap, gantt, quadrantChart and kanban convert to
 * the matching yuhwa panel (see `mermaid/`). Everything that does not carry
 * over is reported, never silently dropped.
 */
import { classDiagram, erDiagram } from './mermaid/class.ts';
import { gantt, git, journey, kanban, mindmap, pie, quadrant, sequence, timeline, xychart } from './mermaid/panels.ts';
import { state } from './mermaid/state.ts';
import { type Converter, type Line, RESERVED, cleanLabel, cssProps, q } from './mermaid/util.ts';
import { table } from '../core/guard.ts';

export interface ConvertResult {
  source: string;
  warnings: { line: number; message: string }[];
}

const HEADER_RE = /^\s*(graph|flowchart)\b\s*(TD|TB|BT|RL|LR)?\s*;?\s*$/i;
const DIRECTIONS: Record<string, string> = { TD: 'down', TB: 'down', BT: 'up', LR: 'right', RL: 'left' };

/** Mermaid diagram keywords yuhwa converts, besides flowcharts */
const CONVERTERS: Record<string, Converter> = table({
  sequenceDiagram: sequence,
  timeline,
  gitGraph: git,
  pie,
  'xychart-beta': xychart,
  xychart,
  journey,
  mindmap,
  gantt,
  quadrantChart: quadrant,
  kanban,
  stateDiagram: state,
  'stateDiagram-v2': state,
  classDiagram,
  'classDiagram-v2': classDiagram,
  erDiagram,
});

/** Mermaid diagram keywords with no yuhwa equivalent */
const UNSUPPORTED =
  /^(requirementDiagram|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|sankey(?:-beta)?|block(?:-beta)?|architecture(?:-beta)?|packet(?:-beta)?|radar(?:-beta)?|treemap(?:-beta)?|zenuml)$/;

/** number of lines taken by a leading `---` ... `---` front matter block (0 when none) */
function frontMatterLines(lines: string[]): number {
  const first = lines.findIndex((l) => l.trim());
  if (first < 0 || lines[first].trim() !== '---') return 0;
  const end = lines.findIndex((l, i) => i > first && l.trim() === '---');
  return end < 0 ? 0 : end + 1;
}

/** index of the first line that is not blank, a `%%` comment or front matter */
function firstStatementIndex(lines: string[]): number {
  for (let i = frontMatterLines(lines); i < lines.length; i++) {
    const t = lines[i].trim();
    if (t && !t.startsWith('%%')) return i;
  }
  return -1;
}

/**
 * The diagram keyword and the rest of its header line. The keyword must stand
 * alone (plus Mermaid's own header words), so a yuhwa `timeline plan "Roadmap" {`
 * panel or a `pie -> chart` edge is not mistaken for Mermaid.
 */
function mermaidHeader(source: string): { type: string; rest: string; index: number } | undefined {
  const lines = source.split('\n');
  const index = firstStatementIndex(lines);
  if (index < 0) return undefined;
  const m = lines[index].trim().match(/^([A-Za-z][\w-]*)(.*)$/);
  if (!m) return undefined;
  const [, type, rest] = m;
  if (!(type in CONVERTERS) && !UNSUPPORTED.test(type)) return undefined;
  if (/^[\w-]/.test(rest)) return undefined;
  const quoted = type === 'pie' && /^\s*(showData\b|title\b)/.test(rest);
  if ((!quoted && /"/.test(rest)) || /[{]|->|=>|\.\.>|^\s*[,:.[]/.test(rest)) return undefined;
  return { type, rest, index };
}

/** true when the source is Mermaid that yuhwa converts (a flowchart or one of the types above) */
export function isMermaid(source: string): boolean {
  const lines = source.split('\n');
  const i = firstStatementIndex(lines);
  if (i >= 0 && HEADER_RE.test(lines[i])) return true;
  const h = mermaidHeader(source);
  return !!h && h.type in CONVERTERS;
}

/** The Mermaid diagram type when the source starts with one yuhwa does not convert. */
export function isOtherMermaid(source: string): string | undefined {
  const h = mermaidHeader(source);
  return h && !(h.type in CONVERTERS) ? h.type : undefined;
}

export function fromMermaid(source: string): ConvertResult {
  const h = mermaidHeader(source);
  const convert = h && CONVERTERS[h.type];
  if (!h || !convert) return fromFlowchart(source);

  const warnings: ConvertResult['warnings'] = [];
  const once = new Set<string>();
  const raw = source.split('\n');
  let title: string | undefined;
  for (let i = 0; i < frontMatterLines(raw); i++) {
    const t = raw[i].match(/^\s*title\s*:\s*(.+)$/);
    if (t) title = cleanLabel(t[1]);
  }
  const lines: Line[] = [];
  for (let i = h.index + 1; i < raw.length; i++) {
    const noComment = raw[i].replace(/%%.*$/, '').replace(/\s+$/, '');
    const text = noComment.trim();
    if (!text) continue;
    const lead = noComment.match(/^\s*/)![0];
    lines.push({ text, line: i + 1, indent: lead.replace(/\t/g, '    ').length });
  }
  const out = convert(lines, {
    header: h.rest.replace(/%%.*$/, '').trim(),
    title,
    warn: (line, message) => warnings.push({ line, message }),
    warnOnce(key, line, message) {
      if (once.has(key)) return;
      once.add(key);
      warnings.push({ line, message });
    },
  });
  return { source: out.join('\n').replace(/^\n+/, '') + '\n', warnings };
}

// opening bracket → [closing bracket, yuhwa shape or '' for default]
const SHAPES: [string, string, string][] = [
  ['(((', ')))', 'circle'],
  ['((', '))', 'circle'],
  ['([', '])', 'pill'],
  ['[(', ')]', 'cylinder'],
  ['[[', ']]', 'box'],
  ['{{', '}}', 'hexagon'],
  ['[/', '/]', 'parallelogram'],
  ['[\\', '\\]', 'parallelogram'],
  ['[/', '\\]', 'parallelogram'],
  ['[\\', '/]', 'parallelogram'],
  ['(', ')', ''],
  ['[', ']', ''],
  ['{', '}', 'diamond'],
  ['>', ']', 'box'],
];

const MID_RE = /^[A-Za-z0-9_][\w]*(?:[.-](?![-.=>ox]\s|[-.=>])[\w]+)*/;
// no `\s*` around the text: next to a lazy text they backtrack in cubic time on a long blank run;
// cleanLabel trims instead
const LINK_TEXT_RE = /^([<ox])?(--|==|-\.)([^-=.>|][^>|]*?)(-{2,}>?|={2,}>?|\.+-+>?|-\.+-*>?)(?:([ox])(?=\s|$))?/;
const LINK_RE = /^([<ox])?(-{2,}|={2,}|-\.+-)(>|[ox](?=[\s|]|$))?(?:\s*\|([^|]*)\|)?/;

interface MNode {
  id: string;
  label?: string;
  shape?: string;
  classes: string[];
}

/** Mermaid flowchart → yuhwa nodes, edges and groups */
function fromFlowchart(source: string): ConvertResult {
  const warnings: ConvertResult['warnings'] = [];
  const out: string[] = [];
  const settings: string[] = [];
  const ids = new Map<string, string>();
  const declared = new Set<string>();
  const classDefs: string[] = [];
  let depth = 0;
  const groupIds = new Set<string>();

  const cid = (raw: string): string => {
    let id = ids.get(raw);
    if (id) return id;
    id = raw.replace(/[^\p{L}\p{N}_-]/gu, '_').replace(/-+$/, '');
    if (!/^[\p{L}_]/u.test(id)) id = 'n' + id;
    if (RESERVED.has(id)) id += '_';
    ids.set(raw, id);
    return id;
  };
  const pad = () => '  '.repeat(depth);

  const lines = source.split('\n');
  const fm = frontMatterLines(lines);
  for (let li = 0; li < lines.length; li++) {
    const warn = (message: string) => warnings.push({ line: li + 1, message });
    if (li < fm) {
      // front matter: keep the title, Mermaid's config does not apply
      const t = lines[li].match(/^\s*title\s*:\s*(.+)$/);
      if (t) settings.push(`title: ${t[1].trim().replace(/^(["'])(.*)\1$/, '$2')}`);
      continue;
    }
    const rawLine = lines[li].replace(/%%.*$/, '');
    for (const stmt0 of splitStatements(rawLine)) {
      const stmt = stmt0.trim();
      if (!stmt) continue;

      const hm = stmt.match(HEADER_RE);
      if (hm) {
        if (hm[2]) settings.push(`direction: ${DIRECTIONS[hm[2].toUpperCase()]}`);
        continue;
      }
      if (/^title\s*:?/i.test(stmt) && depth === 0) {
        settings.push(`title: ${stmt.replace(/^title\s*:?\s*/i, '')}`);
        continue;
      }
      if (/^direction\s+(TD|TB|BT|RL|LR)$/i.test(stmt)) {
        if (depth) warn('subgraph direction is not supported; the whole diagram uses one direction');
        else settings.push(`direction: ${DIRECTIONS[stmt.split(/\s+/)[1].toUpperCase()]}`);
        continue;
      }

      const sg = stmt.match(/^subgraph\s+(.*)$/);
      if (sg) {
        const rest = sg[1].trim();
        let id: string;
        let title: string;
        const m1 = rest.match(/^([\w-]+)\s*\[(.*)\]$/);
        if (m1) [id, title] = [cid(m1[1]), cleanLabel(m1[2])];
        else if (/^".*"$/.test(rest)) [title, id] = [cleanLabel(rest), cid(cleanLabel(rest).toLowerCase())];
        else if (/^[\w-]+$/.test(rest)) [id, title] = [cid(rest), rest];
        else [title, id] = [rest, cid(rest.toLowerCase())];
        groupIds.add(id);
        out.push(`${pad()}group ${id} ${q(title)} {`);
        depth++;
        continue;
      }
      if (stmt === 'end') {
        if (depth) {
          depth--;
          out.push(`${pad()}}`);
        } else warn('"end" without subgraph');
        continue;
      }

      const cd = stmt.match(/^classDef\s+([\w,-]+)\s+(.*)$/);
      if (cd) {
        const props = cssProps(cd[2], warn);
        for (const name of cd[1].split(',')) classDefs.push(`.${name.trim()} [${props}]`);
        continue;
      }
      const cl = stmt.match(/^class\s+([\w,\s-]+?)\s+([\w-]+)$/);
      if (cl) {
        for (const n of cl[1].split(',')) out.push(`${pad()}${cid(n.trim())} .${cl[2]}`);
        continue;
      }
      const st = stmt.match(/^style\s+([\w-]+)\s+(.*)$/);
      if (st) {
        const props = cssProps(st[2], warn);
        if (props) out.push(`${pad()}${cid(st[1])} [${props}]`);
        continue;
      }
      if (/^(linkStyle|click|accTitle|accDescr|callback|interpolate)\b/.test(stmt)) {
        warn(`"${stmt.split(/\s+/)[0]}" is not supported and was skipped`);
        continue;
      }

      const r = parseFlowStatement(stmt, cid, warn);
      if (!r) continue;
      for (const n of r.nodes) {
        const parts = [n.id];
        if (n.label !== undefined && n.label !== n.id) parts.push(q(n.label));
        for (const c of n.classes) parts.push(`.${c}`);
        if (n.shape) parts.push(`[shape: ${n.shape}]`);
        if (!declared.has(n.id) || parts.length > 1 || depth) {
          out.push(pad() + parts.join(' '));
          declared.add(n.id);
        }
      }
      for (const e of r.edges) {
        const tail = [
          e.label ? (/^[\p{L}\p{N}][\p{L}\p{N} ,!?'()+-]*$/u.test(e.label) ? e.label : q(e.label)) : '',
          e.props ? `[${e.props}]` : '',
        ]
          .filter(Boolean)
          .join(' ');
        out.push(`${pad()}${e.from} ${e.arrow} ${e.to}${tail ? ': ' + tail : ''}`);
      }
    }
  }
  while (depth > 0) {
    depth--;
    out.push(`${pad()}}`);
    warnings.push({ line: lines.length, message: 'subgraph is missing "end"' });
  }
  for (const g of groupIds)
    if (declared.has(g))
      warnings.push({ line: 1, message: `"${g}" is both a node and a subgraph; edges to subgraphs are not supported` });

  const head = [...settings, ...(classDefs.length ? ['', ...classDefs] : [])];
  return { source: [...head, ...(head.length ? [''] : []), ...out].join('\n') + '\n', warnings };
}

/** split on `;` outside brackets and quotes */
function splitStatements(line: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"') quote = c;
    else if ('[({'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) {
      out.push(line.slice(start, i));
      start = i + 1;
    }
  }
  out.push(line.slice(start));
  return out;
}

interface FlowResult {
  nodes: MNode[];
  edges: { from: string; to: string; arrow: string; label?: string; props?: string }[];
}

function parseFlowStatement(stmt: string, cid: (s: string) => string, warn: (m: string) => void): FlowResult | null {
  let i = 0;
  const s = stmt;
  const ws = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };
  const nodes: MNode[] = [];

  const readNode = (): MNode | null => {
    ws();
    const m = s.slice(i).match(MID_RE);
    if (!m) return null;
    i += m[0].length;
    const n: MNode = { id: cid(m[0]), classes: [] };
    for (const [open, close, shape] of SHAPES) {
      if (!s.startsWith(open, i)) continue;
      const end = findClose(s, i + open.length, close);
      if (end < 0) continue;
      n.label = cleanLabel(s.slice(i + open.length, end));
      n.shape = shape || undefined;
      i = end + close.length;
      break;
    }
    while (s.startsWith(':::', i)) {
      const cm = s.slice(i + 3).match(/^[\w-]+/);
      if (!cm) break;
      n.classes.push(cm[0]);
      i += 3 + cm[0].length;
    }
    nodes.push(n);
    return n;
  };

  const readGroup = (): MNode[] | null => {
    const g: MNode[] = [];
    for (;;) {
      const n = readNode();
      if (!n) return g.length ? g : null;
      g.push(n);
      ws();
      if (s[i] === '&') {
        i++;
        continue;
      }
      return g;
    }
  };

  const first = readGroup();
  if (!first) {
    warn(`could not read "${stmt}"`);
    return null;
  }
  const edges: FlowResult['edges'] = [];
  let left = first;
  for (;;) {
    ws();
    if (i >= s.length) break;
    const rest = s.slice(i);
    let tm = rest.match(LINK_TEXT_RE);
    let start: string | undefined, body: string, end: string | undefined, label: string | undefined;
    if (tm && /[->=]/.test(tm[4])) {
      [start, body, label] = [tm[1], tm[2], cleanLabel(tm[3])];
      end = tm[4].endsWith('>') ? '>' : tm[5];
      i += tm[0].length;
    } else {
      tm = rest.match(LINK_RE);
      if (!tm) {
        warn(`could not read "${rest}"`);
        break;
      }
      [start, body, end] = [tm[1], tm[2], tm[3]];
      label = tm[4] !== undefined ? cleanLabel(tm[4]) : undefined;
      i += tm[0].length;
    }
    const thick = body.startsWith('=');
    const dotted = body.includes('.');
    const headEnd = !!end;
    const headStart = !!start;
    let arrow: string;
    const props: string[] = [];
    if (headStart && headEnd) arrow = '<->';
    else if (!headEnd && !headStart) arrow = '--';
    else arrow = thick ? '=>' : dotted ? '..>' : '->';
    if (arrow === '<->' || arrow === '--') {
      if (thick) props.push('width: 3');
      if (dotted) props.push('style: dotted');
    }
    if (end === 'o') props.push('head: dot');
    if (end === 'x') props.push('head: bar');
    if (start === 'o') props.push('tail: dot');
    if (start === 'x') props.push('tail: bar');
    if (headStart && !headEnd) {
      // "<--" alone: Mermaid draws a head at the start only
      arrow = '--';
      props.push('tail: arrow');
    }
    const right = readGroup();
    if (!right) {
      warn(`link without a target in "${stmt}"`);
      break;
    }
    for (const a of left)
      for (const b of right)
        edges.push({ from: a.id, to: b.id, arrow, label: label || undefined, props: props.join(', ') || undefined });
    left = right;
  }
  return { nodes, edges };
}

function findClose(s: string, from: number, close: string): number {
  let quote = false;
  for (let j = from; j < s.length; j++) {
    if (s[j] === '"') quote = !quote;
    if (!quote && s.startsWith(close, j)) return j;
  }
  return -1;
}
