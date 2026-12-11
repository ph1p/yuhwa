/**
 * A small graph writer for the Mermaid converters that produce plain yuhwa
 * nodes, edges and groups (architecture, block, C4, requirement, use case,
 * agentflow). It keeps declaration order, nests groups and writes the edges
 * and an optional `layout { }` block after them.
 */
import { type Ctx, type Line, classDefLines, cleanLabel, edgeLabel, q, styleOf, toId } from './util.ts';

export interface GNode {
  id: string;
  label?: string;
  classes: string[];
  props: string[];
  /** card body rows; the node becomes a card when there are any */
  body: string[];
  group?: string;
}

export interface GGroup {
  id: string;
  label?: string;
  classes: string[];
  props: string[];
  parent?: string;
}

export interface GEdge {
  from: string;
  to: string;
  arrow: string;
  label?: string;
  props: string[];
}

export class Graph {
  readonly settings: string[] = [];
  /** `.name [props]` lines */
  readonly classDefs: string[] = [];
  readonly nodes: Map<string, GNode> = new Map();
  readonly groups: Map<string, GGroup> = new Map();
  readonly edges: GEdge[] = [];
  /** lines of the `layout { }` block */
  readonly layout: string[] = [];
  private readonly ids = new Map<string, string>();

  /** the yuhwa id for a Mermaid name; the same name always gives the same id */
  id(raw: string): string {
    let id = this.ids.get(raw);
    if (id === undefined) {
      id = toId(raw);
      const taken = new Set(this.ids.values());
      for (let suffix = 2; taken.has(id); suffix++) {
        id = `${toId(raw)}_${suffix}`;
      }
      this.ids.set(raw, id);
    }
    return id;
  }

  /** the node for a Mermaid name, created on first use */
  node(raw: string, group?: string): GNode {
    const id = this.id(raw);
    let node = this.nodes.get(id);
    if (!node) {
      node = { id, classes: [], props: [], body: [], group };
      this.nodes.set(id, node);
    }
    return node;
  }

  has(raw: string): boolean {
    const id = this.ids.get(raw);
    return id !== undefined && (this.nodes.has(id) || this.groups.has(id));
  }

  group(raw: string, parent?: string): GGroup {
    const id = this.id(raw);
    let group = this.groups.get(id);
    if (!group) {
      group = { id, classes: [], props: [], parent };
      this.groups.set(id, group);
    }
    return group;
  }

  edge(from: string, to: string, arrow = '->', label?: string, props: string[] = []): GEdge {
    const edge = { from, to, arrow, label, props };
    this.edges.push(edge);
    return edge;
  }

  /**
   * `classDef`, `class` and `style` statements, shared by the types that
   * accept them. True when the line was one of them.
   */
  styling(line: Line, ctx: Ctx): boolean {
    const warn = (message: string) => ctx.warn(line.line, message);
    const defs = classDefLines(line.text.replace(/;$/, ''), warn);
    if (defs) {
      this.classDefs.push(...defs);
      return true;
    }
    const classMatch = line.text.match(/^class\s+([^\s]+)\s+([\w,-]+);?$/);
    if (classMatch) {
      for (const target of classMatch[1].split(',')) {
        const resolved = this.target(target.trim());
        if (resolved) {
          resolved.classes.push(...classMatch[2].split(','));
        } else {
          warn(`class for unknown "${target.trim()}" was skipped`);
        }
      }
      return true;
    }
    const style = styleOf(line.text.replace(/;$/, ''), warn);
    if (style) {
      for (const target of style.target.split(',')) {
        const resolved = this.target(target);
        if (resolved && style.props) {
          resolved.props.push(style.props);
        } else if (!resolved) {
          warn(`style for unknown "${target}" was skipped`);
        }
      }
      return true;
    }
    return false;
  }

  /** a node or group by its Mermaid name */
  private target(raw: string) {
    const id = this.ids.get(raw) ?? toId(raw);
    return this.nodes.get(id) ?? this.groups.get(id);
  }

