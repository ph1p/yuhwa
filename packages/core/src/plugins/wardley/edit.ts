/** Wardley map edits: the parts an editor lists and the body changes it asks for. */
import type { PanelHandle, PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { serializeProps, setTrailingProp, splitTrailingProps, unquote } from '../../plugin.ts';
import {
  ANNOTATION_RE,
  CHILD_RE,
  DECORATORS,
  EVOLVE_RE,
  FORCE_RE,
  LINK_RE,
  NODE_RE,
  NOTE_RE,
  nodeProps,
  PIPELINE_RE,
  parseWardley,
  readStages,
  STAGES,
  type Note,
  type Wardley,
  type WLink,
  type WNode,
} from './parse.ts';
import { padOf, replaceGroups } from '../shared.ts';

/** a coordinate as written: clamped to 0..1, three decimals at most */
const round = (value: number) => Number(Math.min(1, Math.max(0, value)).toFixed(3));

/** a 0..1 value from a field, or NaN */
const unitOf = (value: string | null) => (value !== null && /^-?\d*\.?\d+$/.test(value) ? Number(value) : NaN);

/** a name as the body writes it: quoted when the bare form would not read back */
const nameTok = (name: string) => (/^[\w .,()&/!?'-]+$/.test(name) && !name.includes('->') ? name : `"${name}"`);

/** a free text (note, force) as written: quoted when it holds ` at ` or starts with a quote */
const textTok = (text: string) => (/\sat\s|^"/i.test(text) ? `"${text.replace(/"/g, "'")}"` : text);

/** a copy of `body` with line `i` set */
const withLine = (body: string[], i: number, line: string) =>
  body.map((existing, index) => (index === i ? line : existing));

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]): string[] {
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
function moveAt(body: string[], i: number, re: RegExp, group: number, vis: number, evo: number): string[] | null {
  const line = body[i];
  const out =
    line === undefined
      ? null
      : replaceGroups(line, re, () => ({ [group]: `${round(vis)}`, [group + 1]: `${round(evo)}` }));
  return out === null ? null : withLine(body, i, out);
}

/** write where an `evolve` line points */
function moveEvolve(body: string[], i: number, evo: number): string[] | null {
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

const LINK_STYLES = ['line', 'dashed', 'flow', 'flow back', 'flow both'] as const;
const LINK_OPS: Record<(typeof LINK_STYLES)[number], string> = {
  line: '->',
  dashed: '->',
  flow: '+>',
  'flow back': '+<',
  'flow both': '+<>',
};
const styleOf = (link: WLink) =>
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
function linkIds(data: Wardley): string[] {
  const seen = new Map<string, number>();
  return data.links.map((link) => {
    const base = `${link.from} -> ${link.to}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count > 1 ? `${base} #${count}` : base;
  });
}

const annotationId = (k: number) => `annotation ${k + 1}`;

/** the classic stages as an `evolution` line would write them */
const CLASSIC = STAGES.map((stage, k) => (k < STAGES.length - 1 ? `${stage.label}@${stage.end}` : stage.label)).join(
  ' -> ',
);

/** the map's parts: its stages, then components, links, notes, forces and annotations */
export function wardleyParts(data: Wardley): PanelPart[] {
  const out: PanelPart[] = [
    {
      id: 'evolution',
      label: `stages: ${data.stages.map((stage) => stage.label).join(' → ')}`,
      kind: 'map',
      color: false,
      fields: { stages: 'text' },
      values: { stages: data.stagesText ?? CLASSIC },
    },
  ];
  const evolveOf = new Map(data.evolves.map((evolve) => [evolve.name, evolve.evo]));
  const piped = new Set(data.pipelines.map((pipeline) => pipeline.parent));
  for (const node of data.nodes) {
    const anchor = node.kind === 'anchor';
    const child = !!node.pipeline;
    const open = data.pipelines.some((pipeline) => pipeline.parent === node.name && !pipeline.span);
    out.push({
      id: node.id,
      label: child ? `${node.pipeline} › ${node.name}` : node.name,
      kind: anchor ? 'anchors' : 'components',
      tone: node.tone,
      fields: {
        text: 'text',
        ...(child ? {} : { type: ['anchor', 'component'] as const, visibility: 'number' as const }),
        evolution: 'number',
        ...(anchor ? {} : { evolve: 'number' as const }),
        ...(anchor ? {} : Object.fromEntries(DECORATORS.map((decorator) => [decorator, 'flag' as const]))),
        ...(anchor || child ? {} : { pipeline: 'flag' as const }),
      },
      values: {
        text: node.name,
        type: node.kind,
        visibility: `${node.vis}`,
        evolution: `${node.evo}`,
        ...(evolveOf.has(node.name) ? { evolve: `${evolveOf.get(node.name)}` } : {}),
        ...Object.fromEntries(node.decorators.map((decorator) => [decorator, 'true'])),
        ...(piped.has(node.name) ? { pipeline: 'true' } : {}),
      },
      actions: open ? ['add', 'remove'] : ['remove'],
      ...(open ? { adds: 'component' } : {}),
    });
  }
  const ids = linkIds(data);
  data.links.forEach((link, k) =>
    out.push({
      id: ids[k],
      label: `${link.from} → ${link.to}`,
      kind: 'links',
      color: false,
      fields: { style: LINK_STYLES, label: 'text' },
      values: { style: styleOf(link), ...(link.label ? { label: link.label } : {}) },
      actions: ['remove'],
    }),
  );
  const at = (note: Note, kind: string, extra: PanelPart['fields'] = {}, vals = {}): PanelPart => ({
    id: note.id,
    label: note.text,
    kind,
    color: false,
    fields: { text: 'text', ...extra, visibility: 'number', evolution: 'number' },
    values: { text: note.text, ...vals, visibility: `${note.vis}`, evolution: `${note.evo}` },
    actions: ['remove'],
  });
  out.push(...data.notes.map((note) => at(note, 'notes')));
  out.push(
    ...data.forces.map((force) =>
      at(force, 'forces', { direction: ['accelerator', 'deaccelerator'] }, { direction: force.kind }),
    ),
  );
  data.annotations.forEach((annotation, k) =>
    out.push({
      id: annotationId(k),
      label: `${annotation.n}. ${annotation.text}`,
      kind: 'annotations',
      color: false,
      fields: { text: 'text' },
      values: { text: annotation.text },
      actions: ['remove'],
    }),
  );
  return out;
}

/** a name no component has yet: `New component`, `New component 2`, … */
function freshName(data: Wardley): string {
  const names = new Set(data.nodes.map((node) => node.name));
  let name = 'New component';
  for (let k = 2; names.has(name); k++) {
    name = `New component ${k}`;
  }
  return name;
}

/** the part id `name` has once `body` is read again */
const idIn = (body: string[], name: string) =>
  parseWardley(body, () => {}).nodes.find((node) => node.name === name)?.id;

/** the lines that go with a component: its own, its pipeline and children, links and evolves */
function linesOf(data: Wardley, node: WNode, withPipeline = true): Set<number> {
  const names = new Set([node.name]);
  const lines = new Set([node.line]);
  if (withPipeline) {
    for (const pipeline of data.pipelines.filter((candidate) => candidate.parent === node.name)) {
      lines.add(pipeline.line);
    }
    for (const child of data.nodes.filter((candidate) => candidate.pipeline === node.name)) {
      names.add(child.name);
      lines.add(child.line);
    }
  }
  for (const link of data.links) {
    if (names.has(link.from) || names.has(link.to)) {
      lines.add(link.line);
    }
  }
  for (const evolve of data.evolves) {
    if (names.has(evolve.name)) {
      lines.add(evolve.line);
    }
  }
  return lines;
}

/** a component's line with one decorator added or dropped; `market Name` turns into `component Name` */
function withDecorator(line: string, node: WNode, decorator: string, on: boolean): string | null {
  const re = node.pipeline ? CHILD_RE : NODE_RE;
  const restGroup = node.pipeline ? 3 : 5;
  return (
    replaceGroups(line, re, (match) => {
      const [, props] = splitTrailingProps(match[restGroup].trim(), nodeProps);
      delete props[decorator];
      const next: Record<string, string> = on ? { [decorator]: 'true', ...props } : props;
      const serialized = serializeProps(next);
      const rest = serialized ? `[${serialized}]` : '';
      // the rest starts after the blanks the place leaves, which are none when it was empty
      const subs: Record<number, string> = { [restGroup]: match[restGroup] || !rest ? rest : ` ${rest}` };
      // the keyword form of a market has no decorator to drop
      if (!node.pipeline && decorator === 'market' && !on && match[1].toLowerCase() === 'market') {
        subs[1] = 'component';
      }
      return subs;
    })?.trimEnd() ?? null
  );
}

/** every line naming `from` (links, evolves, pipelines) renamed to `to` */
function renameRefs(body: string[], data: Wardley, from: string, to: string): string[] {
  const out = [...body];
  const token = nameTok(to);
  const swap = (i: number, re: RegExp, groups: number[]) => {
    const replaced = replaceGroups(out[i], re, (match) =>
      Object.fromEntries(
        groups
          .filter((group) => match[group] !== undefined && unquote(match[group]) === from)
          .map((group) => [group, token]),
      ),
    );
    if (replaced !== null) {
      out[i] = replaced;
    }
  };
  for (const link of data.links) {
    swap(link.line, LINK_RE, [1, 4]);
  }
  for (const evolve of data.evolves) {
    swap(evolve.line, EVOLVE_RE, [1]);
  }
  for (const pipeline of data.pipelines) {
    swap(pipeline.line, PIPELINE_RE, [1]);
  }
  return out;
}

/** an edit to a component or anchor */
function editNode(body: string[], edit: PartEdit, data: Wardley, node: WNode): PartChange | null {
  const line = body[node.line];
  if (edit.op === 'remove') {
    const drop = linesOf(data, node);
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op === 'add') {
    // a new component at the end of an open pipeline
    const pipeline = data.pipelines.find((kid) => kid.parent === node.name && !kid.span);
    if (!pipeline) {
      return null;
    }
    const kids = data.nodes.filter((kid) => kid.pipeline === node.name);
    const after = kids.length ? Math.max(...kids.map((kid) => kid.line)) : pipeline.line;
    const pad = kids.length ? padOf(body[kids[0].line]) : `${padOf(body[pipeline.line])}  `;
    const name = freshName(data);
    const evo = round(kids.length ? Math.min(1, Math.max(...kids.map((kid) => kid.evo)) + 0.1) : node.evo);
    const next = spliced(body, after + 1, 0, `${pad}component ${nameTok(name)} at ${evo}`);
    return { body: next, id: idIn(next, name) };
  }
  if (edit.op !== 'set' || line === undefined) {
    return null;
  }
  const value = edit.value?.trim() || null;
  const keep = (next: string[] | null): PartChange | null => (next ? { body: next, id: node.id } : null);
  const set = (out: string | null) => (out === null || out === line ? null : keep(withLine(body, node.line, out)));
  switch (edit.key) {
    case 'color':
      return set(setTrailingProp(line, 'color', value, nodeProps));
    case 'text': {
      if (!value || value.includes('"') || value === node.name || data.nodes.some((other) => other.name === value)) {
        return null;
      }
      const out = replaceGroups(line, node.pipeline ? CHILD_RE : NODE_RE, () => ({
        [node.pipeline ? 1 : 2]: nameTok(value),
      }));
      if (out === null) {
        return null;
      }
      const next = renameRefs(withLine(body, node.line, out), data, node.name, value);
      return { body: next, id: idIn(next, value) };
    }
    case 'type':
      if (node.pipeline || (value !== 'anchor' && value !== 'component')) {
        return null;
      }
      return set(replaceGroups(line, NODE_RE, () => ({ 1: value })));
    case 'visibility':
    case 'evolution': {
      const amount = unitOf(value);
      if (!(amount >= 0 && amount <= 1)) {
        return null;
      }
      return keep(
        moveNode(
          body,
          node,
          edit.key === 'visibility' ? amount : node.vis,
          edit.key === 'evolution' ? amount : node.evo,
        ),
      );
    }
    case 'evolve': {
      const lines = data.evolves.filter((evolve) => evolve.name === node.name).map((evolve) => evolve.line);
      if (value === null) {
        return lines.length ? keep(body.filter((_, i) => !lines.includes(i))) : null;
      }
      const amount = unitOf(value);
      if (!(amount >= 0 && amount <= 1)) {
        return null;
      }
      if (lines.length) {
        return keep(moveEvolve(body, lines[0], amount));
      }
      // after the last evolve line, else at the end
      const after = data.evolves.length ? Math.max(...data.evolves.map((evolve) => evolve.line)) + 1 : body.length;
      return keep(spliced(body, after, 0, `evolve ${nameTok(node.name)} to ${round(amount)}`));
    }
    case 'pipeline': {
      if (node.pipeline || node.kind === 'anchor') {
        return null;
      }
      const has = data.pipelines.filter((pipeline) => pipeline.parent === node.name);
      if (value) {
        return has.length
          ? null
          : keep(spliced(body, node.line + 1, 0, `${padOf(line)}pipeline ${nameTok(node.name)}`));
      }
      if (!has.length) {
        return null;
      }
      // the pipeline line, its children and their links go; the component stays
      const all = linesOf(data, node);
      const own = linesOf(data, node, false);
      return keep(body.filter((_, i) => !all.has(i) || own.has(i)));
    }
    default:
      if ((DECORATORS as readonly string[]).includes(edit.key) && node.kind !== 'anchor') {
        return set(withDecorator(line, node, edit.key, !!value));
      }
      return null;
  }
}

/** an edit to a link: its style or label, or removing it */
function editLink(body: string[], edit: PartEdit, link: WLink, id: string): PartChange | null {
  const line = body[link.line];
  if (edit.op === 'remove') {
    return { body: spliced(body, link.line, 1) };
  }
  if (edit.op !== 'set' || line === undefined) {
    return null;
  }
  const match = line.trim().match(LINK_RE);
  if (!match?.indices) {
    return null;
  }
  const value = edit.value?.trim() || null;
  let style = styleOf(link) as (typeof LINK_STYLES)[number];
  let label = link.label ?? null;
  if (edit.key === 'style') {
    if (!value || !(LINK_STYLES as readonly string[]).includes(value)) {
      return null;
    }
    style = value as typeof style;
  } else if (edit.key === 'label') {
    label = value;
  } else {
    return null;
  }
  const trimmed = line.trim();
  const span = (group: number) => trimmed.slice(match.indices![group]![0], match.indices![group]![1]);
  const from = span(1);
  const to = span(4);
  const dashed = style === 'dashed' ? ' [dashed]' : '';
  const out = `${padOf(line)}${from} ${LINK_OPS[style]} ${to}${dashed}${label ? `: ${label}` : ''}`;
  return out === line ? null : { body: withLine(body, link.line, out), id };
}

/** an edit to a note or force: its text, place or direction */
function editAt(body: string[], edit: PartEdit, note: Note, force: boolean): PartChange | null {
  const line = body[note.line];
  if (edit.op === 'remove') {
    return { body: spliced(body, note.line, 1) };
  }
  if (edit.op !== 'set' || line === undefined) {
    return null;
  }
  const re = force ? FORCE_RE : NOTE_RE;
  const group = force ? 2 : 1;
  const value = edit.value?.trim() || null;
  let out: string | null = null;
  if (edit.key === 'text') {
    out = value ? replaceGroups(line, re, () => ({ [group]: textTok(value) })) : null;
  } else if (edit.key === 'direction' && force) {
    out = value === 'accelerator' || value === 'deaccelerator' ? replaceGroups(line, re, () => ({ 1: value })) : null;
  } else if (edit.key === 'visibility' || edit.key === 'evolution') {
    const amount = unitOf(value);
    if (amount >= 0 && amount <= 1) {
      out = replaceGroups(line, re, () => ({
        [edit.key === 'visibility' ? group + 1 : group + 2]: `${round(amount)}`,
      }));
    }
  }
  return out === null || out === line ? null : { body: withLine(body, note.line, out), id: note.id };
}

/** set the `evolution` line, add it, or drop it when cleared */
function editStages(body: string[], edit: PartEdit, data: Wardley): PartChange | null {
  if (edit.op !== 'set' || edit.key !== 'stages') {
    return null;
  }
  const value = edit.value?.trim() || null;
  if (value === null) {
    return data.stagesLine === undefined ? null : { body: spliced(body, data.stagesLine, 1), id: 'evolution' };
  }
  let ok = true;
  readStages(value, 0, () => (ok = false));
  if (!ok) {
    return null;
  }
  const line = `evolution ${value}`;
  if (data.stagesLine === undefined) {
    return { body: [line, ...body], id: 'evolution' };
  }
  const out = padOf(body[data.stagesLine]) + line;
  return out === body[data.stagesLine] ? null : { body: withLine(body, data.stagesLine, out), id: 'evolution' };
}

/**
 * One edit to the map body:
 * - a component: rename (links, evolves and pipelines follow), anchor or
 *   component, visibility, evolution, where it evolves to, decorators, a
 *   pipeline under it, color; remove drops it with its links and evolves,
 *   add puts a component in its pipeline;
 * - a link: its style or label; a note or force: text, place, direction;
 *   an annotation: its text; any of them can be removed;
 * - `evolution`: the stages line;
 * - `add` with no part: a new component in the middle of the map.
 */
export function editWardley(body: string[], edit: PartEdit, data: Wardley): PartChange | null {
  if (edit.op === 'add' && edit.id === undefined) {
    const name = freshName(data);
    const top = data.nodes.filter((candidate) => !candidate.pipeline);
    const at = top.length ? Math.max(...top.map((candidate) => candidate.line)) + 1 : body.length;
    const next = spliced(body, at, 0, `component ${nameTok(name)} at 0.5 0.5`);
    return { body: next, id: idIn(next, name) };
  }
  const id = edit.id;
  if (id === 'evolution') {
    return editStages(body, edit, data);
  }
  const node = data.nodes.find((candidate) => candidate.id === id);
  if (node) {
    return editNode(body, edit, data, node);
  }
  const k = linkIds(data).indexOf(id ?? '');
  if (k >= 0) {
    return editLink(body, edit, data.links[k], id!);
  }
  const note = data.notes.find((candidate) => candidate.id === id);
  if (note) {
    return editAt(body, edit, note, false);
  }
  const force = data.forces.find((candidate) => candidate.id === id);
  if (force) {
    return editAt(body, edit, force, true);
  }
  const annotationIndex = data.annotations.findIndex((_, j) => annotationId(j) === id);
  if (annotationIndex >= 0) {
    const i = data.annotations[annotationIndex].line;
    if (edit.op === 'remove') {
      return { body: spliced(body, i, 1) };
    }
    if (edit.op !== 'set' || edit.key !== 'text' || !edit.value?.trim()) {
      return null;
    }
    const out = replaceGroups(body[i], ANNOTATION_RE, () => ({ 3: edit.value!.trim() }));
    return out === null || out === body[i] ? null : { body: withLine(body, i, out), id };
  }
  return null;
}
