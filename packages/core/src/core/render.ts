import type { Box, Diagram, LaidEdge, LaidGroup, LaidNode, LaidPanel, Layout } from './types.ts';
import { shapePath, shapeDetail, textOffset } from './shapes.ts';
import { effectiveProps, resolvePanelStyle, size, textFont } from './style.ts';
import { POST_RENDER, renderHead } from './extend.ts';
import { GRID } from './order.ts';
import { GROUP_PAD, titleBlock } from './metrics.ts';
import { PANEL_PAD, groupFont } from './bounds.ts';
import { renderCard } from './card.ts';
import {
  type InkColors,
  esc,
  fontAttrs,
  nodeInk,
  parseInline,
  plain,
  richText,
  subInk,
  textLines,
  bakeBaselines,
  tspans,
  withSpanColors,
} from './inline.ts';
import { registry } from './plugin.ts';
import { collecting } from './guard.ts';
import type { Measure } from './measure.ts';
import { isSafeLink, themeColorNames } from './theme.ts';

export interface RenderOptions {
  /** prefix for ids inside the SVG, so several diagrams can live on one page */
  idPrefix?: string;
  /** add invisible wide strokes on edges and data attributes for editors */
  interactive?: boolean;
  /** fixed width attribute; default is the natural size */
  width?: number | string;
  /** drop the background rect */
  transparent?: boolean;
  /** text measuring for panels; the same one layout used */
  measure?: Measure;
  /** draw a dot every n units, from the origin: shows an editor's snap grid */
  snapGrid?: number;
  /** Override the SVG frame while keeping the diagram's layout and decorations in place. */
  viewport?: Box;
}

/** wrap a node in its `link:`; unsafe schemes are dropped (lint reports them) */
function withLink(markup: string, link: string | undefined) {
  if (!link || !isSafeLink(link)) {
    return markup;
  }
  const external = /^https?:/i.test(link.trim());
  return `<a href="${esc(link)}"${external ? ' target="_blank" rel="noopener"' : ''}>${markup}</a>`;
}
/** `look: sketch`: what stays crisp above a wobbled layer (text, images, embedded HTML) */
const CRISP_RE = /<(text|foreignObject)\b[\s\S]*?<\/\1>|<(image|use)\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\2>)/g;
/**
 * The crisp copy of a layer in one scan: the shapes `look: sketch` wobbles and
 * what the wobbled copy below already defines (defs, clip paths, styles, …) go,
 * wrappers lose their ids and data attributes, and a wrapper left empty goes too.
 */
const CRISP_SCAN = new RegExp(
  [
    String.raw`<(rect|path|line|polyline|polygon|circle|ellipse)\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1>)`,
    String.raw`<(defs|clipPath|mask|marker|pattern|linearGradient|radialGradient|filter|style|title|desc)\b[\s\S]*?<\/\2>`,
    String.raw`<(g|a|svg)\b[^>]*>`,
    String.raw`<\/(g|a|svg)>`,
  ].join('|'),
  'g',
);

function crispCopy(body: string) {
  let out = '';
  let last = 0;
  // groups: 1 a shape, 2 a definition (both dropped), 3 a wrapper opening, 4 a wrapper closing
  // open wrappers: their name and where their opening tag starts and ends in `out`
  const open: [name: string, start: number, end: number][] = [];
  for (const match of body.matchAll(CRISP_SCAN)) {
    out += body.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[3]) {
      const tag = match[0].replace(/ (?:id|data-[\w-]+)="[^"]*"/g, '');
      if (!tag.endsWith('/>')) {
        open.push([match[3], out.length, out.length + tag.length]);
      }
      out += tag;
    } else if (match[4]) {
      const top = open.pop();
      if (top && top[0] === match[4] && top[2] === out.length) {
        out = out.slice(0, top[1]);
      } else {
        out += match[0];
      }
    }
  }
  return out + body.slice(last);
}

