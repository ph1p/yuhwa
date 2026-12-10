/**
 * Mermaid `requirementDiagram` → yuhwa cards and labelled edges.
 *
 * Each requirement or element becomes a card: its kind goes in the header
 * (`meta`), its fields become body lines. Relationships become dashed edges
 * labelled `«satisfies»`, `«traces»` and so on; `contains` stays solid.
 */
import { Graph } from './graph.ts';
import { type Converter, type Line, DIRECTION_RE, DIRECTIONS, cleanLabel, q, readLines, titleOf } from './util.ts';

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
const HEAD_RE = new RegExp(String.raw`^(\w+)\s+${NAME}\s*(?::::([\w-]+(?:,[\w-]+)*))?\s*\{$`);
const FIELD_RE = /^(\w+)\s*:\s*(.*)$/;
const FWD_RE = new RegExp(String.raw`^${NAME}\s*-\s*(\w+)\s*->\s*${NAME}$`);
const BACK_RE = new RegExp(String.raw`^${NAME}\s*<-\s*(\w+)\s*-\s*${NAME}$`);

export const requirement: Converter = (lines, ctx) => {
  const g = new Graph();
  g.settings.push('direction: down');
  if (ctx.title) {
    g.settings.unshift(`title: ${q(ctx.title)}`);
  }
  let card: ReturnType<Graph['node']> | undefined;
  const pending: { from: string; to: string; rel: string; line: number }[] = [];

  const read = (l: Line): boolean => {
    const text = l.text.replace(/;$/, '');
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
        ctx.warn(l.line, `field "${field[1]}" is not known; it was kept as a line`);
      }
      card.body.push(`{muted | ${name ?? field[1]}:} ${cleanLabel(field[2])}`);
      return true;
    }
    const title = titleOf(text);
    if (title !== undefined) {
      g.settings.unshift(`title: ${q(title)}`);
      return true;
    }
    const dir = text.match(DIRECTION_RE);
    if (dir) {
      g.settings[g.settings.findIndex((s) => s.startsWith('direction:'))] =
        `direction: ${DIRECTIONS[dir[1].toUpperCase()]}`;
      return true;
    }
    const head = text.match(HEAD_RE);
    if (head && KINDS[head[1].toLowerCase()]) {
      const kind = KINDS[head[1].toLowerCase()];
      const name = cleanLabel(head[2]);
      card = g.node(name);
      card.label = name;
      card.props.push(`meta: ${q(`«${kind}»`)}`);
      card.classes.push(kind === 'Element' ? 'req-element' : 'req');
      if (head[3]) {
        card.classes.push(...head[3].split(','));
      }
      return true;
    }
    const fwd = text.match(FWD_RE);
    const back = text.match(BACK_RE);
    if (fwd || back) {
      const [, a, rel, b] = (fwd ?? back)!;
      const [from, to] = fwd ? [a, b] : [b, a];
      pending.push({ from: cleanLabel(from), to: cleanLabel(to), rel: rel.toLowerCase(), line: l.line });
      return true;
    }
    // `name:::cls` on its own line
    const tagged = text.match(new RegExp(String.raw`^${NAME}:::([\w-]+(?:,[\w-]+)*)$`));
    if (tagged) {
      const name = cleanLabel(tagged[1]);
      if (g.has(name)) {
        g.node(name).classes.push(...tagged[2].split(','));
      } else {
        ctx.warn(l.line, `class for unknown "${name}" was skipped`);
      }
      return true;
    }
    return g.styling({ ...l, text: text.replace(/"([^"]*)"/g, (_, n: string) => g.id(n)) }, ctx);
  };
  readLines({ lines, index: 0 }, ctx, read);
  if (card) {
    ctx.warn(lines.at(-1)?.line ?? 1, `"${card.label}" was not closed with "}"`);
  }

  for (const p of pending) {
    if (!RELATIONS.has(p.rel)) {
      ctx.warn(p.line, `relationship "${p.rel}" is not a Mermaid relationship; it was kept as a label`);
    }
    for (const end of [p.from, p.to]) {
      if (!g.has(end)) {
        ctx.warn(p.line, `"${end}" is not declared; it was added as a plain node`);
        g.node(end).label = end;
      }
    }
    const props = p.rel === 'contains' ? [] : ['dashed'];
    g.edge(g.id(p.from), g.id(p.to), '->', `«${p.rel}»`, props);
  }

  const used = new Set([...g.nodes.values()].flatMap((n) => n.classes));
  if (used.has('req')) {
    g.classDefs.unshift('.req [fill: #fdf6e3, stroke: #b58900, caps, max-width: 260]');
  }
  if (used.has('req-element')) {
    g.classDefs.unshift('.req-element [fill: #eef4fb, stroke: #4a78b0, caps, max-width: 260]');
  }
  return g.emit();
};
