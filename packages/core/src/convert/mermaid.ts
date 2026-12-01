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
import {
  type Converter,
  type Line,
  DIRECTIONS,
  DIRECTION_RE,
  RESERVED,
  classDefLines,
  cleanLabel,
  cssProps,
  q,
} from './mermaid/util.ts';
import { table } from '../core/guard.ts';

export interface ConvertResult {
  source: string;
  warnings: { line: number; message: string }[];
}

const HEADER_RE = /^\s*(graph|flowchart)\b\s*(TD|TB|BT|RL|LR)?\s*;?\s*$/i;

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
  if (first < 0 || lines[first].trim() !== '---') {
    return 0;
  }
  const end = lines.findIndex((l, i) => i > first && l.trim() === '---');
  return end < 0 ? 0 : end + 1;
}

/** index of the first line that is not blank, a `%%` comment or front matter */
function firstStatementIndex(lines: string[]): number {
  for (let i = frontMatterLines(lines); i < lines.length; i++) {
    const t = lines[i].trim();
    if (t && !t.startsWith('%%')) {
      return i;
    }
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
  if (index < 0) {
    return undefined;
  }
  const m = lines[index].trim().match(/^([A-Za-z][\w-]*)(.*)$/);
  if (!m) {
    return undefined;
  }
  const [, type, rest] = m;
  if (!(type in CONVERTERS) && !UNSUPPORTED.test(type)) {
    return undefined;
  }
  if (/^[\w-]/.test(rest)) {
    return undefined;
  }
  const quoted = type === 'pie' && /^\s*(showData\b|title\b)/.test(rest);
  if ((!quoted && /"/.test(rest)) || /[{]|->|=>|\.\.>|^\s*[,:.[]/.test(rest)) {
    return undefined;
  }
  return { type, rest, index };
}

/** true when the source is Mermaid that yuhwa converts (a flowchart or one of the types above) */
export function isMermaid(source: string): boolean {
  const lines = source.split('\n');
  const i = firstStatementIndex(lines);
  if (i >= 0 && HEADER_RE.test(lines[i])) {
    return true;
  }
  const h = mermaidHeader(source);
  return !!h && h.type in CONVERTERS;
}

/** The Mermaid diagram type when the source starts with one yuhwa does not convert. */
export function isOtherMermaid(source: string): string | undefined {
  const h = mermaidHeader(source);
  return h && !(h.type in CONVERTERS) ? h.type : undefined;
}

/** Converts Mermaid source to yuhwa: flowcharts here, every other type through `CONVERTERS`. */
export function fromMermaid(source: string): ConvertResult {
  const header = mermaidHeader(source);
  const convert = header && CONVERTERS[header.type];
  if (!header || !convert) {
    return fromFlowchart(source);
  }

  const raw = source.split('\n');
  const warnings: ConvertResult['warnings'] = [];
  const warnedKeys = new Set<string>();
  const out = convert(bodyLines(raw, header.index + 1), {
    header: stripComment(header.rest).trim(),
    title: frontMatterTitle(raw),
    warn: (line, message) => warnings.push({ line, message }),
    warnOnce(key, line, message) {
      if (warnedKeys.has(key)) {
        return;
      }
      warnedKeys.add(key);
      warnings.push({ line, message });
    },
  });
  return { source: out.join('\n').replace(/^\n+/, '') + '\n', warnings };
}

const COMMENT_RE = /%%.*$/;
const FRONT_MATTER_TITLE_RE = /^\s*title\s*:\s*(.+)$/;

function stripComment(line: string): string {
  return line.replace(COMMENT_RE, '');
}

/** the `title:` of the front matter block, if any */
function frontMatterTitle(lines: string[]): string | undefined {
  let title: string | undefined;
  for (let i = 0; i < frontMatterLines(lines); i++) {
    const match = lines[i].match(FRONT_MATTER_TITLE_RE);
    if (match) {
      title = cleanLabel(match[1]);
    }
  }
  return title;
}

/** the non-blank lines from `start` on, without comments, with their indent width */
function bodyLines(lines: string[], start: number): Line[] {
  const body: Line[] = [];
  for (let i = start; i < lines.length; i++) {
    const code = stripComment(lines[i]).replace(/\s+$/, '');
    const text = code.trim();
    if (!text) {
      continue;
    }
    const lead = code.match(/^\s*/)![0];
    body.push({ text, line: i + 1, indent: lead.replace(/\t/g, '    ').length });
  }
  return body;
}

// ---------------------------------------------------------------------------
// Flowchart: parsing
// ---------------------------------------------------------------------------

/** opening bracket, closing bracket and the yuhwa shape ('' for the default box) */
const SHAPES: [open: string, close: string, shape: string][] = [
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

const NODE_ID_RE = /^[A-Za-z0-9_][\w]*(?:[.-](?![-.=>ox]\s|[-.=>])[\w]+)*/;
const CLASS_NAME_RE = /^[\w-]+/;
const CLASS_SHORTHAND = ':::';
// no `\s*` around the text: next to a lazy text they backtrack in cubic time on a long blank run;
// cleanLabel trims instead
/** a link with its text inside: `-- text -->`, `== text ==>`, `-. text .->` */
const LINK_TEXT_RE = /^([<ox])?(--|==|-\.)([^-=.>|][^>|]*?)(-{2,}>?|={2,}>?|\.+-+>?|-\.+-*>?)(?:([ox])(?=\s|$))?/;
/** a plain link, optionally followed by `|text|` */
const LINK_RE = /^([<ox])?(-{2,}|={2,}|-\.+-)(>|[ox](?=[\s|]|$))?(?:\s*\|([^|]*)\|)?/;

interface FlowNode {
  id: string;
  label?: string;
  shape?: string;
  classes: string[];
}

interface FlowEdge {
  from: string;
  to: string;
  arrow: string;
  label?: string;
  props: string[];
}

interface FlowStatement {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

/** a Mermaid link token: its end markers (`<`, `>`, `o`, `x`), line body and text */
interface Link {
  start?: string;
  body: string;
  end?: string;
  label?: string;
}

/**
 * Reads one node/link statement such as `A[Start] --> B & C -->|yes| D`.
 * `A & B --> C` links every node on the left to every node on the right.
 */
class FlowStatementReader {
  private pos = 0;
  private readonly nodes: FlowNode[] = [];
  private readonly edges: FlowEdge[] = [];

  private readonly text: string;
  private readonly toId: (raw: string) => string;
  private readonly warn: (message: string) => void;

  constructor(text: string, toId: (raw: string) => string, warn: (message: string) => void) {
    this.text = text;
    this.toId = toId;
    this.warn = warn;
  }

  read(): FlowStatement | null {
    const first = this.readNodeGroup();
    if (!first) {
      this.warn(`could not read "${this.text}"`);
      return null;
    }
    let left = first;
    while (!this.atEnd()) {
      const link = this.readLink();
      if (!link) {
        this.warn(`could not read "${this.text.slice(this.pos)}"`);
        break;
      }
      const right = this.readNodeGroup();
      if (!right) {
        this.warn(`link without a target in "${this.text}"`);
        break;
      }
      this.addEdges(left, right, link);
      left = right;
    }
    return { nodes: this.nodes, edges: this.edges };
  }

  private atEnd(): boolean {
    this.skipSpace();
    return this.pos >= this.text.length;
  }

  private skipSpace(): void {
    while (this.pos < this.text.length && /\s/.test(this.text[this.pos])) {
      this.pos++;
    }
  }

  private rest(): string {
    return this.text.slice(this.pos);
  }

  /** `A & B & C`: one or more nodes joined by `&` */
  private readNodeGroup(): FlowNode[] | null {
    const group: FlowNode[] = [];
    for (;;) {
      const node = this.readNode();
      if (!node) {
        return group.length ? group : null;
      }
      group.push(node);
      this.skipSpace();
      if (this.text[this.pos] !== '&') {
        return group;
      }
      this.pos++;
    }
  }

  /** `id`, optionally followed by a bracketed label and `:::class` suffixes */
  private readNode(): FlowNode | null {
    this.skipSpace();
    const idMatch = this.rest().match(NODE_ID_RE);
    if (!idMatch) {
      return null;
    }
    this.pos += idMatch[0].length;
    const node: FlowNode = { id: this.toId(idMatch[0]), classes: [] };
    this.readShape(node);
    this.readClasses(node);
    this.nodes.push(node);
    return node;
  }

  private readShape(node: FlowNode): void {
    for (const [open, close, shape] of SHAPES) {
      if (!this.text.startsWith(open, this.pos)) {
        continue;
      }
      const labelStart = this.pos + open.length;
      const closeAt = findClose(this.text, labelStart, close);
      if (closeAt < 0) {
        continue;
      }
      node.label = cleanLabel(this.text.slice(labelStart, closeAt));
      node.shape = shape || undefined;
      this.pos = closeAt + close.length;
      return;
    }
  }

  private readClasses(node: FlowNode): void {
    while (this.text.startsWith(CLASS_SHORTHAND, this.pos)) {
      const name = this.text.slice(this.pos + CLASS_SHORTHAND.length).match(CLASS_NAME_RE);
      if (!name) {
        return;
      }
      node.classes.push(name[0]);
      this.pos += CLASS_SHORTHAND.length + name[0].length;
    }
  }

  private readLink(): Link | null {
    const rest = this.rest();
    const withText = rest.match(LINK_TEXT_RE);
    if (withText && /[->=]/.test(withText[4])) {
      this.pos += withText[0].length;
      const [, start, body, label, closing, endMarker] = withText;
      return { start, body, end: closing.endsWith('>') ? '>' : endMarker, label: cleanLabel(label) };
    }
    const plain = rest.match(LINK_RE);
    if (!plain) {
      return null;
    }
    this.pos += plain[0].length;
    const [, start, body, end, label] = plain;
    return { start, body, end, label: label !== undefined ? cleanLabel(label) : undefined };
  }

  private addEdges(left: FlowNode[], right: FlowNode[], link: Link): void {
    const { arrow, props } = edgeStyle(link);
    for (const from of left) {
      for (const to of right) {
        this.edges.push({
          from: from.id,
          to: to.id,
          arrow,
          label: link.label || undefined,
          props,
        });
      }
    }
  }
}

const END_MARKER_PROPS: Record<string, string> = { o: 'dot', x: 'bar' };

/** the yuhwa arrow and edge props for a Mermaid link */
function edgeStyle({ start, body, end }: Link): { arrow: string; props: string[] } {
  const thick = body.startsWith('=');
  const dotted = body.includes('.');
  const arrow = start && end ? '<->' : !end ? '--' : thick ? '=>' : dotted ? '..>' : '->';
  const props: string[] = [];
  // `=>` and `..>` carry width and dash themselves; "<--" alone is drawn without them
  if (arrow === '<->' || (arrow === '--' && !start)) {
    pushLineProps(props, thick, dotted);
  }
  pushMarkerProps(props, start, end);
  if (start && !end) {
    // "<--" alone: Mermaid draws a head at the start only
    props.push('tail: arrow');
  }
  return { arrow, props };
}

/** width and dash for arrows that cannot carry them in the arrow itself (`--`, `<->`) */
function pushLineProps(props: string[], thick: boolean, dotted: boolean): void {
  if (thick) {
    props.push('width: 3');
  }
  if (dotted) {
    props.push('style: dotted');
  }
}

function pushMarkerProps(props: string[], start: string | undefined, end: string | undefined): void {
  if (end && end in END_MARKER_PROPS) {
    props.push(`head: ${END_MARKER_PROPS[end]}`);
  }
  if (start && start in END_MARKER_PROPS) {
    props.push(`tail: ${END_MARKER_PROPS[start]}`);
  }
}

/** index of `close` at or after `from`, skipping quoted text; -1 when missing */
function findClose(text: string, from: number, close: string): number {
  let quoted = false;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '"') {
      quoted = !quoted;
    }
    if (!quoted && text.startsWith(close, i)) {
      return i;
    }
  }
  return -1;
}

/** split on `;` outside brackets and quotes */
function splitStatements(line: string): string[] {
  const statements: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quote) {
      if (char === quote) {
        quote = '';
      }
    } else if (char === '"') {
      quote = char;
    } else if ('[({'.includes(char)) {
      depth++;
    } else if (')]}'.includes(char)) {
      depth = Math.max(0, depth - 1);
    } else if (char === ';' && depth === 0) {
      statements.push(line.slice(start, i));
      start = i + 1;
    }
  }
  statements.push(line.slice(start));
  return statements;
}

