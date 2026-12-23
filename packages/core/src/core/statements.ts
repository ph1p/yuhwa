/** One-line statement parsers: edges and layout block lines. */
import { ALIGN_SIDES, ALIGN_SIDES_HINT, LIST_LINE } from './align.ts';
import { toId } from '../convert/mermaid/util.ts';
import type { PanelOverride, Diagram, EdgeDecl, NodeDecl, Props, Side, SourceRef, LabelRef } from './types.ts';
import { type Tok, addNodeProps, nodeProps, parseProps, arrowInfo, quote } from './lex.ts';
import { edgeKey, nthEdgeKey } from './merge.ts';
import { MAX_NUMBER, SIDES, inRange } from './lint.ts';

export function parseEdgeStatement(
  tokens: Tok[],
  lineIndex: number,
  raw: string,
  diagram: Diagram,
  touchNode: (id: string) => NodeDecl,
  edgeCount: Map<string, number>,
  warn: (line: number, msg: string, severity?: 'error' | 'warning') => void,
  relabel: (node: NodeDecl, token: Tok, line: number, onEdge: boolean) => void,
  useClass: (className: string, line: number) => void,
): void {
  let index = 0;
  let inlineLabel = false;
  /** `a`, `a "Label" .cls [props]`, `a, b, c` — inline declarations bind to their node */
  const readNodes = (target = false) => {
    const ids: string[] = [];
    let sep = true;
    while (index < tokens.length) {
      if (tokens[index].kind === 'punct' && tokens[index].value === ',') {
        index++;
        sep = true;
        continue;
      }
      if (tokens[index].kind !== 'ident') {
        break;
      }
      // `Web Server -> DB`: two words with no comma are a label, not two nodes
      if (!sep) {
        const prev = ids.pop()!;
        const words = [prev];
        while (tokens[index]?.kind === 'ident') {
          words.push(tokens[index++].value);
        }
        const labelText = words.join(' ');
        warn(
          lineIndex,
          `"${labelText}" looks like a label: write ${words.join('_').toLowerCase()} "${labelText}" (or separate nodes with commas)`,
          'error',
        );
        ids.push(prev);
        continue;
      }
      sep = false;
      const id = tokens[index++].value;
      ids.push(id);
      const startAt = index;
      const fresh = !diagram.nodes.has(id);
      const node = touchNode(id);
      if (tokens[index]?.kind === 'string') {
        const token = tokens[index++];
        const labelText = token.value;
        // `a -> b "calls"` ends the line with a lowercase phrase: an edge label in the wrong place
        // (not in `a "build" -> b "deploy"`, where every node is labelled)
        if (target && fresh && index === tokens.length && !inlineLabel && /^[a-z][a-z ]*$/.test(labelText)) {
          warn(
            lineIndex,
            `"${labelText}" becomes the label of node "${id}". For an edge label write: ... -> ${id}: ${labelText}`,
          );
        }
        relabel(node, token, lineIndex, true);
        inlineLabel = true;
      }
      while (tokens[index]?.kind === 'class') {
        const className = tokens[index++].value;
        useClass(className, lineIndex);
        if (!node.classes.includes(className)) {
          node.classes.push(className);
        }
      }
      const own = !node.ref || node.implicit;
      if (tokens[index]?.kind === 'props') {
        const props = nodeProps(tokens[index], id, lineIndex, warn);
        // `a -> b [width: 3]`: the 1.x edge width now sizes node b
        if (target && parseFloat(props.width) < 20) {
          warn(
            lineIndex,
            `[width: ${props.width}] sizes node "${id}". For the edge line write: ... -> ${id}: [stroke-width: ${props.width}]`,
          );
        }
        // `a -> b [dashed]` at the end of the line: a dashed node b, most likely meant for the edge
        const lineStyle = Object.keys(props).filter((key) => ['dashed', 'dotted'].includes(key));
        if (target && fresh && index === tokens.length - 1 && lineStyle.length === Object.keys(props).length) {
          warn(
            lineIndex,
            `[${lineStyle.join(', ')}] styles node "${id}". For the edge write: ... -> ${id}: [${lineStyle.join(', ')}]`,
          );
        }
        addNodeProps(node, props, lineIndex);
        if (own) {
          node.ref = {
            line: lineIndex,
            props: [tokens[index].start, tokens[index].end],
            insertAt: tokens[index].start,
          };
        }
        index++;
      } else if (index > startAt && own) {
        node.ref = { line: lineIndex, insertAt: tokens[index - 1].end };
      }
      if (index > startAt) {
        node.implicit = false;
      }
      if (index > startAt && own && !node.labelRef) {
        node.labelRef = { line: lineIndex, at: tokens[startAt - 1].end };
      }
    }
    return ids;
  };
  let sources = readNodes();
  if (!sources.length) {
    // `"Web Server" -> db`: a quoted label with no id
    const text = tokens[0]?.kind === 'string' ? tokens[0].value : '';
    const fix = text.trim() ? `: a label needs an id, write ${toId(text.toLowerCase())} ${quote(text)}` : '';
    warn(lineIndex, `Edge needs a source node${fix}`, 'error');
    return;
  }
  const segments: { from: string[]; to: string[]; arrow: string }[] = [];
  while (index < tokens.length && tokens[index].kind === 'arrow') {
    const arrow = tokens[index++].value;
    const targets = readNodes(true);
    if (!targets.length) {
      // `a ==> b`: the 1.x thick arrow lexes as `==` then `>`
      warn(
        lineIndex,
        arrow === '==' && tokens[index]?.value.startsWith('>')
          ? 'The thick arrow is now "=>": write a => b'
          : arrow === '--' && tokens[index]?.value.startsWith('-')
            ? // `a --- b`: Mermaid's line without a head
              'A line without a head is "--": write a -- b'
            : `Edge "${arrow}" needs a target node`,
        'error',
      );
      return;
    }
    segments.push({ from: sources, to: targets, arrow });
    sources = targets;
  }

  // `: label .cls [props]` — applies to every edge of the statement
  let label: string | undefined;
  const classes: string[] = [];
  let props: Props = {};
  const ref: SourceRef = { line: lineIndex, insertAt: tokens[index - 1].end, prefix: ':' };
  const labelRef: LabelRef = { line: lineIndex, at: tokens[index - 1].end, colon: false };
  if (tokens[index]?.kind === 'punct' && tokens[index].value === ':') {
    ref.insertAt = labelRef.at = tokens[index].end;
    labelRef.colon = undefined;
    ref.prefix = undefined;
    index++;
    const labelStart = index;
    while (index < tokens.length && tokens[index].kind !== 'class' && tokens[index].kind !== 'props') {
      index++;
    }
    if (index > labelStart) {
      label =
        index - labelStart === 1 && tokens[labelStart].kind === 'string'
          ? tokens[labelStart].value
          : raw.slice(tokens[labelStart].start, tokens[index - 1].end).trim();
      ref.insertAt = tokens[index - 1].end;
      labelRef.range = [tokens[labelStart].start, tokens[index - 1].end];
    }
    // `a -> b: order.created`: a dot inside the label, not a class
    if (
      index > labelStart &&
      tokens[index]?.kind === 'class' &&
      tokens[index].start === tokens[index - 1].end &&
      !diagram.classes[tokens[index].value]
    ) {
      let end = index;
      while (tokens[end + 1] && tokens[end + 1].start === tokens[end].end) {
        end++;
      }
      const text = raw.slice(tokens[labelStart].start, tokens[end].end);
      warn(
        lineIndex,
        `".${tokens[index].value}" reads as a class: quote a label with a dot, ${raw.slice(0, tokens[labelStart].start).trim()} ${quote(text)}`,
      );
      // drawn as the writer meant it
      label = text;
      ref.insertAt = tokens[end].end;
      labelRef.range = [tokens[labelStart].start, tokens[end].end];
      index = end + 1;
    }
    while (tokens[index]?.kind === 'class') {
      useClass(tokens[index].value, lineIndex);
      classes.push(tokens[index].value);
      ref.insertAt = tokens[index++].end;
    }
    if (tokens[index]?.kind === 'props') {
      props = parseProps(tokens[index].value);
      ref.props = [tokens[index].start, tokens[index].end];
      index++;
    }
  }
  if (index < tokens.length) {
    const hint = tokens[index].kind === 'string' ? ' (edge labels go after a colon: a -> b: "label")' : '';
    warn(lineIndex, `Unexpected "${tokens[index].value}" in edge${hint}`, 'error');
  }

  for (const seg of segments) {
    const info = arrowInfo(seg.arrow);
    for (const sourceId of seg.from) {
      for (const targetId of seg.to) {
        let from = sourceId;
        let to = targetId;
        let startHead = info.start;
        let endHead = info.end;
        if (startHead && !endHead) {
          [from, to] = [to, from];
          [startHead, endHead] = [false, true];
        }
        const edge: EdgeDecl = {
          key: edgeKey(edgeCount, from, to),
          from,
          to,
          label,
          startHead,
          endHead,
          line: info.line,
          props: { ...props },
          classes: [...classes],
          ref,
          labelRef,
        };
        diagram.edges.push(edge);
      }
    }
  }
}

