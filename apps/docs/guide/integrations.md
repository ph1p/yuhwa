# Docs sites and frameworks

A build-time plugin turns each ` ```yuhwa ` fenced block into an SVG figure.
Readers download no JavaScript, and a broken diagram fails the build.

| site generator                                                       | setup                                    |
| -------------------------------------------------------------------- | ---------------------------------------- |
| [VitePress](#vitepress)                                              | `yuhwa/markdown-it`                      |
| [VuePress 2](#vuepress)                                              | `yuhwa/vuepress`                         |
| [Slidev](#slidev) (slide decks)                                      | `yuhwa/slidev`                           |
| [Astro](#astro-and-starlight), [Starlight](#astro-and-starlight)     | `yuhwa/astro`                            |
| [Docusaurus](#docusaurus)                                            | `yuhwa/remark`                           |
| [Vocs](#vocs)                                                        | `yuhwa/remark`                           |
| [Nextra](#nextra), [Fumadocs](#fumadocs), any MDX                    | `yuhwa/remark`                           |
| [Rspress](#rspress)                                                  | `yuhwa/remark`                           |
| [Eleventy](#eleventy), any markdown-it                               | `yuhwa/markdown-it`                      |
| [ironmark](#ironmark) (`.md`, `.mdx`, runtime)                       | `yuhwa/ironmark`                         |
| [Vite apps](#vite-apps) (React, Vue, Svelte, Solid)                  | `yuhwa/vite`                             |
| [Docsify](#docsify), [Hugo](#hugo), [Jekyll](#jekyll-and-plain-html) | the [script tag](./embedding#script-tag) |
| GitHub, GitLab, npm READMEs                                          | [`yuhwa md`](./markdown)                 |

Install once for all of them:

::: code-group

```sh [npm]
npm install -D yuhwa
```

```sh [pnpm]
pnpm add -D yuhwa
```

:::

## What the plugins do

Each ` ```yuhwa ` block becomes:

```html
<figure class="yuhwa" data-yuhwa>
  <img class="yuhwa-svg yuhwa-light" src="data:image/svg+xml,…" alt="Title" />
  <img class="yuhwa-svg yuhwa-dark" src="data:image/svg+xml,…" alt="Title" />
</figure>
```

- **Light and dark.** Every diagram renders twice, with `paper` and
  `midnight`. `yuhwa/style.css` shows the one that matches the site's color
  toggle. A block that sets `theme:` renders once.
- **Images, not inline SVG.** Vue sites strip the `<style>` inside an SVG, MDX
  rejects raw HTML, and diagram text would clutter search. `title:` becomes
  the `alt` text.
- **Imports.** `import "./shared.yu"` resolves against the Markdown file.
- **Errors fail the build** with file, line and message. `strict: false`
  shows them under the diagram instead.
