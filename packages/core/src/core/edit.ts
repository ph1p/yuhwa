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

const round = (value: number) => Math.round(value);

/** the source's lines without their endings; `joinLines` writes them back with the source's own ending */
const splitLines = (source: string) => source.split(/\r?\n/);
const eol = (source: string) => (source.includes('\r\n') ? '\r\n' : '\n');
const joinLines = (lines: string[], source: string) => lines.join(eol(source));

/** Serialise layout overrides as a `layout { ... }` block (without trailing newline). */
export function formatLayout(overrides: LayoutOverrides): string {
  const lines: string[] = [];
  for (const [id, node] of Object.entries(overrides.nodes)) {
    const parts = [id];
    if (node.x !== undefined && node.y !== undefined) {
      parts.push(`at ${round(node.x)} ${round(node.y)}`);
    }
    if (node.w !== undefined && node.h !== undefined) {
      parts.push(`size ${round(node.w)} ${round(node.h)}`);
    }
    if (parts.length > 1) {
      lines.push('  ' + parts.join(' '));
    }
  }
  for (const set of overrides.ranks ?? []) {
    lines.push(`  rank: ${set.join(', ')}`);
  }
  for (const align of overrides.aligns ?? []) {
    lines.push(`  align${align.side === 'center' ? '' : ' ' + align.side}: ${align.ids.join(', ')}`);
  }
  for (const [key, edge] of Object.entries(overrides.edges)) {
    // `a->b#2` is the second edge from a to b: `a -> b edge 2`
    const parts = [layoutEdgeName(key)];
    if (edge.via?.length) {
      parts.push('via ' + edge.via.map((point) => `${round(point.x)} ${round(point.y)}`).join('  '));
    }
    if (edge.ports?.[0] && edge.ports[0] !== 'auto') {
      parts.push(`exit ${edge.ports[0]}`);
    }
    if (edge.ports?.[1] && edge.ports[1] !== 'auto') {
      parts.push(`enter ${edge.ports[1]}`);
    }
    if (edge.label && (round(edge.label.x) || round(edge.label.y))) {
      parts.push(`label ${round(edge.label.x)} ${round(edge.label.y)}`);
    }
    if (parts.length > 1) {
      lines.push('  ' + parts.join(' '));
    }
  }
  for (const [panel, panelLayout] of Object.entries(overrides.panels ?? {})) {
    if (panelLayout.at) {
      lines.push(`  ${panel} at ${round(panelLayout.at.x)} ${round(panelLayout.at.y)}`);
    }
    for (const [part, offset] of Object.entries(panelLayout.parts ?? {})) {
      if (round(offset.x) || round(offset.y)) {
        lines.push(`  ${panel} ${part} by ${round(offset.x)}${round(offset.y) ? ` ${round(offset.y)}` : ''}`);
      }
    }
  }
  if (!lines.length) {
    return '';
  }
  return `layout {\n${lines.join('\n')}\n}`;
}

