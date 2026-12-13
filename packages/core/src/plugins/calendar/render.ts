/**
 * Calendar drawing. `month`: one grid of days per month, events as chips
 * across the days they cover. `heatmap`: weeks as columns, weekdays as rows,
 * each day shaded by its value.
 */
import type { Box, PanelCtx } from '../../plugin.ts';
import { esc, f, inkColor, isoDay } from '../../plugin.ts';
import { ellipsize, formatNumber, HEAT_STEPS, heatLevel, labeler, paper } from '../shared.ts';
import { type Calendar } from './parse.ts';
import { DAY_NAMES, geometry, HEAT_WEEKDAYS, MONTH_NAMES, totalText, TRACK } from './layout.ts';
import type { HeatGeometry, MonthGeometry } from './layout.ts';

function renderMonth(cal: Calendar, geo: MonthGeometry, ctx: PanelCtx): string[] {
  const theme = ctx.theme;
  const { lfs, cellW } = geo;
  const label = labeler(theme, lfs);
  const sub = theme.node.sub;
  const out: string[] = [];
  const weekStart = cal.weekStart;
  const line = theme.node.stroke;
  for (const tile of geo.tiles) {
    const date = new Date(tile.t);
    out.push(
      label(
        tile.x,
        tile.y + geo.titleH * 0.42,
        `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`,
        'start',
        theme.node.text,
        700,
        geo.fs,
      ),
    );
    for (let column = 0; column < 7; column++) {
      out.push(
        label(
          tile.x + (column + 0.5) * cellW,
          tile.y + geo.titleH + geo.headH / 2,
          DAY_NAMES[(column + weekStart) % 7],
          'middle',
          sub,
        ),
      );
    }
  }
  for (const day of geo.days) {
    const weekday = new Date(day.t).getUTCDay();
    const markIndex = geo.marks.get(day.t);
    const entry = markIndex === undefined ? undefined : geo.entries[markIndex];
    const tone = entry && inkColor(entry.tone ?? cal.tone, theme, theme.accent);
    const fill = tone ?? (weekday === 0 || weekday === 6 ? sub : paper(theme));
    const opacity = tone ? 0.2 : weekday === 0 || weekday === 6 ? 0.07 : 1;
    const part = entry ? ` data-part="${esc(entry.id)}"` : '';
    const tip = entry ? `<title>${esc(isoDay(day.t))}</title>` : '';
    out.push(
      `<rect x="${f(day.x)}" y="${f(day.y)}" width="${f(day.w)}" height="${f(day.h)}" fill="${fill}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''} stroke="${line}" stroke-opacity="0.35" stroke-width="0.6"${part}>${tip}</rect>`,
    );
    out.push(
      label(
        day.x + lfs * 0.45,
        day.y + geo.numH / 2,
        String(new Date(day.t).getUTCDate()),
        'start',
        tone ?? sub,
        tone ? 700 : 400,
      ),
    );
    const hidden = geo.more.get(day.t);
    if (hidden) {
      out.push(label(day.x + day.w - lfs * 0.4, day.y + geo.numH / 2, `+${hidden}`, 'end', sub, 700));
    }
  }
  const textW = (text: string) => ctx.measure(text, lfs, 400, theme.mono);
  for (const chip of geo.chips) {
    const entry = geo.entries[chip.entry];
    const tone = inkColor(entry.tone ?? cal.tone, theme, theme.accent);
    const room = chip.w - lfs * 0.8;
    const text = textW(entry.text) <= room ? entry.text : ellipsize(entry.text, (cut) => textW(cut) <= room);
    const span = entry.to > entry.from ? `${isoDay(entry.from)} – ${isoDay(entry.to)}` : isoDay(entry.from);
    out.push(
      `<g data-part="${esc(entry.id)}"><title>${esc(`${span}: ${entry.text}`)}</title>`,
      `<rect x="${f(chip.x)}" y="${f(chip.y)}" width="${f(chip.w)}" height="${f(chip.h)}" rx="${f(lfs * 0.25)}" fill="${tone}" fill-opacity="0.2"/>`,
      // a bar marks where the event starts; a row it carries on into has none
      chip.from === entry.from
        ? `<rect x="${f(chip.x)}" y="${f(chip.y)}" width="${f(lfs * 0.22)}" height="${f(chip.h)}" rx="${f(lfs * 0.1)}" fill="${tone}"/>`
        : '',
      text ? label(chip.x + lfs * 0.5, chip.y + chip.h / 2, text, 'start', theme.node.text) : '',
      '</g>',
    );
  }
  return out;
}