- **Opt out per block.** ` ```yuhwa no-render ` stays a code block. See
  [Highlighting `no-render` blocks](#highlighting-no-render-blocks).

### Options

Every integration takes the [`render`](../api#render) options plus these. The
[Vite plugin](#vite), [`processMarkdown`](../api#markdown) and the browser's
[`mount`](../api#browser) take them too:

| option                | default           | effect                                                                                                                                                                |
| --------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `theme`               | `paper, midnight` | the theme of every diagram, over its own `theme:`; a [pair](./themes#dark-mode) draws a second image for dark mode                                                    |
| `darkTheme`           | `true`            | `false` draws one image, which follows dark mode by itself                                                                                                            |
| `themes`              |                   | [custom themes](./themes#from-javascript) by name: `{ brand: { base: 'midnight', accent: '#f97316' } }`                                                               |
| `vars`                |                   | [variables](./syntax#variables) every diagram sees: `{ brand: 'violet' }` for `$brand`                                                                                |
| `settings`            |                   | [settings](./syntax#settings) every diagram starts with: `{ direction: 'right' }`; a diagram's own settings win. `{ theme: 'ocean' }` is a theme a diagram can change |
| `classes`             |                   | [classes](./syntax#classes) by name: `{ service: { fill: 'blue' } }` for `.service`                                                                                   |
| `kit`                 | nearest kit       | a [kit](./themes#one-kit-for-every-diagram) file; by default the nearest `yuhwa.kit.yu` above the page, `false` for none                                              |
| `darkMode`            | `'class'`         | `'class'`: two images, switched by `style.css`; `'media'`: a `<picture>` that follows the OS setting and needs no CSS                                                 |
| `output`              | `'img'`           | what the page gets: `'img'`, `'svg'`, `'png'` or `'canvas'`, see [Output](#output)                                                                                    |
| `png`                 |                   | `{ scale, fonts, systemFonts }` for `output: 'png'`; scale 2 and system fonts by default                                                                              |
| `strict`              | `true`            | `false` shows errors under the diagram instead of failing the build                                                                                                   |
| `languages`           | `['yuhwa', 'yu']` | fence languages to render                                                                                                                                             |
| `sourceLang`          | `'text'`          | the language a `no-render` block goes to the site's highlighter as; `'yuhwa'` once it has [`yuhwa/grammar`](#highlighting-no-render-blocks)                           |
| `root`                |                   | folder that `file=` paths and their imports must stay inside; `file="/x.yu"` starts there                                                                             |
| `zoom`                | `false`           | `true` makes every figure a pan and zoom viewer; a number (pixels) or CSS length also sets its height                                                                 |
| `inlineScript`        | `false`           | with `zoom`, adds the viewer script to each page, for plain HTML output                                                                                               |
| `resolve`             | the disk          | reads `file=` and `import` targets: `(path) => string \| undefined`                                                                                                   |
| `snapGrid`, `measure` |                   | passed to [`render`](../api#render)                                                                                                                                   |

`themes`, `vars`, `settings` and `classes` are a kit in JavaScript, with no
`.yu` file:

```ts
remarkYuhwa({
  theme: 'brand, brand-night',
  themes: {
    brand: {
      base: 'paper',
      accent: '#f97316',
      radius: 10,
    },
    'brand-night': {
      base: 'brand',
      background: '#0b1020',
    },
  },
  settings: {
    direction: 'right',
    spacing: 'loose',
  },
  classes: {
    service: {
      fill: 'blue',
      shape: 'rounded',
    },
  },
  vars: {
    env: 'prod',
  },
});
```

Numbers and booleans become text. These win over a kit, and a diagram's own
definitions win over both.

`style.css` switches to dark under `.dark`, `[data-theme="dark"]`,
`[data-mode="dark"]` or `.theme-dark` on any ancestor, which covers every
generator here. Without a toggle it follows the OS.

### Output

| `output`          | the page gets                                    | fonts                                     | needs                               |
| ----------------- | ------------------------------------------------ | ----------------------------------------- | ----------------------------------- |
| `'img'` (default) | the SVG as an `<img>`                            | the reader's system fonts                 |                                     |
| `'svg'`           | the SVG inline; text can be selected, links work | the page's web fonts and system fonts     | markdown-it or Astro; not Vue sites |
| `'png'`           | a PNG drawn at build time, as an `<img>`         | the build machine's fonts and `png.fonts` | `@resvg/resvg-js` at build time     |
| `'canvas'`        | a `<canvas>` drawn in the reader's browser       | the page's web fonts and system fonts     | the `yuhwa/canvas` client script    |

```ts
remarkYuhwa({
  output: 'png',
  png: {
    scale: 3,
    fonts: ['fonts/Inter.ttf'],
  },
});
```

- **png** uses [resvg](https://github.com/thx/resvg-js), as
  [`yuhwa render -o x.png`](./cli#render) does. Install it with
  `npm install -D @resvg/resvg-js` or `pnpm add -D @resvg/resvg-js`. The image
  keeps the diagram's size with `scale` times the pixels. `png.fonts` takes
  ttf, otf and ttc files or folders, relative to where the build runs.
  `png.systemFonts: false` gives the same image on every machine and a faster
  build, since resvg reads only `png.fonts`.
- **canvas** keeps the SVG `<img>` in the page, so the diagram shows without
  JavaScript. `yuhwa/canvas` swaps in a canvas, with the page's web fonts
  embedded, as it nears the viewport. Astro and VuePress load the script.
  Elsewhere, import it once in the client code:

  ```ts
  import 'yuhwa/canvas';
  ```

A fence can pick its own output with `output=img`, `output=png` or
`output=canvas`:

````md
```yuhwa output=png
a -> b
```
````

A fence cannot pick `svg`, because MDX and Vue-based sites cannot take it.
VitePress, VuePress and Slidev compile each page as a Vue template, which
reads `{{ }}` in the SVG and drops its `<style>`. There, `output: 'svg'` falls
back to `'img'` with a warning.

### Highlighting `no-render` blocks

A `no-render` block goes to the site's highlighter as `text` by default.
Every highlighter knows `text`, so none fails the build or warns about an
unknown language. The block keeps its other flags, such as `{1,3}` or
`title="..."`.

For colored yuhwa source, give the highlighter the grammar and set
`sourceLang: 'yuhwa'`. `yuhwa/grammar` is the TextMate grammar of the VS Code
extension, known as `yuhwa` and `yu`:

```ts
import yuhwaGrammar from 'yuhwa/grammar';
```

| site      | where the grammar goes                                                  |
| --------- | ----------------------------------------------------------------------- |
| VitePress | `markdown: { languages: [yuhwaGrammar] }`                               |
| VuePress  | `shikiPlugin({ langs: [yuhwaGrammar] })`                                |
| Slidev    | `setup/shiki.ts`: `defineShikiSetup(() => ({ langs: [yuhwaGrammar] }))` |
| Astro     | `markdown: { shikiConfig: { langs: [yuhwaGrammar] } }`                  |
| Starlight | `starlight({ expressiveCode: { shiki: { langs: [yuhwaGrammar] } } })`   |
| Fumadocs  | `mdxOptions: { rehypeCodeOptions: { langs: [yuhwaGrammar] } }`          |
| Rspress   | `markdown: { shiki: { langs: [yuhwaGrammar] } }`                        |

```ts
// .vitepress/config.ts
import yuhwa from 'yuhwa/markdown-it';
import yuhwaGrammar from 'yuhwa/grammar';