export const panelOverride = (diagram: Diagram, id: string): PanelOverride =>
  ((diagram.layout.panels ??= {})[id] ??= {});

/** the words a `layout { }` line is built from: `parseLayoutLine` reads each, the LSP highlights them */
export const LAYOUT_KEYWORDS: string[] = ['at', 'size', 'via', 'exit', 'enter', 'rank', 'align', 'label', 'edge', 'by'];

export function parseLayoutLine(
  code: string,
  lineIndex: number,
  diagram: Diagram,
  warn: (line: number, msg: string, severity?: 'error' | 'warning') => void,
): void {
  const words = code
    .split('->')
    .map((part) => part.trim())
    .join('->')
    .split(/\s+/);
  const head = words[0];
  const readNumbers = (from: number, count: number) => {
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      const value = Number(words[from + i]);
      if (!inRange(value)) {
        return null;
      }
      out.push(value);
    }
    return out;
  };
  let i = 1;
  // `rank: a, b, c` keeps nodes in one rank; `align left: a, b` lines them up
  const list = code.match(LIST_LINE);
  if (list) {
    const [, keyword, side, rest] = list;
    const ids = rest
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (keyword === 'rank') {
      if (side) {
        return warn(lineIndex, 'rank takes no side: rank: a, b, c');
      }
      if (ids.length < 2) {
        return warn(lineIndex, 'rank needs two or more node ids: rank: a, b, c');
      }
      (diagram.layout.ranks ??= []).push(ids);
      return;
    }
    const alignTo = ALIGN_SIDES.find((name) => name === (side ?? 'center'));
    if (!alignTo) {
      return warn(lineIndex, `align takes a side: align ${ALIGN_SIDES_HINT}: a, b, c`);
    }
    if (ids.length < 2) {
      return warn(lineIndex, `align needs two or more ids: align ${ALIGN_SIDES_HINT}: a, b, c`);
    }
    (diagram.layout.aligns ??= []).push({ side: alignTo, ids });
    return;
  }
  if (head.includes('->')) {
    const match = head.match(/^(.+?)->(.+)$/);
    if (!match) {
      return warn(lineIndex, `Bad edge key "${head}"`);
    }
    // `edge 2` picks the second edge between the same two nodes; it comes first
    let nth = 1;
    if (words[i] === 'edge') {
      nth = Number(words[i + 1]);
      if (!Number.isInteger(nth) || nth < 1) {
        return warn(lineIndex, 'edge expects a number: a -> b edge 2');
      }
      i += 2;
    }
    const override = (diagram.layout.edges[nthEdgeKey(match[1], match[2], nth)] ??= {});
    while (i < words.length) {
      const keyword = words[i++];
      if (keyword === 'via') {
        override.via = [];
        for (let values = readNumbers(i, 2); values; values = readNumbers(i, 2)) {
          override.via.push({ x: values[0], y: values[1] });
          i += 2;
        }
      } else if (keyword === 'label') {
        const values = readNumbers(i, 2);
        if (!values) {
          return warn(lineIndex, `label expects two numbers: dx dy (each within ±${MAX_NUMBER})`);
        }
        override.label = { x: values[0], y: values[1] };
        i += 2;
      } else if (keyword === 'exit' || keyword === 'enter') {
        const side = words[i++];
        if (!SIDES.includes(side)) {
          return warn(lineIndex, `${keyword} expects a side: ${SIDES.join('|')}`);
        }
        const ports: [Side | 'auto', Side | 'auto'] = override.ports ?? ['auto', 'auto'];
        ports[keyword === 'exit' ? 0 : 1] = side as Side;
        override.ports = ports;
      } else {
        return warn(lineIndex, `Unknown layout keyword "${keyword}"`);
      }
    }
    return;
  }
  // `flow c3 by 24` (or `by 24 -6`): nudge one part of a panel (the plugin names the parts)
  if (words[2] === 'by') {
    const count = words.length - 3;
    // one number for a part that moves along one line, two for a free one
    const values = count === 1 || count === 2 ? readNumbers(3, count) : null;
    if (!values) {
      return warn(lineIndex, `Bad panel part "${code.trim()}" (expected panel part by d, or panel part by dx dy)`);
    }
    (panelOverride(diagram, head).parts ??= {})[words[1]] = { x: values[0], y: values[1] ?? 0 };
    return;
  }
  // flow at x y: pin a panel; panels take no size, their content decides it
  if (diagram.panels.some((panel) => panel.id === head)) {
    const values = words[1] === 'at' && words.length === 4 ? readNumbers(2, 2) : null;
    if (!values) {
      return warn(lineIndex, `panel "${head}" takes only "at x y" in layout (its content sets the size)`);
    }
    panelOverride(diagram, head).at = { x: values[0], y: values[1] };
    return;
  }
  const override = (diagram.layout.nodes[head] ??= {});
  while (i < words.length) {
    const keyword = words[i++];
    if (keyword === 'at') {
      const values = readNumbers(i, 2);
      if (!values) {
        return warn(lineIndex, `at expects two numbers: x y (each within ±${MAX_NUMBER})`);
      }
      override.x = values[0];
      override.y = values[1];
      i += 2;
    } else if (keyword === 'size') {
      const values = readNumbers(i, 2);
      if (!values) {
        return warn(lineIndex, `size expects two numbers: width height (each within ±${MAX_NUMBER})`);
      }
      override.w = values[0];
      override.h = values[1];
      i += 2;
    } else {
      return warn(lineIndex, `Unknown layout keyword "${keyword}"`);
    }
  }
}
