/**
 * The editing half of the built-in panel kinds: drag handles, the parts an
 * editor lists and the edits to them. The kinds leave these out so a page
 * that only renders does not bundle them; `core/edit/editing.ts` pairs them
 * back up for editors.
 */
import type { PanelEditing, PanelKind } from '../core/plugin/types.ts';
import { calendarEditing, calendarKind } from './calendar.ts';
import { canvasEditing, canvasKind } from './canvas.ts';
import { chartEditing, chartKind } from './chart.ts';
import { cynefinEditing, cynefinKind } from './cynefin.ts';
import { filesEditing, filesKind } from './files.ts';
import { ganttEditing, ganttKind } from './gantt/kind.ts';
import { gitEditing, gitKind } from './git.ts';
import { ishikawaEditing, ishikawaKind } from './ishikawa.ts';
import { journeyEditing, journeyKind } from './journey.ts';
import { kanbanEditing, kanbanKind } from './kanban.ts';
import { mindmapEditing, mindmapKind } from './mindmap.ts';
import { orgchartKind, treeEditing, treeKind } from './tree.ts';
import { packetEditing, packetKind } from './packet.ts';
import { quadrantEditing, quadrantKind } from './quadrant.ts';
import { railroadEditing, railroadKind } from './railroad.ts';
import { sankeyEditing, sankeyKind } from './sankey.ts';
import { sequenceEditing, sequenceKind } from './sequence.ts';
import { storymapEditing, storymapKind } from './storymap.ts';
import { timelineEditing, timelineKind } from './timeline.ts';
import { timingEditing, timingKind } from './timing.ts';
import { treemapEditing, treemapKind } from './treemap.ts';
import { vennEditing, vennKind } from './venn.ts';
import { wardleyEditing, wardleyKind } from './wardley.ts';

/** each built-in kind's editing half, keyed by the kind object `use` copies */
export const BUILTIN_EDITING: ReadonlyMap<PanelKind, PanelEditing> = new Map<PanelKind<any>, PanelEditing<any>>([
  [calendarKind, calendarEditing],
  [canvasKind, canvasEditing],
  [chartKind, chartEditing],
  [cynefinKind, cynefinEditing],
  [filesKind, filesEditing],
  [ganttKind, ganttEditing],
  [gitKind, gitEditing],
  [ishikawaKind, ishikawaEditing],
  [journeyKind, journeyEditing],
  [kanbanKind, kanbanEditing],
  [mindmapKind, mindmapEditing],
  [packetKind, packetEditing],
  [quadrantKind, quadrantEditing],
  [railroadKind, railroadEditing],
  [sankeyKind, sankeyEditing],
  [sequenceKind, sequenceEditing],
  [storymapKind, storymapEditing],
  [timelineKind, timelineEditing],
  [timingKind, timingEditing],
  [treemapKind, treemapEditing],
  [vennKind, vennEditing],
  [wardleyKind, wardleyEditing],
  [treeKind, treeEditing],
  [orgchartKind, treeEditing],
]);