  /**
   * The yuhwa source lines. Each class of `builtins` that a node or group
   * carries gets its `.name props` line, before the user's classDefs or after them.
   */
  emit(builtins: Record<string, string> = {}, place: 'before' | 'after' = 'after'): string[] {
    const out = [...this.settings];
    const used = new Set([...this.nodes.values(), ...this.groups.values()].flatMap((item) => item.classes));
    const own = Object.entries(builtins)
      .filter(([name]) => used.has(name))
      .map(([name, props]) => `.${name} ${props}`);
    const classDefs = place === 'before' ? [...own, ...this.classDefs] : [...this.classDefs, ...own];
    if (classDefs.length) {
      out.push('', ...new Set(classDefs));
    }
    out.push('');
    const write = (group: string | undefined, pad: string) => {
      for (const node of this.nodes.values()) {
        if (node.group === group) {
          out.push(...nodeLines(node, pad));
        }
      }
      for (const child of this.groups.values()) {
        if (child.parent === group) {
          out.push(pad + ['group', ...head(child.id, child.label, child.classes, child.props), '{'].join(' '));
          write(child.id, pad + '  ');
          out.push(pad + '}');
        }
      }
    };
    write(undefined, '');
    if (this.edges.length) {
      out.push('');
    }
    for (const edge of this.edges) {
      // brackets in a bare label read as a Mermaid shape, so quote them
      const label = edge.label ? (/[()[\]{}]/.test(edge.label) ? q(edge.label) : edgeLabel(edge.label)) : '';
      const props = edge.props.length ? `[${edge.props.join(', ')}]` : '';
      const tail = [label, props].filter(Boolean).join(' ');
      out.push(`${edge.from} ${edge.arrow} ${edge.to}${tail ? ': ' + tail : ''}`);
    }
    if (this.layout.length) {
      out.push('', 'layout {', ...this.layout.map((line) => '  ' + line), '}');
    }
    return out;
  }
}

function head(id: string, label: string | undefined, classes: string[], props: string[]) {
  const parts = [id];
  if (label !== undefined && label !== id) {
    parts.push(q(label));
  }
  parts.push(...[...new Set(classes)].map((className) => `.${className}`));
  if (props.length) {
    parts.push(`[${props.join(', ')}]`);
  }
  return parts;
}

function nodeLines(node: GNode, pad: string) {
  const parts = head(node.id, node.label, node.classes, node.props);
  if (!node.body.length) {
    return [pad + parts.join(' ')];
  }
  if (node.label === undefined || node.label === node.id) {
    parts.splice(1, 0, q(node.label ?? node.id));
  }
  return [`${pad}${parts.join(' ')} {`, ...node.body.map((row) => `${pad}  ${row}`), `${pad}}`];
}

/**
 * Lines with an open string or an open `@{` block joined to the lines that
 * close them; a string keeps its line breaks.
 */
export function joinOpen(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (last && open(last.text)) {
      const inString = (last.text.match(/"/g) ?? []).length % 2 === 1;
      last.text += (inString ? '\n' : ' ') + line.text;
    } else {
      out.push({ ...line });
    }
  }
  return out;
}

function open(text: string) {
  if ((text.match(/"/g) ?? []).length % 2 === 1) {
    return true;
  }
  const at = text.indexOf('@{');
  if (at < 0) {
    return false;
  }
  const rest = text.slice(at).replace(/"[^"]*"/g, '');
  return (rest.match(/\{/g) ?? []).length > (rest.match(/\}/g) ?? []).length;
}

/** `key: value, key: "value"` (commas or line breaks between) → a map, keys as written */
export function metaOf(body: string): Map<string, string> {
  const out = new Map<string, string>();
  let current = '';
  let quote = false;
  let depth = 0;
  const push = () => {
    const keyValue = current.trim().match(/^([\w-]+)\s*:\s*(.*)$/s);
    if (keyValue) {
      out.set(keyValue[1], cleanLabel(keyValue[2]));
    }
    current = '';
  };
  for (const char of body) {
    if (char === '"') {
      quote = !quote;
    } else if (!quote && '[{'.includes(char)) {
      depth++;
    } else if (!quote && ']}'.includes(char)) {
      depth--;
    }
    if (!quote && depth === 0 && (char === ',' || char === '\n')) {
      push();
    } else {
      current += char;
    }
  }
  push();
  return out;
}