/** Replace (or append, or remove) the layout block. */
export function writeLayout(source: string, overrides: LayoutOverrides, diagram: Diagram = parse(source)): string {
  const block = formatLayout(overrides);
  const lines = splitLines(source);
  if (diagram.layoutBlock) {
    const [blockStart, blockEnd] = diagram.layoutBlock;
    // also swallow one blank line before the block when removing it
    const start = !block && blockStart > 0 && lines[blockStart - 1].trim() === '' ? blockStart - 1 : blockStart;
    lines.splice(start, blockEnd - start + 1, ...(block ? block.split('\n') : []));
    return joinLines(lines, source);
  }
  if (!block) {
    return source;
  }
  const trimmed = source.replace(/\s*$/, '');
  const newline = eol(source);
  return trimmed + newline + newline + block.split('\n').join(newline) + newline;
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

const findDecl = (diagram: Diagram, target: Target) =>
  target.kind === 'node'
    ? diagram.nodes.get(target.id)
    : target.kind === 'group'
      ? diagram.groups.get(target.id)
      : target.kind === 'panel'
        ? diagram.panels.find((panel) => panel.id === target.id)
        : diagram.edges.find((edge) => edge.key === target.id);

/** implicit node: declare it near the top-level statements */
function declare(source: string, lines: string[], diagram: Diagram, add: string[]) {
  let at = diagram.layoutBlock ? diagram.layoutBlock[0] : lines.length;
  // keep the blank line that sets the layout block apart after the new lines
  if (diagram.layoutBlock && at > 1 && !lines[at - 1].trim() && lines[at - 2].trim()) {
    at--;
  }
  const insert = diagram.layoutBlock && at > 0 && lines[at - 1].trim() && lines[at].trim() ? [...add, ''] : add;
  if (!diagram.layoutBlock && lines[lines.length - 1] === '') {
    lines.splice(lines.length - 1, 0, ...insert);
  } else {
    lines.splice(at, 0, ...insert);
  }
  return joinLines(lines, source);
}

const quote = (text: string) =>
  `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;

/** an edge label stays bare unless the lexer would read part of it as something else */
const bareEdgeLabel = (label: string) =>
  label === label.trim() && !/["'[\]{}\n\t]|(^|\s)\/\/|(^|\s)\.[\p{L}_]|^#/u.test(label);

/**
 * Set or remove (text = '') the label of a node, edge, group or panel.
 * Node, group and panel labels are written quoted; edge labels stay bare when
 * they can. Every edge of one statement (`a -> b, c: label`) shares the label.
 */
export function setLabel(source: string, target: Target, text: string, diagram: Diagram = parse(source)): string {
  const decl = findDecl(diagram, target);
  if (!decl) {
    return source;
  }
  const lines = splitLines(source);
  const labelRef = decl.labelRef;
  if (!labelRef) {
    return target.kind === 'node' && text && !decl.ref
      ? declare(source, lines, diagram, [`${target.id} ${quote(text)}`])
      : source;
  }
  if (labelRef.generated) {
    return source;
  }
  const line = lines[labelRef.line];
  const edge = target.kind === 'edge';
  if (!text) {
    if (!labelRef.range) {
      return source;
    }
    let head = line.slice(0, labelRef.range[0]).replace(/\s+$/, '');
    const after = line.slice(labelRef.range[1]);
    if (labelRef.id) {
      head += ' ' + labelRef.id;
    }
    // the colon only introduced the label: drop it too
    if (edge && head.endsWith(':') && !after.trim()) {
      head = head.slice(0, -1).replace(/\s+$/, '');
    }
    lines[labelRef.line] = (head + after).replace(/\s+$/, '');
    return joinLines(lines, source);
  }
  const wasQuoted = !!labelRef.range && /^["']/.test(line.slice(labelRef.range[0]));
  const value =
    (labelRef.id ? labelRef.id + ' ' : '') + (edge && !wasQuoted && bareEdgeLabel(text) ? text : quote(text));
  lines[labelRef.line] = labelRef.range
    ? line.slice(0, labelRef.range[0]) + value + line.slice(labelRef.range[1])
    : line.slice(0, labelRef.at) + (labelRef.colon === false ? ':' : '') + ' ' + value + line.slice(labelRef.at);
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
  diagram: Diagram = parse(source),
): string {
  key = propKey(key);
  const decl = findDecl(diagram, target);
  if (!decl) {
    return source;
  }
  let out = writeProp(source, target, key, value, diagram, decl);
  for (const flag of (REPLACES[key] ?? []).filter((shorthand) => shorthand in decl.props)) {
    out = setProp(out, target, flag, null);
  }
  return out;
}

function writeProp(
  source: string,
  target: Target,
  key: string,
  value: string | null,
  diagram: Diagram,
  decl: NonNullable<ReturnType<typeof findDecl>>,
) {
  const lines = splitLines(source);
  const ref = decl.ref?.generated ? undefined : decl.ref;
  if (!ref) {
    if (value === null || target.kind === 'panel') {
      return source;
    }
    return declare(source, lines, diagram, [`${target.id} [${serializeProps({ [key]: value })}]`]);
  }
  const inline = ref.props ? parseProps(lines[ref.line].slice(ref.props[0] + 1, ref.props[1] - 1)) : {};
  // props written one per line below the statement: edit them there
  const propLines = ref.propLines;
  if (propLines) {
    if (key in propLines) {
      if (value === null) {
        lines.splice(propLines[key], 1);
        // the last prop line of a panel takes the blank line after it along
        if (target.kind === 'panel' && Object.keys(propLines).length === 1 && !lines[propLines[key]]?.trim()) {
          lines.splice(propLines[key], 1);
        }
      } else {
        lines[propLines[key]] = `${indentOf(lines[propLines[key]])}${key}: ${serializeValue(value)}`;
      }
      // an inline copy of the key would now be stale: drop it
      if (key in inline) {
        editInline(lines, ref, target.kind, key, null);
      }
      return joinLines(lines, source);
    }
    if (value !== null && !(key in inline)) {
      const at = Math.max(...Object.values(propLines));
      lines.splice(at + 1, 0, `${indentOf(lines[at])}${key}: ${serializeValue(value)}`);
      return joinLines(lines, source);
    }
  }
  // a panel's props are the first lines of its body
  const panel = target.kind === 'panel' ? diagram.panels.find((each) => each.id === target.id) : undefined;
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
  const keyPattern = new RegExp(`^(export\\s+)?${key.replace(/[-]/g, '\\-')}\\s*:`);
  let depth = 0;
  const lineIndex = lines.findIndex((line) => {
    if (depth === 0 && keyPattern.test(line)) {
      return true;
    }
    for (const brace of blockBraces(lex(line).tokens)) {
      depth = Math.max(0, depth + (brace === '{' ? 1 : -1));
    }
    return false;
  });
  if (lineIndex >= 0) {
    if (value === null) {
      lines.splice(lineIndex, 1);
    } else {
      lines[lineIndex] = `${lines[lineIndex].match(keyPattern)![1] ?? ''}${key}: ${value}`;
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
  diagram: Diagram = parse(source),
): string {
  return editPart(source, panelId, { op: 'set', id: partId, key: 'color', value: tone }, diagram).source;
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
  diagram: Diagram = parse(source),
): { source: string; id?: string } {
  let id: string | undefined;
  const out = editBody(source, panelId, diagram, (kind, decl) => {
    // a value is one line, for a key the part offers
    if (edit.op === 'set') {
      const part = kind.parts?.(decl.data).find((candidate) => candidate.id === edit.id);
      if (/[\r\n]/.test(edit.value ?? '') || !part || (edit.key !== 'color' && !(edit.key in (part.fields ?? {})))) {
        return null;
      }
    }
    const result = kind.editPart?.(decl.body, edit, decl.data);
    id = result?.id;
    return result?.body ?? null;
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
function bracketsReadBack(out: string, panelId: string, edit: PartEdit, id: string | undefined) {
  if (edit.op !== 'set' || edit.key === 'color' || !/[[\]]/.test(edit.value ?? '')) {
    return true;
  }
  const decl = parse(out).panels.find((panel) => panel.id === panelId);
  const part =
    id === undefined
      ? undefined
      : decl &&
        PANELS.get(decl.kind)
          ?.parts?.(decl.data)
          .find((candidate) => candidate.id === id);
  return part?.values?.[edit.key] === edit.value!.trim();
}

/** Finish a panel drag. Prefer the declaration; a purely visual handle uses layout. */
export function writePanelDrag(source: string, diagram: Diagram, id: string, handle: PanelHandle): string {
  const decl = diagram.panels.find((panel) => panel.id === id);
  const override = diagram.layout.panels?.[id];
  const offset = override?.parts?.[handle.part];
  // a refused drop: a handle with `areas` moves data only, so its offset is forgotten
  const keep = () => {
    if (handle.editPosition && handle.areas && override?.parts) {
      delete override.parts[handle.part];
      if (!Object.keys(override.parts).length) {
        delete override.parts;
      }
    }
    return writeLayout(source, diagram.layout, diagram);
  };
  if (offset && handle.editProps && decl?.ref && !decl.ref.generated) {
    const props = handle.editProps(offset);
    if (!props) {
      return writeLayout(source, diagram.layout, diagram);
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
    return keep();
  }
  const [start, end] = decl.lines;
  const lines = splitLines(source);
  const body = lines.slice(start + 1, end);
  const code = body.map((line) => line.slice(0, lex(line).codeEnd));
  // the body starts after the panel's prop lines
  const first = decl.bodyAt !== undefined ? decl.bodyAt - start - 1 : code.findIndex((line) => line.trim());
  if (first < 0) {
    return keep();
  }
  const editable = code.slice(first, first + decl.body.length);
  const edited = handle.editPosition(editable, offset);
  if (!edited) {
    return keep();
  }
  const original = body.slice(first, first + editable.length);
  const written = keepComments(edited, editable, original, '');
  // a comment whose line went away has nowhere to go: refuse the drop rather than lose it
  if (written.filter(hasComment).length !== original.filter(hasComment).length) {
    return keep();
  }
  lines.splice(start + 1 + first, editable.length, ...written);
  // a layout block after the panel moved with the lines it gained or lost
  const layoutBlock = diagram.layoutBlock;
  const shift = layoutBlock && layoutBlock[0] > start ? edited.length - editable.length : 0;
  dropPartEntry(lines, layoutBlock && [layoutBlock[0] + shift, layoutBlock[1] + shift], id, handle.part);
  return joinLines(lines, source);
}

/** removes the layout block's `panel part by …` line, and the block when nothing is left */
function dropPartEntry(lines: string[], block: [number, number] | undefined, panel: string, part: string) {
  if (!block) {
    return;
  }
  const [blockStart, blockEnd] = block;
  const entries = lines.slice(blockStart + 1, blockEnd);
  const keep = entries.filter((line) => {
    const words = line.trim().split(/\s+/);
    return !(words[0] === panel && words[1] === part && words[2] === 'by');
  });
  if (keep.length === entries.length) {
    return;
  }
  if (keep.some((line) => line.trim())) {
    lines.splice(blockStart + 1, entries.length, ...keep);
  } else {
    const from = blockStart > 0 && !lines[blockStart - 1].trim() ? blockStart - 1 : blockStart;
    lines.splice(from, blockEnd - from + 1);
  }
}

/** rewrite a panel's body lines, re-indented like the old ones */
function editBody(
  source: string,
  panelId: string,
  diagram: Diagram,
  rewrite: (kind: PanelKind, decl: PanelDecl) => string[] | null,
) {
  const decl = diagram.panels.find((panel) => panel.id === panelId);
  const kind = decl && PANELS.get(decl.kind);
  // only a block whose body lines map one to one onto the source
  const at = decl?.bodyAt;
  if (!decl?.lines || at === undefined || !kind || decl.failed || decl.ref?.generated) {
    return source;
  }
  const body = rewrite(kind, decl);
  // the body a plugin gets has its comments cut, so a comment in what it hands
  // back came from a value (`a // b`) and would cut that value short: refuse it
  if (!body || body.some((line) => lex(line).codeEnd < line.trimEnd().length)) {
    return source;
  }
  const lines = splitLines(source);
  const indent = innerIndent(lines, decl.lines[0], decl.lines[1]);
  const count = decl.body.length;
  lines.splice(at, count, ...keepComments(body, decl.body, lines.slice(at, at + count), indent));
  return joinLines(lines, source);
}

