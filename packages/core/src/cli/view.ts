/**
 * A standalone HTML page that shows one diagram in a full-window pan and zoom
 * viewer: the SVG and the viewer script inline, nothing to load. Written by
 * `yuhwa render -o x.html` and served by `yuhwa serve` under `/view`.
 */
import { esc } from '../core/inline.ts';
import { isSafeCss } from '../core/theme.ts';
import { zoomable } from '../zoom.ts';

/** the viewer script, stringified once */
const SCRIPT = `(${zoomable})(document.getElementById('diagram'), { height: '100%', wheel: true });`;

export interface ViewerPageOptions {
  /** page title (default: "diagram") */
  title?: string;
  /** nonce for the inline script, for a `script-src 'nonce-…'` policy */
  nonce?: string;
  /** page color behind the diagram, usually the theme's `background` (default white) */
  background?: string;
}

export function viewerPage(svg: string, opts: ViewerPageOptions = {}): string {
  const title = esc(opts.title ?? 'diagram');
  const background = opts.background && isSafeCss(opts.background) ? opts.background : '#ffffff';
  const nonce = opts.nonce ? ` nonce="${esc(opts.nonce)}"` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>html,body{margin:0;height:100%;background:${background}}#diagram{height:100%;--yuhwa-zoom-bg:${background}}</style>
</head>
<body>
<div id="diagram" role="group" aria-label="${title}">
${svg}
</div>
<script${nonce}>${SCRIPT}</script>
</body>
</html>
`;
}
