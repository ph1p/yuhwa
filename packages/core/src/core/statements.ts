/** One-line statement parsers: edges and layout block lines. */
import { ALIGN_SIDES, ALIGN_SIDES_HINT, LIST_LINE } from './align.ts';
import { toId } from '../convert/mermaid/util.ts';
import type { PanelOverride, Diagram, EdgeDecl, NodeDecl, Props, Side, SourceRef, LabelRef } from './types.ts';
import { type Tok, addNodeProps, nodeProps, parseProps, arrowInfo, quote } from './lex.ts';
import { edgeKey, nthEdgeKey } from './merge.ts';
import { MAX_NUMBER, SIDES, inRange } from './lint.ts';

export function parseEdgeStatement(
  t: Tok[],
  li: number,
  raw: string,
  d: Diagram,
  touchNode: (id: string) => NodeDecl,
  edgeCount: Map<string, number>,
  warn: (line: number, msg: string, sev?: 'error' | 'warning') => void,
  relabel: (n: NodeDecl, tok: Tok, line: number, onEdge: boolean) => void,
  useClass: (c: string, line: number) => void,
): void {
  let k = 0;
  let inlineLabel = false;
  /** `a`, `a "Label" .cls [props]`, `a, b, c` — inline declarations bind to their node */
  const readNodes = (target = false): string[] => {
    const ids: string[] = [];
    let sep = true;
    while (k < t.length) {
      if (t[k].kind === 'punct' && t[k].value === ',') {
        k++;
        sep = true;
        continue;
      }
      if (t[k].kind !== 'ident') {
        break;
      }
      // `Web Server -> DB`: two words with no comma are a label, not two nodes
      if (!sep) {
        const prev = ids.pop()!;
        const words = [prev];
        while (t[k]?.kind === 'ident') {
          words.push(t[k++].value);
        }
        const lbl = words.join(' ');
        warn(
          li,
          `"${lbl}" looks like a label: write ${words.join('_').toLowerCase()} "${lbl}" (or separate nodes with commas)`,
          'error',
        );
        ids.push(prev);
        continue;
      }
      sep = false;
      const id = t[k++].value;
      ids.push(id);
      const startK = k;
      const fresh = !d.nodes.has(id);
      const n = touchNode(id);
      if (t[k]?.kind === 'string') {
        const tok = t[k++];
        const lbl = tok.value;
        // `a -> b "calls"` ends the line with a lowercase phrase: an edge label in the wrong place
        // (not in `a "build" -> b "deploy"`, where every node is labelled)
        if (target && fresh && k === t.length && !inlineLabel && /^[a-z][a-z ]*$/.test(lbl)) {
          warn(li, `"${lbl}" becomes the label of node "${id}". For an edge label write: ... -> ${id}: ${lbl}`);
        }
        relabel(n, tok, li, true);
        inlineLabel = true;
      }
      while (t[k]?.kind === 'class') {
        const c = t[k++].value;
        useClass(c, li);
        if (!n.classes.includes(c)) {
          n.classes.push(c);
        }
      }
      const own = !n.ref || n.implicit;
      if (t[k]?.kind === 'props') {
        const props = nodeProps(t[k], id, li, warn);
        // `a -> b [width: 3]`: the 1.x edge width now sizes node b
        if (target && parseFloat(props.width) < 20) {
          warn(
            li,
            `[width: ${props.width}] sizes node "${id}". For the edge line write: ... -> ${id}: [stroke-width: ${props.width}]`,
          );
        }
        addNodeProps(n, props, li);
        if (own) {
          n.ref = { line: li, props: [t[k].start, t[k].end], insertAt: t[k].start };
        }
        k++;
      } else if (k > startK && own) {
        n.ref = { line: li, insertAt: t[k - 1].end };
      }
      if (k > startK) {
        n.implicit = false;
      }
      if (k > startK && own && !n.labelRef) {
        n.labelRef = { line: li, at: t[startK - 1].end };
      }
    }
    return ids;
  };
  let sources = readNodes();
  if (!sources.length) {
    // `"Web Server" -> db`: a quoted label with no id
    const s = t[0]?.kind === 'string' ? t[0].value : '';
    const fix = s.trim() ? `: a label needs an id, write ${toId(s.toLowerCase())} ${quote(s)}` : '';
    warn(li, `Edge needs a source node${fix}`, 'error');
    return;
  }
  const segs: { from: string[]; to: string[]; arrow: string }[] = [];
  while (k < t.length && t[k].kind === 'arrow') {
    const arrow = t[k++].value;
    const targets = readNodes(true);
    if (!targets.length) {
      // `a ==> b`: the 1.x thick arrow lexes as `==` then `>`
      warn(
        li,
        arrow === '==' && t[k]?.value.startsWith('>')
          ? 'The thick arrow is now "=>": write a => b'
          : `Edge "${arrow}" needs a target node`,
        'error',
      );
      return;
    }
    segs.push({ from: sources, to: targets, arrow });
    sources = targets;
  }

  // `: label .cls [props]` — applies to every edge of the statement
  let label: string | undefined;
  const classes: string[] = [];
  let props: Props = {};
  const ref: SourceRef = { line: li, insertAt: t[k - 1].end, prefix: ':' };
  const labelRef: LabelRef = { line: li, at: t[k - 1].end, colon: false };
  if (t[k]?.kind === 'punct' && t[k].value === ':') {
    ref.insertAt = labelRef.at = t[k].end;
    labelRef.colon = undefined;
    ref.prefix = undefined;
    k++;
    const lblStart = k;
    while (k < t.length && t[k].kind !== 'class' && t[k].kind !== 'props') {
      k++;
    }
    if (k > lblStart) {
      label =
        k - lblStart === 1 && t[lblStart].kind === 'string'
          ? t[lblStart].value
          : raw.slice(t[lblStart].start, t[k - 1].end).trim();
      ref.insertAt = t[k - 1].end;
      labelRef.range = [t[lblStart].start, t[k - 1].end];
    }
    while (t[k]?.kind === 'class') {
      useClass(t[k].value, li);
      classes.push(t[k].value);
      ref.insertAt = t[k++].end;
    }
    if (t[k]?.kind === 'props') {
      props = parseProps(t[k].value);
      ref.props = [t[k].start, t[k].end];
      k++;
    }
  }
  if (k < t.length) {
    const hint = t[k].kind === 'string' ? ' (edge labels go after a colon: a -> b: "label")' : '';
    warn(li, `Unexpected "${t[k].value}" in edge${hint}`, 'error');
  }

  for (const seg of segs) {
    const info = arrowInfo(seg.arrow);
    for (const a of seg.from) {
      for (const b of seg.to) {
        let from = a;
        let to = b;
        let startHead = info.start;
        let endHead = info.end;
        if (startHead && !endHead) {
          [from, to] = [to, from];
          [startHead, endHead] = [false, true];
        }
        const e: EdgeDecl = {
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
        d.edges.push(e);
      }
    }
  }
}

export const panelOverride = (d: Diagram, id: string): PanelOverride => ((d.layout.panels ??= {})[id] ??= {});

/** the words a `layout { }` line is built from: `parseLayoutLine` reads each, the LSP highlights them */
export const LAYOUT_KEYWORDS: string[] = ['at', 'size', 'via', 'exit', 'enter', 'rank', 'align', 'label', 'edge', 'by'];

export function parseLayoutLine(
  code: string,
  li: number,
  d: Diagram,
  warn: (line: number, msg: string, sev?: 'error' | 'warning') => void,
): void {
  const words = code.replace(/\s*->\s*/g, '->').split(/\s+/);
  const head = words[0];
  const nums = (from: number, count: number): number[] | null => {
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      const v = Number(words[from + i]);
      if (!inRange(v)) {
        return null;
      }
      out.push(v);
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
        return warn(li, 'rank takes no side: rank: a, b, c');
      }
      if (ids.length < 2) {
        return warn(li, 'rank needs two or more node ids: rank: a, b, c');
      }
      (d.layout.ranks ??= []).push(ids);
      return;
    }
    const alignTo = ALIGN_SIDES.find((name) => name === (side ?? 'center'));
    if (!alignTo) {
      return warn(li, `align takes a side: align ${ALIGN_SIDES_HINT}: a, b, c`);
    }
    if (ids.length < 2) {
      return warn(li, `align needs two or more ids: align ${ALIGN_SIDES_HINT}: a, b, c`);
    }
    (d.layout.aligns ??= []).push({ side: alignTo, ids });
    return;
  }
  if (head.includes('->')) {
    const m = head.match(/^(.+?)->(.+)$/);
    if (!m) {
      return warn(li, `Bad edge key "${head}"`);
    }
    // `edge 2` picks the second edge between the same two nodes; it comes first
    let nth = 1;
    if (words[i] === 'edge') {
      nth = Number(words[i + 1]);
      if (!Number.isInteger(nth) || nth < 1) {
        return warn(li, 'edge expects a number: a -> b edge 2');
      }
      i += 2;
    }
    const o = (d.layout.edges[nthEdgeKey(m[1], m[2], nth)] ??= {});
    while (i < words.length) {
      const kw = words[i++];
      if (kw === 'via') {
        o.via = [];
        for (let v = nums(i, 2); v; v = nums(i, 2)) {
          o.via.push({ x: v[0], y: v[1] });
          i += 2;
        }
      } else if (kw === 'label') {
        const v = nums(i, 2);
        if (!v) {
          return warn(li, `label expects two numbers: dx dy (each within ±${MAX_NUMBER})`);
        }
        o.label = { x: v[0], y: v[1] };
        i += 2;
      } else if (kw === 'exit' || kw === 'enter') {
        const side = words[i++];
        if (!SIDES.includes(side)) {
          return warn(li, `${kw} expects a side: ${SIDES.join('|')}`);
        }
        const ports: [Side | 'auto', Side | 'auto'] = o.ports ?? ['auto', 'auto'];
        ports[kw === 'exit' ? 0 : 1] = side as Side;
        o.ports = ports;
      } else {
        return warn(li, `Unknown layout keyword "${kw}"`);
      }
    }
    return;
  }
  // `flow c3 by 24` (or `by 24 -6`): nudge one part of a panel (the plugin names the parts)
  if (words[2] === 'by') {
    const count = words.length - 3;
    // one number for a part that moves along one line, two for a free one
    const v = count === 1 || count === 2 ? nums(3, count) : null;
    if (!v) {
      return warn(li, `Bad panel part "${code.trim()}" (expected panel part by d, or panel part by dx dy)`);
    }
    (panelOverride(d, head).parts ??= {})[words[1]] = { x: v[0], y: v[1] ?? 0 };
    return;
  }
  // flow at x y: pin a panel; panels take no size, their content decides it
  if (d.panels.some((p) => p.id === head)) {
    const v = words[1] === 'at' && words.length === 4 ? nums(2, 2) : null;
    if (!v) {
      return warn(li, `panel "${head}" takes only "at x y" in layout (its content sets the size)`);
    }
    panelOverride(d, head).at = { x: v[0], y: v[1] };
    return;
  }
  const o = (d.layout.nodes[head] ??= {});
  while (i < words.length) {
    const kw = words[i++];
    if (kw === 'at') {
      const v = nums(i, 2);
      if (!v) {
        return warn(li, `at expects two numbers: x y (each within ±${MAX_NUMBER})`);
      }
      o.x = v[0];
      o.y = v[1];
      i += 2;
    } else if (kw === 'size') {
      const v = nums(i, 2);
      if (!v) {
        return warn(li, `size expects two numbers: width height (each within ±${MAX_NUMBER})`);
      }
      o.w = v[0];
      o.h = v[1];
      i += 2;
    } else {
      return warn(li, `Unknown layout keyword "${kw}"`);
    }
  }
}
