/**
 * Helpers that rewrite yuhwa source text in place. Editors use them so that
 * drags and inspector changes end up as small, readable diffs in the source.
 */
import type {
  Diagram,
  EdgeDecl,
  GroupDecl,
  LayoutOverrides,
  NodeDecl,
  PanelHandle,
  PanelDecl,
  PartEdit,
  Props,
  SourceRef,
} from './types.ts';
import type { PanelKind } from './plugin.ts';
import { parse } from './parse.ts';
import { layoutEdgeName } from './merge.ts';
import { PANELS } from './registry.ts';
import { blockBraces, lex, parseProps, propKey, serializeProps, serializeValue } from './lex.ts';

const r = (n: number) => Math.round(n);

/** the source's lines without their endings; `joinLines` writes them back with the source's own ending */
const splitLines = (source: string) => source.split(/\r?\n/);
const eol = (source: string) => (source.includes('\r\n') ? '\r\n' : '\n');
const joinLines = (lines: string[], source: string) => lines.join(eol(source));

/** Serialise layout overrides as a `layout { ... }` block (without trailing newline). */
export function formatLayout(o: LayoutOverrides): string {
  const lines: string[] = [];
  for (const [id, n] of Object.entries(o.nodes)) {
    const parts = [id];
    if (n.x !== undefined && n.y !== undefined) {
      parts.push(`at ${r(n.x)} ${r(n.y)}`);
    }
    if (n.w !== undefined && n.h !== undefined) {
      parts.push(`size ${r(n.w)} ${r(n.h)}`);
    }
    if (parts.length > 1) {
      lines.push('  ' + parts.join(' '));
    }
  }
  for (const set of o.ranks ?? []) {
    lines.push(`  rank: ${set.join(', ')}`);
  }
  for (const a of o.aligns ?? []) {
    lines.push(`  align${a.side === 'center' ? '' : ' ' + a.side}: ${a.ids.join(', ')}`);
  }
  for (const [key, e] of Object.entries(o.edges)) {
    // `a->b#2` is the second edge from a to b: `a -> b edge 2`
    const parts = [layoutEdgeName(key)];
    if (e.via?.length) {
      parts.push('via ' + e.via.map((p) => `${r(p.x)} ${r(p.y)}`).join('  '));
    }
    if (e.ports?.[0] && e.ports[0] !== 'auto') {
      parts.push(`exit ${e.ports[0]}`);
    }
    if (e.ports?.[1] && e.ports[1] !== 'auto') {
      parts.push(`enter ${e.ports[1]}`);
    }
    if (e.label && (r(e.label.x) || r(e.label.y))) {
      parts.push(`label ${r(e.label.x)} ${r(e.label.y)}`);
    }
    if (parts.length > 1) {
      lines.push('  ' + parts.join(' '));
    }
  }
  for (const [panel, p] of Object.entries(o.panels ?? {})) {
    if (p.at) {
      lines.push(`  ${panel} at ${r(p.at.x)} ${r(p.at.y)}`);
    }
    for (const [part, v] of Object.entries(p.parts ?? {})) {
      if (r(v.x) || r(v.y)) {
        lines.push(`  ${panel} ${part} by ${r(v.x)}${r(v.y) ? ` ${r(v.y)}` : ''}`);
      }
    }
  }
  if (!lines.length) {
    return '';
  }
  return `layout {\n${lines.join('\n')}\n}`;
}

/** Replace (or append, or remove) the layout block. */
export function writeLayout(source: string, o: LayoutOverrides, d: Diagram = parse(source)): string {
  const block = formatLayout(o);
  const lines = splitLines(source);
  if (d.layoutBlock) {
    const [a, b] = d.layoutBlock;
    // also swallow one blank line before the block when removing it
    const start = !block && a > 0 && lines[a - 1].trim() === '' ? a - 1 : a;
    lines.splice(start, b - start + 1, ...(block ? block.split('\n') : []));
    return joinLines(lines, source);
  }
  if (!block) {
    return source;
  }
  const trimmed = source.replace(/\s*$/, '');
  const nl = eol(source);
  return trimmed + nl + nl + block.split('\n').join(nl) + nl;
}