/**
 * A layer drawn `look: sketch`: its shapes under one wobble filter, then its
 * text, images and links again on top, unfiltered. One filter per layer
 * instead of one per shape; the copy on top keeps the wrappers (transforms,
 * opacity, links) without ids or data attributes, and lets the pointer through
 * to the shapes below. Filter attribute, not CSS: static renderers draw it too.
 */
function sketchLayer(className: string, body: string, filter: string) {
  const shapes = `<g class="${className}" filter="url(#${filter})">${body.replace(CRISP_RE, '')}</g>`;
  const crisp = crispCopy(body);
  return crisp ? `${shapes}<g class="${className}-crisp" pointer-events="none">${crisp}</g>` : shapes;
}
const num = (value: number) => (Math.round(value * 100) / 100).toString();
const attr = (name: string, value: string | number | null | undefined) =>
  value === null || value === undefined || value === ''
    ? ''
    : ` ${name}="${typeof value === 'number' ? num(value) : esc(value)}"`;

let counter = 0;

/** text alternative for screen readers and search: subtitle, then who connects to whom */
function describe(diagram: Diagram) {
  const name = (id: string) =>
    plain(parseInline((diagram.nodes.get(id) ?? diagram.panels.find((panel) => panel.id === id))?.label ?? id));
  const MAX = 40;
  const edges = diagram.edges
    .slice(0, MAX)
    .map((edge) => `${name(edge.from)} to ${name(edge.to)}${edge.label ? ` (${plain(parseInline(edge.label))})` : ''}`);
  if (diagram.edges.length > MAX) {
    edges.push(`${diagram.edges.length - MAX} more`);
  }
  const subtitle = diagram.settings.subtitle && plain(parseInline(diagram.settings.subtitle));
  const graph = diagram.nodes.size
    ? `${diagram.nodes.size} nodes, ${diagram.edges.length} edges${edges.length ? `: ${edges.join('; ')}` : ''}.`
    : '';
  return [subtitle, graph].filter(Boolean).join('. ');
}

/** the SVG for a laid out diagram; a plugin that throws becomes a diagnostic on `diagram` */
export function renderSvg(diagram: Diagram, layout: Layout, opts: RenderOptions = {}): string {
  return collecting(diagram.diagnostics, () =>
    withSpanColors(themeColorNames(diagram.themes), () => draw(diagram, layout, opts)),
  );
}