/**
 * Source lines for an edited panel body. The body a plugin edits has its
 * comments cut (a comment line reads as empty), so each line it kept is
 * written back as it was in the source, comment and all; a changed line keeps
 * the comment of the line it replaced, when the body did not grow or shrink.
 */
function keepComments(next: string[], old: string[], src: string[], indent: string) {
  const used = new Set<number>();
  return next.map((line, i) => {
    let oldIndex = old.findIndex((oldLine, j) => !used.has(j) && oldLine === line);
    if (oldIndex < 0 && next.length === old.length && !used.has(i) && !next.includes(old[i])) {
      oldIndex = i;
    }
    if (oldIndex < 0) {
      return line.trim() ? indent + line : '';
    }
    used.add(oldIndex);
    if (old[oldIndex] === line) {
      return src[oldIndex];
    }
    const tail = src[oldIndex].slice(lex(src[oldIndex]).codeEnd).trim();
    return (line.trim() ? indent + line.trimEnd() : '') + (tail ? (line.trim() ? ' ' : indent) + tail : '');
  });
}

const hasComment = (line: string) => lex(line).codeEnd < line.trimEnd().length;

const indentOf = (line: string) => line.match(/^\s*/)![0];

/** the indentation of the lines between `open` and `close`: the least of them, or one step in from `open` */
function innerIndent(lines: string[], open: number, close: number) {
  const inner = lines.slice(open + 1, close).filter((line) => line.trim());
  return inner.length
    ? inner.map(indentOf).reduce((shortest, indent) => (indent.length < shortest.length ? indent : shortest))
    : indentOf(lines[open]) + '  ';
}