export default defineConfig({
  markdown: {
    languages: [yuhwaGrammar],
    config: (md) => md.use(yuhwa, { sourceLang: 'yuhwa' }),
  },
});
```

Docusaurus and Nextra show a block in an unknown language as plain text, so
they need no grammar. Vocs keeps its own handling, see [Vocs](#vocs).

### Diagrams from files

A block can render a `.yu` or `.yuhwa` file instead of its own text:

````md
```yuhwa file="../diagrams/arch.yu"

```
````

- The path is relative to the Markdown file, and so are the file's imports.
- Leave the block empty. Text in it is ignored with a warning.
- A missing file fails the build.
- `root` keeps paths inside one folder; a path outside it is an error, and
  `file="/arch.yu"` starts at `root`.

```ts
remarkYuhwa({ root: 'docs' });
```

`yuhwa md` draws `file=` blocks too and keeps them as fences. See
[Markdown and GitHub](./markdown#options).

### Live reload

In dev, a page re-renders when a `file=` target or imported `.yu` file changes:

- **VitePress and VuePress**: the plugin hands the files to the dev server.
- **Slidev**: only the slides that read the files update.
- **Astro**: pages and `.mdx` files re-render. A content collection caches
  `.md` entries by text, so set `deferRender: true` on its loader, see
  [Astro and Starlight](#astro-and-starlight).
- **ironmark and Vite apps**: Vite watches the files.
- **Eleventy**: add `config.addWatchTarget('**/*.yu')`; Eleventy then rebuilds.
- **Other remark hosts** (Docusaurus, Nextra, Fumadocs, Rspress, Vocs) cannot
  watch the files: save the Markdown file or restart the dev server.

### Zoom and pan

A `zoom` flag turns a block into a viewer: drag to pan, pinch or Ctrl/⌘ +
scroll to zoom, double-click to zoom in, buttons for zoom and full screen,
and `+`, `-`, `0` and the arrows once focused. A plain scroll still scrolls
the page.

````md
```yuhwa zoom
web -> api -> db
```

```yuhwa zoom=480
web -> api -> db
```
````

`zoom` alone keeps the diagram's height. `zoom=480` makes the viewer 480
pixels high, `zoom="60vh"` takes any CSS length.

The `zoom` option (`true`, `480`, `'60vh'`) makes every block a viewer. A
`no-zoom` flag then leaves one out.

```yuhwa zoom=360 no-code
title: **Shopfront**
direction: right

