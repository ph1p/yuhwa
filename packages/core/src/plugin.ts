/**
 * `yuhwa/plugin`: everything needed to write a plugin, in one import. The
 * built-in plugins in `src/plugins` import only from here (a lint rule keeps
 * it so), so a third-party plugin can do whatever a built-in one does.
 *
 *   import { definePlugin, esc, f, perPass } from 'yuhwa/plugin';
 *   export default definePlugin({ name: 'my-plugin', panels: [myPanel] });
 *
 * Register a plugin with `use` from `yuhwa`.
 */
import type { YuhwaPlugin } from './core/plugin.ts';

/** `plugin` as it is, typed: no annotation needed for the kinds inside */
export const definePlugin = <P extends YuhwaPlugin>(plugin: P): P => plugin;

// the kinds a plugin registers
export type {
  YuhwaPlugin,
  RowKind,
  RowCtx,
  RowPaint,
  FrameKind,
  Decoration,
  PanelKind,
  PanelEditing,
  PanelCtx,
  PanelOption,
  StatementKind,
  ShapeKind,
  MarkerKind,
} from './core/plugin.ts';
export type {
  Box,
  Point,
  Side,
  Props,
  Diagram,
  Layout,
  PanelHandle,
  PanelPart,
  PartEdit,
  PartChange,
  NodeDecl,
} from './core/types.ts';
export type { Theme, ThemeInput } from './core/theme.ts';
export type { Measure } from './core/measure.ts';
export type { Seg, InkColors } from './core/inline.ts';

// panels
export { perPass, recolor, optionKind, panelTitle, panelExample } from './core/plugin.ts';

// SVG text: escape, round, inline markup (`**bold**`, `` `code` ``) and colors
export {
  esc,
  f,
  textEl,
  parseInline,
  splitBars,
  splitHead,
  renderSegs,
  segsW,
  sumW,
  plain,
  tspans,
  inkColor,
  nodeInk,
} from './core/inline.ts';
export { approxMeasure, startMeasure } from './core/measure.ts';

// colors: color names with a shade (`blue-500`) or any CSS color
export {
  resolveColor,
  isColor,
  cssHex,
  COLOR_TOKEN,
  ramp,
  RAMPS,
  SANS,
  MONO,
  createTheme,
  readableOn,
} from './core/theme.ts';

// output guards: a CSS value that cannot leave its attribute, a safe link
export { isSafeCss, isSafeLink } from './core/theme.ts';

// `[key: value]` props on lines of a body
export { parseProps, serializeProps, splitTrailingProps, setTrailingProp, setLineProp, onlyColor } from './core/lex.ts';
export { unquote, unescape, quote, words, wordsWithout } from './core/lex.ts';

// dates as panels write them: `2025-01-06`, `2025-03`, `2025-Q2`
export { parseDate, utcDate, isoDay } from './core/date.ts';
export { num, bool, posNum, dashFor, lineStyle, edgeWidthOf, type LineStyle } from './core/style.ts';

// a node's look as the diagram resolves it: its classes applied, then theme and props
export { effectiveProps, resolveNodeStyle } from './core/style.ts';

// a lookup table without a prototype, safe to index by a name from the source
export { table } from './core/guard.ts';

// geometry: shape outlines, edge ports and markers
export { rectPath, portOn, normalizeShape, shapePath } from './core/shapes.ts';
export { renderHead } from './core/extend.ts';

// text output: the glyph sets, connection bits and label text a panel's `text` form draws with
export {
  ASCII as ASCII_GLYPHS,
  UNICODE as UNICODE_GLYPHS,
  N as JOIN_N,
  E as JOIN_E,
  S as JOIN_S,
  W as JOIN_W,
  text as plainText,
  type Glyphs,
} from './core/ascii.ts';

// helpers the built-in panels share: body lines, trees, numbers, labels and colors
export {
  moveActions,
  BRANCH_PALETTE,
  labeler,
  type Label,
  HEAT_STEPS,
  heatLevel,
  wrapWords,
  walk,
  slug,
  partId,
  ellipsize,
  minOf,
  maxOf,
  extent,
  treeLines,
  isComment,
  indentOf,
  indentTree,
  pick,
  formatNumber,
  type NumberFormat,
  contentEnd,
  padOf,
  paper,
  replaceGroups,
  splitList,
  softFill,
  chipColors,
} from './plugins/shared.ts';