export type Target = { kind: 'node' | 'edge' | 'group' | 'panel'; id: string };

/** set or remove one key in the `[...]` block on the statement's own line */
function editInline(lines: string[], ref: SourceRef, kind: Target['kind'], key: string, value: string | null) {
  const text = lines[ref.line];
  let props: Props = {};
  let start = ref.insertAt;
  let end = ref.insertAt;
  if (ref.props) {
    [start, end] = ref.props;
    // an unclosed `[` runs to the line end: there is no `]` to leave out
    props = parseProps(text.slice(start + 1, text[end - 1] === ']' ? end - 1 : end));
  }
  if (value === null) {
    delete props[key];
  } else {
    props[key] = value;
  }
  const body = serializeProps(props);
  const block = body ? `[${body}]` : '';
  const before = text.slice(0, start);
  const after = text.slice(end);
  lines[ref.line] = ref.props
    ? before + block + after
    : before + (block ? (ref.prefix ?? '') + ' ' + block : '') + after;
  if (!body && ref.props) {
    let head = before.replace(/\s+$/, '');
    // an edge whose colon only introduced props: drop the colon too
    if (kind === 'edge' && head.endsWith(':') && !after.trim()) {
      head = head.slice(0, -1).replace(/\s+$/, '');
    }
    lines[ref.line] = (head + after).replace(/\s+$/, '');
  }
}

const findDecl = (d: Diagram, target: Target) =>
  target.kind === 'node'
    ? d.nodes.get(target.id)
    : target.kind === 'group'
      ? d.groups.get(target.id)
      : target.kind === 'panel'
        ? d.panels.find((p) => p.id === target.id)
        : d.edges.find((e) => e.key === target.id);

/** implicit node: declare it near the top-level statements */
function declare(source: string, lines: string[], d: Diagram, add: string[]): string {
  let at = d.layoutBlock ? d.layoutBlock[0] : lines.length;
  // keep the blank line that sets the layout block apart after the new lines
  if (d.layoutBlock && at > 1 && !lines[at - 1].trim() && lines[at - 2].trim()) {
    at--;
  }
  const insert = d.layoutBlock && at > 0 && lines[at - 1].trim() && lines[at].trim() ? [...add, ''] : add;
  if (!d.layoutBlock && lines[lines.length - 1] === '') {
    lines.splice(lines.length - 1, 0, ...insert);
  } else {
    lines.splice(at, 0, ...insert);
  }
  return joinLines(lines, source);
}