group edge "Edge" [color: #3b82f6] {
  cdn "CDN"
  waf "WAF"
}
group app "App" [color: #10b981] {
  web "Web"
  api "API"
  jobs "Jobs"
}
group data "Data" [color: #f59e0b] {
  db "Orders" [shape: cylinder]
  cache "Cache" [shape: cylinder]
  queue "Queue" [shape: parallelogram]
}
cdn -> waf -> web -> api
api -> db
api -> cache
api -> queue: enqueue
queue -> jobs -> db
```

The page needs a small script. Astro and VuePress add it. Elsewhere, import
`yuhwa/zoom` once in the client:

```ts
// .vitepress/theme/index.ts
import 'yuhwa/zoom';
```

Or put `zoomScript`, the script as a string, in the page head:

```ts
// vocs.config.ts
import { zoomScript } from 'yuhwa/zoom';

export default defineConfig({
  head: <script dangerouslySetInnerHTML={{ __html: zoomScript }} />,
  markdown: { remarkPlugins: [[remarkYuhwa, { zoom: true }]] },
});
```

For plain HTML output, `inlineScript: true` puts the script in each page with a
zoomed diagram. Do not use it with MDX or Vue sites.

The viewer follows the page's light or dark colors. `--yuhwa-zoom-bg` sets its
full-screen background.

## VitePress

```ts
// .vitepress/config.ts
import { defineConfig } from 'vitepress';
import yuhwa from 'yuhwa/markdown-it';

export default defineConfig({
  markdown: {
    config: (md) => md.use(yuhwa),
  },
});
```

```ts
// .vitepress/theme/index.ts
import DefaultTheme from 'vitepress/theme';
import 'yuhwa/style.css';

export default DefaultTheme;
```

## VuePress

```ts
// .vuepress/config.ts
import { defineUserConfig } from 'vuepress';
import { yuhwaPlugin } from 'yuhwa/vuepress';

export default defineUserConfig({
  plugins: [yuhwaPlugin()],
});
```

The plugin also loads `style.css`. List it after a highlighter plugin you
add yourself (`shikiPlugin`, `prismjsPlugin`), so yuhwa sees the fences
first.

## Slidev

[Slidev](https://sli.dev) decks use a codeblock transformer that runs before
Slidev's own, so a yuhwa fence becomes a diagram, not highlighted code. Two
files in the deck folder set it up:

```ts
// setup/transformers.ts
import { defineTransformersSetup } from '@slidev/types';
import { yuhwaCodeblock } from 'yuhwa/slidev';

