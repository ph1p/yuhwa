import type {
  Diagram,
  EdgeDecl,
  GroupDecl,
  NodeDecl,
  Props,
  ResolvedEdgeStyle,
  ResolvedNodeStyle,
  Curve,
} from './types.ts';
import { f } from './inline.ts';
import {
  THEMES,
  LINE_STYLES,
  bool,
  getTheme,
  groupDash,
  readableOn,
  resolveColor,
  sideOf,
  textFamily,
  type LineStyle,
  type Theme,
} from './theme.ts';

export { LINE_STYLES, bool, type LineStyle };

/** `v` as a number, or `d` when it is not one */
export function num(v: string | undefined, d: number): number;
export function num(v: string | undefined): number | undefined;
export function num(v: string | undefined, d?: number): number | undefined {
  const n = v === undefined ? NaN : parseFloat(v);
  return Number.isFinite(n) ? n : d;
}

/**
 * The line style props ask for: `key` (`style` unless named) wins over the `dashed` / `dotted`
 * shorthand flags. Undefined when nothing is set, so the caller's default applies.
 */
export function lineStyle(p: Props, key = 'style'): LineStyle | undefined {
  const v = p[key];
  if (v && LINE_STYLES.includes(v)) {
    return v as LineStyle;
  }
  return bool(p.dashed, false) ? 'dashed' : bool(p.dotted, false) ? 'dotted' : undefined;
}

/**
 * `edge-color` and `edge-width` as a diagram setting or on a panel: the ink
 * every line takes unless it has its own color. Returns `t` itself when
 * neither is set.
 */
export function withEdgeInk(t: Theme, p: Props): Theme {
  const color = resolveColor(p['edge-color'], t, t.dark ? 400 : 500);
  const width = edgeWidthOf(p);
  if (!color && !width) {
    return t;
  }
  const out: Theme = Object.create(t);
  if (color) {
    out.edge = { ...t.edge, stroke: color, ink: color };
  }
  if (width) {
    out.edgeWidth = width;
  }
  return out;
}

/**
 * `edge-width` when written, else undefined: for a panel whose lines are
 * thinner than the theme's edges unless the author asks for more
 */
export function edgeWidthOf(p: Props): number | undefined {
  return posNum(p['edge-width']);
}

/** a size, gap or width: 0 or more, else the default (a negative one breaks the SVG) */
export const size = (v: string | undefined, d: number): number => {
  const n = num(v, NaN);
  return n >= 0 ? n : d;
};

/** a positive number, else undefined */
export const posNum = (v: string | undefined): number | undefined => {
  const n = num(v, NaN);
  return n > 0 ? n : undefined;
};

/** the shared text props (`font`, `font-size`, `font-weight`, `italic`) over an element's defaults */
export interface TextFont {
  size: number;
  weight: number;
  italic: boolean;
  /** the `font` prop as a stack, for the SVG; unset: the theme's font */
  family?: string;
  /** whether the text is set in a monospace face: the `font` prop's, else the theme's */
  mono: boolean;
}

export const textFont = (p: Props, size: number, weight: number, theme: Theme): TextFont => {
  const family = textFamily(p.font);
  return {
    size: posNum(p['font-size']) ?? size,
    weight: posNum(p['font-weight']) ?? weight,
    italic: bool(p.italic, false),
    family: family?.font,
    mono: family?.mono ?? theme.mono,
  };
};

/** an edge label's font */
export const edgeFont = (p: Props, theme: Theme): TextFont => textFont(p, theme.fontSize * 0.86, 500, theme);

/** the group ids from the outermost down to `groupId` */
export function groupPath(d: Diagram, groupId: string | undefined): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let g = groupId;
  while (g && d.groups.has(g) && !seen.has(g)) {
    seen.add(g);
    path.push(g);
    g = d.groups.get(g)!.parent;
  }
  return path.reverse();
}

/**
 * A swimlane: a top-level group with `[lane]`, or any top-level group under
 * `lanes: true`. Lanes stretch across the whole diagram, one band each.
 */
export function isLane(d: Diagram, g: GroupDecl): boolean {
  return !g.parent && bool(effectiveProps(d, g).lane ?? d.settings.lanes, false);
}

/** a prop a node takes from itself (or its classes), else from its innermost group that sets it */
export function inheritedProp(d: Diagram, n: NodeDecl, key: string): string | undefined {
  return effectiveProps(d, n)[key] ?? groupProp(d, n.group, key)?.value;
}

/** the innermost group from `gid` outward that sets `key`, with its value */
export function groupProp(
  d: Diagram,
  gid: string | undefined,
  key: string,
): { group: string; value: string } | undefined {
  for (const g of groupPath(d, gid).reverse()) {
    const value = effectiveProps(d, d.groups.get(g)!)[key];
    if (value !== undefined) {
      return { group: g, value };
    }
  }
}

/** Merge class props then own props (own wins). */
export function effectiveProps(d: Diagram, decl: { props: Props; classes?: string[] }): Props {
  const out: Props = {};
  for (const c of decl.classes ?? []) {
    Object.assign(out, d.classes[c]);
  }
  return Object.assign(out, decl.props);
}