const quote = (s: string) =>
  `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;

/** an edge label stays bare unless the lexer would read part of it as something else */
const bareEdgeLabel = (s: string) => s === s.trim() && !/["'[\]{}\n\t]|(^|\s)\/\/|(^|\s)\.[\p{L}_]|^#/u.test(s);

/**
 * Set or remove (text = '') the label of a node, edge, group or panel.
 * Node, group and panel labels are written quoted; edge labels stay bare when
 * they can. Every edge of one statement (`a -> b, c: label`) shares the label.
 */
export function setLabel(source: string, target: Target, text: string, d: Diagram = parse(source)): string {
  const decl = findDecl(d, target);
  if (!decl) {
    return source;
  }
  const lines = splitLines(source);
  const lr = decl.labelRef;
  if (!lr) {
    return target.kind === 'node' && text && !decl.ref
      ? declare(source, lines, d, [`${target.id} ${quote(text)}`])
      : source;
  }
  if (lr.generated) {
    return source;
  }
  const line = lines[lr.line];
  const edge = target.kind === 'edge';
  if (!text) {
    if (!lr.range) {
      return source;
    }
    let head = line.slice(0, lr.range[0]).replace(/\s+$/, '');
    const after = line.slice(lr.range[1]);
    if (lr.id) {
      head += ' ' + lr.id;
    }
    // the colon only introduced the label: drop it too
    if (edge && head.endsWith(':') && !after.trim()) {
      head = head.slice(0, -1).replace(/\s+$/, '');
    }
    lines[lr.line] = (head + after).replace(/\s+$/, '');
    return joinLines(lines, source);
  }
  const wasQuoted = !!lr.range && /^["']/.test(line.slice(lr.range[0]));
  const value = (lr.id ? lr.id + ' ' : '') + (edge && !wasQuoted && bareEdgeLabel(text) ? text : quote(text));
  lines[lr.line] = lr.range
    ? line.slice(0, lr.range[0]) + value + line.slice(lr.range[1])
    : line.slice(0, lr.at) + (lr.colon === false ? ':' : '') + ' ' + value + line.slice(lr.at);
  return joinLines(lines, source);
}

/**
 * Shorthand flags a prop replaces: setting `style: solid` on a `[dotted]`
 * edge must drop `dotted`, or the flag keeps winning on the next read.
 */
const REPLACES: Record<string, string[]> = { style: ['dashed', 'dotted'] };

/**
 * Set (value = string) or remove (value = null) one prop on a node, edge, group
 * or panel header.
 * Implicit nodes (only mentioned in edges) get a declaration line appended.
 */
export function setProp(
  source: string,
  target: Target,
  key: string,
  value: string | null,
  d: Diagram = parse(source),
): string {
  key = propKey(key);
  const decl = findDecl(d, target);
  if (!decl) {
    return source;
  }
  let out = writeProp(source, target, key, value, d, decl);
  for (const k of (REPLACES[key] ?? []).filter((k) => k in decl.props)) {
    out = setProp(out, target, k, null);
  }
  return out;
}

function writeProp(
  source: string,
  target: Target,
  key: string,
  value: string | null,
  d: Diagram,
  decl: NonNullable<ReturnType<typeof findDecl>>,
): string {
  const lines = splitLines(source);
  const ref = decl.ref?.generated ? undefined : decl.ref;
  if (!ref) {
    if (value === null || target.kind === 'panel') {
      return source;
    }
    return declare(source, lines, d, [`${target.id} [${serializeProps({ [key]: value })}]`]);
  }
  const inline = ref.props ? parseProps(lines[ref.line].slice(ref.props[0] + 1, ref.props[1] - 1)) : {};
  // props written one per line below the statement: edit them there
  const pl = ref.propLines;
  if (pl) {
    if (key in pl) {
      if (value === null) {
        lines.splice(pl[key], 1);
        // the last prop line of a panel takes the blank line after it along
        if (target.kind === 'panel' && Object.keys(pl).length === 1 && !lines[pl[key]]?.trim()) {
          lines.splice(pl[key], 1);
        }
      } else {
        lines[pl[key]] = `${indentOf(lines[pl[key]])}${key}: ${serializeValue(value)}`;
      }
      // an inline copy of the key would now be stale: drop it
      if (key in inline) {
        editInline(lines, ref, target.kind, key, null);
      }
      return joinLines(lines, source);
    }
    if (value !== null && !(key in inline)) {
      const at = Math.max(...Object.values(pl));
      lines.splice(at + 1, 0, `${indentOf(lines[at])}${key}: ${serializeValue(value)}`);
      return joinLines(lines, source);
    }
  }
  // a panel's props are the first lines of its body
  const panel = target.kind === 'panel' ? d.panels.find((each) => each.id === target.id) : undefined;
  if (panel?.lines && value !== null && !(key in inline) && lines[ref.line].trimEnd().endsWith('{')) {
    const [head, end] = panel.lines;
    const bodyIndent = indentOf(lines[head]) + '  ';
    const bodyFollows = lines.slice(head + 1, end).some((line) => line.trim());
    lines.splice(head + 1, 0, `${bodyIndent}${key}: ${serializeValue(value)}`, ...(bodyFollows ? [''] : []));
    return joinLines(lines, source);
  }
  editInline(lines, ref, target.kind, key, value);
  return joinLines(lines, source);
}

/** Set or remove a top-level `key: value` setting. */
export function setSetting(source: string, key: string, value: string | null): string {
  const lines = splitLines(source);
  // top level only: an indented `key: value` line is a prop, and so is one inside a `{ }` body
  const re = new RegExp(`^(export\\s+)?${key.replace(/[-]/g, '\\-')}\\s*:`);
  let depth = 0;
  const idx = lines.findIndex((l) => {
    if (depth === 0 && re.test(l)) {
      return true;
    }
    for (const b of blockBraces(lex(l).tokens)) {
      depth = Math.max(0, depth + (b === '{' ? 1 : -1));
    }
    return false;
  });
  if (idx >= 0) {
    if (value === null) {
      lines.splice(idx, 1);
    } else {
      lines[idx] = `${lines[idx].match(re)![1] ?? ''}${key}: ${value}`;
    }
    return joinLines(lines, source);
  }
  if (value === null) {
    return source;
  }
  // insert after the last leading setting / comment line
  let at = 0;
  while (
    (at < lines.length && /^(export\s+)?[\w-]+\s*:(?!:)/.test(lines[at]) && !lines[at].includes('->')) ||
    /^\s*(\/\/|#)/.test(lines[at] ?? '')
  ) {
    at++;
  }
  lines.splice(at, 0, `${key}: ${value}`);
  return joinLines(lines, source);
}

/**
 * Color one part of a panel (a participant, message, event, bar, branch, …).
 * `tone` is a tone name or `#hex`; null removes the color. Returns the source
 * unchanged when the panel or part cannot be edited in place.
 */
