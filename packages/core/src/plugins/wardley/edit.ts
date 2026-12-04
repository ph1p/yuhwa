/** Wardley map edits: the parts an editor lists and the body changes it asks for. */
import type { PanelHandle, PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, serializeProps, setTrailingProp, splitTrailingProps, unquote } from '../../plugin.ts';
import {
  ANNOTATION_RE,
  CHILD_RE,
  DECORATORS,
  EVOLVE_RE,
  FORCE_RE,
  LINK_RE,
  NODE_RE,
  NOTE_RE,
  PIPELINE_RE,
  parseWardley,
  readStages,
  STAGES,
  type Note,
  type Wardley,
  type WLink,
  type WNode,
} from './parse.ts';

const COORD2_RE = /\[\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*\]/d;
const COORD1_RE = /\[\s*(-?\d*\.?\d+)\s*\]/d;

/** a coordinate as written: clamped to 0..1, three decimals at most */
const round = (v: number) => Number(Math.min(1, Math.max(0, v)).toFixed(3));

/** a 0..1 value from a field, or NaN */
const unitOf = (v: string | null) => (v !== null && /^-?\d*\.?\d+$/.test(v) ? Number(v) : NaN);

/** a name as the body writes it: quoted when the bare form would not read back */
const nameTok = (name: string) => (/^[\w .,()&/!?'-]+$/.test(name) && !name.includes('->') ? name : `"${name}"`);

/** a free text (note, force) as written: quoted when it ends like a coordinate or starts with a quote */
const textTok = (s: string) => (/\]\s*$|^"/.test(s) ? `"${s.replace(/"/g, "'")}"` : s);

const padOf = (line: string) => line.match(/^\s*/)![0];

/** a copy of `body` with line `i` set */
const withLine = (body: string[], i: number, line: string) => body.map((l, k) => (k === i ? line : l));

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]): string[] {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

/**
 * the line with match groups replaced, matched on the trimmed line as the
 * parser reads it; null when the line does not match
 */
function replaceGroups(line: string, re: RegExp, fn: (m: RegExpMatchArray) => Record<number, string>): string | null {
  const pad = padOf(line);
  const t = line.trim();
  const m = t.match(re);
  if (!m?.indices) {
    return null;
  }
  const subs = Object.entries(fn(m))
    .map(([k, v]) => [m.indices![Number(k)], v] as const)
    .filter((x): x is readonly [[number, number], string] => !!x[0])
    .sort((a, b) => b[0][0] - a[0][0]);
  let out = t;
  for (const [[a, b], v] of subs) {
    out = out.slice(0, a) + v + out.slice(b);
  }
  return pad + out;
}

/** write a component's new place into its line, keeping everything else */
export function moveNode(body: string[], n: WNode, vis: number, evo: number): string[] | null {
  const line = body[n.line];
  if (line === undefined) {
    return null;
  }
  const out = [...body];
  if (n.pipeline) {
    const m = COORD1_RE.exec(line);
    if (!m?.indices?.[1]) {
      return null;
    }
    const [a, b] = m.indices[1];
    out[n.line] = line.slice(0, a) + round(evo) + line.slice(b);
    return out;
  }
  const m = COORD2_RE.exec(line);
  if (!m?.indices?.[1] || !m.indices[2]) {
    return null;
  }
  const [a, b] = m.indices[1];
  const [c, d] = m.indices[2];
  out[n.line] = line.slice(0, a) + round(vis) + line.slice(b, c) + round(evo) + line.slice(d);
  return out;
}

/** write a note's or force's new place: its trailing `[v, e]` */
function moveAt(body: string[], i: number, re: RegExp, g: number, vis: number, evo: number): string[] | null {
  const line = body[i];
  const out =
    line === undefined ? null : replaceGroups(line, re, () => ({ [g]: `${round(vis)}`, [g + 1]: `${round(evo)}` }));
  return out === null ? null : withLine(body, i, out);
}

/** write where an `evolve` line points */
function moveEvolve(body: string[], i: number, evo: number): string[] | null {
  const out = body[i] === undefined ? null : replaceGroups(body[i], EVOLVE_RE, () => ({ 2: `${round(evo)}` }));
  return out === null ? null : withLine(body, i, out);
}

/** the drag handles beyond components: evolve ghosts, notes and forces */
export function extraHandles(
  w: Wardley,
  g: {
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
    ...w.evolves.map((e, k): PanelHandle => ({
      part: e.id,
      x: ox + g.evolved[k].x,
      y: oy + g.evolved[k].y,
      axis: 'x',
      title: `move where ${e.name} evolves to`,
      editPosition: (body, o) => moveEvolve(body, e.line, e.evo + o.x / g.W),
    })),
    ...w.notes.map((n, k): PanelHandle => ({
      part: n.id,
      x: ox + g.notePos[k].x,
      y: oy + g.notePos[k].y,
      title: 'move note',
      editPosition: (body, o) => moveAt(body, n.line, NOTE_RE, 2, n.vis - o.y / g.H, n.evo + o.x / g.W),
    })),
    ...w.forces.map((f, k): PanelHandle => ({
      part: f.id,
      x: ox + g.forcePos[k].x,
      y: oy + g.forcePos[k].y,
      title: `move ${f.kind}`,
      editPosition: (body, o) => moveAt(body, f.line, FORCE_RE, 3, f.vis - o.y / g.H, f.evo + o.x / g.W),
    })),
  ];
}

const LINK_STYLES = ['line', 'dashed', 'flow', 'flow back', 'flow both'] as const;
const LINK_OPS: Record<(typeof LINK_STYLES)[number], string> = {
  line: '->',
  dashed: '-.->',
  flow: '+>',
  'flow back': '+<',
  'flow both': '+<>',
};
const styleOf = (l: WLink) =>
  l.dashed
    ? 'dashed'
    : l.arrow === 'to'
      ? 'flow'
      : l.arrow === 'from'
        ? 'flow back'
        : l.arrow === 'both'
          ? 'flow both'
          : 'line';

/** link part ids: `From -> To`, numbered when the same pair is linked twice */
function linkIds(w: Wardley): string[] {
  const seen = new Map<string, number>();
  return w.links.map((l) => {
    const base = `${l.from} -> ${l.to}`;
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    return k > 1 ? `${base} #${k}` : base;
  });
}

const annotationId = (k: number) => `annotation ${k + 1}`;

/** the classic stages as an `evolution` line would write them */
const CLASSIC = STAGES.map((s, k) => (k < STAGES.length - 1 ? `${s.label}@${s.end}` : s.label)).join(' -> ');

/** the map's parts: its stages, then components, links, notes, forces and annotations */
export function wardleyParts(w: Wardley): PanelPart[] {
  const out: PanelPart[] = [
    {
      id: 'evolution',
      label: `stages: ${w.stages.map((s) => s.label).join(' → ')}`,
      kind: 'map',
      color: false,
      fields: { stages: 'text' },
      values: { stages: w.stagesText ?? CLASSIC },
    },
  ];
  const evolveOf = new Map(w.evolves.map((e) => [e.name, e.evo]));
  const piped = new Set(w.pipelines.map((p) => p.parent));
  for (const n of w.nodes) {
    const anchor = n.kind === 'anchor';
    const child = !!n.pipeline;
    const open = w.pipelines.some((p) => p.parent === n.name && !p.span);
    out.push({
      id: n.id,
      label: child ? `${n.pipeline} › ${n.name}` : n.name,
      kind: anchor ? 'anchors' : 'components',
      tone: n.tone,
      fields: {
        text: 'text',
        ...(child ? {} : { type: ['anchor', 'component'] as const, visibility: 'number' as const }),
        evolution: 'number',
        ...(anchor ? {} : { evolve: 'number' as const }),
        ...(anchor ? {} : Object.fromEntries(DECORATORS.map((d) => [d, 'flag' as const]))),
        ...(anchor || child ? {} : { pipeline: 'flag' as const }),
      },
      values: {
        text: n.name,
        type: n.kind,
        visibility: `${n.vis}`,
        evolution: `${n.evo}`,
        ...(evolveOf.has(n.name) ? { evolve: `${evolveOf.get(n.name)}` } : {}),
        ...Object.fromEntries(n.decorators.map((d) => [d, 'true'])),
        ...(piped.has(n.name) ? { pipeline: 'true' } : {}),
      },
      actions: open ? ['add', 'remove'] : ['remove'],
      ...(open ? { adds: 'component' } : {}),
    });
  }
  const ids = linkIds(w);
  w.links.forEach((l, k) =>
    out.push({
      id: ids[k],
      label: `${l.from} → ${l.to}`,
      kind: 'links',
      color: false,
      fields: { style: LINK_STYLES, label: 'text' },
      values: { style: styleOf(l), ...(l.label ? { label: l.label } : {}) },
      actions: ['remove'],
    }),
  );
  const at = (n: Note, kind: string, extra: PanelPart['fields'] = {}, vals = {}): PanelPart => ({
    id: n.id,
    label: n.text,
    kind,
    color: false,
    fields: { text: 'text', ...extra, visibility: 'number', evolution: 'number' },
    values: { text: n.text, ...vals, visibility: `${n.vis}`, evolution: `${n.evo}` },
    actions: ['remove'],
  });
  out.push(...w.notes.map((n) => at(n, 'notes')));
  out.push(
    ...w.forces.map((f) => at(f, 'forces', { direction: ['accelerator', 'deaccelerator'] }, { direction: f.kind })),
  );
  w.annotations.forEach((a, k) =>
    out.push({
      id: annotationId(k),
      label: `${a.n}. ${a.text}`,
      kind: 'annotations',
      color: false,
      fields: { text: 'text' },
      values: { text: a.text },
      actions: ['remove'],
    }),
  );
  return out;
}

/** a name no component has yet: `New component`, `New component 2`, … */
function freshName(w: Wardley): string {
  const names = new Set(w.nodes.map((n) => n.name));
  let name = 'New component';
  for (let k = 2; names.has(name); k++) {
    name = `New component ${k}`;
  }
  return name;
}

/** the part id `name` has once `body` is read again */
const idIn = (body: string[], name: string) => parseWardley(body, () => {}).nodes.find((n) => n.name === name)?.id;

/** the lines that go with a component: its own, its pipeline and children, links and evolves */
function linesOf(w: Wardley, n: WNode, withPipeline = true): Set<number> {
  const names = new Set([n.name]);
  const lines = new Set([n.line]);
  if (withPipeline) {
    for (const p of w.pipelines.filter((x) => x.parent === n.name)) {
      lines.add(p.line);
    }
    for (const c of w.nodes.filter((x) => x.pipeline === n.name)) {
      names.add(c.name);
      lines.add(c.line);
    }
  }
  for (const l of w.links) {
    if (names.has(l.from) || names.has(l.to)) {
      lines.add(l.line);
    }
  }
  for (const e of w.evolves) {
    if (names.has(e.name)) {
      lines.add(e.line);
    }
  }
  return lines;
}

/** a component's line with one decorator added or dropped; `market Name` turns into `component Name` */
function withDecorator(line: string, n: WNode, d: string, on: boolean): string | null {
  const re = n.pipeline ? CHILD_RE : NODE_RE;
  const restGroup = n.pipeline ? 3 : 5;
  return (
    replaceGroups(line, re, (m) => {
      const [core, props] = splitTrailingProps(m[restGroup].trim(), onlyColor);
      let s = core.replace(new RegExp(String.raw`\s*\(\s*${d}\s*\)`, 'gi'), '').trim();
      if (on) {
        s = `${s} (${d})`.trim();
      }
      const p = serializeProps(props);
      const rest = [s, p && `[${p}]`].filter(Boolean).join(' ');
      // the rest starts after the blanks the coordinates leave, which are none when it was empty
      const subs: Record<number, string> = { [restGroup]: m[restGroup] || !rest ? rest : ` ${rest}` };
      // the keyword form of a market has no decorator to drop
      if (!n.pipeline && d === 'market' && !on && m[1].toLowerCase() === 'market') {
        subs[1] = 'component';
      }
      return subs;
    })?.trimEnd() ?? null
  );
}

/** every line naming `from` (links, evolves, pipelines) renamed to `to` */
function renameRefs(body: string[], w: Wardley, from: string, to: string): string[] {
  const out = [...body];
  const tok = nameTok(to);
  const swap = (i: number, re: RegExp, groups: number[]) => {
    const r = replaceGroups(out[i], re, (m) =>
      Object.fromEntries(groups.filter((g) => m[g] !== undefined && unquote(m[g]) === from).map((g) => [g, tok])),
    );
    if (r !== null) {
      out[i] = r;
    }
  };
  for (const l of w.links) {
    swap(l.line, LINK_RE, [1, 4]);
  }
  for (const e of w.evolves) {
    swap(e.line, EVOLVE_RE, [1]);
  }
  for (const p of w.pipelines) {
    swap(p.line, PIPELINE_RE, [1]);
  }
  return out;
}

/** an edit to a component or anchor */
function editNode(body: string[], edit: PartEdit, w: Wardley, n: WNode): PartChange | null {
  const line = body[n.line];
  if (edit.op === 'remove') {
    const drop = linesOf(w, n);
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op === 'add') {
    // a new component at the end of an open pipeline
    const p = w.pipelines.find((x) => x.parent === n.name && !x.span);
    if (!p) {
      return null;
    }
    const kids = w.nodes.filter((x) => x.pipeline === n.name);
    const after = kids.length ? Math.max(...kids.map((x) => x.line)) : p.line;
    const pad = kids.length ? padOf(body[kids[0].line]) : `${padOf(body[p.line])}  `;
    const name = freshName(w);
    const evo = round(kids.length ? Math.min(1, Math.max(...kids.map((x) => x.evo)) + 0.1) : n.evo);
    const next = spliced(body, after + 1, 0, `${pad}component ${nameTok(name)} [${evo}]`);
    return { body: next, id: idIn(next, name) };
  }
  if (edit.op !== 'set' || line === undefined) {
    return null;
  }
  const v = edit.value?.trim() || null;
  const keep = (next: string[] | null): PartChange | null => (next ? { body: next, id: n.id } : null);
  const set = (out: string | null) => (out === null || out === line ? null : keep(withLine(body, n.line, out)));
  switch (edit.key) {
    case 'color':
      return set(setTrailingProp(line, 'color', v, onlyColor));
    case 'text': {
      if (!v || v.includes('"') || v === n.name || w.nodes.some((x) => x.name === v)) {
        return null;
      }
      const out = replaceGroups(line, n.pipeline ? CHILD_RE : NODE_RE, () => ({ [n.pipeline ? 1 : 2]: nameTok(v) }));
      if (out === null) {
        return null;
      }
      const next = renameRefs(withLine(body, n.line, out), w, n.name, v);
      return { body: next, id: idIn(next, v) };
    }
    case 'type':
      if (n.pipeline || (v !== 'anchor' && v !== 'component')) {
        return null;
      }
      return set(replaceGroups(line, NODE_RE, () => ({ 1: v })));
    case 'visibility':
    case 'evolution': {
      const x = unitOf(v);
      if (!(x >= 0 && x <= 1)) {
        return null;
      }
      return keep(moveNode(body, n, edit.key === 'visibility' ? x : n.vis, edit.key === 'evolution' ? x : n.evo));
    }
    case 'evolve': {
      const lines = w.evolves.filter((e) => e.name === n.name).map((e) => e.line);
      if (v === null) {
        return lines.length ? keep(body.filter((_, i) => !lines.includes(i))) : null;
      }
      const x = unitOf(v);
      if (!(x >= 0 && x <= 1)) {
        return null;
      }
      if (lines.length) {
        return keep(moveEvolve(body, lines[0], x));
      }
      // after the last evolve line, else at the end
      const after = w.evolves.length ? Math.max(...w.evolves.map((e) => e.line)) + 1 : body.length;
      return keep(spliced(body, after, 0, `evolve ${nameTok(n.name)} ${round(x)}`));
    }
    case 'pipeline': {
      if (n.pipeline || n.kind === 'anchor') {
        return null;
      }
      const has = w.pipelines.filter((p) => p.parent === n.name);
      if (v) {
        return has.length ? null : keep(spliced(body, n.line + 1, 0, `${padOf(line)}pipeline ${nameTok(n.name)}`));
      }
      if (!has.length) {
        return null;
      }
      // the pipeline line, its children and their links go; the component stays
      const all = linesOf(w, n);
      const own = linesOf(w, n, false);
      return keep(body.filter((_, i) => !all.has(i) || own.has(i)));
    }
    default:
      if ((DECORATORS as readonly string[]).includes(edit.key) && n.kind !== 'anchor') {
        return set(withDecorator(line, n, edit.key, !!v));
      }
      return null;
  }
}

/** an edit to a link: its style or label, or removing it */
function editLink(body: string[], edit: PartEdit, l: WLink, id: string): PartChange | null {
  const line = body[l.line];
  if (edit.op === 'remove') {
    return { body: spliced(body, l.line, 1) };
  }
  if (edit.op !== 'set' || line === undefined) {
    return null;
  }
  const m = line.trim().match(LINK_RE);
  if (!m?.indices) {
    return null;
  }
  const v = edit.value?.trim() || null;
  let style = styleOf(l) as (typeof LINK_STYLES)[number];
  let label = l.label ?? null;
  if (edit.key === 'style') {
    if (!v || !(LINK_STYLES as readonly string[]).includes(v)) {
      return null;
    }
    style = v as typeof style;
  } else if (edit.key === 'label') {
    label = v;
  } else {
    return null;
  }
  const t = line.trim();
  const span = (g: number) => t.slice(m.indices![g]![0], m.indices![g]![1]);
  const from = span(1);
  const to = span(4);
  const out = `${padOf(line)}${from} ${LINK_OPS[style]} ${to}${label ? `; ${label}` : ''}`;
  return out === line ? null : { body: withLine(body, l.line, out), id };
}

/** an edit to a note or force: its text, place or direction */
function editAt(body: string[], edit: PartEdit, n: Note, force: boolean): PartChange | null {
  const line = body[n.line];
  if (edit.op === 'remove') {
    return { body: spliced(body, n.line, 1) };
  }
  if (edit.op !== 'set' || line === undefined) {
    return null;
  }
  const re = force ? FORCE_RE : NOTE_RE;
  const g = force ? 2 : 1;
  const v = edit.value?.trim() || null;
  let out: string | null = null;
  if (edit.key === 'text') {
    out = v ? replaceGroups(line, re, () => ({ [g]: textTok(v) })) : null;
  } else if (edit.key === 'direction' && force) {
    out = v === 'accelerator' || v === 'deaccelerator' ? replaceGroups(line, re, () => ({ 1: v })) : null;
  } else if (edit.key === 'visibility' || edit.key === 'evolution') {
    const x = unitOf(v);
    if (x >= 0 && x <= 1) {
      out = replaceGroups(line, re, () => ({ [edit.key === 'visibility' ? g + 1 : g + 2]: `${round(x)}` }));
    }
  }
  return out === null || out === line ? null : { body: withLine(body, n.line, out), id: n.id };
}

/** set the `evolution` line, add it, or drop it when cleared */
function editStages(body: string[], edit: PartEdit, w: Wardley): PartChange | null {
  if (edit.op !== 'set' || edit.key !== 'stages') {
    return null;
  }
  const v = edit.value?.trim() || null;
  if (v === null) {
    return w.stagesLine === undefined ? null : { body: spliced(body, w.stagesLine, 1), id: 'evolution' };
  }
  let ok = true;
  readStages(v, 0, () => (ok = false));
  if (!ok) {
    return null;
  }
  const line = `evolution ${v}`;
  if (w.stagesLine === undefined) {
    return { body: [line, ...body], id: 'evolution' };
  }
  const out = padOf(body[w.stagesLine]) + line;
  return out === body[w.stagesLine] ? null : { body: withLine(body, w.stagesLine, out), id: 'evolution' };
}

/**
 * One edit to the map body:
 * - a component: rename (links, evolves and pipelines follow), anchor or
 *   component, visibility, evolution, where it evolves to, decorators, a
 *   pipeline under it, colour; remove drops it with its links and evolves,
 *   add puts a component in its pipeline;
 * - a link: its style or label; a note or force: text, place, direction;
 *   an annotation: its text; any of them can be removed;
 * - `evolution`: the stages line;
 * - `add` with no part: a new component in the middle of the map.
 */
export function editWardley(body: string[], edit: PartEdit, w: Wardley): PartChange | null {
  if (edit.op === 'add' && edit.id === undefined) {
    const name = freshName(w);
    const top = w.nodes.filter((n) => !n.pipeline);
    const at = top.length ? Math.max(...top.map((n) => n.line)) + 1 : body.length;
    const next = spliced(body, at, 0, `component ${nameTok(name)} [0.5, 0.5]`);
    return { body: next, id: idIn(next, name) };
  }
  const id = edit.id;
  if (id === 'evolution') {
    return editStages(body, edit, w);
  }
  const node = w.nodes.find((n) => n.id === id);
  if (node) {
    return editNode(body, edit, w, node);
  }
  const k = linkIds(w).indexOf(id ?? '');
  if (k >= 0) {
    return editLink(body, edit, w.links[k], id!);
  }
  const note = w.notes.find((n) => n.id === id);
  if (note) {
    return editAt(body, edit, note, false);
  }
  const force = w.forces.find((f) => f.id === id);
  if (force) {
    return editAt(body, edit, force, true);
  }
  const a = w.annotations.findIndex((_, j) => annotationId(j) === id);
  if (a >= 0) {
    const i = w.annotations[a].line;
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