function draw(diagram: Diagram, layout: Layout, opts: RenderOptions) {
  const theme = layout.theme;
  const id = opts.idPrefix ?? `yuhwa${(counter++).toString(36)}`;
  const bounds = layout.bounds;
  const viewport = opts.viewport ?? bounds;
  const out: string[] = [];
  const title = diagram.settings.title;
  const plainTitle = title && plain(parseInline(title));
  const desc = describe(diagram);
  const flows = layout.edges.some((edge) => edge.style.flow);
  const sketch = diagram.settings.look === 'sketch';
  // the wobble replaces the drop shadow
  const shadow =
    !sketch &&
    theme.shadow &&
    ([...layout.nodes.values()].some((node) => node.style.shadow) ||
      !!layout.panels?.some((panel) => panel.decl.props.shadow && panel.decl.props.shadow !== 'false'));

  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${num(viewport.x)} ${num(viewport.y)} ${num(viewport.w)} ${num(viewport.h)}"` +
      attr('width', opts.width ?? viewport.w) +
      (opts.width ? '' : attr('height', viewport.h)) +
      ` role="img"${attr('aria-label', plainTitle || 'diagram')}${desc ? attr('aria-describedby', `${id}-desc`) : ''} class="yuhwa" font-family="${esc(theme.font)}">`,
  );
  if (plainTitle) {
    out.push(`<title>${esc(plainTitle)}</title>`);
  }
  if (desc) {
    out.push(`<desc id="${id}-desc">${esc(desc)}</desc>`);
  }

  const defs: string[] = [];
  if (shadow) {
    defs.push(
      // the shadow alone, drawn under an unfiltered copy of the shape: Safari rasterizes
      // filtered content at 1x, so a filtered shape turns blurry when zoomed
      `<filter id="${id}-sh" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur in="SourceAlpha" stdDeviation="2.2"/><feOffset dy="1.5" result="blur"/><feFlood flood-color="${theme.shadow}"/><feComposite in2="blur" operator="in"/></filter>`,
    );
  }
  if (sketch) {
    // one noise field over the whole canvas, so lines that meet stay joined;
    // in user space, as a straight line's bounding box has no height to filter in
    defs.push(
      `<filter id="${id}-sk" filterUnits="userSpaceOnUse" x="${num(bounds.x)}" y="${num(bounds.y)}" width="${num(bounds.w)}" height="${num(bounds.h)}"><feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="1" seed="7"/><feDisplacementMap in="SourceGraphic" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter>`,
    );
  }
  if (theme.grid) {
    defs.push(
      `<pattern id="${id}-grid" width="${GRID * 2}" height="${GRID * 2}" patternUnits="userSpaceOnUse"><path d="M${GRID * 2} 0H0V${GRID * 2}" fill="none" stroke="${theme.grid}" stroke-width="1"/></pattern>`,
    );
  }
  const snapGrid = opts.snapGrid;
  if (snapGrid) {
    defs.push(
      // tiles shifted by half a step, so one dot in the middle of each lands on a grid point
      `<pattern id="${id}-snap" x="${-snapGrid / 2}" y="${-snapGrid / 2}" width="${snapGrid}" height="${snapGrid}" patternUnits="userSpaceOnUse"><circle cx="${snapGrid / 2}" cy="${snapGrid / 2}" r="0.9" fill="${theme.node.sub}" opacity="0.35"/></pattern>`,
    );
  }
  if (defs.length) {
    out.push(`<defs>${defs.join('')}</defs>`);
  }
  if (flows) {
    out.push(
      `<style>@keyframes ${id}-flow{to{stroke-dashoffset:var(--mf,-40px)}}.${id}-flow{animation:${id}-flow 1.2s linear infinite}@media (prefers-reduced-motion:reduce){.${id}-flow{animation:none}}</style>`,
    );
  }

  const backgroundBox = `x="${num(viewport.x)}" y="${num(viewport.y)}" width="${num(viewport.w)}" height="${num(viewport.h)}"`;
  if (!opts.transparent) {
    out.push(`<rect ${backgroundBox} fill="${theme.background}"/>`);
    if (theme.grid) {
      out.push(`<rect ${backgroundBox} fill="url(#${id}-grid)"/>`);
    }
  }
  if (snapGrid) {
    out.push(`<rect ${backgroundBox} fill="url(#${id}-snap)" pointer-events="none"/>`);
  }

  const head = titleBlock(diagram, theme);
  if (head) {
    const pad = size(diagram.settings.padding, 24);
    let y = bounds.y + pad;
    // inline markup works in titles: **bold**, `accent`, {green | color}, {chip | x}
    const ink = nodeInk(theme, theme.title);
    if (title) {
      out.push(
        `<text x="${num(bounds.x + pad)}" y="${num(y + head.titleSize * 0.8)}" font-size="${num(head.titleSize)}" font-weight="650" xml:space="preserve">${tspans(parseInline(title), ink, theme)}</text>`,
      );
      y += head.titleSize * 1.3;
    }
    if (diagram.settings.subtitle) {
      out.push(
        `<text x="${num(bounds.x + pad)}" y="${num(y + head.subSize * 0.95)}" font-size="${num(head.subSize)}" xml:space="preserve">${tspans(parseInline(diagram.settings.subtitle), ink, theme, true)}</text>`,
      );
    }
  }
  for (const entry of layout.decor ?? []) {
    const decoration = registry.decorations.find((candidate) => candidate.name === entry.name);
    if (decoration) {
      out.push(
        decoration.render(entry.value, entry.area, theme, {
          pad: size(diagram.settings.padding, 24),
          bounds,
          d: diagram,
        }),
      );
    }
  }

  // shapes and lines wobble; text, the background, images and edge labels stay as they are
  const layer = (className: string, body: string) =>
    out.push(sketch ? sketchLayer(className, body, `${id}-sk`) : `<g class="${className}">${body}</g>`);
  layer(
    'groups',
    [...layout.groups]
      .sort((first, second) => first.depth - second.depth)
      .map((group) => renderGroup(group, layout, !!opts.interactive))
      .join(''),
  );
  layer('edges', layout.edges.map((edge) => renderEdge(edge, id, !!opts.interactive)).join(''));
  const shadowId = shadow ? `${id}-sh` : null;
  // over the edges like nodes, under the labels so an edge into a panel keeps its label
  if (layout.panels?.length) {
    layer('panels', layout.panels.map((panel) => renderPanel(panel, layout, opts.measure, shadowId, id)).join(''));
  }
  layer('nodes', [...layout.nodes.values()].map((node) => renderNode(diagram, node, layout, shadowId)).join(''));
  out.push('<g class="labels">');
  for (const edge of layout.edges) {
    if (edge.label) {
      out.push(renderEdgeLabel(edge, layout));
    }
  }
  out.push('</g></svg>');
  let svg = out.join('');
  for (const hook of POST_RENDER) {
    svg = hook(svg, diagram, layout);
  }
  return bakeBaselines(svg);
}