/** Add an edge `from -> to` among the top-level statements, unless one is already there. */
export function addEdge(source: string, edge: { from: string; to: string }, diagram: Diagram = parse(source)): string {
  const { from, to } = edge;
  if (diagram.edges.some((existing) => existing.from === from && existing.to === to)) {
    return source;
  }
  return declare(source, splitLines(source), diagram, [`${from} -> ${to}`]);
}

/**
 * Add a node: `id "label"`, at the end of `group`'s block when there is one,
 * and with an edge `from -> id` when `from` is given. The edge goes inside
 * the group only when `from` is in the same group, so it pulls no node in.
 */
export function addNode(
  source: string,
  node: { id: string; label?: string; from?: string; group?: string },
  diagram: Diagram = parse(source),
): string {
  const { id, label, from, group } = node;
  const decl = id + (label ? ' ' + quote(label) : '');
  const edge = from ? `${from} -> ${id}` : null;
  const lines = splitLines(source);
  const ref = group ? diagram.groups.get(group)?.ref : undefined;
  if (ref && !ref.generated && ref.end !== undefined) {
    if (ref.end === ref.line) {
      const line = lines[ref.line];
      const { tokens } = lex(line);
      const open = tokens.findIndex((token) => token.kind === 'punct' && token.value === '{');
      const close = tokens.findIndex((token, index) => index > open && token.kind === 'punct' && token.value === '}');
      if (open >= 0 && close > open) {
        const at = tokens[close].start;
        const separator = close === open + 1 ? ' ' : ', ';
        lines[ref.line] = line.slice(0, at).trimEnd() + separator + id + ' ' + line.slice(at);
      }
      return declare(source, lines, diagram, edge ? [decl, edge] : [decl]);
    }
    const pad = innerIndent(lines, ref.line, ref.end);
    const inside = edge && diagram.nodes.get(from!)?.group === group;
    lines.splice(ref.end, 0, pad + decl, ...(inside ? [pad + edge] : []));
    const out = joinLines(lines, source);
    return from && !inside ? addEdge(out, { from, to: id }) : out;
  }
  return declare(source, lines, diagram, edge ? [decl, edge] : [decl]);
}

