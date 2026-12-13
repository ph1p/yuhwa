/**
 * The yuhwa API with every built-in plugin registered: themes, shapes, markers,
 * cards, frames and all the panel kinds. `yuhwa/slim` is the same API with
 * nothing registered, for builds that `use` only what they need.
 */
import './setup.ts';

export * from './api.ts';
// the AI reference describes every built-in, so it needs them registered
export { GUIDE, GUIDE_KINDS, guide, guideKinds, guideFor } from './core/guide.ts';
export { checkFit } from './core/fit.ts';
export { verifyPanel } from './core/verify.ts';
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