export default defineTransformersSetup(() => ({
  codeblocks: [yuhwaCodeblock()],
}));
```

```ts
// styles/index.ts
import 'yuhwa/style.css';
```

With no options or other transformers, `setup/transformers.ts` is one line:

```ts
export { default } from 'yuhwa/slidev';
```

Then write diagrams in any slide:

````md
---
layout: center
---

# Architecture

```yuhwa
title: Checkout
web -> api -> db
```
````

### Why `style.css`

Each diagram is two `<img>` elements, light and dark. `yuhwa/style.css` shows
the one that matches Slidev's toggle (`html.dark`) and keeps the image inside
the slide's width. Without it, both show. Skip it when there is one image:

- `theme: 'sepia'`, or any single theme.
- `darkMode: 'media'`: a `<picture>` that follows the OS setting, not
  Slidev's toggle.

### Slidev options

`yuhwaCodeblock()` takes the [options](#options) every integration takes. The
main ones:

| option      | default           | effect                                                                                                    |
| ----------- | ----------------- | --------------------------------------------------------------------------------------------------------- |
| `theme`     | `paper, midnight` | theme for blocks that set none; a pair (`sepia, ocean`) follows Slidev's dark mode                        |
| `themes`    |                   | [custom themes](./themes#from-javascript) by name, defined in JavaScript                                  |
| `vars`      |                   | [variables](./syntax#variables) every diagram sees: `{ brand: 'violet' }` for `$brand`                    |
| `settings`  |                   | [settings](./syntax#settings) every diagram starts with: `{ direction: 'right' }`                         |
| `classes`   |                   | [classes](./syntax#classes) by name: `{ service: { fill: 'blue' } }` for `.service`                       |
| `kit`       | nearest kit       | a [kit](./themes#one-kit-for-every-diagram) file; by default the nearest `yuhwa.kit.yu`, `false` for none |
| `darkMode`  | `'class'`         | `'media'` follows the OS setting with a `<picture>` and needs no CSS                                      |
| `output`    | `'img'`           | `'png'` or `'canvas'`; not `'svg'`, which Vue templates do not take                                       |
| `strict`    | `true`            | `false` shows errors under the diagram instead of failing `slidev build`                                  |
| `root`      |                   | folder that `file=` paths and their imports must stay inside                                              |
| `zoom`      | `false`           | `true` makes every diagram a pan and zoom viewer; import `yuhwa/zoom` in `styles/index.ts`                |
| `languages` | `['yuhwa', 'yu']` | fence languages to render                                                                                 |

Pass `themes`, `settings`, `classes` and `vars` to `yuhwaCodeblock({ … })` as in
the [options](#options) example. A `theme: 'deck, deck-night'` option becomes
the default, and a block can still pick another with `theme:`. A
[kit](./themes#one-kit-for-every-diagram) file works too and is shared with the
CLI and the editor.

### Files and live reload

Imports and `file="..."` resolve against the slide's file:

````md
```yuhwa file="./diagrams/arch.yu"

```
````

In `slidev dev`, editing a `file=` target or imported `.yu` file updates only
the slides that read it. `no-render` keeps a fence as code, highlighted as
`text`. For
`output=canvas`, import `yuhwa/canvas` in `styles/index.ts`.

## Astro and Starlight

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import yuhwa from 'yuhwa/astro';

export default defineConfig({
  integrations: [starlight({ title: 'Docs' }), yuhwa()],
});
```

The integration renders blocks in `.md` and `.mdx` files and loads
`style.css`. Leave out `starlight(...)` for a plain Astro site. It works with
Sätteri (the Astro 7 default) and `unified()` from `@astrojs/markdown-remark`,
and with `markdown.remarkPlugins` in Astro 6. With Sätteri, `output: 'svg'`
works in `.md` and `.mdx`.

A content collection caches each `.md` entry by its text. When a `file=`
target, an imported `.yu` file or the yuhwa options change, the next build
keeps the old diagram. `deferRender: true` on the loader fixes this. For
Starlight, replace `docsLoader()` in `src/content.config.ts`:

```ts
// src/content.config.ts
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({
    loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/docs', deferRender: true }),
    schema: docsSchema(),
  }),
};
```

`starlight-llms-txt` turns the diagrams into data-URI images in `llms.txt`.

## Docusaurus

```js
// docusaurus.config.js
import remarkYuhwa from 'yuhwa/remark';

export default {
  presets: [
    [
      'classic',
      {
        docs: { remarkPlugins: [remarkYuhwa] },
        blog: { remarkPlugins: [remarkYuhwa] },
        pages: { remarkPlugins: [remarkYuhwa] },
        theme: { customCss: ['./src/css/custom.css', require.resolve('yuhwa/style.css')] },
      },
    ],
  ],
};
```

