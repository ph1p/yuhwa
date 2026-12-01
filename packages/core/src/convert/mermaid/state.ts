/**
 * Mermaid stateDiagram → yuhwa nodes and groups.
 *
 * Start, end, fork/join and choice pseudo-states become styled nodes through
 * classes that are only emitted when used. Composite states become groups;
 * edges to a composite go to its inner start (or first child), since yuhwa
 * edges connect nodes, not groups.
 */
import {
  type Converter,
  type Ctx,
  type Line,
  DIRECTIONS,
  DIRECTION_RE,
  classDefLines,
  cleanLabel,
  common,
  cssProps,
  edgeLabel,
  oneLine,
  q,
  toId,
} from './util.ts';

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

interface Edge {
  from: string;
  to: string;
  label?: string;
  dotted?: boolean;
  line?: number;
}

const CLASS_OF: Partial<Record<Kind, string>> = {
  start: 'state-start',
  end: 'state-end',
  fork: 'state-bar',
  choice: 'state-choice',
};

const TITLE_RE = /^title\s*:?\s*(.*)$/;
const IGNORED_RE = /^(hide empty description|scale\b)/;
const COMPOSITE_RE = /^state\s+(?:"([^"]*)"\s+as\s+)?([^\s{]+)\s*\{$/;
const PSEUDO_KIND_RE = /^state\s+(\S+)\s+<<(fork|join|choice)>>$/;
const STATE_ALIAS_RE = /^state\s+"([^"]*)"\s+as\s+(\S+)$/;
const STATE_DECL_RE = /^state\s+([^\s:]+)\s*(?::\s*(.*))?$/;
const CLASS_RE = /^class\s+([\w,\s-]+?)\s+([\w-]+)$/;
const STYLE_RE = /^style\s+([\w-]+)\s+(.*)$/;
const NOTE_RE = /^note\s+(?:right of|left of|over)\s+([^:]+?)\s*(?::\s*(.*))?$/i;
const TRANSITION_RE = /^(\S+)\s*-->\s*(\S+?)\s*(?::\s*(.*))?$/;
const DESCRIPTION_RE = /^([^\s:]+)\s*:\s*(.*)$/;
const CLICK_RE = /^(click|link|callback)\b/;
const BARE_NAME_RE = /^[\p{L}\p{N}_-]+$/u;
const ENDPOINT_RE = /^(.+?)(?::::([\w-]+))?$/;

/** Parses state diagram lines into nodes, composite boxes and edges, then writes yuhwa. */
class StateDiagram {
  private readonly nodes = new Map<string, SNode>();
  private readonly boxes = new Map<string, Box>();
  private readonly root: Box = { id: '', label: '', items: [] };
  private readonly stack: Box[] = [this.root];
  private readonly edges: Edge[] = [];
  private readonly classDefs: string[] = [];
  private direction = 'down';
  private title: string | undefined;
  private noteCount = 0;
  private index = 0;

  private readonly lines: Line[];
  private readonly ctx: Ctx;

  constructor(lines: Line[], ctx: Ctx) {
    this.lines = lines;
    this.ctx = ctx;
    this.title = ctx.title;
  }

  convert(): string[] {
    for (this.index = 0; this.index < this.lines.length; this.index++) {
      this.readStatement(this.lines[this.index]);
    }
    if (this.stack.length > 1) {
      this.ctx.warn(this.lines[this.lines.length - 1]?.line ?? 1, 'composite state is missing "}"');
    }
    this.attachCompositeEdges();
    return this.write();
  }