function renderPanel(
  panel: LaidPanel,
  layout: Layout,
  measure: RenderOptions['measure'],
  shadow: string | null,
  id: string,
) {
  const base = layout.theme;
  const kind = registry.panels.get(panel.decl.kind);
  if (!kind) {
    return '';
  }
  const theme = panel.ctx.theme;
  const style = resolvePanelStyle(panel.decl.props, theme, base);
  const { box } = panel;
  // the capitals start PANEL_PAD below the frame, as the text does left of it
  const capMid = panel.ctx.fs * 1.05 * 0.35;
  const titleFont = textFont(panel.decl.props, panel.ctx.fs, 650, theme);
  const out: string[] = [`<g${attr('data-panel', panel.decl.id)}${attr('class', `panel panel-${panel.decl.kind}`)}>`];
  if (style.framed) {
    const frameBox = `x="${num(box.x)}" y="${num(box.y)}" width="${num(box.w)}" height="${num(box.h)}" rx="${num(style.radius)}"`;
    out.push(
      (style.shadow && shadow
        ? shadowCopy(
            `<rect ${frameBox} fill="${style.fill}" stroke="${style.stroke}" stroke-width="${num(style.width)}"/>`,
            shadow,
          )
        : '') +
        `<rect ${frameBox} fill="${style.fill}" stroke="${style.stroke}" stroke-width="${num(style.width)}"${attr('stroke-dasharray', style.dash)}/>`,
    );
  }
  if (panel.decl.label) {
    out.push(
      `<text x="${num(box.x + PANEL_PAD)}" y="${num(box.y + PANEL_PAD + capMid)}" dominant-baseline="central" font-size="${num(panel.ctx.fs * 1.05)}" font-weight="${titleFont.weight}"${fontAttrs(titleFont.italic, titleFont.family)} fill="${style.text}" xml:space="preserve">${tspans(parseInline(panel.decl.label), nodeInk(theme, style.text), theme)}</text>`,
    );
  }
  // layout's ctx, so the plugin's per-pass geometry is reused
  panel.ctx.idPrefix = `${id}-${panel.decl.id}`;
  if (!panel.decl.failed) {
    out.push(
      kind.render(
        panel.decl.data,
        panel.inner,
        !measure || measure === panel.ctx.measure ? panel.ctx : { ...panel.ctx, measure },
      ),
    );
  }
  out.push('</g>');
  return out.join('');
}