In an ES module config, replace `require.resolve(...)` with
`import.meta.resolve('yuhwa/style.css').replace('file://', '')`, or add
`@import 'yuhwa/style.css';` to `custom.css`.

## Vocs

```ts
// vocs.config.ts
import { defineConfig } from 'vocs';
import { codeLangs, remarkYuhwa } from 'yuhwa/vocs';

export default defineConfig({
  codeHighlight: { langs: codeLangs() },
  markdown: { remarkPlugins: [remarkYuhwa] },
});
```

```css
/* docs/styles.css (Vocs loads it automatically) */
@import 'yuhwa/style.css';
```

`yuhwa/vocs` takes the same options as `yuhwa/remark`.

Vocs renders each page twice: once as the page, once as Markdown for
`llms.txt` and the page's `.md` copy. On the page, Vocs turns a block in a
language without a grammar into `plaintext` before any remark plugin runs.
`yuhwa/vocs` renders only those blocks, so the Markdown copies keep the
diagram source as a ` ```yuhwa ` fence.

`codeLangs()` lists the code languages on your pages, without the diagram
languages. Without it, Vocs finds ` ```yuhwa ` on a page and fails to
load a grammar for it. Pass `{ pagesDir }` when the pages are not in
`docs/pages`.

## Nextra

```js
// next.config.mjs
import nextra from 'nextra';
import remarkYuhwa from 'yuhwa/remark';

const withNextra = nextra({
  mdxOptions: { remarkPlugins: [remarkYuhwa] },
});

export default withNextra({});
```

Import `yuhwa/style.css` in `app/layout.tsx` (or `pages/_app.tsx`).

## Fumadocs

```ts
// source.config.ts
import { defineConfig } from 'fumadocs-mdx/config';
import remarkYuhwa from 'yuhwa/remark';

export default defineConfig({
  mdxOptions: { remarkPlugins: [remarkYuhwa] },
});
```

Import `yuhwa/style.css` in your root layout. Any other MDX setup works
the same way: add `remarkYuhwa` to `remarkPlugins`.

A collection's own `mdxOptions` (in `defineDocs`) replaces the global one, so
add `remarkYuhwa` there too. With `compiler: 'satteri'`, use
`satteriOptions: { mdastPlugins: [satteriYuhwa()] }` from `yuhwa/satteri`
instead.

## Rspress

```ts
// rspress.config.ts
import path from 'node:path';
import { defineConfig } from '@rspress/core';
import remarkYuhwa from 'yuhwa/remark';

export default defineConfig({
  markdown: { remarkPlugins: [remarkYuhwa] },
  globalStyles: path.join(import.meta.dirname, 'node_modules/yuhwa/dist/style.css'),
});
```

Rspress 1 imports `defineConfig` from `rspress/config` and compiles MDX with
a Rust compiler that skips remark plugins. There, also set
`markdown.mdxRs: false`.

Rspress puts a `file=` target into the block itself. Paths starting with `./`
or `../` resolve against the page. For `file="/x.yu"`, set the `root` option.
Do not add yuhwa to the `remarkPlugins` of `@rspress/plugin-llms`: its
Markdown output cannot hold the diagram, and the build fails.

## Eleventy

```js
// eleventy.config.js
import yuhwa from 'yuhwa/markdown-it';

export default function (config) {
  config.amendLibrary('md', (md) => md.use(yuhwa, { darkMode: 'media' }));
  // rebuild when a diagram file changes
  config.addWatchTarget('**/*.yu');
}
```

