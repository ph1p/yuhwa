/**
 * `align`: the layout block's `align [side] a b c` lines and the `align` prop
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
  const side = ALIGN_SIDES.find((x) => x === words[0]);
  return side ? [side, words.slice(1)] : ['center', words];
}

/**
 * Whether a layout line lists ids (`rank a b c`, `align left a b`) rather
 * than placing a node that happens to be called `rank` or `align`.
 */
export function listsIds(head: string | undefined, next: string | undefined): boolean {
  return (head === 'rank' || head === 'align') && next !== 'at' && next !== 'size';
}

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
export function alignProps(d: Diagram): AlignProp[] {
  const out: AlignProp[] = [];
  const decls = [
    ...[...d.nodes.values()].map((n) => [n, false] as const),
    ...[...d.groups.values()].map((g) => [g, true] as const),
  ];
  for (const [decl, group] of decls) {
    const value = effectiveProps(d, decl).align?.trim();
    if (value) {
      const [side, rest] = alignSide(value.split(/\s+/));
      out.push({ decl, group, value, side, rest });
    }
  }
  return out;
}

/**
 * Every `align` set: the layout block's lines plus the props. `align: [side] id`
 * lines a node or group up with that id; a group's lone `align: side` lines up
 * its own members without moving them to another rank (`within`). Sets on the
 * same side that share an id become one set; member sets stay on their own.
 */
export function alignSets(d: Diagram): Align[] {
  const sets = [...(d.layout.aligns ?? [])];
  const props = alignProps(d);
  const members = new Map<string, string[]>();
  if (props.some((p) => p.group && !p.rest.length)) {
    const add = (g: string | undefined, id: string) => g && (members.get(g)?.push(id) ?? members.set(g, [id]));
    d.nodes.forEach((n) => add(n.group, n.id));
    d.groups.forEach((g) => add(g.parent, g.id));
  }
  const out: Align[] = [];
  for (const { decl, group, side, rest } of props) {
    if (rest[0]) {
      sets.push({ side, ids: [decl.id, rest[0]] });
    } else if (group && (members.get(decl.id)?.length ?? 0) > 1) {
      out.push({ side, ids: members.get(decl.id)!, within: decl.id });
    }
  }
  for (const s of sets) {
    const joined = out.filter((o) => !o.within && o.side === s.side && o.ids.some((x) => s.ids.includes(x)));
    const ids = new Set([...joined.flatMap((o) => o.ids), ...s.ids]);
    out.splice(0, out.length, ...out.filter((o) => !joined.includes(o)), { side: s.side, ids: [...ids] });
  }
  return out;
}