  /** statement readers; the first match wins, so the order matters */
  private static readonly HANDLERS: ((this: StateDiagram, text: string, line: Line) => boolean)[] = [
    StateDiagram.prototype.readSkipped,
    StateDiagram.prototype.readTitle,
    StateDiagram.prototype.readDirection,
    StateDiagram.prototype.readCompositeClose,
    StateDiagram.prototype.readConcurrency,
    StateDiagram.prototype.readCompositeOpen,
    StateDiagram.prototype.readPseudoState,
    StateDiagram.prototype.readStateAlias,
    StateDiagram.prototype.readStateDeclaration,
    StateDiagram.prototype.readClassDef,
    StateDiagram.prototype.readClass,
    StateDiagram.prototype.readStyle,
    StateDiagram.prototype.readNote,
    StateDiagram.prototype.readTransition,
    StateDiagram.prototype.readDescription,
    StateDiagram.prototype.readClick,
    StateDiagram.prototype.readBareName,
  ];

  /** One statement, read by the first handler that matches. */
  private readStatement(line: Line): void {
    for (const handler of StateDiagram.HANDLERS) {
      if (handler.call(this, line.text, line)) {
        return;
      }
    }
    this.ctx.warn(line.line, `could not read "${line.text}"`);
  }

  private get current(): Box {
    return this.stack[this.stack.length - 1];
  }

  /** The node for a state name, created in the current box on first mention. */
  private node(raw: string, kind: Kind = 'state'): SNode {
    const id = toId(raw);
    const existing = this.nodes.get(id);
    if (existing) {
      if (kind !== 'state') {
        existing.kind = kind;
      }
      return existing;
    }
    const created: SNode = { id, kind, descs: [], classes: [] };
    if (id !== raw.trim()) {
      created.label = cleanLabel(raw);
    }
    this.nodes.set(id, created);
    if (!this.boxes.has(id)) {
      this.current.items.push(id);
    }
    return created;
  }

  /** `[*]` in the current box, as its start or end node */
  private pseudo(isEnd: boolean): string {
    const box = this.current;
    const key = isEnd ? 'end' : 'start';
    if (!box[key]) {
      const id = box.id ? `${box.id}_${key}` : key;
      box[key] = id;
      this.nodes.set(id, { id, label: '', kind: key, descs: [], classes: [] });
      box.items.push(id);
    }
    return box[key]!;
  }

  /** an endpoint name: `[*]`, `X:::cls` or a plain state */
  private endpoint(raw: string, isEnd: boolean): string {
    if (raw === '[*]') {
      return this.pseudo(isEnd);
    }
    const [, name, className] = raw.match(ENDPOINT_RE)!;
    if (this.boxes.has(toId(name))) {
      return toId(name);
    }
    const target = this.node(name);
    if (className && !target.classes.includes(className)) {
      target.classes.push(className);
    }
    return target.id;
  }

  private readSkipped(text: string, line: Line): boolean {
    return common(line, this.ctx) || IGNORED_RE.test(text);
  }

  private readTitle(text: string): boolean {
    const match = text.match(TITLE_RE);
    if (match) {
      this.title = cleanLabel(match[1]);
    }
    return !!match;
  }

  private readDirection(text: string, line: Line): boolean {
    const match = text.match(DIRECTION_RE);
    if (!match) {
      return false;
    }
    if (this.stack.length > 1) {
      this.ctx.warnOnce('subdir', line.line, 'direction inside a composite state is skipped');
    } else {
      this.direction = DIRECTIONS[match[1].toUpperCase()];
    }
    return true;
  }

  private readCompositeClose(text: string, line: Line): boolean {
    if (text !== '}') {
      return false;
    }
    if (this.stack.length > 1) {
      this.stack.pop();
    } else {
      this.ctx.warn(line.line, '"}" without a composite state');
    }
    return true;
  }

  private readConcurrency(text: string, line: Line): boolean {
    if (text !== '--') {
      return false;
    }
    this.ctx.warnOnce('conc', line.line, 'concurrent regions (--) are drawn as one region');
    return true;
  }

