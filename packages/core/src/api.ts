import type { Diagram, Diagnostic, Layout } from './core/types.ts';
import { parse, type ParseOptions } from './core/parse.ts';
import { themeFilePath } from './core/path.ts';
import { applySettings, layout, type LayoutOptions } from './core/layout.ts';
import { AFTER_LAYOUT } from './core/extend.ts';
import { effectiveProps, panelTheme, resolveEdgeStyle, resolveGroupStyle, resolveNodeStyle } from './core/style.ts';
import { renderSvg, type RenderOptions } from './core/render.ts';
import { mergeSchemes } from './core/scheme.ts';
import { registry } from './core/plugin.ts';
import { getScheme, getTheme, SCHEMES, type Scheme, type Theme } from './core/theme.ts';
import { drawText, type TextOptions } from './core/ascii.ts';
import { fromJSON, type DiagramJSON } from './convert/json.ts';
import { fromMermaid, isMermaid, isOtherMermaid } from './convert/mermaid.ts';
import { fromGitLog, isGitLog } from './convert/gitlog.ts';
import { fromSql, isSql } from './convert/sql.ts';

export interface Options extends LayoutOptions, RenderOptions {
  /**
   * Reads files named by `import "..."`: gets the resolved path, returns the
   * source or undefined. In Node: `(p) => readFileSync(p, 'utf8')`.
   */
  resolve?: ParseOptions['resolve'];
  /** path of the source being rendered; relative imports resolve against it */
  file?: string;
  /**
   * Kit files (`.yu`, read through `resolve`) whose themes, classes,
   * variables, components and settings this diagram shares, as if imported
   * with everything exported. The diagram's own definitions and settings win.
   * The CLI finds `yuhwa.kit.yu` by itself.
   */
  kit?: ParseOptions['kit'];
  /** variables the diagram sees as if defined at its top: `{ brand: 'violet' }` for `$brand` */
  vars?: ParseOptions['vars'];
  /**
   * The reader's colour scheme. Set, a light/dark pair theme (`auto`), and a
   * diagram with no theme at all, draw only that side instead of one SVG that
   * follows `prefers-color-scheme`. The browser runtime sets it.
   */
  scheme?: 'light' | 'dark';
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
export function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return (h >>> 0).toString(36);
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
    const r = fromJSON(input);
    return {
      source: r.source,
      format: 'json',
      diagnostics: r.errors.map((message) => ({
        line: 1,
        message,
        severity: 'error' as const,
        code: 'convert' as const,
      })),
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
          code: 'unsupported-diagram',
          message: `Mermaid "${other}" is not supported; yuhwa has no equivalent for it`,
        },
      ],
    };
  }
  const imported = isGitLog(input)
    ? { format: 'git' as const, result: fromGitLog(input) }
    : isSql(input)
      ? { format: 'sql' as const, result: fromSql(input) }
      : undefined;
  if (imported) {
    return {
      source: imported.result.source,
      format: imported.format,
      diagnostics: imported.result.warnings.map((warning) => ({
        ...warning,
        message: `${imported.format}: ${warning.message}`,
        severity: 'warning' as const,
        code: 'convert' as const,
      })),
    };
  }
  if (isMermaid(input)) {
    const r = fromMermaid(input);
    return {
      source: r.source,
      format: 'mermaid',
      diagnostics: r.warnings.map((w) => ({
        ...w,
        message: `mermaid: ${w.message}`,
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
  themeFile,
});

/** the theme values layout reads: two themes that agree on these place everything alike */
const LAYOUT_METRICS = [
  'font',
  'mono',
  'fontSize',
  'strokeWidth',
  'edgeWidth',
  'radius',
] as const satisfies (keyof Theme)[];

/**
 * `L` repainted in the theme `name`, without laying it out again, when that
 * theme's layout metrics match the ones `L` was laid out with. Undefined
 * otherwise, or when a plugin's `afterLayout` hook may have used the theme.
 */
function restyle(d: Diagram, L: Layout, name: string): Layout | undefined {
  const theme = applySettings(getTheme(name, d.themes), d.settings);
  if (AFTER_LAYOUT.length || LAYOUT_METRICS.some((k) => theme[k] !== L.theme[k])) {
    return undefined;
  }
  const nodes = new Map(
    [...L.nodes].map(([id, n]) => [id, { ...n, style: resolveNodeStyle(d, n.decl, effectiveProps(d, n.decl), theme) }]),
  );
  const groups = L.groups.map((g) => ({
    ...g,
    style: resolveGroupStyle({ ...g.decl, props: effectiveProps(d, g.decl) }, theme),
  }));
  const edges = L.edges.map((e) => ({
    ...e,
    style: resolveEdgeStyle(d, e.decl, effectiveProps(d, e.decl), theme, e.style.curve),
  }));
  const panels = L.panels.map((p) => {
    const ctx = { ...p.ctx, theme: panelTheme(theme, p.decl.props, d.themes) };
    // as layout does: a kind's per-pass geometry is computed by `measure`, then reused by `render`
    if (!p.decl.failed) {
      registry.panels.get(p.decl.kind)?.measure(p.decl.data, ctx);
    }
    // Object.create keeps the lazy `handles` getter
    return Object.assign(Object.create(p) as typeof p, { ctx });
  });
  return { ...L, theme, nodes, groups, edges, panels };
}

/** a light/dark pair (`theme: auto`): one SVG whose colours follow `prefers-color-scheme` (see `core/scheme.ts`) */
function renderPair(diagram: Diagram, pair: Scheme, source: string, format: Result['format'], opts: Options): Result {
  const idPrefix = `yuhwa-${hash(source + 'auto')}`;
  const lightOpts = { idPrefix, ...opts, theme: pair.light };
  const L = layout(diagram, lightOpts);
  // same metrics: only the colours change, so the light layout serves the dark drawing.
  // Taken before the light render, which writes into the panels' ctx.
  const reused = restyle(diagram, L, pair.dark);
  const light = renderSvg(diagram, L, lightOpts);
  const darkOpts = { ...lightOpts, theme: pair.dark };
  // the second pass reports what the first already did
  const seen = diagram.diagnostics.length;
  const dark = renderSvg(diagram, reused ?? layout(diagram, darkOpts), darkOpts);
  diagram.diagnostics.length = seen;
  const merged = mergeSchemes(light, dark, idPrefix);
  if (!merged.ok) {
    diagram.diagnostics.push({
      line: 0,
      message: 'theme: auto could not follow dark mode here; the light theme is used',
      severity: 'warning',
      code: 'layout',
    });
  }
  return { svg: merged.svg, source, format, diagram, layout: L, diagnostics: diagram.diagnostics };
}

export type { TextOptions };

/**
 * Parse, lay out and draw a diagram as text: box-drawing characters, or plain
 * ASCII with `ascii: true`. Panels draw themselves when their kind has a text
 * form (sequence, treeview); others get a placeholder line. Never throws.
 */
export function renderText(
  input: string | DiagramJSON,
  opts: Options & TextOptions = {},
): Omit<Result, 'svg'> & { text: string } {
  const { source, format, diagnostics: pre } = toSource(input);
  const diagram = parse(source, parseOpts(opts));
  diagram.diagnostics.unshift(...pre);
  const L = layout(diagram, { ...opts, theme: undefined });
  const text = drawText(diagram, L, opts);
  return { text, source, format, diagram, layout: L, diagnostics: diagram.diagnostics };
}

/** Parse, lay out and render a diagram to an SVG string. Never throws on bad input. */
export function render(input: string | DiagramJSON, opts: Options = {}): Result {
  const { source, format, diagnostics: pre } = toSource(input);
  // `theme: './brand.yu'` names a theme file: its theme wins over the diagram's `theme:`
  const themeFile = opts.theme ? themeFilePath(opts.theme) : undefined;
  const diagram = parse(source, parseOpts(opts, themeFile));
  diagram.diagnostics.unshift(...pre);
  const name = themeFile ? diagram.settings.theme : (opts.theme ?? diagram.settings.theme);
  const pair = name === undefined && opts.scheme ? SCHEMES.auto : getScheme(name, diagram.themes);
  if (pair && !opts.scheme) {
    return renderPair(diagram, pair, source, format, opts);
  }
  const theme = pair ? pair[opts.scheme!] : themeFile ? name : opts.theme;
  const L = layout(diagram, { ...opts, theme });
  const svg = renderSvg(diagram, L, { idPrefix: `yuhwa-${hash(source + (theme ?? ''))}`, ...opts });
  return { svg, source, format, diagram, layout: L, diagnostics: diagram.diagnostics };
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
  PLAIN_THEMES,
  SCHEMES,
  TONES,
  getTheme,
  getScheme,
  pairOf,
  registerScheme,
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
  plainThemeNames,
  THEME_KEYS,
  isSafeCss,
  isSafeLink,
  ramp,
  RAMPS,
  type Theme,
  type ToneSpecs,
  type ThemeInput,
  type Scheme,
} from './core/theme.ts';
export { renderHead } from './core/extend.ts';
