import type { PanelHandle } from '../../plugin.ts';
import { CHILD_RE, EVOLVE_RE, FORCE_RE, NODE_RE, NOTE_RE, type Wardley, type WLink, type WNode } from './parse.ts';
import { replaceGroups } from '../shared.ts';

/** a coordinate as written: clamped to 0..1, three decimals at most */
export const round = (value: number): number => Number(Math.min(1, Math.max(0, value)).toFixed(3));

/** a 0..1 value from a field, or NaN */
export const unitOf = (value: string | null): number =>
  value !== null && /^-?\d*\.?\d+$/.test(value) ? Number(value) : NaN;

/** a name as the body writes it: quoted when the bare form would not read back */
export const nameTok = (name: string): string =>
  /^[\w .,()&/!?'-]+$/.test(name) && !name.includes('->') ? name : `"${name}"`;

/** a free text (note, force) as written: quoted when it holds ` at ` or starts with a quote */
export const textTok = (text: string): string => (/\sat\s|^"/i.test(text) ? `"${text.replace(/"/g, "'")}"` : text);

/** a copy of `body` with line `i` set */
export const withLine = (body: string[], i: number, line: string): string[] =>
  body.map((existing, index) => (index === i ? line : existing));

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
export function spliced(body: string[], i: number, drop: number, ...add: string[]): string[] {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

/** write a component's new place into its line, keeping everything else */
export function moveNode(body: string[], node: WNode, vis: number, evo: number): string[] | null {
  const line = body[node.line];
  const out =
    line === undefined
      ? null
      : node.pipeline
        ? replaceGroups(line, CHILD_RE, () => ({ 2: `${round(evo)}` }))
        : replaceGroups(line, NODE_RE, () => ({ 3: `${round(vis)}`, 4: `${round(evo)}` }));
  return out === null ? null : withLine(body, node.line, out);
}

/** write a note's or force's new place: its trailing `at v e` */
export function moveAt(
  body: string[],
  i: number,
  re: RegExp,
  group: number,
  vis: number,
  evo: number,
): string[] | null {
  const line = body[i];
  const out =
    line === undefined
      ? null
      : replaceGroups(line, re, () => ({ [group]: `${round(vis)}`, [group + 1]: `${round(evo)}` }));
  return out === null ? null : withLine(body, i, out);
}

/** write where an `evolve` line points */
export function moveEvolve(body: string[], i: number, evo: number): string[] | null {
  const out = body[i] === undefined ? null : replaceGroups(body[i], EVOLVE_RE, () => ({ 2: `${round(evo)}` }));
  return out === null ? null : withLine(body, i, out);
}

/** the drag handles beyond components: evolve ghosts, notes and forces */
export function extraHandles(
  data: Wardley,
  layout: {
    W: number;
    H: number;
    notePos: { x: number; y: number }[];
    forcePos: { x: number; y: number }[];
    evolved: { x: number; y: number }[];
  },
  ox: number,
  oy: number,
): PanelHandle[] {
  return [
    ...data.evolves.map((evolve, k): PanelHandle => ({
      part: evolve.id,
      x: ox + layout.evolved[k].x,
      y: oy + layout.evolved[k].y,
      axis: 'x',
      title: `move where ${evolve.name} evolves to`,
      editPosition: (body, offset) => moveEvolve(body, evolve.line, evolve.evo + offset.x / layout.W),
    })),
    ...data.notes.map((note, k): PanelHandle => ({
      part: note.id,
      x: ox + layout.notePos[k].x,
      y: oy + layout.notePos[k].y,
      title: 'move note',
      editPosition: (body, offset) =>
        moveAt(body, note.line, NOTE_RE, 2, note.vis - offset.y / layout.H, note.evo + offset.x / layout.W),
    })),
    ...data.forces.map((force, k): PanelHandle => ({
      part: force.id,
      x: ox + layout.forcePos[k].x,
      y: oy + layout.forcePos[k].y,
      title: `move ${force.kind}`,
      editPosition: (body, offset) =>
        moveAt(body, force.line, FORCE_RE, 3, force.vis - offset.y / layout.H, force.evo + offset.x / layout.W),
    })),
  ];
}

export const LINK_STYLES: readonly ['line', 'dashed', 'flow', 'flow back', 'flow both'] = [
  'line',
  'dashed',
  'flow',
  'flow back',
  'flow both',
];
export const LINK_OPS: Record<(typeof LINK_STYLES)[number], string> = {
  line: '->',
  dashed: '->',
  flow: '+>',
  'flow back': '+<',
  'flow both': '+<>',
};
export const styleOf = (link: WLink): (typeof LINK_STYLES)[number] =>
  link.dashed
    ? 'dashed'
    : link.arrow === 'to'
      ? 'flow'
      : link.arrow === 'from'
        ? 'flow back'
        : link.arrow === 'both'
          ? 'flow both'
          : 'line';

/** link part ids: `From -> To`, numbered when the same pair is linked twice */
export function linkIds(data: Wardley): string[] {
  const seen = new Map<string, number>();
  return data.links.map((link) => {
    const base = `${link.from} -> ${link.to}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count > 1 ? `${base} #${count}` : base;
  });
}

export const annotationId = (k: number): string => `annotation ${k + 1}`;
