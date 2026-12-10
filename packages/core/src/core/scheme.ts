/**
 * A theme pair (`theme: paper, midnight`): one SVG that follows the reader's light or dark mode.
 *
 * The diagram is drawn twice, once per theme, with the same ids. The light
 * drawing is kept as it is, so viewers without CSS (Inkscape, office apps,
 * some image pipelines) still show a correct light diagram. A
 * `@media (prefers-color-scheme: dark)` block then repaints every colour that
 * differs: CSS beats SVG presentation attributes, so `[fill="#fbf8f1"]` with
 * `fill: #0d1117` turns the light background dark. When one light colour maps
 * to several dark ones, its occurrences get a `data-yw-<attr>` mark instead.
 * The rules are scoped to the root `<svg id>`, so inline SVGs on one page do
 * not repaint each other.
 */

/** the attributes a theme changes, each also a CSS property of the same name */
const COLOR_ATTR_RE =
  /\s(fill|stroke|stop-color|flood-color|color|fill-opacity|stroke-opacity|stop-opacity|flood-opacity|opacity)="([^"]*)"/g;
const FONT_RE = /\sfont-family="[^"]*"/g;
const STYLE_RE = /<style>([\s\S]*?)<\/style>/g;

export interface Merged {
  svg: string;
  /** false when the two drawings differ in more than colours: `svg` is then the light one */
  ok: boolean;
}

/** a CSS attribute-selector value: attribute values are already XML-escaped and never hold `"` */
const sel = (v: string) => v.replace(/\\/g, '\\\\');

/** Merges a light and a dark drawing of the same diagram, drawn with the same `idPrefix`. */
export function mergeSchemes(light: string, dark: string, id: string): Merged {
  // the layout is measured with the light theme's font, so the light font-family stays
  const shape = (s: string) =>
    s.replace(COLOR_ATTR_RE, ' $1=""').replace(STYLE_RE, '<style></style>').replace(FONT_RE, ' font-family=""');
  if (shape(light) !== shape(dark)) {
    return { svg: light, ok: false };
  }
  const pairs = [...dark.matchAll(COLOR_ATTR_RE)].map((m) => m[2]);

  // light value per attribute → the dark values it takes
  const targets = new Map<string, Set<string>>();
  let i = 0;
  for (const m of light.matchAll(COLOR_ATTR_RE)) {
    const key = `${m[1]}|${m[2]}`;
    let set = targets.get(key);
    if (!set) {
      targets.set(key, (set = new Set()));
    }
    set.add(pairs[i++]);
  }

  const rules: string[] = [];
  const scope = `svg#${id}`;
  const marks = new Map<string, number>();
  for (const [key, set] of targets) {
    const [attr, value] = key.split(/\|(.*)/s);
    if (set.size === 1) {
      const to = [...set][0];
      if (to !== value) {
        rules.push(`${scope} [${attr}="${sel(value)}"]{${attr}:${to}}`);
      }
    }
  }

  i = 0;
  let svg = light.replace(COLOR_ATTR_RE, (all, attr: string, value: string) => {
    const to = pairs[i++];
    const set = targets.get(`${attr}|${value}`)!;
    if (set.size === 1 || to === value) {
      return all;
    }
    const key = `${attr}|${to}`;
    let n = marks.get(key);
    if (n === undefined) {
      marks.set(key, (n = marks.size));
      rules.push(`${scope} [data-yw-${attr}="${n}"]{${attr}:${to}}`);
    }
    return `${all} data-yw-${attr}="${n}"`;
  });

  // `<style>` blocks the plugins write (animations, fonts): their dark text joins the media block
  const lightStyles = [...light.matchAll(STYLE_RE)].map((m) => m[1]);
  const darkStyles = [...dark.matchAll(STYLE_RE)].map((m) => m[1]);
  darkStyles.forEach((css, k) => {
    if (css !== lightStyles[k]) {
      rules.push(css);
    }
  });

  svg = svg.replace(/^<svg\b/, `<svg id="${id}"`);
  if (rules.length) {
    const style = `<style>@media (prefers-color-scheme: dark){${rules.join('')}}</style>`;
    // right after the root's opening tag: before any drawing, after nothing that matters
    svg = svg.replace(/^(<svg\b[^>]*>)/, `$1${style}`);
  }
  return { svg, ok: true };
}
