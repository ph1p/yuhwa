import type { Diagram, Props, SourceRef } from '../types.ts';
import { parse } from '../parse.ts';
import { blockBraces, lex, parseProps, propKey, serializeProps, serializeValue } from '../lex.ts';
import { declare, indentOf, joinLines, quote, splitLines, type Target } from './text.ts';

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
/** Set (or with null, remove) several props of one element, in order. */
export function setProps(source: string, target: Target, props: Record<string, string | null>): string {
  let out = source;
  for (const [key, value] of Object.entries(props)) {
    out = setProp(out, target, key, value);
  }
  return out;
}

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
