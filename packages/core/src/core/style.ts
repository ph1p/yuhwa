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

/** `value` as a number, or `fallback` when it is not one */
export function num(value: string | undefined, fallback: number): number;
export function num(value: string | undefined): number | undefined;
export function num(value: string | undefined, fallback?: number): number | undefined {
  const parsed = value === undefined ? NaN : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * The line style props ask for: `key` (`style` unless named) wins over the `dashed` / `dotted`
 * shorthand flags. Undefined when nothing is set, so the caller's default applies.
 */
export function lineStyle(props: Props, key = 'style'): LineStyle | undefined {
  const value = props[key];
  if (value && LINE_STYLES.includes(value)) {
    return value as LineStyle;
  }
  return bool(props.dashed, false) ? 'dashed' : bool(props.dotted, false) ? 'dotted' : undefined;
}

/**
 * `edge-color` and `edge-width` as a diagram setting or on a panel: the ink
 * every line takes unless it has its own color. Returns `theme` itself when
 * neither is set.
 */
export function withEdgeInk(theme: Theme, props: Props): Theme {
  const color = resolveColor(props['edge-color'], theme, theme.dark ? 400 : 500);
  const width = edgeWidthOf(props);
  if (!color && !width) {
    return theme;
  }
  const out: Theme = Object.create(theme);
  if (color) {
    out.edge = { ...theme.edge, stroke: color, ink: color };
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
export function edgeWidthOf(props: Props): number | undefined {
  return posNum(props['edge-width']);
}

/** a size, gap or width: 0 or more, else the default (a negative one breaks the SVG) */
export const size = (value: string | undefined, fallback: number): number => {
  const parsed = num(value, NaN);
  return parsed >= 0 ? parsed : fallback;
};

/** a positive number, else undefined */
export const posNum = (value: string | undefined): number | undefined => {
  const parsed = num(value, NaN);
  return parsed > 0 ? parsed : undefined;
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

export const textFont = (props: Props, size: number, weight: number, theme: Theme): TextFont => {
  const family = textFamily(props.font);
  return {
    size: posNum(props['font-size']) ?? size,
    weight: posNum(props['font-weight']) ?? weight,
    italic: bool(props.italic, false),
    family: family?.font,
    mono: family?.mono ?? theme.mono,
  };
};

/** an edge label's font */
export const edgeFont = (props: Props, theme: Theme): TextFont => textFont(props, theme.fontSize * 0.86, 500, theme);

/** the group ids from the outermost down to `groupId` */
export function groupPath(diagram: Diagram, groupId: string | undefined): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let current = groupId;
  while (current && diagram.groups.has(current) && !seen.has(current)) {
    seen.add(current);
    path.push(current);
    current = diagram.groups.get(current)!.parent;
  }
  return path.reverse();
}

/**
 * A swimlane: a top-level group with `[lane]`, or any top-level group under
 * `lanes: true`. Lanes stretch across the whole diagram, one band each.
 */
export function isLane(diagram: Diagram, group: GroupDecl): boolean {
  return !group.parent && bool(effectiveProps(diagram, group).lane ?? diagram.settings.lanes, false);
}

/** a prop a node takes from itself (or its classes), else from its innermost group that sets it */
export function inheritedProp(diagram: Diagram, node: NodeDecl, key: string): string | undefined {
  return effectiveProps(diagram, node)[key] ?? groupProp(diagram, node.group, key)?.value;
}

/** the innermost group from `groupId` outward that sets `key`, with its value */
export function groupProp(
  diagram: Diagram,
  groupId: string | undefined,
  key: string,
): { group: string; value: string } | undefined {
  for (const id of groupPath(diagram, groupId).reverse()) {
    const value = effectiveProps(diagram, diagram.groups.get(id)!)[key];
    if (value !== undefined) {
      return { group: id, value };
    }
  }
}

/** Merge class props then own props (own wins). */
export function effectiveProps(diagram: Diagram, decl: { props: Props; classes?: string[] }): Props {
  const out: Props = {};
  for (const className of decl.classes ?? []) {
    Object.assign(out, diagram.classes[className]);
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
export function parsePadding(value: string | undefined): Pad | null {
  const parts = value?.split(/[\s,]+/).filter(Boolean) ?? [];
  const sizes = parts.map((part) => Number(part.replace(/px$/, '')));
  if (!parts.length || parts.length > 4 || sizes.some((amount) => !(amount >= 0) || !Number.isFinite(amount))) {
    return null;
  }
  const [top, right = top, bottom = top, left = right] = sizes;
  return { top, right, bottom, left };
}

/** a group's `padding` (its own or from a class), else `fallback` on every side */
export function groupPadding(diagram: Diagram, groupId: string, fallback: number): Pad {
  const group = diagram.groups.get(groupId);
  const pad = group && parsePadding(effectiveProps(diagram, group).padding);
  return pad ?? { top: fallback, right: fallback, bottom: fallback, left: fallback };
}

/** the `gap` between a group's members: its own, else the nearest enclosing group's, else `fallback` */
export function groupGap(diagram: Diagram, groupId: string | undefined, fallback: number): number {
  const own = groupProp(diagram, groupId, 'gap');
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

export function resolveNodeStyle(props: Props, theme: Theme): ResolvedNodeStyle {
  const tone = props.color ? theme.tone(props.color) : undefined;
  // the diagram's `stroke-width:`, `radius:`, `font-size:` and `shadow:` are in the theme already
  const strokeWidth = size(props['stroke-width'], theme.strokeWidth);
  const fill = resolveColor(props.fill, theme, theme.dark ? 900 : 100) ?? tone?.fill ?? theme.node.fill;
  const stroke = resolveColor(props.stroke, theme, 500) ?? tone?.stroke ?? theme.node.stroke;
  // a fill of its own: the tone's or theme's text may not read on it, so it gets a shade that does
  const onFill = (ink: string) => (props.fill ? readableOn(fill, ink) : ink);
  const text =
    resolveColor(props['text-color'], theme, theme.dark ? 100 : 800) ?? onFill(tone?.text ?? theme.node.text);
  // a zero or negative font-size/-weight falls back, like on every other text
  const font = textFont(props, theme.fontSize, 500, theme);
  const fontSize = font.size;
  return {
    fill,
    stroke,
    text,
    sub: resolveColor(props['sub-color'], theme, 500) ?? (tone ? text : onFill(theme.node.sub)),
    strokeWidth,
    dash: dashFor(lineStyle(props), strokeWidth),
    radius: size(props.radius, theme.radius),
    fontSize,
    fontWeight: bool(props.bold, false) ? 650 : font.weight,
    body: resolveColor(props['body-color'], theme, theme.dark ? 100 : 800) ?? text,
    bodySize: posNum(props['body-size']) ?? Math.round(fontSize * 0.86 * 10) / 10,
    bodyWeight: posNum(props['body-weight']) ?? 400,
    lineHeight: posNum(props['line-height']) ?? 1.75,
    italic: font.italic,
    family: font.family,
    mono: font.mono,
    shadow: bool(props.shadow, theme.shadow !== null),
    opacity: num(props.opacity, 1),
  };
}

export function resolveGroupStyle(
  group: GroupDecl,
  theme: Theme,
): { fill: string; stroke: string; text: string; dash: string | null } {
  const props = group.props;
  const tone = props.color ? theme.groupTone(props.color) : undefined;
  const fill = resolveColor(props.fill, theme, theme.dark ? 950 : 50) ?? tone?.fill ?? theme.group.fill;
  const ink = tone?.text ?? theme.group.text;
  return {
    fill,
    stroke: resolveColor(props.stroke, theme, 300) ?? tone?.stroke ?? theme.group.stroke,
    // the title sits on the fill: a fill of its own keeps it readable, as on nodes
    text: resolveColor(props['text-color'], theme, 700) ?? (props.fill ? readableOn(fill, ink) : ink),
    dash: borderDash(props, theme.group.dash),
  };
}

/** `style: dashed|dotted|solid` (or `dashed`/`dotted` flags) as a dash array */
function borderDash(props: Props, fallback: string | null): string | null {
  return groupDash(lineStyle(props), fallback);
}

/**
 * The theme a panel draws with: `theme: <name>` swaps colors for that
 * theme's, while font and size stay the diagram's; `edge-color` and
 * `edge-width` restyle its lines.
 */
export function panelTheme(base: Theme, props: Props, custom?: Record<string, Props>): Theme {
  const name = props.theme;
  if (!name || !(THEMES[name] || custom?.[name]) || name === base.name) {
    return withEdgeInk(base, props);
  }
  // on a dark page, a panel theme with a dark side draws that side
  const own = getTheme(name, custom);
  const theme: Theme = Object.create(sideOf(own, base.dark ? 'dark' : undefined));
  theme.font = base.font;
  theme.mono = base.mono;
  theme.fontSize = base.fontSize;
  return withEdgeInk(theme, props);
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
export function resolvePanelStyle(props: Props, theme: Theme, base: Theme): PanelStyle {
  const tone = props.color ? theme.groupTone(props.color) : undefined;
  const themed = theme.name !== base.name;
  const frame = props.frame?.trim().toLowerCase();
  const dropped = frame === 'false' || frame === 'none';
  // the whole default box: asked for outright, for a shadow, or for another theme's page
  const boxed = !dropped && (frame === 'true' || frame === '' || bool(props.shadow, false) || themed);
  const stroke = props.stroke?.trim();
  const noBorder = stroke === 'none' || stroke === 'false' || props['stroke-width'] === '0';
  const bordered = boxed || !!tone || !!stroke || props['stroke-width'] !== undefined || props.style !== undefined;
  // a theme's panel-fill / panel-stroke box every panel; without them a panel has none
  const themeFill = theme.panel && theme.panel.fill !== 'none' ? theme.panel.fill : undefined;
  const themeStroke = theme.panel && theme.panel.stroke !== 'none' ? theme.panel.stroke : undefined;
  const pageFill = themed && theme.background !== 'none' ? theme.background : theme.group.fill;
  const defaultFill = themeFill ?? (boxed ? pageFill : 'none');
  const background = props.background ?? props.fill;
  const fill =
    background === 'none' || background === 'transparent'
      ? 'none'
      : (resolveColor(background, theme, theme.dark ? 950 : 50) ?? tone?.fill ?? defaultFill);
  const strokeColor =
    noBorder || (!bordered && !themeStroke)
      ? 'none'
      : (resolveColor(stroke, theme, 300) ?? tone?.stroke ?? themeStroke ?? theme.group.stroke);
  return {
    framed: !dropped && (fill !== 'none' || strokeColor !== 'none'),
    fill,
    stroke: strokeColor,
    text: resolveColor(props['text-color'], theme, theme.dark ? 200 : 700) ?? tone?.text ?? theme.title,
    width: size(props['stroke-width'], 1),
    dash: borderDash(props, null),
    radius: size(props.radius, Math.min(14, theme.radius + 4)),
    shadow: bool(props.shadow, false),
  };
}

export function resolveEdgeStyle(
  diagram: Diagram,
  edge: EdgeDecl,
  props: Props,
  theme: Theme,
  defaultCurve: Curve,
): ResolvedEdgeStyle {
  // `color` takes the palette's edge shade; `stroke` is taken as written
  const toneColor = props.color ? (theme.edgeTone(props.color) ?? resolveColor(props.color, theme, 500)) : undefined;
  const stroke = resolveColor(props.stroke, theme, theme.dark ? 400 : 500) ?? toneColor ?? theme.edge.stroke;
  const base = edge.line === 'thick' || bool(props.thick, false) ? theme.edgeWidth * 2 : theme.edgeWidth;
  const width = size(props['stroke-width'], base);
  const line = lineStyle(props) ?? (edge.line === 'dashed' || edge.line === 'dotted' ? edge.line : undefined);
  const curve = (['smooth', 'orthogonal', 'straight'].includes(props.curve) ? props.curve : defaultCurve) as Curve;
  const flow = bool(props.flow, false);
  const font = edgeFont(props, theme);
  const labelBg = resolveColor(props['label-fill'], theme, theme.dark ? 900 : 50) ?? theme.edge.labelBg;
  const ink = toneColor && !theme.dark ? resolveColor(props.color, theme, 700)! : theme.edge.text;
  return {
    stroke,
    width,
    dash: dashFor(line, width) ?? (flow ? `${width * 4} ${width * 3}` : null),
    curve,
    // a label fill of its own: the text takes a shade that reads on it, as on a node fill
    text: resolveColor(props['text-color'], theme, 700) ?? (props['label-fill'] ? readableOn(labelBg, ink) : ink),
    fontSize: font.size,
    fontWeight: font.weight,
    italic: font.italic,
    family: font.family,
    mono: font.mono,
    labelBg,
    flow,
    opacity: num(props.opacity, 1),
  };
}