/** space on each side of a box, in px */
export interface Pad {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * `padding` as in CSS: one value for every side, two for top/bottom and
 * left/right, three for top, left/right and bottom, four clockwise from the
 * top. Null unless it is one to four numbers of 0 or more.
 */
export function parsePadding(v: string | undefined): Pad | null {
  const parts = v?.split(/[\s,]+/).filter(Boolean) ?? [];
  const ns = parts.map((x) => Number(x.replace(/px$/, '')));
  if (!parts.length || parts.length > 4 || ns.some((n) => !(n >= 0) || !Number.isFinite(n))) {
    return null;
  }
  const [top, right = top, bottom = top, left = right] = ns;
  return { top, right, bottom, left };
}

/** a group's `padding` (its own or from a class), else `fallback` on every side */
export function groupPadding(d: Diagram, gid: string, fallback: number): Pad {
  const g = d.groups.get(gid);
  const pad = g && parsePadding(effectiveProps(d, g).padding);
  return pad ?? { top: fallback, right: fallback, bottom: fallback, left: fallback };
}

/** the `gap` between a group's members: its own, else the nearest enclosing group's, else `fallback` */
export function groupGap(d: Diagram, gid: string | undefined, fallback: number): number {
  const own = groupProp(d, gid, 'gap');
  return own ? size(own.value, fallback) : fallback;
}

/** the `stroke-dasharray` of a line style at a stroke width; null for solid */
export function dashFor(style: string | undefined, width: number): string | null {
  switch (style) {
    case 'dashed':
      return `${f(width * 4)} ${f(width * 3)}`;
    case 'dotted':
      return `${f(width * 0.1)} ${f(width * 2.6)}`;
    default:
      return null;
  }
}

export function resolveNodeStyle(p: Props, theme: Theme): ResolvedNodeStyle {
  const tone = p.color ? theme.tone(p.color) : undefined;
  // the diagram's `stroke-width:`, `radius:`, `font-size:` and `shadow:` are in the theme already
  const strokeWidth = size(p['stroke-width'], theme.strokeWidth);
  const fill = resolveColor(p.fill, theme, theme.dark ? 900 : 100) ?? tone?.fill ?? theme.node.fill;
  const stroke = resolveColor(p.stroke, theme, 500) ?? tone?.stroke ?? theme.node.stroke;
  // a fill of its own: the tone's or theme's text may not read on it, so it gets a shade that does
  const onFill = (ink: string): string => (p.fill ? readableOn(fill, ink) : ink);
  const text = resolveColor(p['text-color'], theme, theme.dark ? 100 : 800) ?? onFill(tone?.text ?? theme.node.text);
  // a zero or negative font-size/-weight falls back, like on every other text
  const font = textFont(p, theme.fontSize, 500, theme);
  const fontSize = font.size;
  return {
    fill,
    stroke,
    text,
    sub: resolveColor(p['sub-color'], theme, 500) ?? (tone ? text : onFill(theme.node.sub)),
    strokeWidth,
    dash: dashFor(lineStyle(p), strokeWidth),
    radius: size(p.radius, theme.radius),
    fontSize,
    fontWeight: bool(p.bold, false) ? 650 : font.weight,
    body: resolveColor(p['body-color'], theme, theme.dark ? 100 : 800) ?? text,
    bodySize: posNum(p['body-size']) ?? Math.round(fontSize * 0.86 * 10) / 10,
    bodyWeight: posNum(p['body-weight']) ?? 400,
    lineHeight: posNum(p['line-height']) ?? 1.75,
    italic: font.italic,
    family: font.family,
    mono: font.mono,
    shadow: bool(p.shadow, theme.shadow !== null),
    opacity: num(p.opacity, 1),
  };
}

export function resolveGroupStyle(
  g: GroupDecl,
  theme: Theme,
): { fill: string; stroke: string; text: string; dash: string | null } {
  const p = g.props;
  const tone = p.color ? theme.groupTone(p.color) : undefined;
  const fill = resolveColor(p.fill, theme, theme.dark ? 950 : 50) ?? tone?.fill ?? theme.group.fill;
  const ink = tone?.text ?? theme.group.text;
  return {
    fill,
    stroke: resolveColor(p.stroke, theme, 300) ?? tone?.stroke ?? theme.group.stroke,
    // the title sits on the fill: a fill of its own keeps it readable, as on nodes
    text: resolveColor(p['text-color'], theme, 700) ?? (p.fill ? readableOn(fill, ink) : ink),
    dash: borderDash(p, theme.group.dash),
  };
}

/** `style: dashed|dotted|solid` (or `dashed`/`dotted` flags) as a dash array */
function borderDash(p: Props, fallback: string | null): string | null {
  return groupDash(lineStyle(p), fallback);
}

/**
 * The theme a panel draws with: `theme: <name>` swaps colors for that
 * theme's, while font and size stay the diagram's; `edge-color` and
 * `edge-width` restyle its lines.
 */
export function panelTheme(base: Theme, p: Props, custom?: Record<string, Props>): Theme {
  const name = p.theme;
  if (!name || !(THEMES[name] || custom?.[name]) || name === base.name) {
    return withEdgeInk(base, p);
  }
  // on a dark page, a panel theme with a dark side draws that side
  const own = getTheme(name, custom);
  const t: Theme = Object.create(sideOf(own, base.dark ? 'dark' : undefined));
  t.font = base.font;
  t.mono = base.mono;
  t.fontSize = base.fontSize;
  return withEdgeInk(t, p);
}

export interface PanelStyle {
  /**
   * true only when the panel asks for a box: `frame: true`, `color`, `background`,
   * `border`, `shadow` or its own `theme`; a bare panel sits on the page
   */
  framed: boolean;
  fill: string;
  stroke: string;
  text: string;
  width: number;
  dash: string | null;
  radius: number;
  shadow: boolean;
}

/**
 * Frame of a panel. `background`/`fill` and `border`/`stroke` take any
 * color; `stroke: none` drops the border. A panel with
 * its own theme gets that theme's page color as background.
 */
export function resolvePanelStyle(p: Props, T: Theme, base: Theme): PanelStyle {
  const tone = p.color ? T.groupTone(p.color) : undefined;
  const themed = T.name !== base.name;
  const frame = p.frame?.trim().toLowerCase();
  const dropped = frame === 'false' || frame === 'none';
  // the whole default box: asked for outright, for a shadow, or for another theme's page
  const boxed = !dropped && (frame === 'true' || frame === '' || bool(p.shadow, false) || themed);
  const stroke = p.stroke?.trim();
  const noBorder = stroke === 'none' || stroke === 'false' || p['stroke-width'] === '0';
  const bordered = boxed || !!tone || !!stroke || p['stroke-width'] !== undefined || p.style !== undefined;
  // a theme's panel-fill / panel-stroke box every panel; without them a panel has none
  const themeFill = T.panel && T.panel.fill !== 'none' ? T.panel.fill : undefined;
  const themeStroke = T.panel && T.panel.stroke !== 'none' ? T.panel.stroke : undefined;
  const pageFill = themed && T.background !== 'none' ? T.background : T.group.fill;
  const defaultFill = themeFill ?? (boxed ? pageFill : 'none');
  const bg = p.background ?? p.fill;
  const fill =
    bg === 'none' || bg === 'transparent'
      ? 'none'
      : (resolveColor(bg, T, T.dark ? 950 : 50) ?? tone?.fill ?? defaultFill);
  const strokeColor =
    noBorder || (!bordered && !themeStroke)
      ? 'none'
      : (resolveColor(stroke, T, 300) ?? tone?.stroke ?? themeStroke ?? T.group.stroke);
  return {
    framed: !dropped && (fill !== 'none' || strokeColor !== 'none'),
    fill,
    stroke: strokeColor,
    text: resolveColor(p['text-color'], T, T.dark ? 200 : 700) ?? tone?.text ?? T.title,
    width: size(p['stroke-width'], 1),
    dash: borderDash(p, null),
    radius: size(p.radius, Math.min(14, T.radius + 4)),
    shadow: bool(p.shadow, false),
  };
}

export function resolveEdgeStyle(
  d: Diagram,
  e: EdgeDecl,
  p: Props,
  theme: Theme,
  defaultCurve: Curve,
): ResolvedEdgeStyle {
  // `color` takes the palette's edge shade; `stroke` is taken as written
  const toneColor = p.color ? (theme.edgeTone(p.color) ?? resolveColor(p.color, theme, 500)) : undefined;
  const stroke = resolveColor(p.stroke, theme, theme.dark ? 400 : 500) ?? toneColor ?? theme.edge.stroke;
  const base = e.line === 'thick' || bool(p.thick, false) ? theme.edgeWidth * 2 : theme.edgeWidth;
  const width = size(p['stroke-width'], base);
  const line = lineStyle(p) ?? (e.line === 'dashed' || e.line === 'dotted' ? e.line : undefined);
  const curve = (['smooth', 'orthogonal', 'straight'].includes(p.curve) ? p.curve : defaultCurve) as Curve;
  const flow = bool(p.flow, false);
  const font = edgeFont(p, theme);
  const labelBg = resolveColor(p['label-fill'], theme, theme.dark ? 900 : 50) ?? theme.edge.labelBg;
  const ink = toneColor && !theme.dark ? resolveColor(p.color, theme, 700)! : theme.edge.text;
  return {
    stroke,
    width,
    dash: dashFor(line, width) ?? (flow ? `${width * 4} ${width * 3}` : null),
    curve,
    // a label fill of its own: the text takes a shade that reads on it, as on a node fill
    text: resolveColor(p['text-color'], theme, 700) ?? (p['label-fill'] ? readableOn(labelBg, ink) : ink),
    fontSize: font.size,
    fontWeight: font.weight,
    italic: font.italic,
    family: font.family,
    mono: font.mono,
    labelBg,
    flow,
    opacity: num(p.opacity, 1),
  };
}