  private readCompositeOpen(text: string): boolean {
    const match = text.match(COMPOSITE_RE);
    if (!match) {
      return false;
    }
    const [, quotedLabel, name] = match;
    const id = toId(name);
    // a state used before its block: the block replaces it
    if (this.nodes.delete(id)) {
      for (const box of [this.root, ...this.boxes.values()]) {
        box.items = box.items.filter((item) => item !== id);
      }
    }
    const box: Box = { id, label: quotedLabel !== undefined ? cleanLabel(quotedLabel) : name, items: [] };
    this.boxes.set(id, box);
    this.current.items.push(box);
    this.stack.push(box);
    return true;
  }

  /** `state x <<fork>>`, `<<join>>` or `<<choice>>` */
  private readPseudoState(text: string): boolean {
    const match = text.match(PSEUDO_KIND_RE);
    if (match) {
      this.node(match[1], match[2] === 'choice' ? 'choice' : 'fork').label = '';
    }
    return !!match;
  }

  private readStateAlias(text: string): boolean {
    const match = text.match(STATE_ALIAS_RE);
    if (match) {
      this.node(match[2]).label = oneLine(match[1]);
    }
    return !!match;
  }

  private readStateDeclaration(text: string): boolean {
    const match = text.match(STATE_DECL_RE);
    if (!match) {
      return false;
    }
    const declared = this.node(match[1]);
    if (match[2]) {
      declared.descs.push(oneLine(match[2]));
    }
    return true;
  }

  private readClassDef(text: string, line: Line): boolean {
    const lines = classDefLines(text, (message) => this.ctx.warn(line.line, message));
    this.classDefs.push(...(lines ?? []));
    return !!lines;
  }

  private readClass(text: string): boolean {
    const match = text.match(CLASS_RE);
    if (!match) {
      return false;
    }
    for (const name of match[1].split(',')) {
      this.node(name.trim()).classes.push(match[2]);
    }
    return true;
  }

  private readStyle(text: string, line: Line): boolean {
    const match = text.match(STYLE_RE);
    if (match) {
      this.node(match[1]).style = cssProps(match[2], (message) => this.ctx.warn(line.line, message));
    }
    return !!match;
  }

  /** A note becomes a note-shaped node with a dotted line to its state. */
  private readNote(text: string): boolean {
    const match = text.match(NOTE_RE);
    if (!match) {
      return false;
    }
    const body = match[2] ?? this.readNoteBody();
    const target = this.endpoint(match[1].trim(), false);
    const id = `note${++this.noteCount}`;
    this.nodes.set(id, { id, label: cleanLabel(body), kind: 'note', descs: [], classes: [] });
    this.current.items.push(id);
    this.edges.push({ from: id, to: target, dotted: true });
    return true;
  }

  /** the lines up to `end note`, consumed from the input */
  private readNoteBody(): string {
    const body: string[] = [];
    while (++this.index < this.lines.length && this.lines[this.index].text !== 'end note') {
      body.push(this.lines[this.index].text);
    }
    return body.join('\n');
  }

  private readTransition(text: string, line: Line): boolean {
    const match = text.match(TRANSITION_RE);
    if (!match) {
      return false;
    }
    const from = this.endpoint(match[1], false);
    const to = this.endpoint(match[2], true);
    this.edges.push({ from, to, label: match[3] ? oneLine(match[3]) : undefined, line: line.line });
    return true;
  }

  private readDescription(text: string): boolean {
    const match = text.match(DESCRIPTION_RE);
    if (match) {
      this.node(match[1]).descs.push(oneLine(match[2]));
    }
    return !!match;
  }

  private readClick(text: string, line: Line): boolean {
    if (!CLICK_RE.test(text)) {
      return false;
    }
    this.ctx.warnOnce('click', line.line, 'click handlers are skipped');
    return true;
  }

  // a bare name declares a state
  private readBareName(text: string): boolean {
    if (!BARE_NAME_RE.test(text)) {
      return false;
    }
    this.node(text);
    return true;
  }

