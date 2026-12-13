import type { PanelPart } from '../../plugin.ts';
import { DECORATORS, STAGES, type Note, type Wardley } from './parse.ts';
import { annotationId, LINK_STYLES, linkIds, styleOf } from './handles.ts';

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
