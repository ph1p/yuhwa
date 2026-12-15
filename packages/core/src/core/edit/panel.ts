import type { Diagram, PanelDecl, PanelHandle, PartEdit, Point } from '../types.ts';
import type { PanelEditing } from '../plugin.ts';
import { parse } from '../parse.ts';
import { PANELS } from '../registry.ts';
import { editingFor, editingOf } from './editing.ts';
import { lex } from '../lex.ts';
import { writeLayout } from './layout.ts';
import { setProp } from './props.ts';
import { innerIndent, joinLines, splitLines } from './text.ts';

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
        editingFor(decl.kind)
          ?.parts?.(decl.data)
          .find((candidate) => candidate.id === id);
  return part?.values?.[edit.key] === edit.value!.trim();
}

/** Finish a panel drag. Prefer the declaration; a purely visual handle uses layout. */
export function writePanelDrag(source: string, diagram: Diagram, id: string, handle: PanelHandle): string {
  const override = diagram.layout.panels?.[id];
  const offset = override?.parts?.[handle.part];
  const written = offset && writePanelDrop(source, diagram, id, handle, offset);
  if (written !== undefined) {
    return written;
  }
  // a refused drop: a handle with `areas` moves data only, so its offset is forgotten
  if (handle.editPosition && handle.areas && override?.parts) {
    delete override.parts[handle.part];
    if (!Object.keys(override.parts).length) {
      delete override.parts;
    }
  }
  return writeLayout(source, diagram.layout, diagram);
}

/**
 * Write a part's drop by `offset` into the panel's props or body, and forget
 * the part's saved offset in the same file. Undefined when the drop cannot be
 * written there: it stays an offset in `layout { }`.
 */
export function writePanelDrop(
  source: string,
  diagram: Diagram,
  id: string,
  handle: PanelHandle,
  offset: Point,
): string | undefined {
  const decl = diagram.panels.find((panel) => panel.id === id);
  if (handle.editProps && decl?.ref && !decl.ref.generated) {
    const props = handle.editProps(offset);
    if (!props) {
      return undefined;
    }
    let out = source;
    for (const [key, value] of Object.entries(props)) {
      out = setProp(out, { kind: 'panel', id }, key, value);
    }
    return dropPartOffset(out, parse(out), id, handle.part);
  }
  if (!handle.editPosition || !decl?.lines || decl.ref?.generated) {
    return undefined;
  }
  const [start, end] = decl.lines;
  const lines = splitLines(source);
  const body = lines.slice(start + 1, end);
  const code = body.map((line) => line.slice(0, lex(line).codeEnd));
  // the body starts after the panel's prop lines
  const first = decl.bodyAt !== undefined ? decl.bodyAt - start - 1 : code.findIndex((line) => line.trim());
  if (first < 0) {
    return undefined;
  }
  const editable = code.slice(first, first + decl.body.length);
  const edited = handle.editPosition(editable, offset);
  if (!edited) {
    return undefined;
  }
  const original = body.slice(first, first + editable.length);
  const written = keepComments(edited, editable, original, '');
  // a comment whose line went away has nowhere to go: refuse the drop rather than lose it
  if (written.filter(hasComment).length !== original.filter(hasComment).length) {
    return undefined;
  }
  lines.splice(start + 1 + first, editable.length, ...written);
  // a layout block after the panel moved with the lines it gained or lost
  const layoutBlock = diagram.layoutBlock;
  const shift = layoutBlock && layoutBlock[0] > start ? edited.length - editable.length : 0;
  dropPartEntry(lines, layoutBlock && [layoutBlock[0] + shift, layoutBlock[1] + shift], id, handle.part);
  return joinLines(lines, source);
}

/** Remove a panel part's saved offset (`<panel> <part> by …`) from the source's `layout { }` block. */
export function dropPartOffset(source: string, diagram: Diagram, id: string, part: string): string {
  const lines = splitLines(source);
  dropPartEntry(lines, diagram.layoutBlock, id, part);
  return joinLines(lines, source);
}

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
  rewrite: (kind: PanelEditing, decl: PanelDecl) => string[] | null,
) {
  const decl = diagram.panels.find((panel) => panel.id === panelId);
  const kind = decl && PANELS.get(decl.kind);
  // only a block whose body lines map one to one onto the source
  const at = decl?.bodyAt;
  if (!decl?.lines || at === undefined || !kind || decl.failed || decl.ref?.generated) {
    return source;
  }
  const body = rewrite(editingOf(kind), decl);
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