// ---------------------------------------------------------------------------
// Flowchart: writing yuhwa
// ---------------------------------------------------------------------------

const TITLE_RE = /^title\s*:?\s*(.*)$/i;
const SUBGRAPH_RE = /^subgraph\s+(.*)$/;
const SUBGRAPH_ID_TITLE_RE = /^([\w-]+)\s*\[(.*)\]$/;
const CLASS_ASSIGN_RE = /^class\s+([\w,\s-]+?)\s+([\w-]+)$/;
const STYLE_RE = /^style\s+([\w-]+)\s+(.*)$/;
const UNSUPPORTED_STATEMENT_RE = /^(linkStyle|click|accTitle|accDescr|callback|interpolate)\b/;
/** edge labels that read fine without quotes */
const PLAIN_LABEL_RE = /^[\p{L}\p{N}][\p{L}\p{N} ,!?'()+-]*$/u;

/** the edge line written last, kept so the next edge from the same node can join it */
interface OpenEdgeLine {
  index: number;
  head: string;
  targets: string[];
  tail: string;
}

/** Mermaid flowchart → yuhwa nodes, edges and groups */
function fromFlowchart(source: string): ConvertResult {
  const lines = source.split('\n');
  const writer = new FlowchartWriter();
  const frontMatterEnd = frontMatterLines(lines);
  for (let index = 0; index < lines.length; index++) {
    if (index < frontMatterEnd) {
      writer.frontMatter(lines[index]);
      continue;
    }
    for (const statement of splitStatements(stripComment(lines[index]))) {
      writer.statement(statement.trim(), index + 1);
    }
  }
  return writer.finish(lines.length);
}

class FlowchartWriter {
  readonly warnings: ConvertResult['warnings'] = [];
  private readonly settings: string[] = [];
  private readonly classDefs: string[] = [];
  private readonly body: string[] = [];
  /** Mermaid id → yuhwa id */
  private readonly ids = new Map<string, string>();
  /** node ids already written or created by an edge */
  private readonly declared = new Set<string>();
  private readonly groupIds = new Set<string>();
  private depth = 0;
  private openEdge?: OpenEdgeLine;
  /** 1-based number of the line being read, for warnings */
  private line = 0;

  /** front matter: keep the title, Mermaid's config does not apply */
  frontMatter(line: string): void {
    const title = line.match(FRONT_MATTER_TITLE_RE);
    if (title) {
      this.settings.push(`title: ${title[1].trim().replace(/^(["'])(.*)\1$/, '$2')}`);
    }
  }

  statement(text: string, line: number): void {
    if (!text) {
      return;
    }
    this.line = line;
    const handled =
      this.header(text) ||
      this.title(text) ||
      this.direction(text) ||
      this.subgraph(text) ||
      this.end(text) ||
      this.classDef(text) ||
      this.classAssign(text) ||
      this.style(text) ||
      this.unsupported(text);
    if (!handled) {
      this.nodesAndEdges(text);
    }
  }

  finish(lineCount: number): ConvertResult {
    while (this.depth > 0) {
      this.closeGroup();
      this.warnings.push({ line: lineCount, message: 'subgraph is missing "end"' });
    }
    for (const id of this.groupIds) {
      if (this.declared.has(id)) {
        this.warnings.push({
          line: 1,
          message: `"${id}" is both a node and a subgraph; edges to subgraphs are not supported`,
        });
      }
    }
    const head = [...this.settings, ...(this.classDefs.length ? ['', ...this.classDefs] : [])];
    const source = [...head, ...(head.length ? [''] : []), ...this.body].join('\n') + '\n';
    return { source, warnings: this.warnings };
  }

  private header(text: string): boolean {
    const match = text.match(HEADER_RE);
    if (!match) {
      return false;
    }
    if (match[2]) {
      this.settings.push(`direction: ${DIRECTIONS[match[2].toUpperCase()]}`);
    }
    return true;
  }

  /** `title` inside a subgraph is a node id, not a setting */
  private title(text: string): boolean {
    const match = text.match(TITLE_RE);
    if (!match || this.depth > 0) {
      return false;
    }
    this.settings.push(`title: ${match[1]}`);
    return true;
  }

  private direction(text: string): boolean {
    const match = text.match(DIRECTION_RE);
    if (!match) {
      return false;
    }
    if (this.depth > 0) {
      this.warn('subgraph direction is not supported; the whole diagram uses one direction');
    } else {
      this.settings.push(`direction: ${DIRECTIONS[match[1].toUpperCase()]}`);
    }
    return true;
  }

  private subgraph(text: string): boolean {
    const match = text.match(SUBGRAPH_RE);
    if (!match) {
      return false;
    }
    const { id, title } = this.subgraphIdAndTitle(match[1].trim());
    this.groupIds.add(id);
    this.write(`group ${id} ${q(title)} {`);
    this.depth++;
    return true;
  }

  /** `id [Title]`, `"Title"`, `id` or a bare multi-word title */
  private subgraphIdAndTitle(rest: string): { id: string; title: string } {
    const idAndTitle = rest.match(SUBGRAPH_ID_TITLE_RE);
    if (idAndTitle) {
      return { id: this.toId(idAndTitle[1]), title: cleanLabel(idAndTitle[2]) };
    }
    if (/^".*"$/.test(rest)) {
      const title = cleanLabel(rest);
      return { id: this.toId(title.toLowerCase()), title };
    }
    if (/^[\w-]+$/.test(rest)) {
      return { id: this.toId(rest), title: rest };
    }
    return { id: this.toId(rest.toLowerCase()), title: rest };
  }

  private end(text: string): boolean {
    if (text !== 'end') {
      return false;
    }
    if (this.depth > 0) {
      this.closeGroup();
    } else {
      this.warn('"end" without subgraph');
    }
    return true;
  }

  private closeGroup(): void {
    this.depth--;
    this.write('}');
  }

  private classDef(text: string): boolean {
    const lines = classDefLines(text, (message) => this.warn(message));
    this.classDefs.push(...(lines ?? []));
    return !!lines;
  }

  private classAssign(text: string): boolean {
    const match = text.match(CLASS_ASSIGN_RE);
    if (!match) {
      return false;
    }
    for (const node of match[1].split(',')) {
      this.write(`${this.toId(node.trim())} .${match[2]}`);
    }
    return true;
  }

  private style(text: string): boolean {
    const match = text.match(STYLE_RE);
    if (!match) {
      return false;
    }
    const props = cssProps(match[2], (message) => this.warn(message));
    if (props) {
      this.write(`${this.toId(match[1])} [${props}]`);
    }
    return true;
  }

  private unsupported(text: string): boolean {
    if (!UNSUPPORTED_STATEMENT_RE.test(text)) {
      return false;
    }
    this.warn(`"${text.split(/\s+/)[0]}" is not supported and was skipped`);
    return true;
  }

  private nodesAndEdges(text: string): void {
    const statement = new FlowStatementReader(
      text,
      (raw) => this.toId(raw),
      (message) => this.warn(message),
    ).read();
    if (!statement) {
      return;
    }
    const linked = new Set(statement.edges.flatMap((edge) => [edge.from, edge.to]));
    for (const node of statement.nodes) {
      this.writeNode(node, linked.has(node.id));
    }
    for (const edge of statement.edges) {
      this.writeEdge(edge);
    }
  }

  /**
   * Writes a node line only when it adds something. A bare id at the top level
   * is created by its edge; inside a subgraph it marks membership.
   */
  private writeNode(node: FlowNode, linked: boolean): void {
    const parts = [node.id];
    if (node.label !== undefined && node.label !== node.id) {
      parts.push(q(node.label));
    }
    for (const name of node.classes) {
      parts.push(`.${name}`);
    }
    if (node.shape) {
      parts.push(`[shape: ${node.shape}]`);
    }
    const bare = parts.length === 1;
    const inGroup = this.depth > 0;
    if (this.declared.has(node.id) && bare && !inGroup) {
      return;
    }
    this.declared.add(node.id);
    if (!bare || inGroup || !linked) {
      this.write(parts.join(' '));
    }
  }

  /** consecutive edges from one node with the same arrow and tail fan out: `a -> b, c` */
  private writeEdge(edge: FlowEdge): void {
    const tail = edgeTail(edge);
    const head = `${this.indent()}${edge.from} ${edge.arrow} `;
    const open = this.openEdge;
    if (open?.head === head && open.tail === tail && open.index === this.body.length - 1) {
      open.targets.push(edge.to);
      this.body[open.index] = edgeLine(open);
      return;
    }
    this.openEdge = { index: this.body.length, head, targets: [edge.to], tail };
    this.body.push(edgeLine(this.openEdge));
  }

  private warn(message: string): void {
    this.warnings.push({ line: this.line, message });
  }

  private write(line: string): void {
    this.body.push(this.indent() + line);
  }

  private indent(): string {
    return '  '.repeat(this.depth);
  }

  /** a valid, unique yuhwa id for a Mermaid id; the same input gives the same id */
  private toId(raw: string): string {
    const known = this.ids.get(raw);
    if (known) {
      return known;
    }
    let id = raw.replace(/[^\p{L}\p{N}_-]/gu, '_').replace(/-+$/, '');
    if (!/^[\p{L}_]/u.test(id)) {
      id = 'n' + id;
    }
    if (RESERVED.has(id)) {
      id += '_';
    }
    this.ids.set(raw, id);
    return id;
  }
}

/** what follows the colon of an edge: its label and props */
function edgeTail(edge: FlowEdge): string {
  const label = edge.label ? (PLAIN_LABEL_RE.test(edge.label) ? edge.label : q(edge.label)) : '';
  const props = edge.props.length ? `[${edge.props.join(', ')}]` : '';
  return [label, props].filter(Boolean).join(' ');
}

function edgeLine({ head, targets, tail }: OpenEdgeLine): string {
  return `${head}${targets.join(', ')}${tail ? ': ' + tail : ''}`;
}