export function setPartTone(
  source: string,
  panelId: string,
  partId: string,
  tone: string | null,
  d: Diagram = parse(source),
): string {
  return editPart(source, panelId, { op: 'set', id: partId, key: 'color', value: tone }, d).source;
}

/**
 * Apply one part edit (set a field, move, add, remove) through the panel
 * kind's `editPart`. `id` is the edited part's id afterwards (it can change
 * when the part moves or is renamed); the source comes back unchanged when
 * the edit does not apply.
 */
export function editPart(
  source: string,
  panelId: string,
  edit: PartEdit,
  d: Diagram = parse(source),
): { source: string; id?: string } {
  let id: string | undefined;
  const out = editBody(source, panelId, d, (kind, decl) => {
    // a value is one line, for a key the part offers
    if (edit.op === 'set') {
      const part = kind.parts?.(decl.data).find((p) => p.id === edit.id);
      if (/[\r\n]/.test(edit.value ?? '') || !part || (edit.key !== 'color' && !(edit.key in (part.fields ?? {})))) {
        return null;
      }
    }
    const r = kind.editPart?.(decl.body, edit, decl.data);
    id = r?.id;
    return r?.body ?? null;
  });
  if (out === source || !bracketsReadBack(out, panelId, edit, id)) {
    return { source };
  }
  return { source: out, id };
}

/**
 * A set value with brackets must read back as written: a trailing `[red]`
 * easily turns into the part's color, and `[a [b]]` breaks a props tail.
 * Other values may come back normalised (`1w` as `7d`), so only these are checked.
 */
function bracketsReadBack(out: string, panelId: string, edit: PartEdit, id: string | undefined): boolean {
  if (edit.op !== 'set' || edit.key === 'color' || !/[[\]]/.test(edit.value ?? '')) {
    return true;
  }
  const decl = parse(out).panels.find((p) => p.id === panelId);
  const part =
    id === undefined
      ? undefined
      : decl &&
        PANELS.get(decl.kind)
          ?.parts?.(decl.data)
          .find((p) => p.id === id);
  return part?.values?.[edit.key] === edit.value!.trim();
}

