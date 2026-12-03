/** Mermaid flowchart to yuhwa: nodes, edges, subgraphs, classes and styles. */
import { DIRECTIONS, DIRECTION_RE, classDefLines, cleanLabel, q, styleOf, titleOf, toId } from '../util.ts';
import type { ConvertResult } from '../../mermaid.ts';
import { frontMatterLines, frontMatterTitle, HEADER_RE, stripComment } from '../lines.ts';
import { type FlowEdge, type FlowNode, FlowStatementReader, splitStatements } from './read.ts';

// ---------------------------------------------------------------------------
// Flowchart: writing yuhwa
// ---------------------------------------------------------------------------

const SUBGRAPH_RE = /^subgraph\s+(.*)$/;
const SUBGRAPH_ID_TITLE_RE = /^([\w-]+)\s*\[(.*)\]$/;
const CLASS_ASSIGN_RE = /^class\s+([\w,\s-]+?)\s+([\w-]+)$/;
const UNSUPPORTED_STATEMENT_RE = /^(linkStyle|click|accTitle|accDescr|callback|interpolate)\b/;
/** edge labels that read fine without quotes */
const PLAIN_LABEL_RE = /^[\p{L}\p{N}][\p{L}\p{N} ,!?'()+-]*$/u;

/** an edge line; later edges with the same head and tail join its targets */
interface OpenEdgeLine {
  head: string;
  targets: string[];
  tail: string;
}

export interface FlowchartOptions {
  /**
   * Top-level subgraphs are swimlanes: a node stays in the first lane it shows
   * up in, as in Mermaid, and a node in no lane is reported.
   */
  lanes?: boolean;
}

/** Mermaid flowchart → yuhwa nodes, edges and groups */
export function fromFlowchart(source: string, options: FlowchartOptions = {}): ConvertResult {
  const lines = source.split('\n');
  const writer = new FlowchartWriter(frontMatterTitle(lines), options.lanes ?? false);
  for (let index = frontMatterLines(lines); index < lines.length; index++) {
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
  /** written lines; edge lines stay open so later edges can join them */
  private readonly body: (string | OpenEdgeLine)[] = [];
  /** Mermaid id → yuhwa id */
  private readonly ids = new Map<string, string>();
  /** node ids already written or created by an edge */
  private readonly declared = new Set<string>();
  private readonly groupIds = new Set<string>();
  private depth = 0;
  /** edge lines of the current block, by head and tail */
  private openEdges = new Map<string, OpenEdgeLine>();
  /** 1-based number of the line being read, for warnings */
  private line = 0;
  /** swimlane mode: the title of the open top-level subgraph */
  private lane?: string;
  /** swimlane mode: each node's first lane (none yet when first seen outside every lane) */
  private readonly homes = new Map<string, { lane?: string; line: number }>();

  /** swimlane mode, see `FlowchartOptions.lanes` */
  private readonly lanes: boolean;

  /** `title` is the front matter title; Mermaid's config does not apply */
  constructor(title: string | undefined, lanes: boolean) {
    this.lanes = lanes;
    if (title !== undefined) {
      this.settings.push(`title: ${title}`);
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
    for (const [id, home] of this.homes) {
      if (home.lane === undefined) {
        this.warnings.push({ line: home.line, message: `"${id}" is outside every lane: it sits after the last lane` });
      }
    }
    const head = [...this.settings, ...(this.classDefs.length ? ['', ...this.classDefs] : [])];
    const body = this.body.map((line) => (typeof line === 'string' ? line : edgeLine(line)));
    const source = [...head, ...(head.length ? [''] : []), ...body].join('\n') + '\n';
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
    const title = titleOf(text);
    if (title === undefined || this.depth > 0) {
      return false;
    }
    this.settings.push(`title: ${title}`);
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
    if (this.depth === 0) {
      this.lane = title;
    }
    this.write(`group ${id} ${q(title)} {`);
    this.depth++;
    this.openEdges = new Map();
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
    this.openEdges = new Map();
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
    const style = styleOf(text, (message) => this.warn(message));
    if (style?.props) {
      this.write(`${this.toId(style.target)} [${style.props}]`);
    }
    return !!style;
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
    if (this.lanes && !this.laneHome(node.id)) {
      return;
    }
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

  /**
   * Swimlane mode: records the node's first lane. False when the node is
   * already in another lane, where it stays, as in Mermaid (yuhwa would move it).
   */
  private laneHome(id: string): boolean {
    const home = this.homes.get(id);
    if (this.depth === 0) {
      if (!home) {
        this.homes.set(id, { line: this.line });
      }
      return true;
    }
    if (home?.lane === undefined) {
      this.homes.set(id, { lane: this.lane, line: home?.line ?? this.line });
      return true;
    }
    if (home.lane === this.lane) {
      return true;
    }
    this.warn(`"${id}" is already in lane "${home.lane}": it stays there, as in Mermaid`);
    return false;
  }

  /** edges in one block from one node with the same arrow and tail fan out: `a -> b, c` */
  private writeEdge(edge: FlowEdge): void {
    const tail = edgeTail(edge);
    const head = `${this.indent()}${edge.from} ${edge.arrow} `;
    const key = `${head}\0${tail}`;
    const open = this.openEdges.get(key);
    if (open) {
      open.targets.push(edge.to);
      return;
    }
    const line = { head, targets: [edge.to], tail };
    this.openEdges.set(key, line);
    this.body.push(line);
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

  /** a valid yuhwa id for a Mermaid id; the same input gives the same id */
  private toId(raw: string): string {
    let id = this.ids.get(raw);
    if (id === undefined) {
      id = toId(raw);
      this.ids.set(raw, id);
    }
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