`darkMode: 'media'` follows the OS setting and needs no stylesheet. The same
`md.use(yuhwa)` works in any markdown-it setup, such as Marp. For Slidev, use
[`yuhwa/slidev`](#slidev).

Eleventy runs Liquid or Nunjucks over `.md` files first. `{#color | x}` opens
a Nunjucks comment, and `{{ }}` is a variable. Wrap the fence in
`{% raw %}` … `{% endraw %}`, or set `templateEngineOverride: md` in the
page's front matter. yuhwa escapes a `no-render` block itself, since
Eleventy's Prism plugin leaves a block in an unknown language unescaped.

## ironmark

[ironmark](https://github.com/ph1p/ironmark) compiles `.md` and `.mdx` files
to components. Both plugins are `pre` plugins that run in listed order, so put
yuhwa first:

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import ironmark from 'ironmark/vite';
import yuhwa from 'yuhwa/ironmark';

export default defineConfig({ plugins: [yuhwa(), ironmark()] });
```

Import `yuhwa/style.css` in your app entry for the light/dark switch. At
runtime, render the fences first, then parse:

```js
import ironmark from 'ironmark';
import { renderFences } from 'yuhwa/ironmark';

const html = ironmark.parse(renderFences(markdown, {}, 'docs/page.md')).html();
```

The third argument is the file path, for imports and error messages. In `.mdx`
the figure uses `className` instead of `class`.

`renderFences` finds fences at the top level and in shallow lists. It misses
fences inside block quotes and deeply nested lists. ironmark's `preset: 'safe'`
and `tagFilter` remove the figure's HTML, so leave them off for diagram pages.

## Vite apps

Import `.yu` files as SVG strings in React, Vue, Svelte or Solid apps:

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import yuhwa from 'yuhwa/vite';

export default defineConfig({
  plugins: [yuhwa()],
});
```

```tsx
import svg, { darkSvg, title } from './architecture.yu';

export const Architecture = () => <div role="img" aria-label={title} dangerouslySetInnerHTML={{ __html: svg }} />;
```

For TypeScript, add the module types once, in a `.d.ts` file or as
`"types": ["yuhwa/client"]` in `tsconfig.json`:

```ts
/// <reference types="yuhwa/client" />
```

The plugin takes the [options](#options) every integration takes; `kit`
defaults to the nearest `yuhwa.kit.yu` above the `.yu` file. The page-figure
options (`output`, `darkMode`, `png`, `zoom`, `inlineScript`, `languages`) are
ignored:

```ts
yuhwa({
  theme: 'brand',
  themes: {
    brand: {
      base: 'paper',
      accent: '#f97316',
    },
  },
  settings: {
    direction: 'right',
  },
});
```

Errors fail the build; `strict: false` warns instead. Imported files and the
kit are watched in dev.

## Docsify

```html
<script>
  window.$docsify = {
    plugins: [(hook) => hook.doneEach(() => Yuhwa.run())],
  };
</script>
<script src="https://cdn.jsdelivr.net/npm/docsify@4"></script>
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js" data-manual></script>
```

## Hugo

Add a render hook for the `yuhwa` language and load the script once in the
base layout:

```html
<!-- layouts/_default/_markup/render-codeblock-yuhwa.html -->
<div class="yuhwa">{{ .Inner }}</div>
{{ .Page.Store.Set "hasYuhwa" true }}
```

```html
<!-- layouts/_default/baseof.html, before </body> -->
{{ if .Store.Get "hasYuhwa" }}
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js"></script>
{{ end }}
```

## Jekyll and plain HTML

Markdown renderers turn ` ```yuhwa ` into `<pre><code class="language-yuhwa">`
(` ```yu ` into `language-yu`). The script tag renders those in place:

```html
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js"></script>
```

Without `theme:` each diagram follows the reader's color scheme. See
[Embedding](./embedding) for the web component.

## Something else

- **Any remark or rehype pipeline:** `remarkYuhwa` from `yuhwa/remark`.
- **Any markdown-it pipeline:** `md.use(yuhwa)` from `yuhwa/markdown-it`.
- **Your own code:** `render(source).svg` from `yuhwa`, see the [API](../api).
- **No build step:** the [script tag](./embedding#script-tag).
- **No JavaScript at all:** [`yuhwa md`](./markdown) writes SVG files and image
  links into the Markdown.