/** a rectangle path with its own radius on each corner: top-left, top-right, bottom-right, bottom-left */
function cornerRect(
  x: number,
  y: number,
  width: number,
  height: number,
  [topLeft, topRight, bottomRight, bottomLeft]: number[],
) {
  return (
    `M${num(x + topLeft)} ${num(y)}H${num(x + width - topRight)}` +
    (topRight ? `A${num(topRight)} ${num(topRight)} 0 0 1 ${num(x + width)} ${num(y + topRight)}` : '') +
    `V${num(y + height - bottomRight)}` +
    (bottomRight
      ? `A${num(bottomRight)} ${num(bottomRight)} 0 0 1 ${num(x + width - bottomRight)} ${num(y + height)}`
      : '') +
    `H${num(x + bottomLeft)}` +
    (bottomLeft ? `A${num(bottomLeft)} ${num(bottomLeft)} 0 0 1 ${num(x)} ${num(y + height - bottomLeft)}` : '') +
    `V${num(y + topLeft)}` +
    (topLeft ? `A${num(topLeft)} ${num(topLeft)} 0 0 1 ${num(x + topLeft)} ${num(y)}` : '') +
    'Z'
  );
}

/**
 * A swimlane: a body that spans the diagram and a header strip, left of a
 * lane that runs across or above one that runs down. Neighbouring lanes share
 * their border, so only the outer corners of the first and last lane round.
 */
function renderLane(group: LaidGroup, layout: Layout, interactive: boolean) {
  const theme = layout.theme;
  const style = group.style;
  const { index, count, side } = group.lane!;
  const across = side === 'left';
  const radius = Math.min(14, theme.radius + 4);
  const first = index === 0 ? radius : 0;
  const last = index === count - 1 ? radius : 0;
  // corners: top-left, top-right, bottom-right, bottom-left
  const head = group.header ?? 0;
  const headBox = across
    ? { x: group.x, y: group.y, w: head, h: group.h }
    : { x: group.x, y: group.y, w: group.w, h: head };
  const headCorners = across ? [first, 0, 0, last] : [first, last, 0, 0];
  const allCorners = across ? [first, first, last, last] : [first, last, last, first];
  const font = groupFont(group.decl, theme);
  const ink = nodeInk(theme, style.text, style.stroke);
  const lines = group.lines ?? [group.decl.label];
  const lineHeight = group.lineHeight ?? font.size * 1.3;
  const centerX = headBox.x + headBox.w / 2;
  const centerY = headBox.y + headBox.h / 2;
  const baselineAt = (i: number) => centerY + (i - (lines.length - 1) / 2) * lineHeight + font.size * 0.35;
  const text = group.decl.label
    ? `<text x="${num(centerX)}" y="${num(baselineAt(0))}" text-anchor="middle" font-size="${num(font.size)}" font-weight="${font.weight}"${fontAttrs(font.italic, font.family)} letter-spacing="${font.caps ? '0.1em' : '0.02em'}" fill="${style.text}" xml:space="preserve">${
        lines.length > 1
          ? textLines(lines, centerX, baselineAt, (line) => richText(line, ink, theme, font.caps))
          : richText(lines[0] ?? '', ink, theme, font.caps)
      }</text>`
    : '';
  // zebra: every other lane a shade lighter, so neighbours of one color still read apart
  const tint = index % 2 ? 0.55 : 0.85;
  const divider = across
    ? `M${num(headBox.x + head)} ${num(group.y)}V${num(group.y + group.h)}`
    : `M${num(group.x)} ${num(group.y + head)}H${num(group.x + group.w)}`;
  return (
    `<g${attr('data-group', group.id)} data-lane="${index}"${interactive ? ' cursor="move"' : ''}>` +
    `<path d="${cornerRect(group.x, group.y, group.w, group.h, allCorners)}" fill="${style.fill}" fill-opacity="${tint}"/>` +
    `<path d="${cornerRect(headBox.x, headBox.y, headBox.w, headBox.h, headCorners)}" fill="${style.fill}"/>` +
    `<path d="${divider}" fill="none" stroke="${style.stroke}" stroke-width="1"/>` +
    `<path d="${cornerRect(group.x, group.y, group.w, group.h, allCorners)}" fill="none" stroke="${style.stroke}" stroke-width="1"${attr('stroke-dasharray', style.dash)}/>` +
    text +
    '</g>'
  );
}

