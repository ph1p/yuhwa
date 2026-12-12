# JavaScript API

::: code-group

```sh [npm]
npm install yuhwa
```

```sh [pnpm]
pnpm add yuhwa
```

:::

```ts
import { render } from 'yuhwa';
```

The package is ESM with TypeScript types. The core has no DOM access and no
dependencies.

| import                | contents                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `yuhwa`               | the core API below                                                                                                                                      |
| `yuhwa/browser`       | the core API, plus a browser `render`, `run` and the `<yuhwa-diagram>` element                                                                          |
| `yuhwa/files`         | `fetchImports` with a loader of your own, `nearestKit` and the import path helpers, without the renderer: for an editor host or a server                |
| `yuhwa/yuhwa.iife.js` | the browser build for a `<script>` tag; global `Yuhwa`                                                                                                  |
| `yuhwa/markdown-it`   | markdown-it plugin (VitePress, Eleventy)                                                                                                                |
| `yuhwa/remark`        | remark plugin (Docusaurus, Vocs, Nextra, Fumadocs, Rspress, MDX)                                                                                        |
| `yuhwa/astro`         | Astro and Starlight integration                                                                                                                         |
| `yuhwa/satteri`       | Sätteri plugin (the Astro 7 Markdown processor), for a hand-built pipeline                                                                              |
| `yuhwa/vuepress`      | VuePress 2 plugin                                                                                                                                       |
| `yuhwa/slidev`        | Slidev codeblock transformer                                                                                                                            |
| `yuhwa/ironmark`      | ironmark plugin: renders fences in `.md` and `.mdx` at build time or run time                                                                           |
| `yuhwa/vite`          | Vite plugin: `import svg from './x.yu'`                                                                                                                 |
| `yuhwa/plugin`        | helpers and types for writing a plugin, see [Writing a plugin](./guide/plugins#writing-a-plugin)                                                        |
| `yuhwa/lsp`           | the language service; `/server`, `/browser` (Web Worker) and `/client`, see [Language server](./guide/lsp#in-the-browser)                               |
| `yuhwa/style.css`     | light/dark switching for the docs plugins                                                                                                               |
| `yuhwa/zoom`          | pan and zoom for the docs plugins; exports `zoomable`, `zoomHeight`, `zoomScript` and `installZoom`, see [Zoom and pan](./guide/embedding#zoom-and-pan) |
| `yuhwa/canvas`        | `output: 'canvas'` for the docs plugins: draws each diagram into a canvas; exports `installCanvas`, see [Output](./guide/integrations#output)           |
| `yuhwa/llms.txt`      | the language reference as text                                                                                                                          |

The docs plugins are described in [Docs sites and frameworks](./guide/integrations).

::: warning `yuhwa/browser` runs on import
Importing the browser entry renders every yuhwa block on the page once the
DOM is ready, like the script tag. To render only on demand, import from
`yuhwa` and call `render` yourself.
:::

## render

```ts
function render(input: string | DiagramJSON, opts?: Options): Result;
```

Parses, lays out and renders a diagram. `input` can be yuhwa source, a
[supported Mermaid diagram](./guide/mermaid#what-converts), a JSON string or a
JSON object. `render` reports invalid input through `diagnostics`.

```ts
type OptionValue = string | number | boolean; // numbers and booleans become text

interface Options {
  theme?: string; // overrides the theme: setting (settings: { theme } is a default instead); a theme name or a .yu theme file (read with resolve)
  measure?: Measure; // text width function, see below
  measureFor?: (theme: Theme) => Measure; // builds a measure from the resolved theme
  idPrefix?: string; // prefix for ids inside the SVG
  interactive?: boolean; // wide hit areas and data attributes for editors
  width?: number | string; // fixed width attribute
  transparent?: boolean; // no background rect
  snapGrid?: number; // draw a grid dot every n units
  resolve?: (path: string) => string | undefined; // reads import "..." targets
  file?: string; // path of this source; imports resolve against it
  kit?: string | string[] | false; // kit files (read with resolve) whose themes, settings, classes, variables and components every diagram shares
  vars?: Record<string, OptionValue>; // global variables: { env: 'prod' } for $env; the file's own definitions win
  settings?: Record<string, OptionValue>; // settings every diagram starts with, as in a kit: { direction: 'right' }; the file's own win
  classes?: Record<string, Record<string, OptionValue>>; // classes by name: { service: { fill: 'blue' } } for .service
  themes?: Record<string, Record<string, OptionValue>>; // themes by name, as theme blocks: { brand: { base: 'midnight', accent: '#f97316' } }
  scheme?: 'light' | 'dark'; // draw one side of a theme pair; no theme then means paper or midnight
}

interface Result {
  svg: string; // self-contained SVG markup
  source: string; // yuhwa source (converted for Mermaid and JSON)
  format: 'yuhwa' | 'mermaid' | 'json';
  diagram: Diagram; // parsed model
  layout: Layout; // positions of every node, group and edge
  diagnostics: Diagnostic[]; // { line, severity: 'error' | 'warning', message, code }
}
```

Every diagnostic carries a stable `code`, so tools can react to a kind of
problem without matching the message text, which may change:

| `code`                | meaning                                                   |
| --------------------- | --------------------------------------------------------- |
| `syntax`              | an error from the parser: the line cannot be used         |
| `parse`               | a parser warning: part of the line was dropped or doubted |
| `lint`                | an unknown or misspelled prop, setting or value           |
| `layout`              | a layout request that cannot be met                       |
| `limit`               | a size limit cut the diagram short                        |
| `convert`             | part of a Mermaid or JSON input did not carry over        |
| `unsupported-diagram` | a Mermaid diagram type yuhwa does not convert             |
| `unformatted`         | `yuhwa lint`: the file is not formatted                   |

`yuhwa lint` adds its own codes, such as `unused-class`. The type is exported as
`DiagnosticCode`.

`import "./shared.yu"` needs `resolve`. It gets the path joined to
`file` and returns the source, or `undefined` when it does not exist. In Node:

```ts
const resolve = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : undefined);
render(readFileSync('docs/checkout.yu', 'utf8'), { file: 'docs/checkout.yu', resolve });
```

In the browser, look the path up in a map you filled earlier.
`fetchImports` from `yuhwa/browser` fills one: it fetches every
import, and their imports, before the synchronous `render`.

```ts
import { fetchImports, render } from 'yuhwa/browser';

const file = '/docs/checkout.yu';
const source = await (await fetch(file)).text();
const files = await fetchImports(source, file);
render(source, { file, resolve: (p) => files[p] });
```

`resolve` is synchronous. URLs are passed through unchanged, so a resolver can
also serve prefetched remote files.

`yuhwa/files` has the same `fetchImports` without the renderer. Pass it a
`load(path)` that reads from wherever the files live, such as a disk or an
editor's open documents.

Ids inside the SVG get a prefix derived from the source. Several diagrams
can therefore share a page.

### One image per color scheme

```ts
function renderSides(input: string | DiagramJSON, opts?: Omit<Options, 'scheme'>): { light: Result; dark?: Result };
```

Draws the light and the dark side of a diagram as two SVGs, for pages that
swap two images. It gives what `render` gives with `scheme: 'light'` and
`scheme: 'dark'`, but parses once. When only the colors differ, the dark
image also reuses the light layout. No theme draws `paper, midnight`. `dark` is
left out for a single theme, because it looks the same in both.
Problems that only the dark pass hits are in `dark.diagnostics`.

### Text render

`renderText(input, opts?)` draws the diagram as text with box-drawing
characters, or plain ASCII with `{ ascii: true }`. It takes the same options as
`render` and returns `{ text, source, format, diagram, layout, diagnostics }`.
Panels with a text form draw through the optional `text(data, { ascii })` hook
on `PanelKind`. See [CLI text output](./guide/cli#render) for the built-in kinds
that implement it.

```ts
import { renderText } from 'yuhwa';

console.log(renderText('a -> b: calls').text);
```

### Layout check

`checkFit(svg, diagram)` warns where text likely overflows its box (`overflow`)
or covers other text (`overlap`). Same as `yuhwa check --fit`.

```ts
import { checkFit, render } from 'yuhwa';

const result = render(source);
const hints = checkFit(result.svg, result.diagram);
```

### Browser render

`render` from `yuhwa/browser` (and `Yuhwa.render` in the script build)
measures text with a canvas for exact box sizes. When no theme is set, or the
theme is a pair, it passes the reader's color scheme as `scheme`, so the
diagram is drawn in one side: `paper` or `midnight` with no theme.

`run(root?, opts?)` renders every yuhwa block under `root` (default
`document`).

`mount(el, source, opts?)` renders into an element and keeps it there, for
live previews and editors. It returns `{ result, update, destroy }`:
`update(source, opts?)` re-renders in place (options merge over the earlier
ones), and `destroy()` empties the element.

`run` and `mount` take the [options of the docs integrations](./guide/integrations#options)
that apply to a page: the `render` options plus `output: 'svg' | 'img' | 'png' | 'canvas'`,
`zoom` (`true`, a height, or the [viewer's options](./guide/embedding#zoom-and-pan))
and `darkTheme`. With no theme set, or a pair, the diagram follows the
reader's light or dark mode as it changes; an update to a fixed theme stops
that, and so does `darkTheme: false`, which draws one SVG that follows it by itself. Web fonts are
looked for again only when an update changes the theme's font.

```ts
import { mount } from 'yuhwa/browser';

const view = mount(document.querySelector('#preview')!, textarea.value);
textarea.addEventListener('input', () => {
  const { diagnostics } = view.update(textarea.value);
  status.textContent = diagnostics.map((d) => `${d.line}: ${d.message}`).join('\n');
});
```

### Canvas and image

`renderCanvas` from `yuhwa/browser` renders a diagram and draws it into a
canvas. It returns the usual `Result` plus `canvas`. To save an image, use
the canvas's own `toBlob` or `toDataURL`:

```ts
import { renderCanvas } from 'yuhwa/browser';

const { canvas } = await renderCanvas(source, { scale: 2 });
document.body.append(canvas);
canvas.toBlob((png) => upload(png), 'image/png');
```

| option       | default            | meaning                                                        |
| ------------ | ------------------ | -------------------------------------------------------------- |
| `scale`      | `devicePixelRatio` | pixels per SVG unit                                            |
| `canvas`     | a new canvas       | canvas to draw into                                            |
| `background` | none               | fill behind the diagram, e.g. for JPEG                         |
| `fonts`      | `'page'`           | fonts to embed: `'page'`, a list of `{ family, url }`, `false` |

`svgToCanvas(svg, opts)` does the same for an SVG string you already have.
It is exported from `yuhwa` too, which has no side effects on import, so an
app can use it without the script-tag runtime:

```ts
import { render, svgToCanvas } from 'yuhwa';

const canvas = await svgToCanvas(render(source).svg, { scale: 2 });
```

The SVG is drawn as an image, which cannot reach the page's web fonts. By
default yuhwa embeds the page's `@font-face` fonts that the diagram names.
`embedFonts(svg, fonts?)` does only that step and returns the SVG.
`loadFonts(svg)` loads the page's web fonts the SVG names and resolves `true`
when one arrived, so a diagram measured with a fallback can be rendered again.
See [Fonts](./guide/fonts.md#canvas-and-png-in-the-browser).

## Lower-level steps

```ts
import { parse, layout, renderSvg } from 'yuhwa';

const diagram = parse(source); // Diagram, with diagnostics
const positions = layout(diagram, opts); // Layout
const svg = renderSvg(diagram, positions, opts);
```

The `Diagram` holds everything the source declared, after imports,
variables and components are applied:

| field                                | contents                                                   |
| ------------------------------------ | ---------------------------------------------------------- |
| `settings`, `classes`                | top-level settings and class props                         |
| `nodes`, `edges`, `groups`, `panels` | the declarations, each with a `ref` to its source line     |
| `layout`                             | the `layout { }` overrides                                 |
| `imports`                            | resolved paths of imported files, in order                 |
| `vars`                               | `$name` values, by name without the `$`                    |
| `defs`                               | components: `{ name, params: { name, default? }[], body }` |
| `exports`                            | names after `export`, when the file has any                |
| `sharedSettings`                     | settings the file exports (`export theme: midnight`)       |
| `data`                               | what plugin statements parsed, keyed by plugin             |
| `diagnostics`                        | errors and warnings with line numbers                      |

A `ref` with `generated: true` points at a line that a component call or a
variable expanded. `setProp` does not edit such a line; it appends an
`id [props]` line instead.

`toSource(input)` converts Mermaid, JSON, a SQL schema or a git log into
yuhwa source without rendering. It returns `{ source, format, diagnostics }`.
`fromMermaid` and `fromJSON` expose the converters directly.

### From real data

These importers turn project data into yuhwa source. Each returns
`{ source, warnings }`, where a warning is `{ line, message }`. None reads the
disk or runs a process: the [`yuhwa from`](./guide/real-data) command does
that and passes them the text.

| function                       | input                                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fromGitLog(text, opts?)`      | `git log --format=` `GIT_LOG_FORMAT`, any order; `opts`: `title`, `main`, `direction`                                                                   |
| `fromSql(text, opts?)`         | `CREATE TABLE` and `ALTER TABLE` statements; `opts`: `title`, `direction`                                                                               |
| `fromFiles(paths, opts?)`      | file paths; `opts`: `title`, `status`, `sizes` (bytes by path), `depth`                                                                                 |
| `fromTypeScript(files, opts?)` | `{ path, text }[]` of TypeScript sources, no `typescript` package needed; `opts`: `title`, `direction`, `exported`, `associations`, `groups`            |
| `fromTable(input, opts?)`      | CSV, TSV, JSON or Markdown table text, or a `{ columns, rows }` table; `opts`: `as` (one of `TABLE_KINDS`), `title`, `type`, `columns` (role to header) |
| `fromGitActivity(text, opts?)` | one date per line, as `git log --format=%ad --date=short` prints them; `opts`: `title`, `from`, `to`                                                    |
| `fromPackages(files, opts?)`   | `{ path, text }[]` of package.json files, the workspace root first; `opts`: `title`, `external`, `production`, `direction`                              |

`isGitLog(text)` and `isSql(text)` are the checks `toSource` uses.
`parseGitStatus(porcelain)` reads `git status --porcelain` into the `status`
that `fromFiles` takes, and `formatSize(bytes)` writes `1.5 KB`.
`parseTable(text)` reads a table without drawing it, and `parseNumber` and
`parseDate` read the cell formats `fromTable` understands. `TABLE_ROLES`
lists the roles `columns` takes.

## Editing source

These helpers change source text in place and keep the user's formatting.
The visual editor uses them.

| function                                                         | does                                                                                                                                            |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `setProp(source, { kind, id }, key, value)`                      | set or remove (`null`) a prop on a node, edge or group                                                                                          |
| `setSetting(source, key, value)`                                 | set or remove a top-level setting                                                                                                               |
| `writeLayout(source, overrides)`                                 | replace the `layout { }` block                                                                                                                  |
| `formatLayout(overrides)`                                        | the `layout { }` block as text                                                                                                                  |
| `setLabel(source, target, text)`                                 | change the label of a node, edge or group                                                                                                       |
| `setPartTone(source, panelId, partId, tone)`                     | color one panel part; `null` removes the color                                                                                                  |
| `editPart(source, panelId, edit)`                                | set a field on a panel part, move, add or remove it; returns `{ source, id }` with the part's id afterwards                                     |
| `addNode(source, { id, label?, from?, group? })`                 | add a node, inside a group and with an edge from `from` when given                                                                              |
| `removeElement(source, { kind, id })`                            | delete a node (with its edges), an edge or a panel, or unwrap a group; returns the source unchanged when the element shares a line              |
| `parseProps(text)` / `serializeProps(props)`                     | read and write `[key: value]` lists                                                                                                             |
| `splitTrailingProps(text)` / `setTrailingProp(line, key, value)` | read and change the `[props]` that end a line                                                                                                   |
| `setLineProp(line, head, key, value, accept?)`                   | change one prop on a panel line whose `[props]` sit before the colon or at the end; `onlyColor` is the `accept` for lines that end in free text |

## Markdown

`processMarkdown(markdown, opts)` is what `yuhwa md` runs. It renders every
yuhwa block in a Markdown string and returns the new Markdown plus the SVG
files to write:

```ts
const { markdown, files, diagnostics } = processMarkdown(text, {
  file: mdPath,
  resolve,
  settings: {
    direction: 'right',
  },
});
// f.path is relative to the Markdown file
for (const f of files) writeFileSync(join(dirname(mdPath), f.path), f.svg);
```

It takes the diagram options of [`render`](#render) (`theme`, `themes`, `vars`,
`settings`, `classes`, `kit`, `resolve`) for every block. Each block gets a
dark image and a `<picture>` that follows `prefers-color-scheme`;
`darkTheme: false` writes one image per block instead.

`findBlocks(markdown)` lists the blocks with their line ranges, and
`replaceBlockSource(markdown, index, source)` swaps the source of the block at `index`.
`MD_LANGUAGES` holds the fence languages read as diagrams (`['yuhwa', 'yu']`).

## Plugins

Themes, chart and table rows, frames and the footer are plugins. All built-in
ones are registered on import. Add your own with `use`; see the
[plugin guide](./guide/plugins#writing-a-plugin).

```ts
import { use, registry, type YuhwaPlugin } from 'yuhwa';

use(myPlugin);
registry.rows.map((r) => r.kind); // every registered row kind
```

| export                                                                                                                                                                                             | contents                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `use(...plugins)`                                                                                                                                                                                  | registers plugins; a name already registered is skipped                                                                |
| `unuse(name)`                                                                                                                                                                                      | removes a plugin and restores what it replaced; `false` when no plugin has that name                                   |
| `registry`                                                                                                                                                                                         | `plugins`, `rows`, `frames` and `panels` (both `Map`s) and `decorations`                                               |
| `builtins`, `shapes`, `markers`, `themes`, `charts`, `tables`, `frames`, `legend`, `footer`, `sequence`, `timeline`, `chart`, `git`, `mindmap`, `gantt`, `quadrant`, `kanban`, `storymap`, `files` | the built-in plugins                                                                                                   |
| `YuhwaPlugin`, `RowKind`, `RowCtx`, `RowPaint`, `FrameKind`, `Decoration`, `PanelKind`, `PanelCtx`                                                                                                 | plugin types                                                                                                           |
| `perPass(fn)`                                                                                                                                                                                      | caches a panel's geometry for one layout pass, see [Panel kinds](./guide/plugins#working-out-the-geometry-once)        |
| `recolor(fn)`                                                                                                                                                                                      | an `editPart` for panels whose parts only take a color                                                                 |
| `optionKind(o)`, `PanelOption`                                                                                                                                                                     | the field type of a `PanelKind` option: `select`, `color`, `number`, `flag`, `date` or `text`                          |
| `renderHead`, `dashFor`, `lineStyle`                                                                                                                                                               | edge ends and dash patterns, shared with graph edges                                                                   |
| `joinPath(from, rel)`                                                                                                                                                                              | how import paths are resolved, for custom resolvers                                                                    |
| `parseInline`, `segsW`, `renderSegs`, `tspans`                                                                                                                                                     | inline markup helpers for rows                                                                                         |
| `ASCII_GLYPHS`, `UNICODE_GLYPHS`, `JOIN_N`, `JOIN_E`, `JOIN_S`, `JOIN_W`, `plainText`, `Glyphs`                                                                                                    | box-drawing glyphs, join bits and plain label text for a panel's `text` output                                         |
| `esc(text)`                                                                                                                                                                                        | escapes `& < > "` so user text is safe inside a row's or panel's SVG                                                   |
| `createTheme(name, keys, base?)`                                                                                                                                                                   | builds a `Theme` from the [theme keys](./guide/themes#your-own-theme), for `use({ themes: [...] })`                    |
| `registerTheme`, `ramp`, `RAMPS`, `ThemeInput`                                                                                                                                                     | theme building blocks; `ThemeInput` is a `Theme` whose `edge.ink` may be left out                                      |
| `isSafeCss(value)`, `isSafeLink(url)`                                                                                                                                                              | guards for plugin output: a CSS value that cannot leave its attribute, a link that is http(s), mailto, `#` or relative |

### Slim build

`yuhwa/slim` is the same API with no plugin registered: no themes beyond the
default, no shapes beyond boxes, no panel kinds, no card rows. Register what
your diagrams use from `yuhwa/plugins`, which exports each built-in by name and
all of them as `builtins`. A bundler then leaves the rest out.

```ts
import { render, use } from 'yuhwa/slim';
import { themes, shapes, sequence } from 'yuhwa/plugins';

use(themes, shapes, sequence);
render('theme: forest\na -> b [shape: cylinder]');
```

Anything that needs a missing plugin is reported, never thrown: `Unknown shape
"cylinder" (none registered: use the shapes plugin)`. `guide()` describes every
built-in, so it is only exported from `yuhwa`.

## Text measuring

Box sizes depend on text width. Node has no fonts, so the core uses
`approxMeasure`, a per-character width table. In browsers,
`canvasMeasure(font)` measures exactly. Pass your own `measure` to match a
specific font:

```ts
type Measure = (text: string, fontSize: number, weight: number, mono: boolean) => number;
```

The table is tuned for Inter. An SVG shown as `<img>` cannot load web fonts
and falls back to a system face up to 8% wider. So with `approxMeasure`,
left-aligned text that sizes its own box (the title, kanban cards, the wardley
annotation list) reserves that extra width. A plugin does the same with
`startMeasure(ctx.measure)` from `yuhwa/plugin`; with any other measure it
returns that measure unchanged.

The font usually comes from the theme, which is only known after parsing.
`measureFor` builds the measure from the resolved theme, with custom themes
and the `font:` setting applied:

```ts
render(source, { measureFor: (theme) => canvasMeasure(theme.font) });
```

## Constants

| export                                             | contents                                                                                                                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `THEMES`, `THEME_NAMES`, `getTheme(name, custom?)` | theme objects and names; pass `diagram.themes` to resolve themes defined in the file                                       |
| `themeNames(custom?)`                              | built-in names plus the given custom ones                                                                                  |
| `themePair(value)`, `DEFAULT_PAIR`                 | the one or two names of a `theme:` value; `'paper, midnight'`, what no theme draws in dark mode                            |
| `getTheme(name, custom?, 'dark')`                  | the theme drawn in dark mode: the dark side, or the theme itself                                                           |
| `diagramTheme(settings, custom?, name?, scheme?)`  | the theme a diagram draws, with the theme keys it sets as settings on top                                                  |
| `hasDarkSide(name?, custom?, settings?)`           | whether a diagram draws a dark side; no name means `paper, midnight`, which does; `settings` adds the diagram's theme keys |
| `THEME_KEYS`                                       | the keys a `theme` block takes, with descriptions                                                                          |
| `themeKeys(theme)`                                 | a `Theme` as the flat keys a `theme` block takes                                                                           |
| `themeSource(name, custom?, as?)`                  | a theme's whole definition as `theme name` source with every key, ready to copy and change                                 |
| `KIT_FILE`, `nearestKit(file, exists)`             | `yuhwa.kit.yu`, and the nearest one above `file` among the paths `exists` knows                                            |
| `TONES`                                            | tone names                                                                                                                 |
| `SHAPES`                                           | node shape names                                                                                                           |
| `ALIGN_SIDES`                                      | the sides `align` takes                                                                                                    |
| `portOn(box, side, t, spread?, depth?)`            | where an edge meets a shape's outline, for `ShapeKind.port`                                                                |
| `KNOWN_SETTINGS`                                   | setting keys                                                                                                               |
| `SETTING_HELP`                                     | what a setting does and which prop overrides it                                                                            |
| `NODE_PROPS`, `EDGE_PROPS`, `GROUP_PROPS`          | known prop names per element                                                                                               |
| `guide()`                                          | the language reference (same as `yuhwa guide`), with plugins `use`d so far; `GUIDE` is its deprecated load-time copy       |
| `guideKinds()`, `guideFor(kind)`                   | panel kinds, and one kind's page (same as `yuhwa guide <kind>`)                                                            |
| `verifyPanel(kind)`                                | what a registered panel kind lacks, for a plugin's tests; see [Testing a panel](./guide/plugins#testing-a-panel)           |
