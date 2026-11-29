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
import { resolveColor, type Theme } from './theme.ts';

export const num = (v: string | undefined, d: number): number => {
  const n = v === undefined ? NaN : parseFloat(v);
  return Number.isFinite(n) ? n : d;
};
const bool = (v: string | undefined, d: boolean): boolean =>
  v === undefined ? d : !['false', 'no', 'off', '0', 'none'].includes(v.toLowerCase());

/** Merge class props then own props (own wins). */
export function effectiveProps(d: Diagram, decl: { props: Props; classes?: string[] }): Props {
  const out: Props = {};
  for (const c of decl.classes ?? []) Object.assign(out, d.classes[c]);
  return Object.assign(out, decl.props);
}

function dashFor(style: string | undefined, width: number): string | null {
  switch (style) {
    case 'dashed':
      return `${width * 4} ${width * 3}`;
    case 'dotted':
      return `${width * 0.1} ${width * 2.6}`;
    default:
      return null;
  }
}

export function resolveNodeStyle(d: Diagram, n: NodeDecl, p: Props, theme: Theme): ResolvedNodeStyle {
  const s = d.settings;
  const tone = p.tone ? theme.tone(p.tone) : undefined;
  const strokeWidth = num(p.border ?? p['stroke-width'], num(s['stroke-width'], theme.strokeWidth));
  const fill = resolveColor(p.fill, theme, theme.dark ? 900 : 100) ?? tone?.fill ?? theme.node.fill;
  const stroke = resolveColor(p.stroke, theme, 500) ?? tone?.stroke ?? theme.node.stroke;
  const text = resolveColor(p.color ?? p.text, theme, theme.dark ? 100 : 800) ?? tone?.text ?? theme.node.text;
  void n;
  return {
    fill,
    stroke,
    text,
    sub: resolveColor(p['sub-color'], theme, 500) ?? (tone ? text : theme.node.sub),
    strokeWidth,
    dash: dashFor(
      p['border-style'] ?? (bool(p.dashed, false) ? 'dashed' : bool(p.dotted, false) ? 'dotted' : undefined),
      strokeWidth,
    ),
    radius: num(p.radius, num(s.radius, theme.radius)),
    fontSize: num(p['font-size'], num(s['font-size'], theme.fontSize)),
    fontWeight: bool(p.bold, false) ? 650 : num(p['font-weight'], 500),
    italic: bool(p.italic, false),
    shadow: bool(p.shadow, bool(s.shadow, theme.shadow !== null)),
    opacity: num(p.opacity, 1),
  };
}

export function resolveGroupStyle(
  g: GroupDecl,
  theme: Theme,
): { fill: string; stroke: string; text: string; dash: string | null } {
  const p = g.props;
  const tone = p.tone ? theme.groupTone(p.tone) : undefined;
  return {
    fill: resolveColor(p.fill, theme, theme.dark ? 950 : 50) ?? tone?.fill ?? theme.group.fill,
    stroke: resolveColor(p.stroke, theme, 300) ?? tone?.stroke ?? theme.group.stroke,
    text: resolveColor(p.color ?? p.text, theme, 700) ?? tone?.text ?? theme.group.text,
    dash:
      p['border-style'] === 'dashed' || bool(p.dashed, false)
        ? '6 4'
        : p['border-style'] === 'dotted' || bool(p.dotted, false)
          ? '1.5 4'
          : p['border-style'] === 'solid'
            ? null
            : theme.group.dash,
  };
}

export function resolveEdgeStyle(
  d: Diagram,
  e: EdgeDecl,
  p: Props,
  theme: Theme,
  defaultCurve: Curve,
): ResolvedEdgeStyle {
  const toneColor = p.tone ? theme.edgeTone(p.tone) : undefined;
  const stroke = resolveColor(p.color ?? p.stroke, theme, theme.dark ? 400 : 500) ?? toneColor ?? theme.edge.stroke;
  const base = e.line === 'thick' || bool(p.thick, false) ? theme.edgeWidth * 2 : theme.edgeWidth;
  const width = num(p.width, base);
  const lineStyle =
    p.style ??
    (bool(p.dashed, false)
      ? 'dashed'
      : bool(p.dotted, false)
        ? 'dotted'
        : e.line === 'dashed' || e.line === 'dotted'
          ? e.line
          : undefined);
  const curve = (['smooth', 'orthogonal', 'straight'].includes(p.curve) ? p.curve : defaultCurve) as Curve;
  const flow = bool(p.flow ?? p.animate, false);
  return {
    stroke,
    width,
    dash: dashFor(lineStyle, width) ?? (flow ? `${width * 4} ${width * 3}` : null),
    curve,
    text:
      resolveColor(p['label-color'], theme, 700) ??
      (toneColor && !theme.dark ? resolveColor(p.tone, theme, 700)! : theme.edge.text),
    labelBg: resolveColor(p['label-bg'], theme, theme.dark ? 900 : 50) ?? theme.edge.labelBg,
    flow,
    opacity: num(p.opacity, 1),
  };
}
