/**
 * Mermaid `requirementDiagram` → yuhwa cards and labelled edges.
 *
 * Each requirement or element becomes a card: its kind goes in the header
 * (`meta`), its fields become body lines. Relationships become dashed edges
 * labelled `«satisfies»`, `«traces»` and so on; `contains` stays solid.
 */
import { Graph } from './graph.ts';
import { type Converter, type Line, DIRECTION_RE, DIRECTIONS, cleanLabel, quote, readLines, titleOf } from './util.ts';

const KINDS: Record<string, string> = {
  requirement: 'Requirement',
  functionalrequirement: 'Functional Requirement',
  interfacerequirement: 'Interface Requirement',
  performancerequirement: 'Performance Requirement',
  physicalrequirement: 'Physical Requirement',
  designconstraint: 'Design Constraint',
  element: 'Element',
};

const FIELDS: Record<string, string> = {
  id: 'Id',
  text: 'Text',
  risk: 'Risk',
  verifymethod: 'Verification',
  type: 'Type',
  docref: 'Doc ref',
};

const RELATIONS = new Set(['contains', 'copies', 'derives', 'satisfies', 'verifies', 'refines', 'traces']);

const NAME = String.raw`("[^"]*"|[^\s{:]+)`;
const HEAD_RE = new RegExp(String.raw`^(\w+)\s+${NAME}(?:\s*:::([\w-]+(?:,[\w-]+)*))?\s*\{$`);
const FIELD_RE = /^(\w+)\s*:\s*(.*)$/;
const FWD_RE = new RegExp(String.raw`^${NAME}\s*-\s*(\w+)\s*->\s*${NAME}$`);
const BACK_RE = new RegExp(String.raw`^${NAME}\s*<-\s*(\w+)\s*-\s*${NAME}$`);

export const requirement: Converter = (lines, ctx) => {
  const graph = new Graph();
  graph.settings.push('direction: down');
  if (ctx.title) {
    graph.settings.unshift(`title: ${quote(ctx.title)}`);
  }
  let card: ReturnType<Graph['node']> | undefined;
  const pending: { from: string; to: string; rel: string; line: number }[] = [];

  const read = (line: Line) => {
    const text = line.text.replace(/;$/, '');
    if (card) {
      if (text === '}') {
        card = undefined;
        return true;
      }
      const field = text.match(FIELD_RE);
      if (!field) {
        return false;
      }
      const key = field[1].toLowerCase();
      const name = FIELDS[key];
      if (!name) {
        ctx.warn(line.line, `field "${field[1]}" is not known; it was kept as a line`);
      }
      card.body.push(`{muted | ${name ?? field[1]}:} ${cleanLabel(field[2])}`);
      return true;
    }
    const title = titleOf(text);
    if (title !== undefined) {
      graph.settings.unshift(`title: ${quote(title)}`);
      return true;
    }
    const dir = text.match(DIRECTION_RE);
    if (dir) {
      graph.settings[graph.settings.findIndex((setting) => setting.startsWith('direction:'))] =
        `direction: ${DIRECTIONS[dir[1].toUpperCase()]}`;
      return true;
    }
    const head = text.match(HEAD_RE);
    if (head && KINDS[head[1].toLowerCase()]) {
      const kind = KINDS[head[1].toLowerCase()];
      const name = cleanLabel(head[2]);
      card = graph.node(name);
      card.label = name;
      card.props.push(`meta: ${quote(`«${kind}»`)}`);
      card.classes.push(kind === 'Element' ? 'req-element' : 'req');
      if (head[3]) {
        card.classes.push(...head[3].split(','));
      }
      return true;
    }
    const forward = text.match(FWD_RE);
    const back = text.match(BACK_RE);
    if (forward || back) {
      const [, left, rel, right] = (forward ?? back)!;
      const [from, to] = forward ? [left, right] : [right, left];
      pending.push({ from: cleanLabel(from), to: cleanLabel(to), rel: rel.toLowerCase(), line: line.line });
      return true;
    }
    // `name:::cls` on its own line
    const tagged = text.match(new RegExp(String.raw`^${NAME}:::([\w-]+(?:,[\w-]+)*)$`));
    if (tagged) {
      const name = cleanLabel(tagged[1]);
      if (graph.has(name)) {
        graph.node(name).classes.push(...tagged[2].split(','));
      } else {
        ctx.warn(line.line, `class for unknown "${name}" was skipped`);
      }
      return true;
    }
    return graph.styling({ ...line, text: text.replace(/"([^"]*)"/g, (_, quoted: string) => graph.id(quoted)) }, ctx);
  };
  readLines({ lines, index: 0 }, ctx, read);
  if (card) {
    ctx.warn(lines.at(-1)?.line ?? 1, `"${card.label}" was not closed with "}"`);
  }

  for (const relation of pending) {
    if (!RELATIONS.has(relation.rel)) {
      ctx.warn(relation.line, `relationship "${relation.rel}" is not a Mermaid relationship; it was kept as a label`);
    }
    for (const end of [relation.from, relation.to]) {
      if (!graph.has(end)) {
        ctx.warn(relation.line, `"${end}" is not declared; it was added as a plain node`);
        graph.node(end).label = end;
      }
    }
    const props = relation.rel === 'contains' ? [] : ['dashed'];
    graph.edge(graph.id(relation.from), graph.id(relation.to), '->', `«${relation.rel}»`, props);
  }

  const used = new Set([...graph.nodes.values()].flatMap((node) => node.classes));
  if (used.has('req')) {
    graph.classDefs.unshift('.req [fill: #fdf6e3, stroke: #b58900, caps, max-width: 260]');
  }
  if (used.has('req-element')) {
    graph.classDefs.unshift('.req-element [fill: #eef4fb, stroke: #4a78b0, caps, max-width: 260]');
  }
  return graph.emit();
};
