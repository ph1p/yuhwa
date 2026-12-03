/** The gantt panel kind: guide, parse, render and draggable parts. */
import type { PanelKind } from '../../plugin.ts';
import { recolor, setLineProp } from '../../plugin.ts';
import { type Gantt, HEAD_RE, parseGantt, taskLines } from './parse.ts';
import { ganttHandles, measureGantt, renderGantt } from './render.ts';

export const ganttKind: PanelKind<Gantt> = {
  name: 'gantt',
  aliases: { roadmap: '' },
  guide:
    '`id "Label" [color, done, active, crit, milestone, progress: 60%, owner: ana]: start, length`. start: a date or `after a b` (empty: after the task above); length: 3h, 5d, 2w or an end date. `--- Section [color] ---` groups rows.',
  layoutParts: 'a task id adds room above its row',
  syntax: 'gantt id "Title" [today: 2025-01-20] { api "Build API": 2025-01-06, 2w }',
  options: {
    today: 'text',
    scale: ['day', 'week', 'month'],
    bars: ['soft', 'solid', 'outline', 'thin'],
    labels: ['left', 'bar'],
    notes: ['length', 'dates', 'none'],
    density: ['compact', 'normal', 'loose'],
    rows: ['striped', 'plain'],
    grid: ['show', 'none'],
    summary: ['show', 'hide'],
    weekends: ['hide', 'show'],
    arrows: ['elbow', 'curved', 'hide'],
  },
  parse: parseGantt,
  measure: measureGantt,
  render: renderGantt,
  parts: (g) =>
    g.tasks.map((t) => ({
      id: t.id,
      label: t.label === t.id ? t.id : `${t.id}: ${t.label}`,
      kind: t.milestone ? 'milestone' : 'task',
      tone: t.tone,
    })),
  editPart: recolor((body, id, tone, g) => {
    const i = taskLines(body)[g.tasks.findIndex((t) => t.id === id)];
    if (i === undefined) {
      return null;
    }
    const out = [...body];
    out[i] = setLineProp(body[i], HEAD_RE, 'color', tone);
    return out;
  }),
  handles: ganttHandles,
};
