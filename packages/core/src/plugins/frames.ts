/**
 * Window chrome for card nodes, for screenshots-style presentations:
 *
 *   app "Shop" [frame: browser shop.example.com] { … }
 *   cli "Deploy" [frame: terminal ~/landfall] { … }
 *   win "Settings" [frame: window Preferences] { … }
 */
import type { FrameKind, YuhwaPlugin, Box } from '../plugin.ts';
import { esc, f, textEl } from '../plugin.ts';
import { paper } from './shared.ts';

const DOTS = ['#ff5f57', '#febc2e', '#28c840'];
const barH = (fontSize: number) => Math.round(fontSize * 2.3);

/** the top bar: tinted, rounded like the node, with a divider and traffic lights */
function bar(box: Box, fs: number, radius: number, stroke: string, dark: boolean): string {
  const height = barH(fs);
  const r = Math.min(radius, height / 2, box.w / 2);
  const path = `M${f(box.x)},${f(box.y + height)}V${f(box.y + r)}A${f(r)},${f(r)} 0 0 1 ${f(box.x + r)},${f(box.y)}H${f(box.x + box.w - r)}A${f(r)},${f(r)} 0 0 1 ${f(box.x + box.w)},${f(box.y + r)}V${f(box.y + height)}Z`;
  const dotRadius = fs * 0.3;
  const dots = DOTS.map(
    (color, index) =>
      `<circle cx="${f(box.x + fs + index * dotRadius * 3.3)}" cy="${f(box.y + height / 2)}" r="${f(dotRadius)}" fill="${color}"/>`,
  ).join('');
  return (
    `<path d="${path}" fill="${stroke}" fill-opacity="${dark ? 0.35 : 0.3}"/>` +
    `<path d="M${f(box.x)},${f(box.y + height)}H${f(box.x + box.w)}" stroke="${stroke}" stroke-width="1"/>` +
    dots
  );
}

const dotsEnd = (box: Box, fs: number) => box.x + fs + fs * 0.3 * 6.6 + fs * 0.3 + fs * 0.9;

const browser: FrameKind = {
  name: 'browser',
  inset: (fs) => ({ top: barH(fs) }),
  render(box, { theme, col, arg, radius, fs }) {
    const height = barH(fs);
    const x0 = dotsEnd(box, fs);
    const x1 = box.x + box.w - fs * 0.8;
    const pillHeight = fs * 1.35;
    const pillY = box.y + (height - pillHeight) / 2;
    const subSize = fs * 0.78;
    const pill =
      x1 - x0 > fs * 3
        ? `<rect x="${f(x0)}" y="${f(pillY)}" width="${f(x1 - x0)}" height="${f(pillHeight)}" rx="${f(pillHeight / 2)}" fill="${paper(theme)}" stroke="${col.stroke}" stroke-width="1"/>` +
          (arg ? textEl(x0 + fs * 0.7, box.y + height / 2, subSize, col.sub, esc(arg)) : '')
        : '';
    return `<g class="frame">${bar(box, fs, radius, col.stroke, theme.dark)}${pill}</g>`;
  },
};

const titled = (name: string, prefix: string): FrameKind => ({
  name,
  inset: (fs) => ({ top: barH(fs) }),
  render(box, { theme, col, arg, radius, fs }) {
    const height = barH(fs);
    const title = arg
      ? textEl(
          box.x + box.w / 2,
          box.y + height / 2,
          fs * 0.78,
          col.sub,
          esc(prefix + arg),
          ' text-anchor="middle" font-weight="500"',
        )
      : '';
    return `<g class="frame">${bar(box, fs, radius, col.stroke, theme.dark)}${title}</g>`;
  },
});

export const frames: YuhwaPlugin = {
  name: 'frames',
  description: 'Adds window-like node frames: browser, window and terminal.',
  frames: [browser, titled('window', ''), titled('terminal', '❯ ')],
  props: { node: ['frame'] },
};
