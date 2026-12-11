# Docs sites and frameworks

Write diagrams as ` ```yuhwa ` fenced blocks in your Markdown. A build-time
plugin turns each block into an SVG figure. Readers download no JavaScript, and
a broken diagram fails the build instead of shipping.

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

- **Light and dark.** Every diagram renders twice: with `paper` for light mode
  and `midnight` for dark mode. `yuhwa/style.css` shows the one that
  matches the site's color toggle. A block that sets `theme:` renders once.
- **Images, not inline SVG.** Vue-based sites strip the `<style>` inside an
  SVG, MDX rejects raw HTML, and diagram text would clutter the search index.
  The `title:` setting becomes the `alt` text.
- **Imports.** `import "./shared.yu"` resolves against the Markdown file,
  so pages can share classes and nodes.
- **Errors fail the build** with the file, line and message. Set
  `strict: false` to show them under the diagram instead.
- **Opt out per block.** ` ```yuhwa no-render ` stays a highlighted code
  block. Use it for syntax examples and fragments.

### Options

All integrations take the same options. They are the options of
[`render`](../api#render) plus the ones for the page, so the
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
| `root`                |                   | folder that `file=` paths and their imports must stay inside; `file="/x.yu"` starts there                                                                             |
| `zoom`                | `false`           | `true` makes every figure a pan and zoom viewer; a number (pixels) or CSS length also sets its height                                                                 |
| `inlineScript`        | `false`           | with `zoom`, adds the viewer script to each page, for plain HTML output                                                                                               |
| `resolve`             | the disk          | reads `file=` and `import` targets: `(path) => string \| undefined`                                                                                                   |
| `snapGrid`, `measure` |                   | passed to [`render`](../api#render)                                                                                                                                   |

`themes`, `vars`, `settings` and `classes` are a kit written in JavaScript.
They need no `.yu` file and no global lines in the diagrams:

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

Numbers and booleans become text, as in a `.yu` file. With a kit as well,
these win over the kit, and a diagram's own definitions win over both.

`style.css` switches to dark mode under `.dark`, `[data-theme="dark"]`,
`[data-mode="dark"]` or `.theme-dark` on any ancestor. That covers the toggles
of every generator on this page. On a page without a toggle it follows the OS.

### Output

`output` picks what the page shows for each diagram:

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

- **png** draws the diagram with [resvg](https://github.com/thx/resvg-js), the
  same way as [`yuhwa render -o x.png`](./cli#render). Install it as a dev
  dependency: `npm install -D @resvg/resvg-js` or `pnpm add -D @resvg/resvg-js`.
  The image keeps the diagram's size and has `scale` times as many pixels, so
  it stays sharp on high-density screens. `png.fonts` takes ttf, otf and ttc
  files or folders, relative to where the build runs. Set
  `png.systemFonts: false` for the same image on every machine. Builds with
  many diagrams also run faster that way, since resvg then reads only
  `png.fonts`, not every font installed.
- **canvas** keeps the SVG `<img>` in the page, so the diagram shows without
  JavaScript. `yuhwa/canvas` draws each one into a canvas, with the page's
  web fonts embedded, and swaps it in as it comes near the viewport. Astro
  and VuePress load the script for you. Elsewhere, import it once in the
  site's client code:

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

### Diagrams from files

A block can render a `.yu` or `.yuhwa` file instead of its own text:

````md
```yuhwa file="../diagrams/arch.yu"

```
````

- The path is relative to the Markdown file.
- Imports inside the file resolve relative to that file.
- Leave the block empty. If it has text, the text is ignored with a warning.
- A missing file fails the build, like a broken diagram.
- Set `root` to keep paths inside one folder. A path outside it is an error.
- With `root` set, `file="/arch.yu"` starts at `root`.

```ts
remarkYuhwa({ root: 'docs' });
```

`yuhwa md` does not read `file=` blocks.

### Live reload

In dev, a page re-renders when a `file=` target or an imported `.yu` file
changes:

- **VitePress and VuePress**: the plugin hands the files to the dev server.
- **Slidev**: the transformer adds the files to Slidev's watch list, and only
  the slides that read them update.
- **Astro**: pages and `.mdx` files re-render. A content collection caches
  `.md` entries by their text, so set `deferRender: true` on its loader:
  `glob({ pattern: '**/*.md', base: './src/content/docs', deferRender: true })`.
- **ironmark and Vite apps**: Vite watches the files.
- **Eleventy**: add `config.addWatchTarget('**/*.yu')`; Eleventy then rebuilds.
- **Other remark hosts** (Docusaurus, Nextra, Fumadocs, Rspress, Vocs) have no
  way to report the files: save the Markdown file or restart the dev server.

### Zoom and pan

Large diagrams get small on a docs page. A `zoom` flag on a block turns it
into a viewer: drag to pan, pinch or Ctrl/⌘ + scroll to zoom, double-click to
zoom in, and buttons for zoom and full screen. The keys `+`, `-`, `0` and the
arrows work once it has focus. A plain scroll still scrolls the page.

````md
```yuhwa zoom
web -> api -> db
```

```yuhwa zoom=480
web -> api -> db
```
````

`zoom` alone keeps the diagram's own height. `zoom=480` makes the viewer 480
pixels high and fits the diagram inside, `zoom="60vh"` takes any CSS length.

Set the `zoom` option to make every block a viewer: `true`, or their height
(`zoom: 480`, `zoom: '60vh'`). A `no-zoom` flag then leaves one block out.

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

The page needs a small script. Astro and VuePress add it for you.
Elsewhere, import `yuhwa/zoom` once in the client:

```ts
// .vitepress/theme/index.ts
import 'yuhwa/zoom';
```

Or put the script in the page head. `zoomScript` holds it as a string:

```ts
// vocs.config.ts
import { zoomScript } from 'yuhwa/zoom';

export default defineConfig({
  head: <script dangerouslySetInnerHTML={{ __html: zoomScript }} />,
  markdown: { remarkPlugins: [[remarkYuhwa, { zoom: true }]] },
});
```

For plain HTML output, set `inlineScript: true`. Each page with a zoomed
diagram then carries the script itself. Do not use it with MDX or Vue sites.

The viewer uses the light or dark colors of the page. Set `--yuhwa-zoom-bg`
to change its background in full screen.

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

The plugin also loads `style.css`.

## Slidev

[Slidev](https://sli.dev) decks render ` ```yuhwa ` blocks with a codeblock
transformer. It runs before Slidev's own code blocks, so a yuhwa fence becomes
a diagram instead of highlighted code. Two files in the deck folder set it up:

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

Without options or other transformers, `setup/transformers.ts` can be one
line:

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

Each diagram is drawn twice, in a light and a dark theme (`paper` and
`midnight` by default), as two `<img>` elements. `yuhwa/style.css` shows the
one that matches Slidev's dark mode toggle (`html.dark`) and keeps the image
inside the slide's width. Without it, both images show.

You can skip the stylesheet when there is only one image:

- `theme: 'sepia'`, or any single theme: one image in that theme.
- `darkMode: 'media'`: a `<picture>` that follows the OS setting, not
  Slidev's toggle.

### Slidev options

`yuhwaCodeblock()` takes the [options](#options) every integration takes.
The ones that matter most in a deck:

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

Themes, settings, classes and variables, all from JavaScript, with no kit
file:

```ts
// setup/transformers.ts
import { defineTransformersSetup } from '@slidev/types';
import { yuhwaCodeblock } from 'yuhwa/slidev';

export default defineTransformersSetup(() => ({
  codeblocks: [
    yuhwaCodeblock({
      theme: 'deck, deck-night',
      themes: {
        deck: {
          base: 'paper',
          accent: '#6366f1',
          'edge-color': '#6366f1',
          radius: 10,
        },
        'deck-night': {
          base: 'deck',
          background: '#0f172a',
        },
      },
      settings: {
        direction: 'right',
      },
      classes: {
        service: {
          fill: 'indigo',
          shape: 'rounded',
        },
      },
      vars: {
        brand: 'indigo',
      },
    }),
  ],
}));
```

`deck` is then the default theme, and any block can still pick one with
`theme:`. Themes in a [kit](./themes#one-kit-for-every-diagram) file work
too, and can be shared with the CLI and the editor.

### Files and live reload

Imports and `file="..."` resolve against the slide's Markdown file:

````md
```yuhwa file="./diagrams/arch.yu"

```
````

In `slidev dev`, editing a `file=` target or an imported `.yu` file updates
only the slides that read it, without a page reload. A fence with
`no-render` stays a highlighted code block. For `output=canvas`, import
`yuhwa/canvas` in `styles/index.ts`.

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
`style.css`. Leave out `starlight(...)` for a plain Astro site.

It works with either Markdown processor: Sätteri, the Astro 7 default, and
`unified()` from `@astrojs/markdown-remark`. With Sätteri, `output: 'svg'`
works in `.md` and `.mdx` alike.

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
import remarkYuhwa from 'yuhwa/remark';

export default defineConfig({
  markdown: { remarkPlugins: [remarkYuhwa] },
});
```

```css
/* docs/styles.css (Vocs loads it automatically) */
@import 'yuhwa/style.css';
```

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

## Rspress

```ts
// rspress.config.ts
import path from 'node:path';
import { defineConfig } from 'rspress/config';
import remarkYuhwa from 'yuhwa/remark';

export default defineConfig({
  markdown: { remarkPlugins: [remarkYuhwa] },
  globalStyles: path.join(import.meta.dirname, 'node_modules/yuhwa/dist/style.css'),
});
```

Rspress 1 compiles MDX with a Rust compiler that skips remark plugins. There,
also set `markdown.mdxRs: false`.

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

`darkMode: 'media'` follows the reader's OS setting and needs no stylesheet.
The same `md.use(yuhwa)` line works in any markdown-it setup: Marp,
markdown-it in Node scripts. For Slidev, use [`yuhwa/slidev`](#slidev).

## ironmark

[ironmark](https://github.com/ph1p/ironmark) compiles `.md` and `.mdx` files
to components. Put the yuhwa plugin before ironmark's plugin. Both are `pre`
plugins, so they run in the order you list them:

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import ironmark from 'ironmark/vite';
import yuhwa from 'yuhwa/ironmark';

export default defineConfig({ plugins: [yuhwa(), ironmark()] });
```

Import `yuhwa/style.css` in your app entry to get the light/dark switch.

At runtime, render the fences first and then parse the result:

```js
import ironmark from 'ironmark';
import { renderFences } from 'yuhwa/ironmark';

const html = ironmark.parse(renderFences(markdown, {}, 'docs/page.md')).html();
```

The third argument is the file path. yuhwa resolves imports relative to it
and uses it in error messages. In `.mdx` files, the figure uses `className`
instead of `class`.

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

For TypeScript, add the module types once, in any `.d.ts` file or as
`"types": ["yuhwa/client"]` in `tsconfig.json`:

```ts
/// <reference types="yuhwa/client" />
```

The plugin takes the [options](#options) every integration takes. `kit` is
the nearest `yuhwa.kit.yu` above the `.yu` file by default, and `root` keeps
its imports inside one folder. The options that shape a page figure
(`output`, `darkMode`, `png`, `zoom`, `inlineScript`, `languages`) do not apply
to an SVG string and are ignored:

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

Errors fail the build unless `strict: false`, which warns instead. Imported
files and the kit are watched in dev.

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

Add a render hook for the `yuhwa` language and load the script once in your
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
(and ` ```yu ` into `language-yu`).
The script tag renders those in place:

```html
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js"></script>
```

Without a `theme:` setting each diagram follows the reader's color scheme.
See [Embedding](./embedding) for the web component and the API.

## Something else

- **Any remark or rehype pipeline:** `remarkYuhwa` from `yuhwa/remark`.
- **Any markdown-it pipeline:** `md.use(yuhwa)` from `yuhwa/markdown-it`.
- **Your own code:** `render(source).svg` from `yuhwa`. See the
  [API](../api).
- **No build step:** the [script tag](./embedding#script-tag).
- **No JavaScript at all:** [`yuhwa md`](./markdown) writes SVG files and
  image links into the Markdown.
