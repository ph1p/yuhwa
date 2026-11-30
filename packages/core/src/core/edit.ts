/**
 * Helpers that rewrite yuhwa source text in place. Editors use them so that
 * drags and inspector changes end up as small, readable diffs in the source.
 */
import type { Diagram, LayoutOverrides, PanelHandle, PanelDecl, PartEdit, Props, SourceRef } from './types.ts';
import type { PanelKind } from './plugin.ts';
import { PANELS, blockBraces, lex, parse, parseProps, propKey, serializeProps } from './parse.ts';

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
    if (n.x !== undefined && n.y !== undefined) parts.push(`at ${r(n.x)} ${r(n.y)}`);
    if (n.w !== undefined && n.h !== undefined) parts.push(`size ${r(n.w)} ${r(n.h)}`);
    if (parts.length > 1) lines.push('  ' + parts.join(' '));
  }
  for (const set of o.ranks ?? []) lines.push(`  rank ${set.join(' ')}`);
  for (const [key, e] of Object.entries(o.edges)) {
    const parts = [key];
    if (e.via?.length) parts.push('via ' + e.via.map((p) => `${r(p.x)} ${r(p.y)}`).join('  '));
    if (e.ports && (e.ports[0] !== 'auto' || e.ports[1] !== 'auto')) parts.push(`ports ${e.ports[0]} ${e.ports[1]}`);
    if (e.label && (r(e.label.x) || r(e.label.y))) parts.push(`label ${r(e.label.x)} ${r(e.label.y)}`);
    if (parts.length > 1) lines.push('  ' + parts.join(' '));
  }
  for (const [panel, p] of Object.entries(o.panels ?? {})) {
    if (p.at) lines.push(`  ${panel} at ${r(p.at.x)} ${r(p.at.y)}`);
    for (const [part, v] of Object.entries(p.parts ?? {}))
      if (r(v.x) || r(v.y)) lines.push(`  ${panel}:${part} ${r(v.x)}${r(v.y) ? ` ${r(v.y)}` : ''}`);
  }
  if (!lines.length) return '';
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
  if (!block) return source;
  const trimmed = source.replace(/\s*$/, '');
  const nl = eol(source);
  return trimmed + nl + nl + block.split('\n').join(nl) + nl;
}

export type Target = { kind: 'node' | 'edge' | 'group' | 'panel'; id: string };

const serializeValue = (v: string) => serializeProps({ v }).replace(/^v: /, '');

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
  if (value === null) delete props[key];
  else props[key] = value;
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
    if (kind === 'edge' && head.endsWith(':') && !after.trim()) head = head.slice(0, -1).replace(/\s+$/, '');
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
function declare(source: string, lines: string[], d: Diagram, line: string): string {
  const at = d.layoutBlock ? d.layoutBlock[0] : lines.length;
  const insert = at > 0 && lines[at - 1].trim() !== '' && d.layoutBlock ? [line, ''] : [line];
  if (!d.layoutBlock && lines[lines.length - 1] === '') lines.splice(lines.length - 1, 0, ...insert);
  else lines.splice(at, 0, ...insert);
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
  if (!decl) return source;
  const lines = splitLines(source);
  const lr = decl.labelRef;
  if (!lr)
    return target.kind === 'node' && text && !decl.ref
      ? declare(source, lines, d, `${target.id} ${quote(text)}`)
      : source;
  if (lr.generated) return source;
  const line = lines[lr.line];
  const edge = target.kind === 'edge';
  if (!text) {
    if (!lr.range) return source;
    let head = line.slice(0, lr.range[0]).replace(/\s+$/, '');
    const after = line.slice(lr.range[1]);
    if (lr.id) head += ' ' + lr.id;
    // the colon only introduced the label: drop it too
    if (edge && head.endsWith(':') && !after.trim()) head = head.slice(0, -1).replace(/\s+$/, '');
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
const REPLACES: Record<string, string[]> = { style: ['dashed', 'dotted'], 'border-style': ['dashed', 'dotted'] };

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
  if (!decl) return source;
  let out = writeProp(source, target, key, value, d, decl);
  for (const k of (REPLACES[key] ?? []).filter((k) => k in decl.props)) out = setProp(out, target, k, null);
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
    if (value === null || target.kind === 'panel') return source;
    return declare(source, lines, d, `${target.id} [${serializeProps({ [key]: value })}]`);
  }
  // props written one per line below the statement: edit them there
  const pl = ref.propLines;
  if (pl) {
    const inline = ref.props ? parseProps(lines[ref.line].slice(ref.props[0] + 1, ref.props[1] - 1)) : {};
    if (key in pl) {
      if (value === null) lines.splice(pl[key], 1);
      else lines[pl[key]] = `${lines[pl[key]].match(/^\s*/)![0]}${key}: ${serializeValue(value)}`;
      // an inline copy of the key would now be stale: drop it
      if (key in inline) editInline(lines, ref, target.kind, key, null);
      return joinLines(lines, source);
    }
    if (value !== null && !(key in inline)) {
      const at = Math.max(...Object.values(pl));
      lines.splice(at + 1, 0, `${lines[at].match(/^\s*/)![0]}${key}: ${serializeValue(value)}`);
      return joinLines(lines, source);
    }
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
    if (depth === 0 && re.test(l)) return true;
    for (const b of blockBraces(lex(l).tokens)) depth = Math.max(0, depth + (b === '{' ? 1 : -1));
    return false;
  });
  if (idx >= 0) {
    if (value === null) lines.splice(idx, 1);
    else lines[idx] = `${lines[idx].match(re)![1] ?? ''}${key}: ${value}`;
    return joinLines(lines, source);
  }
  if (value === null) return source;
  // insert after the last leading setting / comment line
  let at = 0;
  while (
    (at < lines.length && /^(export\s+)?[\w-]+\s*:(?!:)/.test(lines[at]) && !lines[at].includes('->')) ||
    /^\s*(\/\/|#)/.test(lines[at] ?? '')
  )
    at++;
  lines.splice(at, 0, `${key}: ${value}`);
  return joinLines(lines, source);
}