  // yuhwa edges connect nodes: an edge to a composite goes to its start inside
  private attachCompositeEdges(): void {
    for (const edge of this.edges) {
      const fromBox = this.boxes.get(edge.from);
      const toBox = this.boxes.get(edge.to);
      if (fromBox || toBox) {
        this.ctx.warnOnce('composite', edge.line ?? 1, 'edges to a composite state attach to its start or end inside');
      }
      if (fromBox) {
        edge.from = fromBox.end ?? lastNode(fromBox) ?? edge.from;
      }
      if (toBox) {
        edge.to = toBox.start ?? firstNode(toBox) ?? edge.to;
      }
    }
  }

  private write(): string[] {
    const out: string[] = [];
    this.writeBox(this.root, 0, out);
    if (this.edges.length) {
      out.push('');
    }
    for (const edge of this.edges) {
      out.push(writeEdge(edge));
    }
    const head = [this.title ? `title: ${this.title}` : '', `direction: ${this.direction}`].filter(Boolean);
    const defs = [...this.pseudoClassDefs(), ...this.classDefs];
    return [...head, ...(defs.length ? ['', ...defs] : []), '', ...out];
  }

  private writeBox(box: Box, depth: number, out: string[]): void {
    const pad = '  '.repeat(depth);
    for (const item of box.items) {
      if (typeof item === 'string') {
        out.push(pad + writeNode(this.nodes.get(item)!));
        continue;
      }
      out.push(`${pad}group ${item.id} ${q(item.label)} {`);
      this.writeBox(item, depth + 1, out);
      out.push(`${pad}}`);
    }
  }

  /** classes for the pseudo-states that occur, sized for the diagram direction */
  private pseudoClassDefs(): string[] {
    const used = new Set([...this.nodes.values()].map((n) => n.kind));
    const across = this.direction === 'right' || this.direction === 'left';
    const defs: string[] = [];
    if (used.has('start')) {
      defs.push('.state-start [shape: circle, fill: slate-700, stroke: slate-700, width: 16, height: 16]');
    }
    if (used.has('end')) {
      defs.push(
        '.state-end [shape: circle, fill: slate-700, stroke: slate-300, stroke-width: 3, width: 20, height: 20]',
      );
    }
    if (used.has('fork')) {
      defs.push(
        `.state-bar [shape: box, fill: slate-700, stroke: slate-700, width: ${across ? 8 : 70}, height: ${across ? 70 : 8}]`,
      );
    }
    if (used.has('choice')) {
      defs.push('.state-choice [shape: diamond, width: 28, height: 28]');
    }
    return defs;
  }
}

export const state: Converter = (lines, ctx) => new StateDiagram(lines, ctx).convert();

function writeNode(node: SNode): string {
  const parts = [node.id];
  const label = node.label ?? node.id;
  if (label !== node.id || node.kind === 'note') {
    parts.push(q(label));
  }
  const kindClass = CLASS_OF[node.kind];
  if (kindClass) {
    parts.push(`.${kindClass}`);
  }
  for (const className of node.classes) {
    parts.push(`.${className}`);
  }
  const props: string[] = [];
  if (node.kind === 'note') {
    props.push('shape: note');
  }
  if (node.descs.length) {
    props.push(`sub: ${q(node.descs.join(' / '))}`);
  }
  if (node.style) {
    props.push(node.style);
  }
  if (props.length) {
    parts.push(`[${props.join(', ')}]`);
  }
  return parts.join(' ');
}

function writeEdge(edge: Edge): string {
  const arrow = edge.dotted ? '..' : '->';
  return `${edge.from} ${arrow} ${edge.to}${edge.label ? ': ' + edgeLabel(edge.label) : ''}`;
}

/** the first node of a box, descending into child boxes */
function firstNode(box: Box): string | undefined {
  for (const item of box.items) {
    const found = typeof item === 'string' ? item : (item.start ?? firstNode(item));
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** the last node of a box, descending into child boxes */
function lastNode(box: Box): string | undefined {
  for (let i = box.items.length - 1; i >= 0; i--) {
    const item = box.items[i];
    const found = typeof item === 'string' ? item : (item.end ?? lastNode(item));
    if (found) {
      return found;
    }
  }
  return undefined;
}
