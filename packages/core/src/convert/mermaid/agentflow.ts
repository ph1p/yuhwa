/**
 * Mermaid `agentflow` / `agentflow-beta` → yuhwa nodes, edges and groups.
 *
 * Nodes take their shape from `@{ shape: … }` (task, tool, input, decision,
 * refdoc, action, or a Mermaid shape name), `flow … end` containers become
 * nested groups and `global … end` keeps its nodes at the top level. The
 * documentation keys (`description`, `instruction`, `params`, …) become the
 * node's tooltip; connectors show their endpoint under the label.
 */
import { words } from '../../core/lex.ts';
import { type GGroup, type GNode, Graph, joinOpen, metaOf } from './graph.ts';
import { type Converter, type Line, DIRECTIONS, cleanLabel, labelInside, quote, readLines, titleOf } from './util.ts';

/** agentflow shape names and Mermaid shape names → yuhwa shapes */
const SHAPES: Record<string, string> = {
  task: 'rounded',
  tool: 'box',
  input: 'parallelogram',
  decision: 'diamond',
  refdoc: 'document',
  action: 'hexagon',
  rect: 'box',
  rectangle: 'box',
  rounded: 'rounded',
  roundedrect: 'rounded',
  stadium: 'pill',
  pill: 'pill',
  circle: 'circle',
  circ: 'circle',
  diamond: 'diamond',
  diam: 'diamond',
  hex: 'hexagon',
  hexagon: 'hexagon',
  cyl: 'cylinder',
  cylinder: 'cylinder',
  database: 'cylinder',
  db: 'cylinder',
  doc: 'document',
  document: 'document',
  'lin-doc': 'document',
  'lean-r': 'parallelogram',
  'lean-right': 'parallelogram',
  subroutine: 'box',
  subproc: 'box',
  'fr-rect': 'box',
  ellipse: 'ellipse',
  oval: 'ellipse',
  text: 'plain',
};

/** shapes yuhwa draws only approximately */
const APPROX = new Set(['tool', 'subroutine', 'subproc', 'fr-rect', 'lin-doc', 'refdoc']);

/** documentation keys, shown in the tooltip in this order */
const DOC_KEYS = ['description', 'instruction', 'model', 'params', 'returns', 'value', 'example', 'connectorRef'];

const ID = String.raw`[\w-]+`;
const NODE = String.raw`(${ID})(?:\[${labelInside(String.raw`\]`)}\])?(?:@\{([^}]*)\})?(?::::([\w-]+(?:,[\w-]+)*))?`;
const NODE_RE = new RegExp(`^${NODE}$`);
const FLOW_RE = new RegExp(String.raw`^flow\s+${NODE}$`);
const CONNECTOR_RE = new RegExp(String.raw`^connector\s+${NODE}$`);
/** the edge operators: labelled `-- text -->`, `-->`, `-.-`, `--x` */
const LINK_RE = new RegExp(
  String.raw`(--\s+(?:"[^"]*"|${words(String.raw`[^\s>]`, String.raw`[^\s-]`)})\s+-->|-->|-\.-|--x)`,
);

/** class lines in the order they are written */
const CLASSES: Record<string, string> = {
  'af-collapsed': '[dashed]',
  'af-connector': '[shape: pill, dashed]',
};