/**
 * Colour one part of a panel (a participant, message, event, bar, branch, …).
 * `tone` is a tone name or `#hex`; null removes the colour. Returns the source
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
    const r = kind.editPart?.(decl.body, edit, decl.data);
    id = r?.id;
    return r?.body ?? null;
  });
  return { source: out, id: out === source ? undefined : id };
}

/** Finish a panel drag. Prefer the declaration; a purely visual handle uses layout. */
export function writePanelDrag(source: string, d: Diagram, id: string, handle: PanelHandle): string {
  const decl = d.panels.find((p) => p.id === id);
  const offset = d.layout.panels?.[id]?.parts?.[handle.part];
  if (!offset || !handle.editPosition || !decl?.lines || decl.ref?.generated) return writeLayout(source, d.layout, d);
  const [start, end] = decl.lines;
  const lines = splitLines(source);
  const body = lines.slice(start + 1, end);
  const code = body.map((line) => line.slice(0, lex(line).codeEnd));
  const first = code.findIndex((line) => line.trim());
  if (first < 0) return writeLayout(source, d.layout, d);
  const editable = code.slice(first, first + decl.body.length);
  const edited = handle.editPosition(editable, offset);
  if (!edited || edited.length !== editable.length) return writeLayout(source, d.layout, d);
  edited.forEach((line, i) => {
    lines[start + 1 + first + i] = line + body[first + i].slice(editable[i].length);
  });
  if (d.layoutBlock) {
    const [a, b] = d.layoutBlock;
    const key = id + ':' + handle.part;
    const entries = lines.slice(a + 1, b);
    const keep = entries.filter((line) => line.trimStart().split(/\s+/, 1)[0] !== key);
    if (keep.length !== entries.length) {
      if (keep.some((line) => line.trim())) lines.splice(a + 1, entries.length, ...keep);
      else {
        const from = a > 0 && !lines[a - 1].trim() ? a - 1 : a;
        lines.splice(from, b - from + 1);
      }
    }
  }
  return joinLines(lines, source);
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
  if (!decl?.lines || !kind || decl.failed || (decl.ref && decl.ref.generated)) return source;
  const [start, end] = decl.lines;
  // only a block whose body lines map one to one onto the source
  if (end - start - 1 !== decl.body.length) return source;
  const body = fn(kind, decl);
  if (!body) return source;
  const lines = splitLines(source);
  const old = lines.slice(start + 1, end).filter((l) => l.trim());
  const indent = old.length
    ? old.map((l) => l.match(/^\s*/)![0]).reduce((a, b) => (b.length < a.length ? b : a))
    : lines[start].match(/^\s*/)![0] + '  ';
  lines.splice(start + 1, end - start - 1, ...body.map((l) => (l.trim() ? indent + l : '')));
  return joinLines(lines, source);
}
