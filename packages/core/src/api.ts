import type { Diagram, Diagnostic, Layout } from './core/types.ts';
import { parse, type ParseOptions } from './core/parse.ts';
import { readableLines } from './core/limits.ts';
import { themeFilePath } from './core/path.ts';
import { layout, type LayoutOptions } from './core/layout.ts';
import { AFTER_LAYOUT } from './core/extend.ts';
import { effectiveProps, panelTheme, resolveEdgeStyle, resolveGroupStyle, resolveNodeStyle } from './core/style.ts';
import { renderSvg, type RenderOptions } from './core/render.ts';
import { mergeSchemes } from './core/scheme.ts';
import { registry } from './core/plugin.ts';
import { DEFAULT_PAIR, diagramTheme, LAYOUT_METRICS, type ColorScheme } from './core/theme.ts';
import { drawText, type TextOptions } from './core/ascii.ts';
import { fromJSON, type DiagramJSON } from './convert/json.ts';
import { fromMermaid, isMermaid, isOtherMermaid } from './convert/mermaid.ts';
import { fromGitLog, isGitLog } from './convert/gitlog.ts';
import { fromSql, isSql } from './convert/sql.ts';

/**
 * What a diagram is drawn with, the same in every entry point: `render`,
 * `mount`, `<yuhwa-diagram>`, the docs integrations, the Vite plugin and
 * `processMarkdown`. The diagram's own definitions and settings win over
 * these, and these win over a kit.
 */
export interface DiagramOptions {
  /**
   * Theme to draw with, over the diagram's own `theme:`: a name, a pair
   * (`'sepia, ocean'`, a light and a dark side) or a `.yu` theme file. For a
   * default the diagram can change, use `settings: { theme: '...' }`.
   */
  theme?: string;
  /**
   * Themes the diagram can pick with `theme:`, as if defined in a kit: theme
   * keys by name, `base` for the theme it extends.
   * `{ brand: { base: 'midnight', accent: '#f97316' } }`
   */
  themes?: ParseOptions['themes'];
  /** variables the diagram sees as if defined at its top: `{ brand: 'violet' }` for `$brand` */
  vars?: ParseOptions['vars'];
  /** settings the diagram starts with, as if set in a kit: `{ direction: 'right' }` */
  settings?: ParseOptions['settings'];
  /** classes the diagram can use, as if defined in a kit: `{ service: { fill: 'blue' } }` for `.service` */
  classes?: ParseOptions['classes'];
  /**
   * Kit files (`.yu`, read through `resolve`) whose themes, classes,
   * variables, components and settings the diagram shares, as if imported
   * with everything exported. `false` uses none. By default none; the CLI
   * and the Node integrations (docs sites, Vite) use the `yuhwa.kit.yu`
   * nearest to the file instead.
   */
  kit?: ParseOptions['kit'];
  /**
   * Reads files named by `import "..."`: gets the resolved path, returns the
   * source or undefined. In Node: `(p) => readFileSync(p, 'utf8')`. The Node
   * integrations read from disk by themselves.
   */
  resolve?: ParseOptions['resolve'];
}

/**
 * What the page gets:
 * - `img`: the SVG as an `<img>`
 * - `svg`: the SVG inline; keeps diagram text selectable and links
 *   clickable. In the docs integrations markdown-it only, not for Vue-based sites
 * - `png`: a PNG as an `<img>`. The docs integrations draw it at build time
 *   and need the optional `@resvg/resvg-js` package; `png` sets its scale and fonts
 * - `canvas`: a `<canvas>` drawn in the browser with the page's web fonts.
 *   The docs integrations put the SVG `<img>` on the page, and `yuhwa/canvas`
 *   swaps it for the canvas (Astro and VuePress load it for you)
 */
export type Output = 'img' | 'svg' | 'png' | 'canvas';

/**
 * How a diagram shows on a page, the same in every entry point that puts one
 * there: `mount`, `<yuhwa-diagram>`, `run` and the docs integrations.
 */
export interface ViewOptions {
  /** what the page gets (default `img` in the docs integrations, `svg` in the browser) */
  output?: Output;
  /**
   * `true` (default): a theme with a dark side, or no theme (paper and
   * midnight), draws the side matching the reader's color scheme; the docs
   * integrations and `yuhwa md` put both images on the page.
   * `false`: one SVG that follows the color scheme by itself.
   */
  darkTheme?: boolean;
  /**
   * Pan and zoom in a small viewer: drag, Ctrl/⌘ + wheel, pinch, buttons and
   * full screen (default `false`). A number (pixels) or CSS length sets the
   * viewer's height; by default the diagram's own. In the docs integrations a
   * fence turns it on or off for one block with `zoom`, `zoom=480` or
   * `no-zoom`; load `yuhwa/zoom` once in the site's client code (Astro and
   * VuePress do that for you), or set `inlineScript`.
   */
  zoom?: boolean | number | string;
}