/** Finish a panel drag. Prefer the declaration; a purely visual handle uses layout. */
export function writePanelDrag(source: string, d: Diagram, id: string, handle: PanelHandle): string {
  const decl = d.panels.find((p) => p.id === id);
  const offset = d.layout.panels?.[id]?.parts?.[handle.part];
  if (offset && handle.editProps && decl?.ref && !decl.ref.generated) {
    const props = handle.editProps(offset);
    if (!props) {
      return writeLayout(source, d.layout, d);
    }
    let out = source;
    for (const [key, value] of Object.entries(props)) {
      out = setProp(out, { kind: 'panel', id }, key, value);
    }
    const lines = splitLines(out);
    dropPartEntry(lines, parse(out).layoutBlock, id, handle.part);
    return joinLines(lines, out);
  }
  if (!offset || !handle.editPosition || !decl?.lines || decl.ref?.generated) {
    return writeLayout(source, d.layout, d);
  }
  const [start, end] = decl.lines;
  const lines = splitLines(source);
  const body = lines.slice(start + 1, end);
  const code = body.map((line) => line.slice(0, lex(line).codeEnd));
  // the body starts after the panel's prop lines
  const first = decl.bodyAt !== undefined ? decl.bodyAt - start - 1 : code.findIndex((line) => line.trim());
  if (first < 0) {
    return writeLayout(source, d.layout, d);
  }
  const editable = code.slice(first, first + decl.body.length);
  const edited = handle.editPosition(editable, offset);
  // a body that grew or shrank can't keep trailing comments on their lines
  const commented = editable.some((line, i) => body[first + i].length !== line.length);
  if (!edited || (edited.length !== editable.length && commented)) {
    return writeLayout(source, d.layout, d);
  }
  if (edited.length === editable.length) {
    edited.forEach((line, i) => {
      lines[start + 1 + first + i] = line + body[first + i].slice(editable[i].length);
    });
  } else {
    lines.splice(start + 1 + first, editable.length, ...edited);
  }
  // a layout block after the panel moved with the lines it gained or lost
  const lb = d.layoutBlock;
  const shift = lb && lb[0] > start ? edited.length - editable.length : 0;
  dropPartEntry(lines, lb && [lb[0] + shift, lb[1] + shift], id, handle.part);
  return joinLines(lines, source);
}

/** removes the layout block's `panel part by …` line, and the block when nothing is left */
function dropPartEntry(lines: string[], block: [number, number] | undefined, panel: string, part: string): void {
  if (!block) {
    return;
  }
  const [a, b] = block;
  const entries = lines.slice(a + 1, b);
  const keep = entries.filter((line) => {
    const words = line.trim().split(/\s+/);
    return !(words[0] === panel && words[1] === part && words[2] === 'by');
  });
  if (keep.length === entries.length) {
    return;
  }
  if (keep.some((line) => line.trim())) {
    lines.splice(a + 1, entries.length, ...keep);
  } else {
    const from = a > 0 && !lines[a - 1].trim() ? a - 1 : a;
    lines.splice(from, b - from + 1);
  }
}

/** rewrite a panel's body lines, re-indented like the old ones */
function editBody(
  source: string,
  panelId: string,
  d: Diagram,
  fn: (kind: PanelKind, decl: PanelDecl) => string[] | null,
): string {
  const decl = d.panels.find((p) => p.id === panelId);
  const kind = decl && PANELS.get(decl.kind);
  // only a block whose body lines map one to one onto the source
  const at = decl?.bodyAt;
  if (!decl?.lines || at === undefined || !kind || decl.failed || decl.ref?.generated) {
    return source;
  }
  const body = fn(kind, decl);
  // the body a plugin gets has its comments cut, so a comment in what it hands
  // back came from a value (`a // b`) and would cut that value short: refuse it
  if (!body || body.some((l) => lex(l).codeEnd < l.trimEnd().length)) {
    return source;
  }
  const lines = splitLines(source);
  const indent = innerIndent(lines, decl.lines[0], decl.lines[1]);
  const n = decl.body.length;
  lines.splice(at, n, ...keepComments(body, decl.body, lines.slice(at, at + n), indent));
  return joinLines(lines, source);
}

