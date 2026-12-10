/**
 * Mermaid C4 diagrams (`C4Context`, `C4Container`, `C4Component`,
 * `C4Dynamic`, `C4Deployment`) → yuhwa nodes in the C4 colours, boundaries
 * as dashed groups and relationships as labelled edges.
 */
import { Graph } from './graph.ts';
import { type Converter, type Ctx, type Line, cleanLabel, q, readLines, titleOf } from './util.ts';

/** element kinds, by macro name without `Db`, `Queue` and `_Ext` */
const KINDS: Record<string, { cls: string; type: string; tech: boolean }> = {
  Person: { cls: 'c4-person', type: 'Person', tech: false },
  System: { cls: 'c4-system', type: 'Software System', tech: false },
  Container: { cls: 'c4-container', type: 'Container', tech: true },
  Component: { cls: 'c4-component', type: 'Component', tech: true },
  Node: { cls: 'c4-node', type: 'Node', tech: true },
  Deployment_Node: { cls: 'c4-node', type: 'Node', tech: true },
};

const BOUNDARIES: Record<string, string> = {
  Boundary: '',
  Enterprise_Boundary: 'Enterprise',
  System_Boundary: 'Software System',
  Container_Boundary: 'Container',
};

const CLASSES: Record<string, string> = {
  'c4-person': '[shape: person, fill: #08427b, stroke: #073b6f, text: white, sub-color: #dbe7f3, bold, max-width: 220]',
  'c4-system': '[fill: #1168bd, stroke: #0b4884, text: white, sub-color: #dbe7f3, bold, max-width: 220]',
  'c4-container': '[fill: #438dd5, stroke: #3c7fc0, text: white, sub-color: #e8f0fa, bold, max-width: 220]',
  'c4-component': '[fill: #85bbf0, stroke: #78a8d8, text: #0b2a4a, sub-color: #1e3f61, bold, max-width: 220]',
  'c4-node': '[fill: white, stroke: #888888, text: #222222, sub-color: #555555, bold, max-width: 220]',
  'c4-ext': '[fill: #8a8a8a, stroke: #6b6b6b, text: white, sub-color: #eeeeee]',
  'c4-db': '[shape: cylinder]',
  'c4-queue': '[shape: pill]',
  'c4-boundary': '[dashed, fill: none]',
};

/** `Rel_*` variants → the sides the edge leaves and enters by */
const REL_SIDES: Record<string, [string, string]> = {
  U: ['top', 'bottom'],
  Up: ['top', 'bottom'],
  D: ['bottom', 'top'],
  Down: ['bottom', 'top'],
  L: ['left', 'right'],
  Left: ['left', 'right'],
  R: ['right', 'left'],
  Right: ['right', 'left'],
};