function renderGroup(group: LaidGroup, layout: Layout, interactive: boolean) {
  if (group.lane) {
    return renderLane(group, layout, interactive);
  }
  const theme = layout.theme;
  const style = group.style;
  const metaSize = theme.fontSize * 0.82;
  const props = group.decl.props;
  const font = groupFont(group.decl, theme);
  const text = group.decl.label;
  const ink = nodeInk(theme, style.text, style.stroke);
  // a wrapped label (see fitGroupHead) gets one line per tspan
  const lines = group.lines ?? [text];
  // as much room above the capitals as left of the first letter
  const inset = GROUP_PAD - 4;
  const base = group.y + inset + Math.round(font.size * 0.7);
  const body =
    lines.length > 1
      ? textLines(
          lines,
          group.x + inset,
          (i) => base + i * group.lineHeight!,
          (line) => richText(line, ink, theme, font.caps),
        )
      : richText(text, ink, theme, font.caps);
  const label = text
    ? `<text x="${num(group.x + inset)}" y="${num(base)}" font-size="${num(font.size)}" font-weight="${font.weight}"${fontAttrs(font.italic, font.family)} letter-spacing="${font.caps ? '0.1em' : '0.02em'}" fill="${style.text}" xml:space="preserve">${body}</text>`
    : '';
  const meta = props.meta
    ? `<text x="${num(group.x + group.w - inset)}" y="${num(base)}" text-anchor="end" font-size="${num(metaSize)}" fill="${theme.node.sub}" xml:space="preserve">${richText(props.meta, subInk(ink), theme)}</text>`
    : '';
  return (
    `<g${attr('data-group', group.id)}${interactive ? ' cursor="move"' : ''}>` +
    `<rect x="${num(group.x)}" y="${num(group.y)}" width="${num(group.w)}" height="${num(group.h)}" rx="${num(Math.min(14, theme.radius + 4))}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="1"${attr('stroke-dasharray', style.dash)}/>` +
    label +
    meta +
    '</g>'
  );
}

/**
 * Flow animation: shift the dashes by a whole number of dash periods so the
 * loop is seamless. Two-headed edges get two sparse strands moving in
 * opposite directions over a faint base line.
 */
function flowAttrs(id: string, dash: string, reverse = false) {
  const period = dash.split(/[\s,]+/).reduce((total, part) => total + (parseFloat(part) || 0), 0) || 10;
  const shift = period * Math.max(1, Math.round(40 / period));
  // the reverse strand runs half a period out of phase so the strands interleave
  const phase = reverse ? `;animation-direction:reverse;animation-delay:${num((-1.2 * period) / 2 / shift)}s` : '';
  return ` class="${id}-flow" style="--mf:${num(-shift)}px${phase}"`;
}

function renderEdge(edge: LaidEdge, id: string, interactive: boolean) {
  const style = edge.style;
  const parts: string[] = [];
  parts.push(`<g${attr('data-edge', edge.key)}${style.opacity < 1 ? attr('opacity', style.opacity) : ''}>`);
  if (interactive) {
    parts.push(`<path d="${edge.d}" fill="none" stroke="transparent" stroke-width="14" stroke-linecap="round"/>`);
  }
  const line = `<path d="${edge.d}" fill="none" stroke="${style.stroke}" stroke-width="${num(style.width)}" stroke-linecap="round" stroke-linejoin="round"`;
  if (style.flow && edge.heads.length === 2) {
    const width = style.width;
    const dash = `${num(width * 3)} ${num(width * 9)}`;
    parts.push(
      line +
        ' opacity="0.35"' +
        attr('stroke-dasharray', style.dash === `${width * 4} ${width * 3}` ? null : style.dash) +
        '/>',
      line + attr('stroke-dasharray', dash) + flowAttrs(id, dash) + '/>',
      line + attr('stroke-dasharray', dash) + flowAttrs(id, dash, true) + '/>',
    );
  } else {
    parts.push(
      line + attr('stroke-dasharray', style.dash) + (style.flow && style.dash ? flowAttrs(id, style.dash) : '') + '/>',
    );
  }
  for (const head of edge.heads) {
    parts.push(renderHead(head.at, head.angle, head.kind, style.stroke, style.width));
  }
  parts.push('</g>');
  return parts.join('');
}

