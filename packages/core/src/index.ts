import './setup.ts';
import type { Diagram, Diagnostic, Layout } from './core/types.ts';
import { parse, type ParseOptions } from './core/parse.ts';
import { layout, type LayoutOptions } from './core/layout.ts';
import { renderSvg, type RenderOptions } from './core/render.ts';
import { fromJSON, type DiagramJSON } from './convert/json.ts';
import { fromMermaid, isMermaid, isOtherMermaid } from './convert/mermaid.ts';

export interface Options extends LayoutOptions, RenderOptions {
  /**
   * Reads files named by `import "..."`: gets the resolved path, returns the
   * source or undefined. In Node: `(p) => readFileSync(p, 'utf8')`.
   */
  resolve?: ParseOptions['resolve'];
  /** path of the source being rendered; relative imports resolve against it */
  file?: string;
}

export interface Result {
  svg: string;
  /** yuhwa source that was rendered (converted when the input was Mermaid or JSON) */
  source: string;
  /** what the input was detected as */
  format: InputFormat;
  diagram: Diagram;
  layout: Layout;
  diagnostics: Diagnostic[];
}

export type InputFormat = 'yuhwa' | 'mermaid' | 'json';

/** Stable short hash, used for deterministic SVG ids. */
export function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Normalise any accepted input to yuhwa source.
 * Accepts yuhwa text, a Mermaid flowchart, a JSON string or a DiagramJSON object.
 */
export function toSource(input: string | DiagramJSON): {
  source: string;
  format: InputFormat;
  diagnostics: Diagnostic[];
} {
  if (typeof input !== 'string' || /^\s*\{/.test(input)) {
    const r = fromJSON(input);
    return {
      source: r.source,
      format: 'json',
      diagnostics: r.errors.map((message) => ({ line: 1, message, severity: 'error' as const })),
    };
  }
  const other = isOtherMermaid(input);
  if (other) {
    return {
      source: '',
      format: 'mermaid',
      diagnostics: [
        {
          line: 1,
          severity: 'error',
          message: `Mermaid "${other}" is not supported; yuhwa has no equivalent for it`,
        },
      ],
    };
  }
  if (isMermaid(input)) {
    const r = fromMermaid(input);
    return {
      source: r.source,
      format: 'mermaid',
      diagnostics: r.warnings.map((w) => ({ ...w, message: `mermaid: ${w.message}`, severity: 'warning' as const })),
    };
  }
  return { source: input, format: 'yuhwa', diagnostics: [] };
}

/** Parse, lay out and render a diagram to an SVG string. Never throws on bad input. */
export function render(input: string | DiagramJSON, opts: Options = {}): Result {
  const { source, format, diagnostics: pre } = toSource(input);
  const diagram = parse(source, { resolve: opts.resolve, file: opts.file });
  diagram.diagnostics.unshift(...pre);
  const L = layout(diagram, opts);
  const svg = renderSvg(diagram, L, { idPrefix: `yuhwa-${hash(source + (opts.theme ?? ''))}`, ...opts });
  return { svg, source, format, diagram, layout: L, diagnostics: diagram.diagnostics };
}

export {
  parse,
  joinPath,
  isYuhwaPath,
  KNOWN_SETTINGS,
  SETTING_HELP,
  SETTING_VALUES,
  PANELS,
  type ParseOptions,
} from './core/parse.ts';
export {
  parseProps,
  serializeProps,
  onlyColor,
  setLineProp,
  setTrailingProp,
  splitTrailingProps,
  lex,
  blockBraces,
  type Tok,
  type TokKind,
  type LexedLine,
} from './core/lex.ts';
export { layout } from './core/layout.ts';
export { GRID } from './core/order.ts';
export { renderSvg } from './core/render.ts';
export {
  THEMES,
  THEME_NAMES,
  TONES,
  getTheme,
  isToneOrHex,
  fontStack,
  fontFamilies,
  isGenericFont,
} from './core/theme.ts';
export { SHAPES, portOn } from './core/shapes.ts';
export { ALIGN_SIDES } from './core/align.ts';
export { dashFor, lineStyle, groupPath, groupProp, type LineStyle } from './core/style.ts';
export {
  formatLayout,
  writeLayout,
  writePanelDrag,
  setProp,
  setLabel,
  setSetting,
  setPartTone,
  editPart,
  addEdge,
  addNode,
  removeElement,
  type Target,
} from './core/edit.ts';
export { approxMeasure, canvasMeasure } from './core/measure.ts';
export { svgToCanvas, embedFonts, loadFonts, type RasterOptions, type FontSource } from './raster.ts';
export type * from './core/types.ts';
export {
  findBlocks,
  MD_LANGUAGES,
  processMarkdown,
  replaceBlockSource,
  type MdBlock,
  type MdOptions,
  type MdResult,
} from './markdown.ts';
export { fromJSON, type DiagramJSON, type JsonResult } from './convert/json.ts';
export { fromMermaid, isMermaid, type ConvertResult } from './convert/mermaid.ts';
export {
  lint,
  NODE_PROPS,
  EDGE_PROPS,
  GROUP_PROPS,
  PANEL_PROPS,
  PANEL_PROP_HELP,
  ENUMS,
  BOOLS,
  NUMBERS,
  COLORS,
} from './core/lint.ts';
export { GUIDE } from './core/guide.ts';
export {
  use,
  unuse,
  registry,
  perPass,
  recolor,
  optionKind,
  type PanelOption,
  type YuhwaPlugin,
  type StatementKind,
  type ShapeKind,
  type MarkerKind,
  type RowKind,
  type RowCtx,
  type RowPaint,
  type FrameKind,
  type Decoration,
  type PanelKind,
  type PanelCtx,
} from './core/plugin.ts';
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
  treeview,
} from './plugins/index.ts';
export { esc, parseInline, renderSegs, segsW, tspans, type Seg, type InkColors } from './core/inline.ts';
export {
  registerTheme,
  createTheme,
  themeNames,
  THEME_KEYS,
  isSafeCss,
  isSafeLink,
  ramp,
  RAMPS,
  type Theme,
  type ThemeInput,
} from './core/theme.ts';
export { renderHead } from './core/extend.ts';