/**
 * Source lines for an edited panel body. The body a plugin edits has its
 * comments cut (a comment line reads as empty), so each line it kept is
 * written back as it was in the source, comment and all; a changed line keeps
 * the comment of the line it replaced, when the body did not grow or shrink.
 */
function keepComments(next: string[], old: string[], src: string[], indent: string): string[] {
  const used = new Set<number>();
  return next.map((l, i) => {
    let k = old.findIndex((o, j) => !used.has(j) && o === l);
    if (k < 0 && next.length === old.length && !used.has(i) && !next.includes(old[i])) {
      k = i;
    }
    if (k < 0) {
      return l.trim() ? indent + l : '';
    }
    used.add(k);
    if (old[k] === l) {
      return src[k];
    }
    const tail = src[k].slice(lex(src[k]).codeEnd).trim();
    return (l.trim() ? indent + l.trimEnd() : '') + (tail ? (l.trim() ? ' ' : indent) + tail : '');
  });
}

const indentOf = (line: string) => line.match(/^\s*/)![0];

/** the indentation of the lines between `open` and `close`: the least of them, or one step in from `open` */
function innerIndent(lines: string[], open: number, close: number): string {
  const inner = lines.slice(open + 1, close).filter((l) => l.trim());
  return inner.length
    ? inner.map(indentOf).reduce((a, b) => (b.length < a.length ? b : a))
    : indentOf(lines[open]) + '  ';
}

/** Add an edge `from -> to` among the top-level statements, unless one is already there. */
export function addEdge(source: string, edge: { from: string; to: string }, d: Diagram = parse(source)): string {
  const { from, to } = edge;
  if (d.edges.some((e) => e.from === from && e.to === to)) {
    return source;
  }
  return declare(source, splitLines(source), d, [`${from} -> ${to}`]);
}

/**
 * Add a node: `id "label"`, at the end of `group`'s block when there is one,
 * and with an edge `from -> id` when `from` is given. The edge goes inside
 * the group only when `from` is in the same group, so it pulls no node in.
 */
export function addNode(
  source: string,
  node: { id: string; label?: string; from?: string; group?: string },
  d: Diagram = parse(source),
): string {
  const { id, label, from, group } = node;
  const decl = id + (label ? ' ' + quote(label) : '');
  const edge = from ? `${from} -> ${id}` : null;
  const lines = splitLines(source);
  const ref = group ? d.groups.get(group)?.ref : undefined;
  if (ref && !ref.generated && ref.end !== undefined) {
    if (ref.end === ref.line) {
      const line = lines[ref.line];
      const { tokens } = lex(line);
      const open = tokens.findIndex((t) => t.kind === 'punct' && t.value === '{');
      const close = tokens.findIndex((t, i) => i > open && t.kind === 'punct' && t.value === '}');
      if (open >= 0 && close > open) {
        const at = tokens[close].start;
        const separator = close === open + 1 ? ' ' : ', ';
        lines[ref.line] = line.slice(0, at).trimEnd() + separator + id + ' ' + line.slice(at);
      }
      return declare(source, lines, d, edge ? [decl, edge] : [decl]);
    }
    const pad = innerIndent(lines, ref.line, ref.end);
    const inside = edge && d.nodes.get(from!)?.group === group;
    lines.splice(ref.end, 0, pad + decl, ...(inside ? [pad + edge] : []));
    const out = joinLines(lines, source);
    return from && !inside ? addEdge(out, { from, to: id }) : out;
  }
  return declare(source, lines, d, edge ? [decl, edge] : [decl]);
}

