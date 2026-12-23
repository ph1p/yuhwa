# Embedding

## Script tag

One file renders every diagram on the page: no build step, no dependencies.

```html
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js"></script>

<pre><code class="language-yuhwa">
web "Web" -> api "API" -> db "DB" [shape: cylinder]
</code></pre>
```

The script renders `pre > code.language-yuhwa` (and `language-yu`), `pre.yuhwa`
and `div.yuhwa`, so HTML generated from Markdown works unchanged. Without
`theme:`, each diagram uses `paper` or `midnight` to match the reader's color
scheme. Any [theme pair](./themes#dark-mode) redraws when the reader switches.

`data-manual` on the script tag turns off auto-render. The global `Yuhwa` holds
what a page needs: `render`, `renderCanvas`, `renderText`, `run`, `mount`,
`fetchImports`, `zoomable`, `parse`, `use`, `hasDarkSide` and `THEME_NAMES`.
Editing and converting source (`setProp`, `fromTable`, …) is in the `yuhwa`
package.

```html
<script src="yuhwa.iife.js" data-manual></script>
<script>
  const { svg, diagnostics } = Yuhwa.render('a -> b', { theme: 'pastel' });
  Yuhwa.run(document.querySelector('#docs'));
</script>
```

## Web component

The same script defines `<yuhwa-diagram>`:

```html
<yuhwa-diagram theme="pastel"> web "Web" -> api "API" -> db "DB" [shape: cylinder] </yuhwa-diagram>

<yuhwa-diagram src="docs/architecture.yu"></yuhwa-diagram>
```

- Setting `el.source = '…'` or changing the `theme`, `src` or `kit` attribute
  re-renders.
- `kit="yuhwa.kit.yu"` fetches a [kit](./themes#one-kit-for-every-diagram),
  with its imports, and renders with it.
- The `options` property takes the `mount` options, as the
  [docs integrations](./integrations#options) do: `theme`, `themes`, `vars`,
  `settings`, `classes`, `output`, `zoom` and `darkTheme`. Attributes win.
  Setting it re-renders.
- Each render fires a `yuhwa:render` event; `detail` holds the diagnostics and
  the detected format.
- It renders into light DOM, so page CSS can size it, and gets `role="img"`
  and an `aria-label` from `title:`.
- `zoom` makes it a pan and zoom viewer, see [Zoom and pan](#zoom-and-pan).
- `output="img"` shows an SVG image instead of inline SVG. `output="png"` and
  `output="canvas"` show the SVG first, then replace it with a PNG or canvas
  that embeds the page's web fonts. Script-tag blocks take `data-output`.

```html
<yuhwa-diagram output="canvas">a -> b</yuhwa-diagram>
<pre class="yuhwa" data-output="png">a -> b</pre>
```

```js
const diagram = document.querySelector('yuhwa-diagram');
diagram.options = {
  themes: {
    brand: {
      base: 'paper',
      accent: '#f97316',
    },
  },
  settings: {
    direction: 'right',
  },
};
diagram.setAttribute('theme', 'brand');
```

`Yuhwa.run(root, options)` and `Yuhwa.render(source, options)` take the same keys.

### Imports

With `src`, the element fetches every `import "..."` in the file, and their
imports, relative to the `src` URL, then renders once.

```html
<!-- docs/checkout.yu starts with: import "./shared/services.yu" -->
<yuhwa-diagram src="docs/checkout.yu"></yuhwa-diagram>
```

Inline source has no file to resolve against: use `src`, or call
[`fetchImports`](../api#render). A file that fails to load becomes an error on
its import line. With a bundler, import the module once to register the
element:

```js
import 'yuhwa/browser';
```

## Zoom and pan

A viewer keeps a large diagram at a fixed height:

- drag to pan;
- pinch, or Ctrl/⌘ + scroll, to zoom (a plain scroll still scrolls the page);
- double-click to zoom in at the cursor;
- `+`, `-`, `0` and the arrow keys once focused;
- buttons for zoom, reset and full screen.

```yuhwa zoom=320 no-code
title: Order flow
direction: right

shop "Shop" -> cart "Cart" -> checkout "Checkout" -> pay "Payment" [shape: hexagon]
pay -> bank "Bank" [shape: ellipse]
pay -> orders "Orders" [shape: cylinder]
orders -> ship "Shipping" -> mail "Mail" [shape: document]
orders -> invoice "Invoice" [shape: document]
orders -> stats "Stats" [shape: cylinder]
```

### Web component

Add `zoom` to `<yuhwa-diagram>`. Its value is the height, in pixels or any CSS
length; without one the viewer keeps the diagram's height. `wheel` lets the
plain mouse wheel zoom.

```html
<yuhwa-diagram src="docs/architecture.yu" zoom="480"></yuhwa-diagram>
<yuhwa-diagram src="docs/architecture.yu" zoom="100vh" wheel></yuhwa-diagram>
```

### Script tag

Blocks rendered by the script tag take a `data-zoom` attribute:

```html
<pre class="yuhwa" data-zoom="400">
…
</pre>
```

### Any element

`zoomable` turns any element that holds an inline SVG or `<img>` into a viewer.
It returns a handle with `zoom`, `reset` and `destroy`.

```js
import { zoomable } from 'yuhwa/zoom'; // or Yuhwa.zoomable from the script tag

const viewer = zoomable(document.querySelector('#map'), { height: '480px' });
viewer.zoom(2); // zoom in around the centre
viewer.destroy(); // back to the plain diagram
```

| option     | default | effect                                                         |
| ---------- | ------- | -------------------------------------------------------------- |
| `height`   |         | fixed height, any CSS length; the diagram is fitted inside it  |
| `min`      | `1`     | smallest zoom; the diagram never shrinks below its fitted size |
| `max`      | `8`     | largest zoom                                                   |
| `wheel`    | `false` | zoom on a plain wheel, not only with Ctrl/⌘                    |
| `controls` | `true`  | show the zoom and full-screen buttons                          |

### Docs sites

Docs integrations take a `zoom` fence flag, ` ```yuhwa zoom=480 `, and a `zoom`
option. See [Zoom and pan](./integrations#zoom-and-pan).

### On GitHub

A GitHub README cannot run scripts, but `yuhwa md --view` links each rendered
image to the hosted viewer, so a click opens the diagram full window:

::: code-group

```sh [npm]
npx yuhwa md README.md --view
```

```sh [pnpm]
pnpm dlx yuhwa md README.md --view
```

:::

```md
[![architecture](diagrams/readme-1.svg)](https://ph1p.github.io/yuhwa/view/#z=eNpLVNC1U0gCEckADtgCfQ)
```

The diagram travels in the link after the `#`, which browsers do not send, so
it never reaches a server. `yuhwa url --view diagram.yu` prints such a link for
one file. With `--view=http://localhost:4749` (or `url --view --base …`) the
links point at your own `yuhwa serve`. Blocks that import other files get no
link, because the viewer only sees the link's text.

`yuhwa render big.yu -o big.html` writes the same viewer as one HTML file.

## JavaScript and TypeScript

```js
import { render } from 'yuhwa';

const { svg, diagnostics } = render(source, { theme: 'blueprint' });
```

It runs in Node, Deno, Bun, Cloudflare Workers and browsers, with no DOM access
and no dependencies. `render` never throws: problems come back as diagnostics.
See the [API reference](../api).

## Markdown pipelines

Plugins for markdown-it and remark cover VitePress, VuePress, Astro, Starlight,
Docusaurus, Vocs, Nextra and more. See [Docs sites and frameworks](./integrations).

```js
import yuhwa from 'yuhwa/markdown-it'; // md.use(yuhwa)
import remarkYuhwa from 'yuhwa/remark'; // remarkPlugins: [remarkYuhwa]
```

## Image URLs

`yuhwa serve` starts an HTTP render service, so anything that shows an image
can show a diagram: wikis, issue trackers, chat, email, slides.

::: code-group

```sh [npm]
npx yuhwa serve --port 4749
npx yuhwa url diagram.yu   # prints the image URL for a file
```

```sh [pnpm]
pnpm dlx yuhwa serve --port 4749
pnpm dlx yuhwa url diagram.yu   # prints the image URL for a file
```

:::

```md
![flow](http://localhost:4749/svg?src=a%20-%3E%20b%20-%3E%20c)
![flow](http://localhost:4749/yuhwa/svg/eNpLVNC1U0gCEckADtgCfQ)
```

| route                                                                     | input                                                     |
| ------------------------------------------------------------------------- | --------------------------------------------------------- |
| `GET /svg?src=…&theme=…`                                                  | URL-encoded source                                        |
| `GET /svg/<base64url>`                                                    | base64url source, optional `.svg` suffix                  |
| `GET /yuhwa/svg/<deflate+base64url>`                                      | compressed source, [Kroki](https://kroki.io)-compatible   |
| `GET /view?src=…`, `/view/<base64url>`, `/yuhwa/view/<deflate+base64url>` | an HTML page with the diagram in a pan and zoom viewer    |
| `POST /svg`                                                               | source as the body                                        |
| `POST /check`                                                             | source as the body; returns `{ ok, format, diagnostics }` |
| `GET /llms.txt`, `GET /guide`                                             | language reference                                        |
| `GET /health`                                                             | `{ "ok": true }`                                          |

A POST body is the raw source, a JSON object `{ "source": "…" }` (with
`content-type: application/json`) or a form field `source=…`. `?theme=` works
on every route.

- Responses allow any origin (CORS).
- GET responses are cacheable forever: the output is deterministic.
- Errors go in the `x-yuhwa-errors` header and are drawn into the SVG.
- The service binds to `127.0.0.1`; `--host 0.0.0.0` exposes it.
- A render that takes longer than 10 seconds is stopped and answers 504, while
  other requests go on. `--timeout 30` changes the limit, `--timeout 0` removes it.
- When too many renders are waiting, the service answers 503.
- A Kroki integration with a custom server URL can use the type `yuhwa`.
