/**
 * The plugins yuhwa ships with. `src/index.ts` registers all of them; a custom
 * build can import the core and `use` only the ones it needs.
 */
import type { YuhwaPlugin } from '../plugin.ts';
import { shapes } from './shapes.ts';
import { markers } from './markers.ts';
import { themes } from './themes.ts';
import { charts } from './charts.ts';
import { tables } from './table.ts';
import { frames } from './frames.ts';
import { footer } from './footer.ts';
import { legend } from './legend.ts';
import { sequence } from './sequence.ts';
import { timeline } from './timeline.ts';
import { chart } from './chart.ts';
import { git } from './git.ts';
import { mindmap } from './mindmap.ts';
import { gantt } from './gantt.ts';
import { quadrant } from './quadrant.ts';
import { kanban } from './kanban.ts';
import { storymap } from './storymap.ts';
import { files } from './files.ts';
import { packet } from './packet.ts';
import { treemap } from './treemap.ts';
import { sankey } from './sankey.ts';
import { venn } from './venn.ts';
import { ishikawa } from './ishikawa.ts';
import { railroad } from './railroad.ts';
import { wardley } from './wardley.ts';
import { cynefin } from './cynefin.ts';
import { timing } from './timing.ts';
import { journey } from './journey.ts';
import { tree } from './tree.ts';
import { calendar } from './calendar.ts';
import { canvas } from './canvas.ts';

export {
  shapes,
  markers,
  themes,
  charts,
  tables,
  frames,
  legend,
  footer,
  sequence,
  timeline,
  chart,
  git,
  mindmap,
  gantt,
  quadrant,
  kanban,
  storymap,
  files,
  packet,
  treemap,
  sankey,
  venn,
  ishikawa,
  railroad,
  wardley,
  cynefin,
  timing,
  journey,
  tree,
  calendar,
  canvas,
};

export const builtins: YuhwaPlugin[] = [
  shapes,
  markers,
  themes,
  charts,
  tables,
  frames,
  legend,
  footer,
  sequence,
  timeline,
  chart,
  git,
  mindmap,
  gantt,
  quadrant,
  kanban,
  storymap,
  files,
  packet,
  treemap,
  sankey,
  venn,
  ishikawa,
  railroad,
  wardley,
  cynefin,
  timing,
  journey,
  tree,
  calendar,
  canvas,
];