/** Group existing nodes without moving their declarations, props or edges. */
export function groupNodes(
  source: string,
  id: string,
  ids: Iterable<string>,
  diagram: Diagram = parse(source),
): string {
  const members = [...new Set(ids)].filter((key) => diagram.nodes.has(key));
  if (
    members.length < 2 ||
    diagram.groups.has(id) ||
    diagram.nodes.has(id) ||
    diagram.panels.some((panel) => panel.id === id)
  ) {
    return source;
  }
  const group = `group ${id} "Group" { ${members.join(', ')} }`;
  const lines = splitLines(source);
  const parent = diagram.nodes.get(members[0])?.group;
  if (parent && members.every((key) => diagram.nodes.get(key)?.group === parent)) {
    const ref = diagram.groups.get(parent)?.ref;
    if (ref && !ref.generated && ref.end !== undefined && ref.end > ref.line) {
      lines.splice(ref.end, 0, innerIndent(lines, ref.line, ref.end) + group);
      return joinLines(lines, source);
    }
  }
  lines.splice(lines.length - Number(lines.at(-1) === ''), 0, group);
  return joinLines(lines, source);
}

/** `lines` without the inclusive ranges, and without a blank line the cut leaves doubled */
function cutLines(lines: string[], ranges: [number, number][], replace = new Map<number, string[]>()) {
  const drop = new Set<number>();
  for (const [first, last] of ranges) {
    for (let i = first; i <= last; i++) {
      drop.add(i);
    }
  }
  const out: string[] = [];
  lines.forEach((line, i) => {
    const replacement = replace.get(i);
    if (replacement) {
      return void out.push(...replacement);
    }
    if (drop.has(i)) {
      return;
    }
    if (!line.trim() && drop.has(i - 1) && (!out.length || !out[out.length - 1].trim())) {
      return;
    }
    out.push(line);
  });
  return out;
}