export const agentflow: Converter = (lines, ctx) => {
  const graph = new Graph();
  const dir = ctx.header.trim().toUpperCase();
  graph.settings.push(`direction: ${DIRECTIONS[dir] ?? 'down'}`);
  if (dir && !DIRECTIONS[dir]) {
    ctx.warn(lines[0]?.line ?? 1, `direction "${ctx.header.trim()}" is not known; down was used`);
  }
  if (ctx.title) {
    graph.settings.unshift(`title: ${quote(ctx.title)}`);
  }
  /** open containers; undefined marks a `global` block */
  const stack: (GGroup | undefined)[] = [];
  const docs = new Map<string, Map<string, string>>();
  const refs: { node: string; ref: string; line: number }[] = [];

  /** the group a node first named here belongs to */
  const here = () => stack.at(-1)?.id;

  const meta = (target: GNode | GGroup, body: string, line: Line) => {
    for (const [key, value] of metaOf(body)) {
      if (key === 'shape' && 'body' in target) {
        const shape = SHAPES[value.toLowerCase()];
        if (!shape) {
          ctx.warn(line.line, `shape "${value}" has no equivalent; it was drawn rounded`);
        } else {
          if (APPROX.has(value.toLowerCase())) {
            ctx.warnOnce(`af-shape:${value}`, line.line, `the ${value} shape is drawn as the nearest yuhwa shape`);
          }
          target.props = target.props.filter((prop) => !prop.startsWith('shape:'));
          target.props.push(`shape: ${shape}`);
        }
      } else if (key === 'label') {
        target.label = value;
      } else if (key === 'labelType') {
        // markdown labels read as plain text
      } else if (key === 'view') {
        if (value === 'collapsed') {
          ctx.warnOnce('af-collapsed', line.line, 'collapsed flows are drawn open, with a dashed frame');
          target.classes.push('af-collapsed');
        }
      } else if (key === 'algorithm') {
        ctx.warnOnce('af-algorithm', line.line, 'per-flow layout algorithms have no equivalent and were skipped');
      } else if (key === 'protocol' || key === 'endpoint') {
        // the endpoint wins over the protocol
        if (key === 'endpoint' || !target.props.some((prop) => prop.startsWith('sub:'))) {
          target.props = target.props.filter((prop) => !prop.startsWith('sub:'));
          target.props.push(`sub: ${quote(value)}`);
        }
      } else if (DOC_KEYS.includes(key)) {
        if (key === 'connectorRef' && 'body' in target) {
          refs.push({ node: target.id, ref: value, line: line.line });
        }
        const map = docs.get(target.id) ?? new Map<string, string>();
        map.set(key, value);
        docs.set(target.id, map);
      } else if (key === 'curve' || key === 'animate' || key === 'animation') {
        ctx.warnOnce('af-edge-meta', line.line, 'edge metadata (curve, animate) is skipped');
      } else {
        ctx.warnOnce(`af-key:${key}`, line.line, `metadata "${key}" has no equivalent and was skipped`);
      }
    }
  };

  /** a node from a NODE match, created in the current container on first use */
  const declareNode = (match: RegExpMatchArray, line: Line) => {
    const [, raw, label, body, classes] = match;
    const fresh = !graph.has(raw);
    const node = graph.node(raw, fresh ? here() : undefined);
    if (fresh) {
      node.label = raw;
    }
    if (label !== undefined) {
      node.label = cleanLabel(label);
    }
    if (body) {
      meta(node, body, line);
    }
    if (classes) {
      node.classes.push(...classes.split(','));
    }
    return node;
  };

  const read = (line: Line) => {
    const text = line.text.replace(/;$/, '');
    if (text === 'end') {
      if (!stack.length) {
        ctx.warn(line.line, 'unmatched "end" was skipped');
      }
      stack.pop();
      return true;
    }
    if (text === 'global') {
      stack.push(undefined);
      return true;
    }
    const title = titleOf(text);
    if (title !== undefined) {
      graph.settings.unshift(`title: ${quote(title)}`);
      return true;
    }
    const flow = text.match(FLOW_RE);
    if (flow) {
      const [, raw, label, body, classes] = flow;
      const group = graph.group(raw, here());
      group.label = label !== undefined ? cleanLabel(label) : raw;
      if (body) {
        meta(group, body, line);
      }
      if (classes) {
        group.classes.push(...classes.split(','));
      }
      stack.push(group);
      return true;
    }
    const connector = text.match(CONNECTOR_RE);
    if (connector) {
      const node = declareNode(connector, line);
      node.classes.unshift('af-connector');
      return true;
    }
    if (/^(classDef|class|style)\s/.test(text)) {
      return graph.styling(line, ctx);
    }
    // `a --> b -- label --> c`: the ends sit between the operators
    const parts = text.split(LINK_RE).map((part) => part.trim());
    if (parts.length >= 3) {
      const ends: GNode[] = [];
      for (let i = 0; i < parts.length; i += 2) {
        const match = parts[i].match(NODE_RE);
        if (!match) {
          return false;
        }
        ends.push(declareNode(match, line));
      }
      for (let i = 1; i < parts.length; i += 2) {
        const op = parts[i];
        const [from, to] = [ends[(i - 1) / 2], ends[(i + 1) / 2]];
        if (op === '-.-') {
          graph.edge(from.id, to.id, '--', undefined, ['dotted']);
        } else if (op === '--x') {
          graph.edge(from.id, to.id, '->', undefined, ['head: bar', 'color: #dc2626']);
        } else {
          const label = op === '-->' ? undefined : cleanLabel(op.slice('--'.length, -'-->'.length));
          graph.edge(from.id, to.id, '->', label);
        }
      }
      return true;
    }
    // `id@{ … }` on a node or flow declared elsewhere
    const standalone = text.match(new RegExp(String.raw`^(${ID})@\{(.*)\}$`, 's'));
    if (standalone && graph.groups.has(graph.id(standalone[1]))) {
      meta(graph.groups.get(graph.id(standalone[1]))!, standalone[2], line);
      return true;
    }
    const decl = text.match(NODE_RE);
    if (decl) {
      declareNode(decl, line);
      return true;
    }
    return false;
  };

  readLines({ lines: joinOpen(lines), index: 0 }, ctx, read);
  if (stack.length) {
    ctx.warn(lines.at(-1)?.line ?? 1, 'a flow was not closed with "end"');
  }

  for (const [id, map] of docs) {
    const target = graph.nodes.get(id) ?? graph.groups.get(id);
    if (target) {
      const tip = DOC_KEYS.filter((key) => map.has(key)).map((key) => `${key}: ${map.get(key)}`);
      target.props.push(`tooltip: ${quote(tip.join('\n'))}`);
    }
  }
  if (docs.size) {
    ctx.warnOnce('af-docs', 1, 'documentation keys (description, params, …) are kept as tooltips');
  }
  for (const binding of refs) {
    // `connectorRef: github` or `github.create_issue` binds to a declared connector
    const target = binding.ref.split('.')[0];
    if (graph.has(target) && !/^\w+:\/\//.test(binding.ref)) {
      graph.edge(binding.node, graph.id(target), '--', undefined, ['dotted']);
    }
  }
  return graph.emit(CLASSES, 'before');
};