/** Group existing nodes without moving their declarations, props or edges. */
export function groupNodes(source: string, id: string, ids: Iterable<string>, d: Diagram = parse(source)): string {
  const members = [...new Set(ids)].filter((key) => d.nodes.has(key));
  if (members.length < 2 || d.groups.has(id) || d.nodes.has(id) || d.panels.some((p) => p.id === id)) {
    return source;
  }
  const group = `group ${id} "Group" { ${members.join(', ')} }`;
  const lines = splitLines(source);
  const parent = d.nodes.get(members[0])?.group;
  if (parent && members.every((key) => d.nodes.get(key)?.group === parent)) {
    const ref = d.groups.get(parent)?.ref;
    if (ref && !ref.generated && ref.end !== undefined && ref.end > ref.line) {
      lines.splice(ref.end, 0, innerIndent(lines, ref.line, ref.end) + group);
      return joinLines(lines, source);
    }
  }
  lines.splice(lines.length - Number(lines.at(-1) === ''), 0, group);
  return joinLines(lines, source);
}

/** `lines` without the inclusive ranges, and without a blank line the cut leaves doubled */
function cutLines(lines: string[], ranges: [number, number][], replace = new Map<number, string[]>()): string[] {
  const drop = new Set<number>();
  for (const [a, b] of ranges) {
    for (let i = a; i <= b; i++) {
      drop.add(i);
    }
  }
  const out: string[] = [];
  lines.forEach((l, i) => {
    const rep = replace.get(i);
    if (rep) {
      return void out.push(...rep);
    }
    if (drop.has(i)) {
      return;
    }
    if (!l.trim() && drop.has(i - 1) && (!out.length || !out[out.length - 1].trim())) {
      return;
    }
    out.push(l);
  });
  return out;
}

/** takes a removed node or group out of the `align` lines; true when one changed */
function dropAlign(o: LayoutOverrides, id: string): boolean {
  if (!o.aligns?.some((a) => a.ids.includes(id))) {
    return false;
  }
  o.aligns = o.aligns.map((a) => ({ ...a, ids: a.ids.filter((x) => x !== id) })).filter((a) => a.ids.length > 1);
  return true;
}

/**
 * Delete an element from the source:
 *
 * - an edge: its line, when no other edge is written on it;
 * - a node: its declaration and every edge to or from it; a node only those
 *   edges declared stays, on its own line;
 * - a group: its `{ }` lines, with the members kept and dedented;
 * - a panel: its whole block.
 *
 * Layout entries for it go too. The source comes back unchanged when the
 * element cannot be cut out on its own (a chain `a -> b -> c`, a line that
 * declares other nodes as well, a declaration from a component).
 */
