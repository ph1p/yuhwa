/**
 * The `<script src="yuhwa.iife.js">` build, exposed as the `Yuhwa` global: it
 * renders the page's yuhwa blocks and defines `<yuhwa-diagram>`. Tools that
 * edit or convert source (`setProp`, `fromTable`, …) live in the `yuhwa`
 * package, not here.
 */
export {
  render,
  renderCanvas,
  run,
  mount,
  fetchImports,
  zoomable,
  YuhwaDiagram,
  renderText,
  parse,
  use,
  hasDarkSide,
  THEME_NAMES,
  type MountOptions,
  type Mounted,
  type Options,
  type Result,
} from './browser.ts';
