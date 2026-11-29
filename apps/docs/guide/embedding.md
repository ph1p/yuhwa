# Embedding

## Script tag

One file renders every diagram on the page. It needs no build step and has no
dependencies.

```html
<script src="https://cdn.jsdelivr.net/npm/yuhwa/dist/yuhwa.iife.js"></script>

<pre><code class="language-yuhwa">
web "Web" -> api "API" -> db "DB" [shape: cylinder]
</code></pre>
```

The script renders `pre > code.language-yuhwa`, `pre.yuhwa` and
`div.yuhwa`. HTML generated from Markdown therefore works unchanged. Without
a `theme:` setting, each diagram uses `paper` or `midnight` to match the
reader's colour scheme.

Add `data-manual` to the script tag to render yourself. The global `Yuhwa`
holds the whole API:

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

<yuhwa-diagram src="docs/architecture.yuhwa"></yuhwa-diagram>
```

- Setting `el.source = '…'` or changing the `theme` or `src` attribute
  re-renders the diagram.
- Each render fires a `yuhwa:render` event. Its `detail` holds the
  diagnostics and the detected format.
- The diagram renders into light DOM, so page CSS can size it.
- The element gets `role="img"` and an `aria-label` from the `title:` setting.

### Imports

With `src`, the element also fetches every `import "..."` in the file, and
their imports, relative to the `src` URL. Then it renders once.

```html
<!-- docs/checkout.yuhwa starts with: import "./shared/services.yuhwa" -->
<yuhwa-diagram src="docs/checkout.yuhwa"></yuhwa-diagram>
```

Inline source has no file to resolve against. Use `src`, or call
[`fetchImports`](../api#render) yourself. A file that fails to load becomes an
error on its import line.

With a bundler, import the module once to register the element:

```js
import 'yuhwa/browser';
```

## JavaScript and TypeScript

```js
import { render } from 'yuhwa';

const { svg, diagnostics } = render(source, { theme: 'blueprint' });
```

The module has no DOM access and no dependencies. It runs in Node, Deno, Bun,
Cloudflare Workers and browsers. `render` never throws on bad input. Problems
come back as diagnostics. See the [API reference](../api).

## Markdown pipelines

The package ships ready-made plugins for markdown-it and remark, plus one-line
setups for VitePress, VuePress, Astro, Starlight, Docusaurus, Vocs, Nextra and
more. See [Docs sites and frameworks](./integrations).

```js
import yuhwa from 'yuhwa/markdown-it'; // md.use(yuhwa)
import remarkYuhwa from 'yuhwa/remark'; // remarkPlugins: [remarkYuhwa]
```

## Image URLs

`yuhwa serve` starts an HTTP render service. Anything that shows an image can
then show a diagram: wikis, issue trackers, chat, email, slides.

```sh
npx yuhwa serve --port 4749
npx yuhwa url diagram.yuhwa   # prints the image URL for a file
```

```md
![flow](http://localhost:4749/svg?src=a%20-%3E%20b%20-%3E%20c)
![flow](http://localhost:4749/yuhwa/svg/eNpLVNC1U0gCEckADtgCfQ)
```

| route                                | input                                                     |
| ------------------------------------ | --------------------------------------------------------- |
| `GET /svg?src=…&theme=…`             | URL-encoded source                                        |
| `GET /svg/<base64url>`               | base64url source, optional `.svg` suffix                  |
| `GET /yuhwa/svg/<deflate+base64url>` | compressed source, [Kroki](https://kroki.io)-compatible   |
| `POST /svg`                          | source as the body                                        |
| `POST /check`                        | source as the body; returns `{ ok, format, diagnostics }` |
| `GET /llms.txt`, `GET /guide`        | language reference                                        |
| `GET /health`                        | `{ "ok": true }`                                          |

A POST body is the raw source, a JSON object `{ "source": "…" }` (with
`content-type: application/json`) or a form field `source=…`. `?theme=` works
on every route.

- Responses allow any origin (CORS).
- GET responses are cacheable forever, because the output is deterministic.
- Errors are reported in the `x-yuhwa-errors` header and drawn into the SVG.
- The service binds to `127.0.0.1`. Pass `--host 0.0.0.0` to expose it.
- A Kroki integration that accepts a custom server URL can use the type
  `yuhwa`.