export function removeElement(source: string, target: Target, d: Diagram = parse(source)): string {
  const lines = splitLines(source);
  const ranges: [number, number][] = [];
  const replace = new Map<number, string[]>();
  const props = (ref: SourceRef) => {
    for (const l of Object.values(ref.propLines ?? {})) {
      ranges.push([l, l]);
    }
  };
  const othersOn = (line: number, skip: (e: EdgeDecl) => boolean) =>
    d.edges.some((e) => e.ref?.line === line && !skip(e));
  /** something other than `self` is declared on `line`: cutting the line would lose it */
  const occupied = (line: number, self: NodeDecl | GroupDecl | EdgeDecl) =>
    [...d.nodes.values(), ...d.groups.values(), ...d.edges].some((x) => x !== self && x.ref?.line === line);
  const finish = (cleanLayout: (o: LayoutOverrides) => boolean): string => {
    let out = joinLines(cutLines(lines, ranges, replace), source);
    const nd = parse(out);
    const o = structuredClone(nd.layout);
    if (cleanLayout(o)) {
      out = writeLayout(out, o, nd);
    }
    return out;
  };
  switch (target.kind) {
    case 'edge': {
      const e = d.edges.find((x) => x.key === target.id);
      // `a "A" -> b` also declares a: cutting the line would lose its label
      if (!e?.ref || e.ref.generated || occupied(e.ref.line, e)) {
        return source;
      }
      ranges.push([e.ref.line, e.ref.line]);
      props(e.ref);
      return finish((o) => !!o.edges[e.key] && delete o.edges[e.key]);
    }
    case 'node': {
      const n = d.nodes.get(target.id);
      if (!n) {
        return source;
      }
      const touches = (e: EdgeDecl) => e.from === n.id || e.to === n.id;
      const edgeLines = new Set<number>();
      for (const e of d.edges.filter(touches)) {
        if (!e.ref || e.ref.generated) {
          return source;
        }
        edgeLines.add(e.ref.line);
        props(e.ref);
      }
      for (const l of edgeLines) {
        if (othersOn(l, touches)) {
          return source;
        }
        ranges.push([l, l]);
      }
      if (n.ref && !edgeLines.has(n.ref.line)) {
        const line = n.ref.line;
        if (n.ref.generated || occupied(line, n)) {
          return source;
        }
        ranges.push(n.bodyLines ? [line, Math.max(line, n.bodyLines[1])] : [line, line]);
        props(n.ref);
      }
      const probe = parse(joinLines(cutLines(lines, ranges), source));
      // declared somewhere else too (`a` and later `a [red]`): not something one cut removes
      if (probe.nodes.has(n.id)) {
        return source;
      }
      // the other ends those edges alone declared keep a line of their own, where the edge was
      for (const l of edgeLines) {
        const keep = d.edges
          .filter((e) => e.ref?.line === l)
          .flatMap((e) => [e.from, e.to])
          .filter((m, i, all) => m !== n.id && !probe.nodes.has(m) && all.indexOf(m) === i);
        if (keep.length) {
          replace.set(
            l,
            keep.map((m) => indentOf(lines[l]) + m),
          );
        }
      }
      return finish((o) => {
        let changed = n.id in o.nodes;
        delete o.nodes[n.id];
        for (const e of d.edges) {
          if (touches(e) && o.edges[e.key]) {
            changed = delete o.edges[e.key];
          }
        }
        if (o.ranks?.some((r) => r.includes(n.id))) {
          o.ranks = o.ranks.map((r) => r.filter((x) => x !== n.id)).filter((r) => r.length > 1);
          changed = true;
        }
        return dropAlign(o, n.id) || changed;
      });
    }
    case 'group': {
      const g = d.groups.get(target.id);
      const ref = g?.ref;
      if (!ref || ref.generated || ref.end === undefined || occupied(ref.line, g)) {
        return source;
      }
      if (ref.end === ref.line) {
        const probe = parse(joinLines(cutLines(lines, [[ref.line, ref.line]]), source));
        const keep = [...d.nodes.values()]
          .filter((n) => n.group === g.id && (g.parent || !probe.nodes.has(n.id)))
          .map((n) => n.id);
        if (keep.length) {
          replace.set(ref.line, [indentOf(lines[ref.line]) + keep.join(', ')]);
        }
        ranges.push([ref.line, ref.line]);
        props(ref);
        return finish((o) => dropAlign(o, g.id));
      }
      const inner = lines.slice(ref.line + 1, ref.end);
      const by = Math.max(0, innerIndent(lines, ref.line, ref.end).length - indentOf(lines[ref.line]).length);
      inner.forEach((l, i) => {
        const cut = Math.min(by, indentOf(l).length);
        if (cut) {
          replace.set(ref.line + 1 + i, [l.slice(cut)]);
        }
      });
      ranges.push([ref.line, ref.line], [ref.end, ref.end]);
      props(ref);
      return finish((o) => dropAlign(o, g.id));
    }
    case 'panel': {
      const p = d.panels.find((x) => x.id === target.id);
      if (!p?.lines || p.ref?.generated) {
        return source;
      }
      ranges.push(p.lines);
      return finish((o) => !!o.panels?.[p.id] && delete o.panels[p.id]);
    }
  }
}
