/**
 * Canvas output for diagrams rendered with `output: 'canvas'`. Import it once
 * in the site's client code; it does nothing during server rendering.
 *
 *   import 'yuhwa/canvas';
 *
 * The page holds each diagram as an SVG `<img>`, so it shows without
 * JavaScript. This script draws every one into a `<canvas>`, with the page's
 * web fonts embedded, and swaps it in once it comes near the viewport. When
 * drawing fails, the image stays.
 */
import { svgFromDataUri } from '../svg-uri.ts';
import { watchFigures } from './watch.ts';

/** swaps the images of `figure[data-output="canvas"]` for canvases, now and as figures are added */
export function installCanvas(): void {
  const swap = async (img: HTMLImageElement): Promise<void> => {
    const svg = svgFromDataUri(img.getAttribute('src') ?? '');
    if (svg === undefined) {
      return;
    }
    // the drawing code loads with the first diagram that needs it
    const { swapForRaster } = await import('../raster.ts');
    const canvas = await swapForRaster(img, svg, 'canvas', img.alt);
    if (canvas) {
      canvas.className = img.className;
    }
  };
  // draw only what comes near the viewport; hidden images (the other theme) never do
  const near = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {
          continue;
        }
        near.unobserve(entry.target);
        swap(entry.target as HTMLImageElement).catch(() => {});
      }
    },
    { rootMargin: '200px' },
  );
  watchFigures('__yuhwaCanvas', () => {
    document.querySelectorAll<HTMLImageElement>('figure[data-output="canvas"] img.yuhwa-svg').forEach((img) => {
      if (img.dataset.yuhwaCanvas !== undefined) {
        return;
      }
      img.dataset.yuhwaCanvas = '';
      near.observe(img);
    });
  });
}

if (typeof document !== 'undefined') {
  installCanvas();
}
