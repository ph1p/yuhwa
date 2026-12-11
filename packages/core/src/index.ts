/**
 * The yuhwa API with every built-in plugin registered: themes, shapes, markers,
 * cards, frames and all the panel kinds. `yuhwa/slim` is the same API with
 * nothing registered, for builds that `use` only what they need.
 */
import './setup.ts';

export * from './api.ts';
// the AI reference describes every built-in, so it needs them registered
export { GUIDE } from './core/guide.ts';
export {
  builtins,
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
} from './plugins/index.ts';
