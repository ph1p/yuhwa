/**
 * `align`: the layout block's `align side: a, b, c` lines and the `align` prop
 * on nodes and groups. Parse, lint, layout and the language server all read
 * them through here, so the warnings describe what the layout does.
 */
import type { Align, AlignSide, Diagram, GroupDecl, NodeDecl } from './types.ts';
import { effectiveProps } from './style.ts';

export const ALIGN_SIDES: AlignSide[] = ['center', 'left', 'right', 'top', 'bottom'];

/** `[center|left|right|top|bottom]`, for warnings and help */
export const ALIGN_SIDES_HINT: string = `[${ALIGN_SIDES.join('|')}]`;

/** `[side] ids...` as written after `align`: the side (default `center`) and the rest */
export function alignSide(words: string[]): [AlignSide, string[]] {
  const side = ALIGN_SIDES.find((candidate) => candidate === words[0]);
  return side ? [side, words.slice(1)] : ['center', words];
}

/** a layout line that lists ids: `rank: a, b, c`, `align: a, b`, `align left: a, b` */
export const LIST_LINE: RegExp = /^\s*(rank|align)(?:\s+(\S+?))?\s*:\s*(.*)$/;

export interface AlignProp {
  decl: NodeDecl | GroupDecl;
  group: boolean;
  /** the prop as written, trimmed */
  value: string;
  side: AlignSide;
  /** the words after the side: the id to line up with, if any */
  rest: string[];
}

/** every node and group with an `align` prop, its own or from a class */
export function alignProps(diagram: Diagram): AlignProp[] {
  const result: AlignProp[] = [];
  const decls = [
    ...[...diagram.nodes.values()].map((node) => [node, false] as const),
    ...[...diagram.groups.values()].map((group) => [group, true] as const),
  ];
  for (const [decl, group] of decls) {
    const value = effectiveProps(diagram, decl).align?.trim();
    if (value) {
      const [side, rest] = alignSide(value.split(/\s+/));
      result.push({ decl, group, value, side, rest });
    }
  }
  return result;
}

/**
 * Every `align` set: the layout block's lines plus the props. `align: [side] id`
 * lines a node or group up with that id; a group's lone `align: side` lines up
 * its own members without moving them to another rank (`within`). Sets on the
 * same side that share an id become one set; member sets stay on their own.
 */
export function alignSets(diagram: Diagram): Align[] {
  const sets = [...(diagram.layout.aligns ?? [])];
  const props = alignProps(diagram);
  const members = new Map<string, string[]>();
  if (props.some((prop) => prop.group && !prop.rest.length)) {
    const add = (groupId: string | undefined, id: string) =>
      groupId && (members.get(groupId)?.push(id) ?? members.set(groupId, [id]));
    diagram.nodes.forEach((node) => add(node.group, node.id));
    diagram.groups.forEach((group) => add(group.parent, group.id));
  }
  const result: Align[] = [];
  for (const { decl, group, side, rest } of props) {
    if (rest[0]) {
      sets.push({ side, ids: [decl.id, rest[0]] });
    } else if (group && (members.get(decl.id)?.length ?? 0) > 1) {
      result.push({ side, ids: members.get(decl.id)!, within: decl.id });
    }
  }
  for (const set of sets) {
    const joined = result.filter(
      (other) => !other.within && other.side === set.side && other.ids.some((id) => set.ids.includes(id)),
    );
    const ids = new Set([...joined.flatMap((other) => other.ids), ...set.ids]);
    result.splice(0, result.length, ...result.filter((other) => !joined.includes(other)), {
      side: set.side,
      ids: [...ids],
    });
  }
  return result;
}