function renderHeat(cal: Calendar, geo: HeatGeometry, ctx: PanelCtx): string[] {
  const theme = ctx.theme;
  const { lfs, cell, step, left } = geo;
  const label = labeler(theme, lfs);
  const sub = theme.node.sub;
  const out: string[] = [];
  const accent = inkColor(cal.tone, theme, theme.accent);
  const rx = f(cell * 0.22);
  const square = (x: number, y: number, fill: string, level: number, extra = '') =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(cell)}" height="${f(cell)}" rx="${rx}" fill="${fill}"${level && level < HEAT_STEPS.length ? ` fill-opacity="${HEAT_STEPS[level - 1]}"` : ''}${extra}`;
  const unit = cal.unit ? ` ${esc(cal.unit)}` : '';
  for (const block of geo.blocks) {
    if (block.year !== undefined) {
      out.push(label(0, block.top - geo.fs * 0.85, String(block.year), 'start', theme.node.text, 700, geo.fs));
    }
    for (const month of block.months) {
      out.push(label(month.x, block.top + lfs * 0.7, month.text, 'start', sub));
    }
    for (const weekday of HEAT_WEEKDAYS) {
      const row = (weekday - cal.weekStart + 7) % 7;
      out.push(label(0, block.gridY + row * step + cell / 2, DAY_NAMES[weekday], 'start', sub));
    }
  }
  for (const day of geo.days) {
    const dayCell = geo.cells.get(day.t);
    const level = dayCell ? heatLevel(dayCell.value, geo.max) : 0;
    const fill = level ? inkColor(dayCell!.tone ?? cal.tone, theme, accent) : sub;
    const tip = `${isoDay(day.t)}: ${dayCell ? esc(formatNumber(dayCell.value)) : 0}${unit}`;
    // an empty day is a faint track
    const extra =
      (level ? '' : ` fill-opacity="${TRACK}"`) + (dayCell?.part ? ` data-part="${esc(dayCell.part)}"` : '');
    out.push(`${square(day.x, day.y, fill, level, extra)}><title>${tip}</title></rect>`);
  }
  if (geo.legendY !== undefined) {
    const y = geo.legendY;
    out.push(label(left, y, totalText(geo.total, cal.unit), 'start', sub));
    let x = geo.W - ctx.measure('More', lfs, 400, theme.mono);
    out.push(label(x, y, 'More', 'start', sub));
    x -= lfs * 0.6 + step;
    for (let level = HEAT_STEPS.length; level >= 1; level--) {
      out.push(`${square(x + (step - cell), y - cell / 2, accent, level)}/>`);
      x -= step;
    }
    out.push(label(x + step - lfs * 0.6, y, 'Less', 'end', sub));
  }
  return out;
}

export function renderCalendar(cal: Calendar, box: Box, ctx: PanelCtx): string {
  const geo = geometry(cal, ctx);
  const out: string[] = [`<g transform="translate(${f(box.x)},${f(box.y)})">`];
  if (!geo.days.length) {
    const text = cal.type === 'heatmap' ? 'No days yet' : 'No events yet';
    out.push(labeler(ctx.theme, geo.lfs)(geo.W / 2, geo.H / 2, text, 'middle', ctx.theme.node.sub));
  } else {
    out.push(...(geo.type === 'month' ? renderMonth(cal, geo, ctx) : renderHeat(cal, geo, ctx)));
  }
  out.push('</g>');
  return out.join('');
}
