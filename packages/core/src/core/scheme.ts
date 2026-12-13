/**
 * A theme pair (`theme: paper, midnight`): one SVG that follows the reader's light or dark mode.
 *
 * The diagram is drawn twice, once per theme, with the same ids. The light
 * drawing is kept as it is, so viewers without CSS (Inkscape, office apps,
 * some image pipelines) still show a correct light diagram. A
 * `@media (prefers-color-scheme: dark)` block then repaints every color that
 * differs: CSS beats SVG presentation attributes, so `[fill="#fbf8f1"]` with
 * `fill: #0d1117` turns the light background dark. When one light color maps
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
  /** false when the two drawings differ in more than colors: `svg` is then the light one */
  ok: boolean;
}

/** a CSS attribute-selector value: attribute values are already XML-escaped and never hold `"` */
const cssValue = (value: string) => value.replace(/\\/g, '\\\\');

/** Merges a light and a dark drawing of the same diagram, drawn with the same `idPrefix`. */
export function mergeSchemes(light: string, dark: string, id: string): Merged {
  // the layout is measured with the light theme's font, so the light font-family stays
  const shape = (drawing: string) =>
    drawing.replace(COLOR_ATTR_RE, ' $1=""').replace(STYLE_RE, '<style></style>').replace(FONT_RE, ' font-family=""');
  if (shape(light) !== shape(dark)) {
    return { svg: light, ok: false };
  }
  const pairs = [...dark.matchAll(COLOR_ATTR_RE)].map((match) => match[2]);

  // light value per attribute → the dark values it takes
  const targets = new Map<string, Set<string>>();
  let pairIndex = 0;
  for (const match of light.matchAll(COLOR_ATTR_RE)) {
    const key = `${match[1]}|${match[2]}`;
    let set = targets.get(key);
    if (!set) {
      targets.set(key, (set = new Set()));
    }
    set.add(pairs[pairIndex++]);
  }

  const rules: string[] = [];
  const scope = `svg#${id}`;
  const marks = new Map<string, number>();
  for (const [key, set] of targets) {
    const [attr, value] = key.split(/\|(.*)/s);
    if (set.size === 1) {
      const to = [...set][0];
      if (to !== value) {
        rules.push(`${scope} [${attr}="${cssValue(value)}"]{${attr}:${to}}`);
      }
    }
  }

  pairIndex = 0;
  let svg = light.replace(COLOR_ATTR_RE, (all, attr: string, value: string) => {
    const to = pairs[pairIndex++];
    const set = targets.get(`${attr}|${value}`)!;
    if (set.size === 1 || to === value) {
      return all;
    }
    const key = `${attr}|${to}`;
    let mark = marks.get(key);
    if (mark === undefined) {
      marks.set(key, (mark = marks.size));
      rules.push(`${scope} [data-yw-${attr}="${mark}"]{${attr}:${to}}`);
    }
    return `${all} data-yw-${attr}="${mark}"`;
  });

  // `<style>` blocks the plugins write (animations, fonts): their dark text joins the media block
  const lightStyles = [...light.matchAll(STYLE_RE)].map((match) => match[1]);
  const darkStyles = [...dark.matchAll(STYLE_RE)].map((match) => match[1]);
  darkStyles.forEach((css, index) => {
    if (css !== lightStyles[index]) {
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
