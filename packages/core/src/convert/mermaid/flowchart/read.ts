/** Mermaid flowchart statements: nodes, links and their yuhwa arrow styles. */
import { cleanLabel } from '../util.ts';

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

export interface FlowNode {
  id: string;
  label?: string;
  shape?: string;
  classes: string[];
}

export interface FlowEdge {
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
export class FlowStatementReader {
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
  // `=>` and `..>` carry width and dash themselves
  if (arrow === '<->' || arrow === '--') {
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
    props.push('stroke-width: 3');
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
export function splitStatements(line: string): string[] {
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