/**
 * Group fills under a label chip that uses the page color, outermost first:
 * painted over the chip they make it match the (often translucent) group
 * behind it instead of punching a page-colored hole into it.
 */
function groupTint(x: number, y: number, edge: LaidEdge, layout: Layout): string[] {
  if (edge.style.labelBg !== layout.theme.background || layout.theme.edge.labelStroke) {
    return [];
  }
  return layout.groups
    .filter(
      (group) =>
        group.style.fill !== 'none' && x >= group.x && x <= group.x + group.w && y >= group.y && y <= group.y + group.h,
    )
    .sort((first, second) => first.depth - second.depth)
    .map((group) => group.style.fill);
}

function renderEdgeLabel(edge: LaidEdge, layout: Layout) {
  const label = edge.label!;
  const theme = layout.theme;
  const style = edge.style;
  const fontSize = style.fontSize;
  const { x: anchorX, y: anchorY } = label.anchor;
  const parts: string[] = [];
  const lines = label.text ? label.text.split('\n') : [];
  const ink = nodeInk(theme, style.text, style.stroke);
  if (lines.length) {
    const { w: width, h: height } = label.pill;
    const lineHeight = label.lineHeight;
    const firstY = anchorY - ((lines.length - 1) * lineHeight) / 2;
    const text = textLines(
      lines,
      anchorX,
      (i) => firstY + i * lineHeight,
      (line) => richText(line, ink, theme),
    );
    const stroke = theme.edge.labelStroke;
    const box = `x="${num(anchorX - width / 2)}" y="${num(anchorY - height / 2)}" width="${num(width)}" height="${num(height)}" rx="${stroke ? num(height / 2) : 4}"`;
    parts.push(
      `<rect ${box} fill="${edge.style.labelBg}"` + (stroke ? ` stroke="${stroke}" stroke-width="1"` : '') + '/>',
      ...groupTint(anchorX, anchorY, edge, layout).map((fill) => `<rect ${box} fill="${fill}"/>`),
      `<text text-anchor="middle" dominant-baseline="central" font-size="${num(fontSize)}" font-weight="${style.fontWeight}"${fontAttrs(style.italic, style.family)} fill="${style.text}" xml:space="preserve">${text}</text>`,
    );
  }
  if (label.caption) {
    const captionSize = fontSize * 0.88;
    const captionLines = label.caption.split('\n');
    const captionLineHeight = label.captionLineHeight;
    const top = anchorY + (lines.length ? label.pill.h / 2 : 0) + 2;
    const captionWidth = Math.max(label.pill.w, label.w);
    const background = `<rect x="${num(anchorX - (label.rotate ? label.h : captionWidth) / 2)}" y="${num(top)}" width="${num(label.rotate ? label.h : captionWidth)}" height="${num(captionLines.length * captionLineHeight + 2)}" fill="${theme.background === 'none' ? 'none' : edge.style.labelBg}" opacity="0.85"/>`;
    const text = textLines(
      captionLines,
      anchorX,
      (i) => top + captionLineHeight * (i + 0.5) + 1,
      (line) => richText(line, subInk(ink), theme),
    );
    parts.push(
      background,
      `<text text-anchor="middle" dominant-baseline="central" font-size="${num(captionSize)}" fill="${theme.node.sub}" xml:space="preserve">${text}</text>`,
    );
  }
  const transform = label.rotate ? ` transform="rotate(-90 ${num(anchorX)} ${num(anchorY)})"` : '';
  return `<g${attr('data-edge-label', edge.key)}${transform}>${parts.join('')}</g>`;
}

