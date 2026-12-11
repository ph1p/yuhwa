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
function withLink(g: string, link: string | undefined): string {
  if (!link || !isSafeLink(link)) {
    return g;
  }
  const external = /^https?:/i.test(link.trim());
  return `<a href="${esc(link)}"${external ? ' target="_blank" rel="noopener"' : ''}>${g}</a>`;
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

function crispCopy(body: string): string {
  let out = '';
  let last = 0;
  // groups: 1 a shape, 2 a definition (both dropped), 3 a wrapper opening, 4 a wrapper closing
  // open wrappers: their name and where their opening tag starts and ends in `out`
  const open: [name: string, start: number, end: number][] = [];
  for (const m of body.matchAll(CRISP_SCAN)) {
    out += body.slice(last, m.index);
    last = m.index + m[0].length;
    if (m[3]) {
      const tag = m[0].replace(/ (?:id|data-[\w-]+)="[^"]*"/g, '');
      if (!tag.endsWith('/>')) {
        open.push([m[3], out.length, out.length + tag.length]);
      }
      out += tag;
    } else if (m[4]) {
      const top = open.pop();
      if (top && top[0] === m[4] && top[2] === out.length) {
        out = out.slice(0, top[1]);
      } else {
        out += m[0];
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
function sketchLayer(cls: string, body: string, filter: string): string {
  const shapes = `<g class="${cls}" filter="url(#${filter})">${body.replace(CRISP_RE, '')}</g>`;
  const crisp = crispCopy(body);
  return crisp ? `${shapes}<g class="${cls}-crisp" pointer-events="none">${crisp}</g>` : shapes;
}
const f = (n: number) => (Math.round(n * 100) / 100).toString();
const attr = (name: string, v: string | number | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : ` ${name}="${typeof v === 'number' ? f(v) : esc(v)}"`;

let counter = 0;

/** text alternative for screen readers and search: subtitle, then who connects to whom */
function describe(d: Diagram): string {
  const name = (id: string) => plain(parseInline((d.nodes.get(id) ?? d.panels.find((p) => p.id === id))?.label ?? id));
  const MAX = 40;
  const edges = d.edges
    .slice(0, MAX)
    .map((e) => `${name(e.from)} to ${name(e.to)}${e.label ? ` (${plain(parseInline(e.label))})` : ''}`);
  if (d.edges.length > MAX) {
    edges.push(`${d.edges.length - MAX} more`);
  }
  const sub = d.settings.subtitle && plain(parseInline(d.settings.subtitle));
  const graph = d.nodes.size
    ? `${d.nodes.size} nodes, ${d.edges.length} edges${edges.length ? `: ${edges.join('; ')}` : ''}.`
    : '';
  return [sub, graph].filter(Boolean).join('. ');
}

/** the SVG for a laid out diagram; a plugin that throws becomes a diagnostic on `d` */
export function renderSvg(d: Diagram, L: Layout, opts: RenderOptions = {}): string {
  return collecting(d.diagnostics, () => withSpanColors(themeColorNames(d.themes), () => draw(d, L, opts)));
}

function draw(d: Diagram, L: Layout, opts: RenderOptions): string {
  const T = L.theme;
  const id = opts.idPrefix ?? `yuhwa${(counter++).toString(36)}`;
  const B = L.bounds;
  const V = opts.viewport ?? B;
  const out: string[] = [];
  const title = d.settings.title;
  const plainTitle = title && plain(parseInline(title));
  const desc = describe(d);
  const flows = L.edges.some((e) => e.style.flow);
  const sketch = d.settings.look === 'sketch';
  // the wobble replaces the drop shadow
  const shadow =
    !sketch &&
    T.shadow &&
    ([...L.nodes.values()].some((n) => n.style.shadow) ||
      !!L.panels?.some((p) => p.decl.props.shadow && p.decl.props.shadow !== 'false'));

  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(V.x)} ${f(V.y)} ${f(V.w)} ${f(V.h)}"` +
      attr('width', opts.width ?? V.w) +
      (opts.width ? '' : attr('height', V.h)) +
      ` role="img"${attr('aria-label', plainTitle || 'diagram')}${desc ? attr('aria-describedby', `${id}-desc`) : ''} class="yuhwa" font-family="${esc(T.font)}">`,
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
      `<filter id="${id}-sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.5" stdDeviation="2.2" flood-color="${T.shadow}"/></filter>`,
    );
  }
  if (sketch) {
    // one noise field over the whole canvas, so lines that meet stay joined;
    // in user space, as a straight line's bounding box has no height to filter in
    defs.push(
      `<filter id="${id}-sk" filterUnits="userSpaceOnUse" x="${f(B.x)}" y="${f(B.y)}" width="${f(B.w)}" height="${f(B.h)}"><feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="1" seed="7"/><feDisplacementMap in="SourceGraphic" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter>`,
    );
  }
  if (T.grid) {
    defs.push(
      `<pattern id="${id}-grid" width="${GRID * 2}" height="${GRID * 2}" patternUnits="userSpaceOnUse"><path d="M${GRID * 2} 0H0V${GRID * 2}" fill="none" stroke="${T.grid}" stroke-width="1"/></pattern>`,
    );
  }
  const sg = opts.snapGrid;
  if (sg) {
    defs.push(
      // tiles shifted by half a step, so one dot in the middle of each lands on a grid point
      `<pattern id="${id}-snap" x="${-sg / 2}" y="${-sg / 2}" width="${sg}" height="${sg}" patternUnits="userSpaceOnUse"><circle cx="${sg / 2}" cy="${sg / 2}" r="0.9" fill="${T.node.sub}" opacity="0.35"/></pattern>`,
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

  const bg = `x="${f(V.x)}" y="${f(V.y)}" width="${f(V.w)}" height="${f(V.h)}"`;
  if (!opts.transparent) {
    out.push(`<rect ${bg} fill="${T.background}"/>`);
    if (T.grid) {
      out.push(`<rect ${bg} fill="url(#${id}-grid)"/>`);
    }
  }
  if (sg) {
    out.push(`<rect ${bg} fill="url(#${id}-snap)" pointer-events="none"/>`);
  }

  const head = titleBlock(d, T);
  if (head) {
    const pad = parseFloat(d.settings.padding) || 24;
    let y = B.y + pad;
    // inline markup works in titles: **bold**, `accent`, {green | color}, {chip | x}
    const ink = nodeInk(T, T.title);
    if (title) {
      out.push(
        `<text x="${f(B.x + pad)}" y="${f(y + head.titleSize * 0.8)}" font-size="${f(head.titleSize)}" font-weight="650" xml:space="preserve">${tspans(parseInline(title), ink, T)}</text>`,
      );
      y += head.titleSize * 1.3;
    }
    if (d.settings.subtitle) {
      out.push(
        `<text x="${f(B.x + pad)}" y="${f(y + head.subSize * 0.95)}" font-size="${f(head.subSize)}" xml:space="preserve">${tspans(parseInline(d.settings.subtitle), ink, T, true)}</text>`,
      );
    }
  }
  for (const dc of L.decor ?? []) {
    const dec = registry.decorations.find((x) => x.name === dc.name);
    if (dec) {
      out.push(dec.render(dc.value, dc.area, T, { pad: size(d.settings.padding, 24), bounds: B, d }));
    }
  }

  // shapes and lines wobble; text, the background, images and edge labels stay as they are
  const layer = (cls: string, body: string) =>
    out.push(sketch ? sketchLayer(cls, body, `${id}-sk`) : `<g class="${cls}">${body}</g>`);
  layer(
    'groups',
    [...L.groups]
      .sort((a, b) => a.depth - b.depth)
      .map((g) => renderGroup(g, L, !!opts.interactive))
      .join(''),
  );
  layer('edges', L.edges.map((e) => renderEdge(e, id, !!opts.interactive)).join(''));
  const shadowId = shadow ? `${id}-sh` : null;
  // over the edges like nodes, under the labels so an edge into a panel keeps its label
  if (L.panels?.length) {
    layer('panels', L.panels.map((p) => renderPanel(p, L, opts.measure, shadowId, id)).join(''));
  }
  layer('nodes', [...L.nodes.values()].map((n) => renderNode(d, n, L, shadowId)).join(''));
  out.push('<g class="labels">');
  for (const e of L.edges) {
    if (e.label) {
      out.push(renderEdgeLabel(e, L));
    }
  }
  out.push('</g></svg>');
  let svg = out.join('');
  for (const hook of POST_RENDER) {
    svg = hook(svg, d, L);
  }
  return bakeBaselines(svg);
}

function renderPanel(
  p: LaidPanel,
  L: Layout,
  measure: RenderOptions['measure'],
  shadow: string | null,
  id: string,
): string {
  const base = L.theme;
  const kind = registry.panels.get(p.decl.kind);
  if (!kind) {
    return '';
  }
  const T = p.ctx.theme;
  const s = resolvePanelStyle(p.decl.props, T, base);
  const { box } = p;
  // the capitals start PANEL_PAD below the frame, as the text does left of it
  const capMid = p.ctx.fs * 1.05 * 0.35;
  const tf = textFont(p.decl.props, p.ctx.fs, 650, T);
  const out: string[] = [`<g${attr('data-panel', p.decl.id)}${attr('class', `panel panel-${p.decl.kind}`)}>`];
  if (s.framed) {
    out.push(
      `<rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" rx="${f(s.radius)}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${f(s.width)}"${attr('stroke-dasharray', s.dash)}${s.shadow && shadow ? ` filter="url(#${shadow})"` : ''}/>`,
    );
  }
  if (p.decl.label) {
    out.push(
      `<text x="${f(box.x + PANEL_PAD)}" y="${f(box.y + PANEL_PAD + capMid)}" dominant-baseline="central" font-size="${f(p.ctx.fs * 1.05)}" font-weight="${tf.weight}"${fontAttrs(tf.italic, tf.family)} fill="${s.text}" xml:space="preserve">${tspans(parseInline(p.decl.label), nodeInk(T, s.text), T)}</text>`,
    );
  }
  // layout's ctx, so the plugin's per-pass geometry is reused
  p.ctx.idPrefix = `${id}-${p.decl.id}`;
  if (!p.decl.failed) {
    out.push(kind.render(p.decl.data, p.inner, !measure || measure === p.ctx.measure ? p.ctx : { ...p.ctx, measure }));
  }
  out.push('</g>');
  return out.join('');
}

/** a rectangle path with its own radius on each corner: top-left, top-right, bottom-right, bottom-left */
function cornerRect(x: number, y: number, w: number, h: number, [a, b, c, d]: number[]): string {
  return (
    `M${f(x + a)} ${f(y)}H${f(x + w - b)}` +
    (b ? `A${f(b)} ${f(b)} 0 0 1 ${f(x + w)} ${f(y + b)}` : '') +
    `V${f(y + h - c)}` +
    (c ? `A${f(c)} ${f(c)} 0 0 1 ${f(x + w - c)} ${f(y + h)}` : '') +
    `H${f(x + d)}` +
    (d ? `A${f(d)} ${f(d)} 0 0 1 ${f(x)} ${f(y + h - d)}` : '') +
    `V${f(y + a)}` +
    (a ? `A${f(a)} ${f(a)} 0 0 1 ${f(x + a)} ${f(y)}` : '') +
    'Z'
  );
}

/**
 * A swimlane: a body that spans the diagram and a header strip, left of a
 * lane that runs across or above one that runs down. Neighbouring lanes share
 * their border, so only the outer corners of the first and last lane round.
 */
function renderLane(g: LaidGroup, L: Layout, interactive: boolean): string {
  const T = L.theme;
  const s = g.style;
  const { index, count, side } = g.lane!;
  const across = side === 'left';
  const r = Math.min(14, T.radius + 4);
  const first = index === 0 ? r : 0;
  const last = index === count - 1 ? r : 0;
  // corners: top-left, top-right, bottom-right, bottom-left
  const head = g.header ?? 0;
  const hb = across ? { x: g.x, y: g.y, w: head, h: g.h } : { x: g.x, y: g.y, w: g.w, h: head };
  const headCorners = across ? [first, 0, 0, last] : [first, last, 0, 0];
  const allCorners = across ? [first, first, last, last] : [first, last, last, first];
  const font = groupFont(g.decl, T);
  const ink = nodeInk(T, s.text, s.stroke);
  const lines = g.lines ?? [g.decl.label];
  const lh = g.lineHeight ?? font.size * 1.3;
  const cx = hb.x + hb.w / 2;
  const cy = hb.y + hb.h / 2;
  const base = (i: number) => cy + (i - (lines.length - 1) / 2) * lh + font.size * 0.35;
  const text = g.decl.label
    ? `<text x="${f(cx)}" y="${f(base(0))}" text-anchor="middle" font-size="${f(font.size)}" font-weight="${font.weight}"${fontAttrs(font.italic, font.family)} letter-spacing="${font.caps ? '0.1em' : '0.02em'}" fill="${s.text}" xml:space="preserve">${
        lines.length > 1
          ? textLines(lines, cx, base, (l) => richText(l, ink, T, font.caps))
          : richText(lines[0] ?? '', ink, T, font.caps)
      }</text>`
    : '';
  // zebra: every other lane a shade lighter, so neighbours of one color still read apart
  const tint = index % 2 ? 0.55 : 0.85;
  const divider = across
    ? `M${f(hb.x + head)} ${f(g.y)}V${f(g.y + g.h)}`
    : `M${f(g.x)} ${f(g.y + head)}H${f(g.x + g.w)}`;
  return (
    `<g${attr('data-group', g.id)} data-lane="${index}"${interactive ? ' cursor="move"' : ''}>` +
    `<path d="${cornerRect(g.x, g.y, g.w, g.h, allCorners)}" fill="${s.fill}" fill-opacity="${tint}"/>` +
    `<path d="${cornerRect(hb.x, hb.y, hb.w, hb.h, headCorners)}" fill="${s.fill}"/>` +
    `<path d="${divider}" fill="none" stroke="${s.stroke}" stroke-width="1"/>` +
    `<path d="${cornerRect(g.x, g.y, g.w, g.h, allCorners)}" fill="none" stroke="${s.stroke}" stroke-width="1"${attr('stroke-dasharray', s.dash)}/>` +
    text +
    '</g>'
  );
}

function renderGroup(g: LaidGroup, L: Layout, interactive: boolean): string {
  if (g.lane) {
    return renderLane(g, L, interactive);
  }
  const T = L.theme;
  const s = g.style;
  const fs = T.fontSize * 0.82;
  const p = g.decl.props;
  const font = groupFont(g.decl, T);
  const text = g.decl.label;
  const ink = nodeInk(T, s.text, s.stroke);
  // a wrapped label (see fitGroupHead) gets one line per tspan
  const lines = g.lines ?? [text];
  // as much room above the capitals as left of the first letter
  const inset = GROUP_PAD - 4;
  const base = g.y + inset + Math.round(font.size * 0.7);
  const body =
    lines.length > 1
      ? textLines(
          lines,
          g.x + inset,
          (i) => base + i * g.lineHeight!,
          (l) => richText(l, ink, T, font.caps),
        )
      : richText(text, ink, T, font.caps);
  const label = text
    ? `<text x="${f(g.x + inset)}" y="${f(base)}" font-size="${f(font.size)}" font-weight="${font.weight}"${fontAttrs(font.italic, font.family)} letter-spacing="${font.caps ? '0.1em' : '0.02em'}" fill="${s.text}" xml:space="preserve">${body}</text>`
    : '';
  const meta = p.meta
    ? `<text x="${f(g.x + g.w - inset)}" y="${f(base)}" text-anchor="end" font-size="${f(fs)}" fill="${T.node.sub}" xml:space="preserve">${richText(p.meta, subInk(ink), T)}</text>`
    : '';
  return (
    `<g${attr('data-group', g.id)}${interactive ? ' cursor="move"' : ''}>` +
    `<rect x="${f(g.x)}" y="${f(g.y)}" width="${f(g.w)}" height="${f(g.h)}" rx="${f(Math.min(14, T.radius + 4))}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="1"${attr('stroke-dasharray', s.dash)}/>` +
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
function flowAttrs(id: string, dash: string, reverse = false): string {
  const period = dash.split(/[\s,]+/).reduce((a, b) => a + (parseFloat(b) || 0), 0) || 10;
  const shift = period * Math.max(1, Math.round(40 / period));
  // the reverse strand runs half a period out of phase so the strands interleave
  const phase = reverse ? `;animation-direction:reverse;animation-delay:${f((-1.2 * period) / 2 / shift)}s` : '';
  return ` class="${id}-flow" style="--mf:${f(-shift)}px${phase}"`;
}

function renderEdge(e: LaidEdge, id: string, interactive: boolean): string {
  const s = e.style;
  const parts: string[] = [];
  parts.push(`<g${attr('data-edge', e.key)}${s.opacity < 1 ? attr('opacity', s.opacity) : ''}>`);
  if (interactive) {
    parts.push(`<path d="${e.d}" fill="none" stroke="transparent" stroke-width="14" stroke-linecap="round"/>`);
  }
  const line = `<path d="${e.d}" fill="none" stroke="${s.stroke}" stroke-width="${f(s.width)}" stroke-linecap="round" stroke-linejoin="round"`;
  if (s.flow && e.heads.length === 2) {
    const w = s.width;
    const dash = `${f(w * 3)} ${f(w * 9)}`;
    parts.push(
      line + ' opacity="0.35"' + attr('stroke-dasharray', s.dash === `${w * 4} ${w * 3}` ? null : s.dash) + '/>',
      line + attr('stroke-dasharray', dash) + flowAttrs(id, dash) + '/>',
      line + attr('stroke-dasharray', dash) + flowAttrs(id, dash, true) + '/>',
    );
  } else {
    parts.push(line + attr('stroke-dasharray', s.dash) + (s.flow && s.dash ? flowAttrs(id, s.dash) : '') + '/>');
  }
  for (const h of e.heads) {
    parts.push(renderHead(h.at, h.angle, h.kind, s.stroke, s.width));
  }
  parts.push('</g>');
  return parts.join('');
}

/**
 * Group fills under a label chip that uses the page color, outermost first:
 * painted over the chip they make it match the (often translucent) group
 * behind it instead of punching a page-colored hole into it.
 */
function groupTint(x: number, y: number, e: LaidEdge, L: Layout): string[] {
  if (e.style.labelBg !== L.theme.background || L.theme.edge.labelStroke) {
    return [];
  }
  return L.groups
    .filter((g) => g.style.fill !== 'none' && x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + g.h)
    .sort((a, b) => a.depth - b.depth)
    .map((g) => g.style.fill);
}

function renderEdgeLabel(e: LaidEdge, L: Layout): string {
  const lb = e.label!;
  const T = L.theme;
  const s = e.style;
  const fs = s.fontSize;
  const { x: ax, y: ay } = lb.anchor;
  const parts: string[] = [];
  const lines = lb.text ? lb.text.split('\n') : [];
  const ink = nodeInk(T, s.text, s.stroke);
  if (lines.length) {
    const { w, h } = lb.pill;
    const lh = lb.lineHeight;
    const y0 = ay - ((lines.length - 1) * lh) / 2;
    const text = textLines(
      lines,
      ax,
      (i) => y0 + i * lh,
      (l) => richText(l, ink, T),
    );
    const stroke = T.edge.labelStroke;
    const box = `x="${f(ax - w / 2)}" y="${f(ay - h / 2)}" width="${f(w)}" height="${f(h)}" rx="${stroke ? f(h / 2) : 4}"`;
    parts.push(
      `<rect ${box} fill="${e.style.labelBg}"` + (stroke ? ` stroke="${stroke}" stroke-width="1"` : '') + '/>',
      ...groupTint(ax, ay, e, L).map((fill) => `<rect ${box} fill="${fill}"/>`),
      `<text text-anchor="middle" dominant-baseline="central" font-size="${f(fs)}" font-weight="${s.fontWeight}"${fontAttrs(s.italic, s.family)} fill="${s.text}" xml:space="preserve">${text}</text>`,
    );
  }
  if (lb.caption) {
    const cs = fs * 0.88;
    const cl = lb.caption.split('\n');
    const clh = lb.captionLineHeight;
    const top = ay + (lines.length ? lb.pill.h / 2 : 0) + 2;
    const cw = Math.max(lb.pill.w, lb.w);
    const bg = `<rect x="${f(ax - (lb.rotate ? lb.h : cw) / 2)}" y="${f(top)}" width="${f(lb.rotate ? lb.h : cw)}" height="${f(cl.length * clh + 2)}" fill="${T.background === 'none' ? 'none' : e.style.labelBg}" opacity="0.85"/>`;
    const text = textLines(
      cl,
      ax,
      (i) => top + clh * (i + 0.5) + 1,
      (l) => richText(l, subInk(ink), T),
    );
    parts.push(
      bg,
      `<text text-anchor="middle" dominant-baseline="central" font-size="${f(cs)}" fill="${T.node.sub}" xml:space="preserve">${text}</text>`,
    );
  }
  const rot = lb.rotate ? ` transform="rotate(-90 ${f(ax)} ${f(ay)})"` : '';
  return `<g${attr('data-edge-label', e.key)}${rot}>${parts.join('')}</g>`;
}

function renderNode(d: Diagram, n: LaidNode, L: Layout, shadowId: string | null): string {
  const s = n.style;
  const p = effectiveProps(d, n.decl);
  const tb = L.blocks.get(n.id)!;
  const parts: string[] = [];
  const tip = p.tooltip ? `<title>${esc(p.tooltip)}</title>` : '';
  parts.push(`<g${attr('data-node', n.id)}${s.opacity < 1 ? attr('opacity', s.opacity) : ''}>${tip}`);
  if (n.shape !== 'plain') {
    parts.push(
      `<path d="${shapePath(n.shape, n, s.radius)}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${f(s.strokeWidth)}"` +
        attr('stroke-dasharray', s.dash) +
        (s.shadow && shadowId ? ` filter="url(#${shadowId})"` : '') +
        '/>',
    );
    const det = shapeDetail(n.shape, n);
    if (det) {
      parts.push(`<path d="${det}" fill="none" stroke="${s.stroke}" stroke-width="${f(s.strokeWidth)}"/>`);
    }
  }

  if (tb.card) {
    const fr = tb.card.frame && registry.frames.get(tb.card.frame.name);
    if (fr) {
      parts.push(
        fr.render(n, {
          theme: L.theme,
          col: { text: s.text, sub: s.sub, stroke: s.stroke },
          arg: tb.card.frame!.arg,
          radius: s.radius,
          fs: s.fontSize,
        }),
      );
    }
    const col = { text: s.text, sub: s.sub, stroke: s.stroke, body: s.body };
    parts.push(renderCard(tb.card, n.x, n.y, n.w, n.h, col, L.theme));
    parts.push('</g>');
    return withLink(parts.join(''), p.link);
  }

  // text block, vertically centred
  const cx = n.x + n.w / 2;
  let y = n.y + n.h / 2 + textOffset(n.shape) - tb.h / 2;
  if (tb.icon) {
    parts.push(
      `<text x="${f(cx)}" y="${f(y + tb.iconSize / 2)}" text-anchor="middle" dominant-baseline="central" font-size="${f(tb.iconSize)}">${esc(tb.icon)}</text>`,
    );
    y += tb.iconSize + 4;
  }
  const textAttrs =
    `text-anchor="middle" dominant-baseline="central" font-size="${f(s.fontSize)}" font-weight="${s.fontWeight}" fill="${s.text}"` +
    fontAttrs(s.italic, s.family) +
    (tb.letterSpacing ? ` letter-spacing="${f(tb.letterSpacing)}"` : '');
  const ink: InkColors = { text: s.text, sub: s.sub, stroke: s.stroke };
  const spans = textLines(
    tb.lines,
    cx,
    (i) => y + tb.lineHeight * (i + 0.5),
    (l) => richText(l, ink, L.theme, tb.caps),
  );
  parts.push(`<text ${textAttrs} xml:space="preserve">${spans}</text>`);
  y += tb.lines.length * tb.lineHeight;
  if (tb.sub.length) {
    y += 3;
    const subSpans = textLines(
      tb.sub,
      cx,
      (i) => y + tb.subLineHeight * (i + 0.5),
      (l) => richText(l, subInk(ink), L.theme),
    );
    parts.push(
      `<text text-anchor="middle" dominant-baseline="central" font-size="${f(tb.subSize)}" fill="${s.sub}" xml:space="preserve">${subSpans}</text>`,
    );
  }
  parts.push('</g>');
  return withLink(parts.join(''), p.link);
}