export interface Options extends DiagramOptions, Omit<LayoutOptions, 'theme'>, RenderOptions {
  /** path of the source being rendered; relative imports resolve against it */
  file?: string;
  /**
   * The reader's color scheme. Set, a pair (`theme: sepia, ocean`) draws
   * only that side instead of one SVG that follows `prefers-color-scheme`, and
   * a diagram with no theme at all draws paper or midnight.
   * The browser runtime sets it.
   */
  scheme?: ColorScheme;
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

export type InputFormat = 'yuhwa' | 'mermaid' | 'json' | 'git' | 'sql';

/** Stable short hash, used for deterministic SVG ids. */
export function hash(text: string): string {
  let state = 2166136261;
  for (let i = 0; i < text.length; i++) {
    state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  }
  return (state >>> 0).toString(36);
}

/**
 * Normalise any accepted input to yuhwa source.
 * Accepts yuhwa text, a Mermaid flowchart, a JSON string or a DiagramJSON object,
 * `git log --format=%h%x09%p%x09%D%x09%s` output or SQL `CREATE TABLE` statements.
 */
export function toSource(input: string | DiagramJSON): {
  source: string;
  format: InputFormat;
  diagnostics: Diagnostic[];
} {
  if (typeof input !== 'string' || /^\s*\{/.test(input)) {
    const result = fromJSON(input);
    return {
      source: result.source,
      format: 'json',
      diagnostics: result.errors.map((message) => ({
        line: 1,
        message,
        severity: 'error' as const,
        code: 'convert' as const,
      })),
    };
  }
  // before anything looks at the lines; `parse` reports those of yuhwa source itself
  const { readable, findings } = readableLines(input);
  const other = isOtherMermaid(readable);
  if (other) {
    return {
      source: '',
      format: 'mermaid',
      diagnostics: [
        {
          line: 1,
          severity: 'error',
          code: 'unsupported-diagram',
          message: `Mermaid "${other}" is not supported; yuhwa has no equivalent for it`,
        },
      ],
    };
  }
  const imported = isGitLog(readable)
    ? { format: 'git' as const, result: fromGitLog(readable) }
    : isSql(readable)
      ? { format: 'sql' as const, result: fromSql(readable) }
      : undefined;
  if (imported) {
    return {
      source: imported.result.source,
      format: imported.format,
      diagnostics: [...findings, ...imported.result.warnings].map((warning) => ({
        ...warning,
        message: `${imported.format}: ${warning.message}`,
        severity: 'warning' as const,
        code: 'convert' as const,
      })),
    };
  }
  if (isMermaid(readable)) {
    const result = fromMermaid(readable);
    return {
      source: result.source,
      format: 'mermaid',
      diagnostics: [...findings, ...result.warnings].map((warning) => ({
        ...warning,
        message: `mermaid: ${warning.message}`,
        severity: 'warning' as const,
        code: 'convert' as const,
      })),
    };
  }
  return { source: input, format: 'yuhwa', diagnostics: [] };
}

/** what `parse` takes from the render options */
const parseOpts = (opts: Options, themeFile?: string): ParseOptions => ({
  resolve: opts.resolve,
  file: opts.file,
  kit: opts.kit,
  vars: opts.vars,
  settings: opts.settings,
  classes: opts.classes,
  themes: opts.themes,
  themeFile,
});

/**
 * `laidOut` repainted in the theme `name`, without laying it out again, when that
 * theme's layout metrics match the ones `laidOut` was laid out with. Undefined
 * otherwise, or when a plugin's `afterLayout` hook may have used the theme.
 */
function restyle(diagram: Diagram, laidOut: Layout, name: string | undefined, side: ColorScheme): Layout | undefined {
  const theme = diagramTheme(diagram.settings, diagram.themes, name, side);
  if (AFTER_LAYOUT.length || LAYOUT_METRICS.some((key) => theme[key] !== laidOut.theme[key])) {
    return undefined;
  }
  const nodes = new Map(
    [...laidOut.nodes].map(([id, node]) => [
      id,
      { ...node, style: resolveNodeStyle(effectiveProps(diagram, node.decl), theme) },
    ]),
  );
  const groups = laidOut.groups.map((group) => ({
    ...group,
    style: resolveGroupStyle({ ...group.decl, props: effectiveProps(diagram, group.decl) }, theme),
  }));
  const edges = laidOut.edges.map((edge) => ({
    ...edge,
    style: resolveEdgeStyle(diagram, edge.decl, effectiveProps(diagram, edge.decl), theme, edge.style.curve),
  }));
  const panels = laidOut.panels.map((panel) => {
    const ctx = { ...panel.ctx, theme: panelTheme(theme, panel.decl.props, diagram.themes) };
    // as layout does: a kind's per-pass geometry is computed by `measure`, then reused by `render`
    if (!panel.decl.failed) {
      registry.panels.get(panel.decl.kind)?.measure(panel.decl.data, ctx);
    }
    // Object.create keeps the lazy `handles` getter
    return Object.assign(Object.create(panel) as typeof panel, { ctx });
  });
  return { ...laidOut, theme, nodes, groups, edges, panels };
}

/** a pair (`theme: paper, midnight`): one SVG whose colors follow `prefers-color-scheme` (see `core/scheme.ts`) */
function renderBothSides(
  diagram: Diagram,
  name: string | undefined,
  source: string,
  format: Result['format'],
  opts: Options,
): Result {
  const idPrefix = `yuhwa-${hash(source + ':pair')}`;
  const lightOpts: Options = { idPrefix, ...opts, theme: name, scheme: 'light' };
  const laidOut = layout(diagram, lightOpts);
  // same metrics: only the colors change, so the light layout serves the dark drawing.
  // Taken before the light render, which writes into the panels' ctx.
  const reused = restyle(diagram, laidOut, name, 'dark');
  const light = renderSvg(diagram, laidOut, lightOpts);
  const darkOpts: Options = { ...lightOpts, scheme: 'dark' };
  // the second pass reports what the first already did
  const seen = diagram.diagnostics.length;
  const dark = renderSvg(diagram, reused ?? layout(diagram, darkOpts), darkOpts);
  diagram.diagnostics.length = seen;
  const merged = mergeSchemes(light, dark, idPrefix);
  if (!merged.ok) {
    diagram.diagnostics.push({
      line: 0,
      message: 'The theme could not follow dark mode here; the light theme is used',
      severity: 'warning',
      code: 'layout',
    });
  }
  return { svg: merged.svg, source, format, diagram, layout: laidOut, diagnostics: diagram.diagnostics };
}

export type { TextOptions };

/**
 * Parse, lay out and draw a diagram as text: box-drawing characters, or plain
 * ASCII with `ascii: true`. Panels draw themselves when their kind has a text
 * form (sequence, files); others get a placeholder line. Never throws.
 */
export function renderText(
  input: string | DiagramJSON,
  opts: Options & TextOptions = {},
): Omit<Result, 'svg'> & { text: string } {
  const { source, format, diagnostics: pre } = toSource(input);
  const diagram = parse(source, parseOpts(opts));
  diagram.diagnostics.unshift(...pre);
  const laidOut = layout(diagram, { ...opts, theme: undefined });
  const text = drawText(diagram, laidOut, opts);
  return { text, source, format, diagram, layout: laidOut, diagnostics: diagram.diagnostics };
}

/** the parsed diagram and the theme name it draws: a theme file's, else `opts.theme`, else its own `theme:` */
function prepare(input: string | DiagramJSON, opts: Options) {
  const { source, format, diagnostics: pre } = toSource(input);
  // `theme: './brand.yu'` names a theme file: its theme wins over the diagram's `theme:`
  const themeFile = opts.theme ? themeFilePath(opts.theme) : undefined;
  const diagram = parse(source, parseOpts(opts, themeFile));
  diagram.diagnostics.unshift(...pre);
  const name = themeFile ? diagram.settings.theme : (opts.theme ?? diagram.settings.theme);
  return { source, format, diagram, name };
}

/** Parse, lay out and render a diagram to an SVG string. Never throws on bad input. */
export function render(input: string | DiagramJSON, opts: Options = {}): Result {
  const { source, format, diagram, name: given } = prepare(input, opts);
  // a reader with a color scheme and a diagram without a theme: the default pair follows it
  const name = given === undefined && opts.scheme ? DEFAULT_PAIR : given;
  if (!opts.scheme && diagramTheme(diagram.settings, diagram.themes, name).darkSide) {
    return renderBothSides(diagram, name, source, format, opts);
  }
  const laidOut = layout(diagram, { ...opts, theme: name });
  const svg = renderSvg(diagram, laidOut, { idPrefix: `yuhwa-${hash(source + (name ?? ''))}`, ...opts });
  return { svg, source, format, diagram, layout: laidOut, diagnostics: diagram.diagnostics };
}

/** a diagram drawn once per color scheme; `dark` only when its theme has a dark side */
export interface Sides {
  light: Result;
  dark?: Result;
}

/**
 * One SVG per color scheme, for pages that swap two images: what `render`
 * draws with `scheme: 'light'` and `scheme: 'dark'`, parsed once. No theme
 * draws paper and midnight. When only the colors change, the dark image reuses the
 * light layout. `dark` is left out for a theme of one side, which looks the
 * same in both. Never throws on bad input.
 */
export function renderSides(
  input: string | DiagramJSON,
  { darkTheme, ...opts }: Omit<Options, 'scheme'> & Pick<ViewOptions, 'darkTheme'> = {},
): Sides {
  // one image that follows dark mode by itself
  if (darkTheme === false) {
    return { light: render(input, opts) };
  }
  const { source, format, diagram, name: given } = prepare(input, opts);
  const name = given ?? DEFAULT_PAIR;
  const lightOpts: Options = { idPrefix: `yuhwa-${hash(source + name)}`, ...opts, theme: name, scheme: 'light' };
  const laidOut = layout(diagram, lightOpts);
  const hasDark = !!diagramTheme(diagram.settings, diagram.themes, name).darkSide;
  // taken before the light render, which writes into the panels' ctx
  const reused = hasDark ? restyle(diagram, laidOut, name, 'dark') : undefined;
  const light: Result = {
    svg: renderSvg(diagram, laidOut, lightOpts),
    source,
    format,
    diagram,
    layout: laidOut,
    diagnostics: diagram.diagnostics,
  };
  if (!hasDark) {
    return { light };
  }
  // the dark pass reports what the light one did, and what only it hits: those stay on `dark`
  const seen = diagram.diagnostics.length;
  const darkOpts: Options = { ...lightOpts, scheme: 'dark' };
  const darkLayout = reused ?? layout(diagram, darkOpts);
  const svg = renderSvg(diagram, darkLayout, darkOpts);
  const diagnostics = diagram.diagnostics.slice();
  diagram.diagnostics.length = seen;
  return {
    light,
    dark: { svg, source, format, diagram: { ...diagram, diagnostics }, layout: darkLayout, diagnostics },
  };
}

export {
  parse,
  joinPath,
  isYuhwaPath,
  KIT_FILE,
  nearestKit,
  KNOWN_SETTINGS,
  SETTING_HELP,
  SETTING_VALUES,
  PANELS,
  type OptionValue,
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
  diagramTheme,
  hasDarkSide,
  fontStack,
  fontFamilies,
  isGenericFont,
  bool,
} from './core/theme.ts';
export { SHAPES, portOn } from './core/shapes.ts';
export { ALIGN_SIDES } from './core/align.ts';
export { dashFor, lineStyle, groupPath, groupProp, isLane, type LineStyle } from './core/style.ts';
export {
  formatLayout,
  writeLayout,
  writePanelDrag,
  writePanelDrop,
  dropPartOffset,
  setProp,
  setProps,
  setLabel,
  setSetting,
  setPartTone,
  editPart,
  addEdge,
  addNode,
  groupNodes,
  removeElement,
  editingFor,
  panelHandles,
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
  fromGitLog,
  fromGitActivity,
  isGitLog,
  GIT_LOG_FORMAT,
  type GitLogOptions,
  type GitActivityOptions,
} from './convert/gitlog.ts';
export {
  fromTable,
  parseTable,
  parseNumber,
  parseDate,
  TABLE_KINDS,
  TABLE_ROLES,
  type Table,
  type TableKind,
  type TableOptions,
  type Role as TableRole,
} from './convert/table.ts';
export { fromPackages, type PackageFile, type DepsOptions } from './convert/deps.ts';
export { fromSql, isSql } from './convert/sql.ts';
export { fromFiles, parseGitStatus, formatSize, type FileStatus, type FilesOptions } from './convert/files.ts';
export { fromTypeScript, type SourceFile, type TypeScriptOptions } from './convert/typescript.ts';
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
export {
  use,
  unuse,
  registry,
  registryVersion,
  panelTitle,
  panelExample,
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
export { esc, parseInline, renderSegs, segsW, tspans, type Seg, type InkColors } from './core/inline.ts';
export {
  registerTheme,
  createTheme,
  themeKeys,
  themeSource,
  themeNames,
  themePair,
  DEFAULT_PAIR,
  THEME_KEYS,
  isSafeCss,
  isSafeLink,
  ramp,
  RAMPS,
  resolveColor,
  colorNames,
  type Theme,
  type ToneSpecs,
  type ThemeInput,
  type ColorScheme,
} from './core/theme.ts';
export { renderHead } from './core/extend.ts';
