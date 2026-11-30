/**
 * Window chrome for card nodes, for screenshots-style presentations:
 *
 *   app "Shop" [frame: browser shop.example.com] { … }
 *   cli "Deploy" [frame: terminal ~/landfall] { … }
 *   win "Settings" [frame: window Preferences] { … }
 */
import type { FrameKind, YuhwaPlugin } from '../core/plugin.ts';
import type { Box } from '../core/types.ts';
import { esc, f, textEl } from '../core/inline.ts';

const DOTS = ['#ff5f57', '#febc2e', '#28c840'];
const barH = (fs: number) => Math.round(fs * 2.3);

/** the top bar: tinted, rounded like the node, with a divider and traffic lights */
function bar(b: Box, fs: number, radius: number, stroke: string, dark: boolean): string {
  const h = barH(fs);
  const r = Math.min(radius, h / 2, b.w / 2);
  const d = `M${f(b.x)},${f(b.y + h)}V${f(b.y + r)}A${f(r)},${f(r)} 0 0 1 ${f(b.x + r)},${f(b.y)}H${f(b.x + b.w - r)}A${f(r)},${f(r)} 0 0 1 ${f(b.x + b.w)},${f(b.y + r)}V${f(b.y + h)}Z`;
  const dr = fs * 0.3;
  const dots = DOTS.map(
    (c, i) => `<circle cx="${f(b.x + fs + i * dr * 3.3)}" cy="${f(b.y + h / 2)}" r="${f(dr)}" fill="${c}"/>`,
  ).join('');
  return (
    `<path d="${d}" fill="${stroke}" fill-opacity="${dark ? 0.35 : 0.3}"/>` +
    `<path d="M${f(b.x)},${f(b.y + h)}H${f(b.x + b.w)}" stroke="${stroke}" stroke-width="1"/>` +
    dots
  );
}

const dotsEnd = (b: Box, fs: number) => b.x + fs + fs * 0.3 * 6.6 + fs * 0.3 + fs * 0.9;

const browser: FrameKind = {
  name: 'browser',
  inset: (fs) => ({ top: barH(fs) }),
  render(b, { theme, col, arg, radius, fs }) {
    const h = barH(fs);
    const x0 = dotsEnd(b, fs);
    const x1 = b.x + b.w - fs * 0.8;
    const ph = fs * 1.35;
    const py = b.y + (h - ph) / 2;
    const sub = fs * 0.78;
    const pill =
      x1 - x0 > fs * 3
        ? `<rect x="${f(x0)}" y="${f(py)}" width="${f(x1 - x0)}" height="${f(ph)}" rx="${f(ph / 2)}" fill="${theme.background === 'none' ? theme.node.fill : theme.background}" stroke="${col.stroke}" stroke-width="1"/>` +
          (arg ? textEl(x0 + fs * 0.7, b.y + h / 2, sub, col.sub, esc(arg)) : '')
        : '';
    return `<g class="frame">${bar(b, fs, radius, col.stroke, theme.dark)}${pill}</g>`;
  },
};

const titled = (name: string, prefix: string): FrameKind => ({
  name,
  inset: (fs) => ({ top: barH(fs) }),
  render(b, { theme, col, arg, radius, fs }) {
    const h = barH(fs);
    const t = arg
      ? textEl(
          b.x + b.w / 2,
          b.y + h / 2,
          fs * 0.78,
          col.sub,
          esc(prefix + arg),
          ' text-anchor="middle" font-weight="500"',
        )
      : '';
    return `<g class="frame">${bar(b, fs, radius, col.stroke, theme.dark)}${t}</g>`;
  },
});

export const frames: YuhwaPlugin = {
  name: 'frames',
  frames: [browser, titled('window', ''), titled('terminal', '❯ ')],
  props: { node: ['frame'] },
};