/** takes a removed node or group out of the `align` lines; true when one changed */
function dropAlign(overrides: LayoutOverrides, id: string) {
  if (!overrides.aligns?.some((align) => align.ids.includes(id))) {
    return false;
  }
  overrides.aligns = overrides.aligns
    .map((align) => ({ ...align, ids: align.ids.filter((member) => member !== id) }))
    .filter((align) => align.ids.length > 1);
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
export function removeElement(source: string, target: Target, diagram: Diagram = parse(source)): string {
  const lines = splitLines(source);
  const ranges: [number, number][] = [];
  const replace = new Map<number, string[]>();
  const props = (ref: SourceRef) => {
    for (const line of Object.values(ref.propLines ?? {})) {
      ranges.push([line, line]);
    }
  };
  const othersOn = (line: number, skip: (edge: EdgeDecl) => boolean) =>
    diagram.edges.some((edge) => edge.ref?.line === line && !skip(edge));
  /** something other than `self` is declared on `line`: cutting the line would lose it */
  const occupied = (line: number, self: NodeDecl | GroupDecl | EdgeDecl) =>
    [...diagram.nodes.values(), ...diagram.groups.values(), ...diagram.edges].some(
      (element) => element !== self && element.ref?.line === line,
    );
  const finish = (cleanLayout: (overrides: LayoutOverrides) => boolean) => {
    let out = joinLines(cutLines(lines, ranges, replace), source);
    const nextDiagram = parse(out);
    const overrides = structuredClone(nextDiagram.layout);
    if (cleanLayout(overrides)) {
      out = writeLayout(out, overrides, nextDiagram);
    }
    return out;
  };
  switch (target.kind) {
    case 'edge': {
      const edge = diagram.edges.find((candidate) => candidate.key === target.id);
      // `a "A" -> b` also declares a: cutting the line would lose its label
      if (!edge?.ref || edge.ref.generated || occupied(edge.ref.line, edge)) {
        return source;
      }
      ranges.push([edge.ref.line, edge.ref.line]);
      props(edge.ref);
      return finish((overrides) => !!overrides.edges[edge.key] && delete overrides.edges[edge.key]);
    }
    case 'node': {
      const node = diagram.nodes.get(target.id);
      if (!node) {
        return source;
      }
      const touches = (edge: EdgeDecl) => edge.from === node.id || edge.to === node.id;
      const edgeLines = new Set<number>();
      for (const edge of diagram.edges.filter(touches)) {
        if (!edge.ref || edge.ref.generated) {
          return source;
        }
        edgeLines.add(edge.ref.line);
        props(edge.ref);
      }
      for (const edgeLine of edgeLines) {
        if (othersOn(edgeLine, touches)) {
          return source;
        }
        ranges.push([edgeLine, edgeLine]);
      }
      if (node.ref && !edgeLines.has(node.ref.line)) {
        const line = node.ref.line;
        if (node.ref.generated || occupied(line, node)) {
          return source;
        }
        ranges.push(node.bodyLines ? [line, Math.max(line, node.bodyLines[1])] : [line, line]);
        props(node.ref);
      }
      const probe = parse(joinLines(cutLines(lines, ranges), source));
      // declared somewhere else too (`a` and later `a [red]`): not something one cut removes
      if (probe.nodes.has(node.id)) {
        return source;
      }
      // the other ends those edges alone declared keep a line of their own, where the edge was
      for (const edgeLine of edgeLines) {
        const keep = diagram.edges
          .filter((edge) => edge.ref?.line === edgeLine)
          .flatMap((edge) => [edge.from, edge.to])
          .filter((end, index, all) => end !== node.id && !probe.nodes.has(end) && all.indexOf(end) === index);
        if (keep.length) {
          replace.set(
            edgeLine,
            keep.map((end) => indentOf(lines[edgeLine]) + end),
          );
        }
      }
      return finish((overrides) => {
        let changed = node.id in overrides.nodes;
        delete overrides.nodes[node.id];
        for (const edge of diagram.edges) {
          if (touches(edge) && overrides.edges[edge.key]) {
            changed = delete overrides.edges[edge.key];
          }
        }
        if (overrides.ranks?.some((rank) => rank.includes(node.id))) {
          overrides.ranks = overrides.ranks
            .map((rank) => rank.filter((member) => member !== node.id))
            .filter((rank) => rank.length > 1);
          changed = true;
        }
        return dropAlign(overrides, node.id) || changed;
      });
    }
    case 'group': {
      const group = diagram.groups.get(target.id);
      const ref = group?.ref;
      if (!ref || ref.generated || ref.end === undefined || occupied(ref.line, group)) {
        return source;
      }
      if (ref.end === ref.line) {
        const probe = parse(joinLines(cutLines(lines, [[ref.line, ref.line]]), source));
        const keep = [...diagram.nodes.values()]
          .filter((node) => node.group === group.id && (group.parent || !probe.nodes.has(node.id)))
          .map((node) => node.id);
        if (keep.length) {
          replace.set(ref.line, [indentOf(lines[ref.line]) + keep.join(', ')]);
        }
        ranges.push([ref.line, ref.line]);
        props(ref);
        return finish((output) => dropAlign(output, group.id));
      }
      const inner = lines.slice(ref.line + 1, ref.end);
      const dedent = Math.max(0, innerIndent(lines, ref.line, ref.end).length - indentOf(lines[ref.line]).length);
      inner.forEach((line, i) => {
        const cut = Math.min(dedent, indentOf(line).length);
        if (cut) {
          replace.set(ref.line + 1 + i, [line.slice(cut)]);
        }
      });
      ranges.push([ref.line, ref.line], [ref.end, ref.end]);
      props(ref);
      return finish((overrides) => dropAlign(overrides, group.id));
    }
    case 'panel': {
      const panel = diagram.panels.find((candidate) => candidate.id === target.id);
      if (!panel?.lines || panel.ref?.generated) {
        return source;
      }
      ranges.push(panel.lines);
      return finish((overrides) => !!overrides.panels?.[panel.id] && delete overrides.panels[panel.id]);
    }
  }
}