/** A copy of `shape` that the shadow filter turns into just its shadow (from its alpha). */
function shadowCopy(shape: string, filterId: string) {
  return `<g filter="url(#${filterId})" pointer-events="none" aria-hidden="true">${shape}</g>`;
}

function renderNode(diagram: Diagram, node: LaidNode, layout: Layout, shadowId: string | null) {
  const style = node.style;
  const props = effectiveProps(diagram, node.decl);
  const block = layout.blocks.get(node.id)!;
  const parts: string[] = [];
  const tip = props.tooltip ? `<title>${esc(props.tooltip)}</title>` : '';
  parts.push(`<g${attr('data-node', node.id)}${style.opacity < 1 ? attr('opacity', style.opacity) : ''}>${tip}`);
  if (node.shape !== 'plain') {
    const outline = shapePath(node.shape, node, style.radius);
    if (style.shadow && shadowId) {
      parts.push(
        shadowCopy(
          `<path d="${outline}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="${num(style.strokeWidth)}"/>`,
          shadowId,
        ),
      );
    }
    parts.push(
      `<path d="${outline}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="${num(style.strokeWidth)}"` +
        attr('stroke-dasharray', style.dash) +
        '/>',
    );
    const detail = shapeDetail(node.shape, node);
    if (detail) {
      parts.push(`<path d="${detail}" fill="none" stroke="${style.stroke}" stroke-width="${num(style.strokeWidth)}"/>`);
    }
  }

  if (block.card) {
    const frame = block.card.frame && registry.frames.get(block.card.frame.name);
    if (frame) {
      parts.push(
        frame.render(node, {
          theme: layout.theme,
          col: { text: style.text, sub: style.sub, stroke: style.stroke },
          arg: block.card.frame!.arg,
          radius: style.radius,
          fs: style.fontSize,
        }),
      );
    }
    const colors = { text: style.text, sub: style.sub, stroke: style.stroke, body: style.body };
    parts.push(renderCard(block.card, node.x, node.y, node.w, node.h, colors, layout.theme));
    parts.push('</g>');
    return withLink(parts.join(''), props.link);
  }

  // text block, vertically centred
  const centerX = node.x + node.w / 2;
  let y = node.y + node.h / 2 + textOffset(node.shape) - block.h / 2;
  if (block.icon) {
    parts.push(
      `<text x="${num(centerX)}" y="${num(y + block.iconSize / 2)}" text-anchor="middle" dominant-baseline="central" font-size="${num(block.iconSize)}">${esc(block.icon)}</text>`,
    );
    y += block.iconSize + 4;
  }
  const textAttrs =
    `text-anchor="middle" dominant-baseline="central" font-size="${num(style.fontSize)}" font-weight="${style.fontWeight}" fill="${style.text}"` +
    fontAttrs(style.italic, style.family) +
    (block.letterSpacing ? ` letter-spacing="${num(block.letterSpacing)}"` : '');
  const ink: InkColors = { text: style.text, sub: style.sub, stroke: style.stroke };
  const spans = textLines(
    block.lines,
    centerX,
    (i) => y + block.lineHeight * (i + 0.5),
    (line) => richText(line, ink, layout.theme, block.caps),
  );
  parts.push(`<text ${textAttrs} xml:space="preserve">${spans}</text>`);
  y += block.lines.length * block.lineHeight;
  if (block.sub.length) {
    y += 3;
    const subSpans = textLines(
      block.sub,
      centerX,
      (i) => y + block.subLineHeight * (i + 0.5),
      (line) => richText(line, subInk(ink), layout.theme),
    );
    parts.push(
      `<text text-anchor="middle" dominant-baseline="central" font-size="${num(block.subSize)}" fill="${style.sub}" xml:space="preserve">${subSpans}</text>`,
    );
  }
  parts.push('</g>');
  return withLink(parts.join(''), props.link);
}