const CALL_RE = /^([A-Za-z_]+)\s*\((.*)\)\s*(\{)?\s*$/;
const ELEMENT_RE = /^(Person|System|Container|Component|Node|Deployment_Node)(Db|Queue)?(_Ext)?(?:_[LR])?$/;
const REL_RE = /^(Rel|BiRel|RelIndex|Rel_Back|Rel_(U|Up|D|Down|L|Left|R|Right))$/;

/** `a, "b, c", $tags="x"` → positional and named arguments */
export function c4Args(s: string): { pos: string[]; named: Map<string, string> } {
  const pos: string[] = [];
  const named = new Map<string, string>();
  let cur = '';
  let quote = false;
  const push = () => {
    const part = cur.trim();
    cur = '';
    const kv = part.match(/^\$(\w+)\s*=\s*(.*)$/s);
    if (kv) {
      named.set(kv[1], cleanLabel(kv[2]));
    } else {
      pos.push(cleanLabel(part));
    }
  };
  for (const c of s) {
    if (c === '"') {
      quote = !quote;
      cur += c;
    } else if (c === ',' && !quote) {
      push();
    } else {
      cur += c;
    }
  }
  if (cur.trim() || pos.length) {
    push();
  }
  return { pos, named };
}

/**
 * The C4 converter. A dynamic diagram numbers its relationships; `c4` turns
 * numbering on when the body uses `RelIndex`, `c4Dynamic` always does.
 */
const convertC4 =
  (always: boolean): Converter =>
  (lines, ctx) => {
    const g = new Graph();
    // Mermaid draws C4 in rows, top to bottom
    g.settings.push('direction: down');
    const dynamic = always || lines.some((l) => /^RelIndex\s*\(/.test(l.text));
    if (ctx.title) {
      g.settings.unshift(`title: ${q(ctx.title)}`);
    }
    const stack: string[] = [];
    let step = 0;

    const read = (l: Line): boolean => {
      if (l.text === '}') {
        if (!stack.length) {
          ctx.warn(l.line, 'unmatched "}" was skipped');
        }
        stack.pop();
        return true;
      }
      const title = titleOf(l.text);
      if (title !== undefined) {
        g.settings.unshift(`title: ${q(title)}`);
        return true;
      }
      const call = l.text.match(CALL_RE);
      if (!call) {
        return false;
      }
      const [, macro, argText, open] = call;
      const { pos, named } = c4Args(argText);
      const parent = stack.at(-1);
      dropped(named, l, ctx);

      const element = macro.match(ELEMENT_RE);
      if (element && (!open || element[1] === 'Deployment_Node' || element[1] === 'Node')) {
        if (open) {
          return boundary(macro, pos, 'Node', parent, l);
        }
        const [, base, variant, ext] = element;
        const kind = KINDS[base];
        const [alias, label = alias] = pos;
        if (!alias) {
          ctx.warn(l.line, `${macro} needs an alias`);
          return true;
        }
        const tech = kind.tech ? pos[2] : undefined;
        const descr = kind.tech ? pos[3] : pos[2];
        const node = g.node(alias, parent);
        node.label = label;
        node.classes.push(kind.cls);
        for (const [on, cls] of [
          [ext, 'c4-ext'],
          [variant === 'Db', 'c4-db'],
          [variant === 'Queue', 'c4-queue'],
        ] as const) {
          if (on) {
            node.classes.push(cls);
          }
        }
        const type = `${ext ? 'External ' : ''}${kind.type}`;
        const sub = [tech ? `[${type}: ${tech}]` : `[${type}]`, descr].filter(Boolean).join('\n');
        node.props.push(`sub: ${q(sub)}`);
        return true;
      }
      if (macro in BOUNDARIES || macro.endsWith('_Boundary')) {
        if (!open) {
          ctx.warn(l.line, `${macro} without "{" was read as an empty boundary`);
        }
        boundary(macro, pos, BOUNDARIES[macro] ?? macro.replace(/_Boundary$/, ''), parent, l);
        if (!open) {
          stack.pop();
        }
        return true;
      }
      const rel = macro.match(REL_RE);
      if (rel) {
        const args = macro === 'RelIndex' ? pos.slice(1) : pos;
        let [from, to] = args;
        const [, , label, tech] = args;
        if (!from || !to) {
          ctx.warn(l.line, `${macro} needs two elements`);
          return true;
        }
        if (macro === 'Rel_Back') {
          [from, to] = [to, from];
        }
        const props: string[] = [];
        if (tech) {
          props.push(`caption: ${q(`[${tech}]`)}`);
        }
        const sides = rel[2] ? REL_SIDES[rel[2]] : undefined;
        if (sides) {
          props.push(`exit: ${sides[0]}`, `enter: ${sides[1]}`);
        }
        if (args[4]) {
          ctx.warnOnce('rel-descr', l.line, 'relationship descriptions are skipped');
        }
        let text = label;
        if (dynamic) {
          step++;
          const index = macro === 'RelIndex' && pos[0] ? pos[0] : String(step);
          text = text ? `${index}: ${text}` : index;
        }
        g.edge(ref(g, from, l, ctx), ref(g, to, l, ctx), macro === 'BiRel' ? '<->' : '->', text, props);
        return true;
      }
      if (macro === 'UpdateElementStyle') {
        const target = g.nodes.get(g.id(pos[0] ?? ''));
        if (!target) {
          ctx.warn(l.line, `UpdateElementStyle for unknown "${pos[0]}" was skipped`);
          return true;
        }
        for (const [key, prop] of [
          ['bgColor', 'fill'],
          ['borderColor', 'stroke'],
          ['fontColor', 'text-color'],
        ]) {
          const value = named.get(key);
          if (value) {
            const v = /^[\w#]+$/.test(value) ? value : q(value);
            target.props.push(`${prop}: ${v}`);
            if (prop === 'text-color') {
              target.props.push(`sub-color: ${v}`);
            }
          }
        }
        return true;
      }
      if (/^(UpdateRelStyle|UpdateLayoutConfig|UpdateBoundaryStyle|Lay_\w+|AddElementTag|AddRelTag)$/.test(macro)) {
        ctx.warnOnce(`c4:${macro}`, l.line, `${macro} has no equivalent and was skipped`);
        return true;
      }
      return false;
    };

    const boundary = (macro: string, pos: string[], type: string, parent: string | undefined, l: Line): boolean => {
      const [alias, label = alias] = pos;
      if (!alias) {
        ctx.warn(l.line, `${macro} needs an alias`);
        return true;
      }
      const grp = g.group(alias, parent);
      // Deployment_Node(alias, label, type, descr); Boundary(alias, label, type)
      const kind = pos[2] || type;
      grp.label = kind ? `${label} [${kind}]` : label;
      grp.classes.push('c4-boundary');
      stack.push(grp.id);
      return true;
    };

    readLines({ lines, index: 0 }, ctx, read);
    if (stack.length) {
      ctx.warn(lines.at(-1)?.line ?? 1, 'a boundary was not closed with "}"');
    }
    return g.emit(CLASSES, 'after');
  };

export const c4: Converter = convertC4(false);
export const c4Dynamic: Converter = convertC4(true);

/** the yuhwa id of an element a relationship names; undeclared ones are added */
function ref(g: Graph, raw: string, l: Line, ctx: Ctx): string {
  if (!g.has(raw)) {
    ctx.warn(l.line, `"${raw}" is not declared; it was added as a plain node`);
    g.node(raw).label = raw;
  }
  return g.id(raw);
}

function dropped(named: Map<string, string>, l: Line, ctx: Ctx): void {
  for (const key of named.keys()) {
    if (['sprite', 'tags', 'link', 'techn', 'descr', 'legendText', 'legendSprite'].includes(key)) {
      ctx.warnOnce(`c4-arg:${key}`, l.line, `C4 $${key} has no equivalent and was skipped`);
    }
  }
}
