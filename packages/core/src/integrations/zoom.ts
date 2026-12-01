/**
 * Pan and zoom for diagrams rendered with `zoom: true` or a `zoom` fence flag.
 * Import it once in the site's client code; it does nothing during server
 * rendering.
 *
 *   import 'yuhwa/zoom';
 *
 * Sites that only take a script string (a `head` option) use `zoomScript`:
 *
 *   import { zoomScript } from 'yuhwa/zoom';
 *   head: { script: [{ innerHTML: zoomScript }] }
 *
 * `zoomable(element)` turns any element holding a diagram into a viewer.
 */
import { installZoom, zoomScript } from './zoom-script.ts';
import { zoomable, zoomHeight, type ZoomOptions, type Zoomer } from '../zoom.ts';

if (typeof document !== 'undefined') {
  installZoom();
}

export { installZoom, zoomScript, zoomable, zoomHeight, type ZoomOptions, type Zoomer };
