import type { PanelCtx, Box } from '../../plugin.ts';
import { esc, f, inkColor, ramp, resolveColor, tspans, nodeInk } from '../../plugin.ts';
import { formatNumber } from '../shared.ts';
import type { Sankey } from './parse.ts';
import { geometry } from './geometry.ts';

export function renderSankey(chart: Sankey, box: Box, ctx: PanelCtx): string {
  const theme = ctx.theme;
  const geom = geometry(chart, ctx);
  const ox = box.x;
  const oy = box.y + geom.top;
  const color = (k: number) => inkColor(ctx.series(k, chart.nodes[k].tone), theme, ramp('blue', 500)!);
  const ribbon = theme.dark ? 0.45 : 0.38;
  const mode = ctx.props.links ?? 'source';
  const fixed = ctx.props['link-color'] ? inkColor(ctx.props['link-color'], theme, theme.node.sub) : undefined;
  const defs: string[] = [];
  const out: string[] = [];
  const prefix = `${ctx.idPrefix ?? 'yw'}-sk-${Math.round(box.x)}-${Math.round(box.y)}`;
  chart.links.forEach((link, i) => {
    const x0 = ox + geom.x[link.s] + geom.nodeW;
    const x1 = ox + geom.x[link.t];
    const midX = (x0 + x1) / 2;
    const a0 = oy + geom.sy[i];
    const a1 = a0 + geom.w[i];
    const b0 = oy + geom.ty[i];
    const b1 = b0 + geom.w[i];
    let fill: string;
    if (link.tone) {
      fill = inkColor(link.tone, theme, theme.node.sub);
    } else if (fixed) {
      fill = fixed;
    } else if (mode === 'gradient') {
      const id = `${prefix}-${i}`;
      defs.push(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x0)}" y1="0" x2="${f(x1)}" y2="0"><stop offset="0" stop-color="${color(link.s)}"/><stop offset="1" stop-color="${color(link.t)}"/></linearGradient>`,
      );
      fill = `url(#${id})`;
    } else {
      fill = color(mode === 'target' ? link.t : link.s);
    }
    const from = chart.nodes[link.s].name;
    const to = chart.nodes[link.t].name;
    out.push(
      `<path d="M${f(x0)},${f(a0)}C${f(midX)},${f(a0)} ${f(midX)},${f(b0)} ${f(x1)},${f(b0)}L${f(x1)},${f(b1)}C${f(midX)},${f(b1)} ${f(midX)},${f(a1)} ${f(x0)},${f(a1)}Z" fill="${fill}" fill-opacity="${ribbon}"><title>${esc(`${from} → ${to}: ${formatNumber(link.value, { unit: ctx.props.unit })}`)}</title></path>`,
    );
  });
  const ink = nodeInk(theme);
  // middle labels sit on the ribbons: a halo in the panel fill keeps them readable
  const halo = resolveColor(ctx.props.fill, theme, 50) ?? theme.group.fill;
  chart.nodes.forEach((_, k) => {
    out.push(
      `<rect x="${f(ox + geom.x[k])}" y="${f(oy + geom.y[k])}" width="${f(geom.nodeW)}" height="${f(geom.h[k])}" rx="1.5" fill="${color(k)}"/>`,
    );
  });
  chart.nodes.forEach((_, k) => {
    const first = geom.col[k] === 0 && geom.ncol > 1;
    const inside = geom.col[k] > 0 && geom.col[k] < geom.ncol - 1;
    const tx = first ? ox + geom.x[k] - geom.fs * 0.5 : ox + geom.x[k] + geom.nodeW + geom.fs * 0.5;
    const ty = oy + geom.y[k] + geom.h[k] / 2;
    const val = geom.valText[k]
      ? `<tspan font-weight="400" fill="${theme.node.sub}"> ${esc(geom.valText[k])}</tspan>`
      : '';
    const name = `<tspan font-weight="600">${tspans(geom.names[k], ink, theme)}</tspan>`;
    const stroke = inside
      ? ` stroke="${halo}" stroke-width="${f(geom.fs * 0.3)}" stroke-linejoin="round" paint-order="stroke"`
      : '';
    out.push(
      `<text x="${f(tx)}" y="${f(ty)}" dominant-baseline="central" text-anchor="${first ? 'end' : 'start'}" font-size="${f(geom.fs)}" fill="${theme.node.text}"${stroke} xml:space="preserve">${name}${val}</text>`,
    );
  });
  return (defs.length ? `<defs>${defs.join('')}</defs>` : '') + out.join('');
}
