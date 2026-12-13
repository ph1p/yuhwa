/** Gantt geometry and SVG: rows, bars, labels, dependencies. */
import type { PanelCtx, Box, PanelHandle } from '../../plugin.ts';
import { perPass, esc, f, inkColor, nodeInk, parseInline, segsW, tspans, renderHead, cssHex } from '../../plugin.ts';
import { DAY, type Gantt, MAX_PLOT, MAX_WEEKEND_DAYS, type Task, todayOf } from './parse.ts';
import { dateLabel, lengthLabel, ticks } from './axis.ts';
import { maxOf, minOf, paper } from '../shared.ts';

/** black or white, whichever reads better on `color` */
function contrast(color: string): string {
  const hex = cssHex(color);
  if (!hex) {
    return '#fff';
  }
  const [r, g, b] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111827' : '#fff';
}

/** a text after or inside a bar; x is relative to the panel box */
interface Txt {
  x: number;
  s: string;
  kind: 'label' | 'note';
  /** right-aligned at x */
  end?: boolean;
  w: number;
}

const DENSITY: Record<string, number> = { compact: 1.6, normal: 2.1, loose: 2.7 };

const geometry = perPass(function geometry(gantt: Gantt, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.88;
  const rowH = fs * (DENSITY[props.density ?? ''] ?? DENSITY.normal);
  const secH = fs * 1.9;
  const axisH = fs * 2.2;
  const inBar = props.labels === 'bar';
  const thin = props.bars === 'thin';
  const textWidth = (str: string, weight = 400) => segsW(parseInline(str), fs, theme.mono, measure, weight);
  const noteWidth = (str: string) => measure(str, fs * 0.82, 500, theme.mono);
  const name = (task: Task) => (task.done ? `${task.label} ✓` : task.label);
  // the label column holds task names, or only section names when labels sit on the bars
  const colW = Math.max(
    inBar ? 0 : fs * 4,
    ...(inBar ? [] : gantt.tasks.map((task) => textWidth(name(task)))),
    ...gantt.sections.map((section) => textWidth(section, 700)),
  );
  const labelW = colW ? colW + fs * 1.4 : fs * 0.5;
  const min = Math.floor(gantt.min / DAY) * DAY;
  const max = Math.max(min + DAY, Math.ceil(gantt.max / DAY) * DAY);
  const days = (max - min) / DAY;
  const zoom = { day: fs * 2.4, week: fs * 0.8, month: fs * 0.22, quarter: fs * 0.075, year: fs * 0.024 }[
    props.scale ?? ''
  ];
  // however long the span or fine the scale, the plot stays at most MAX_PLOT font sizes wide
  const dayW = Math.min(zoom ?? Math.min(fs * 3, Math.max(fs * 0.35, (fs * 38) / days)), (fs * MAX_PLOT) / days);
  const x = (time: number) => labelW + ((time - min) / DAY) * dayW;
  const plotW = days * dayW;
  // rows, top to bottom, with dragged room before tasks
  const rows: { y: number; task?: number; section?: number }[] = [];
  let y = axisH;
  let sectionIndex = -1;
  gantt.tasks.forEach((task, taskIndex) => {
    while (sectionIndex < task.section) {
      sectionIndex++;
      rows.push({ y, section: sectionIndex });
      y += secH;
    }
    y += Math.max(-rowH * 0.4, ctx.offsets[task.id]?.x ?? 0);
    rows.push({ y, task: taskIndex });
    y += rowH;
  });
  // sections with no tasks after the last task
  while (sectionIndex < gantt.sections.length - 1) {
    rows.push({ y, section: ++sectionIndex });
    y += secH;
  }
  const barH = Math.max(fs * 1.25, rowH * 0.62);
  const ms = Math.min(barH, fs * 1.3) * 0.5;
  const pad = fs * 0.5;
  // what each task says: inside the bar when it fits, else after it
  let right = labelW + plotW;
  const texts = gantt.tasks.map((task) => {
    const percent = Number.isNaN(task.progress) || task.milestone ? '' : `${Math.round(task.progress * 100)}%`;
    const info =
      props.notes === 'none'
        ? ''
        : props.notes === 'dates' && !task.milestone
          ? `${dateLabel(task.start)} – ${dateLabel(task.end)}`
          : task.milestone
            ? dateLabel(task.start)
            : (task.span ?? lengthLabel(task.end - task.start));
    const note = [info, percent].filter(Boolean).join(' · ');
    const x0 = x(task.start);
    const x1 = task.milestone ? x0 + ms : x(task.end);
    const room = task.milestone || thin ? 0 : x1 - x0 - pad * 2;
    // on a solid bar with progress the color changes mid-bar: the note goes after it
    const noteRoom = props.bars === 'solid' && percent ? -1 : room;
    const inner: Txt[] = [];
    const trail: Omit<Txt, 'x' | 'w'>[] = [];
    const label = inBar ? name(task) : '';
    const labelWidth = label ? textWidth(label, 500) : 0;
    if (label && labelWidth <= room) {
      inner.push({ x: x0 + pad, s: label, kind: 'label', w: labelWidth });
      if (note && noteWidth(note) <= noteRoom - labelWidth - pad) {
        inner.push({ x: x1 - pad, s: note, kind: 'note', end: true, w: noteWidth(note) });
      } else if (note) {
        trail.push({ s: note, kind: 'note' });
      }
    } else {
      if (label) {
        trail.push({ s: label, kind: 'label' });
      }
      if (note && !label && noteWidth(note) <= noteRoom) {
        inner.push({ x: x0 + pad, s: note, kind: 'note', w: noteWidth(note) });
      } else if (note) {
        trail.push({ s: note, kind: 'note' });
      }
    }
    if (task.owner) {
      trail.push({ s: task.owner, kind: 'note' });
    }
    // room after the bar for a dependency line to turn down
    let cursorX = x1 + fs * 0.9;
    const after: Txt[] = trail.map((item) => {
      const width = item.kind === 'label' ? textWidth(item.s) : noteWidth(item.s);
      const at = { ...item, x: cursorX, w: width };
      cursorX += width + fs * 0.7;
      return at;
    });
    if (after.length) {
      right = Math.max(right, cursorX - fs * 0.7);
    }
    return { inner, after };
  });
  return { fs, rowH, secH, axisH, labelW, min, max, dayW, x, plotW, rows, barH, ms, texts, name, w: right, h: y };
});

/** a polyline with rounded corners */
function rounded(points: [number, number][], radius: number): string {
  const kept = points.filter(
    (point, index) => !index || Math.hypot(point[0] - points[index - 1][0], point[1] - points[index - 1][1]) > 0.5,
  );
  let path = `M${f(kept[0][0])},${f(kept[0][1])}`;
  for (let index = 1; index < kept.length - 1; index++) {
    const [prev, corner, next] = [kept[index - 1], kept[index], kept[index + 1]];
    const lengthIn = Math.hypot(corner[0] - prev[0], corner[1] - prev[1]);
    const lengthOut = Math.hypot(next[0] - corner[0], next[1] - corner[1]);
    const cornerRadius = Math.min(radius, lengthIn / 2, lengthOut / 2);
    const entry: [number, number] = [
      corner[0] - ((corner[0] - prev[0]) / lengthIn) * cornerRadius,
      corner[1] - ((corner[1] - prev[1]) / lengthIn) * cornerRadius,
    ];
    const exit: [number, number] = [
      corner[0] + ((next[0] - corner[0]) / lengthOut) * cornerRadius,
      corner[1] + ((next[1] - corner[1]) / lengthOut) * cornerRadius,
    ];
    path += `L${f(entry[0])},${f(entry[1])}Q${f(corner[0])},${f(corner[1])} ${f(exit[0])},${f(exit[1])}`;
  }
  const last = kept[kept.length - 1];
  return `${path}L${f(last[0])},${f(last[1])}`;
}

export function renderGantt(gantt: Gantt, box: Box, ctx: PanelCtx): string {
  if (!gantt.tasks.length) {
    return '';
  }
  const theme = ctx.theme;
  const props = ctx.props;
  const layout = geometry(gantt, ctx);
  const { fs, x } = layout;
  const toX = (time: number) => box.x + x(time);
  const bottom = box.y + layout.h;
  const grid = theme.group.stroke;
  const out: string[] = [];
  const ink = nodeInk(theme);
  const text = (tx: number, ty: number, str: string, weight: number, fill?: string, end = false) =>
    `<text x="${f(tx)}" y="${f(ty)}" dominant-baseline="central"${end ? ' text-anchor="end"' : ''} font-size="${f(fs)}"${weight !== 400 ? ` font-weight="${weight}"` : ''} xml:space="preserve">${tspans(parseInline(str), fill ? { ...ink, text: fill } : ink, theme)}</text>`;

  const note = (tx: number, ty: number, str: string, fill: string, end = false) =>
    `<text x="${f(tx)}" y="${f(ty)}" dominant-baseline="central"${end ? ' text-anchor="end"' : ''} font-size="${f(fs * 0.82)}" font-weight="500" fill="${fill}">${esc(str)}</text>`;

  // weekends, then the tick grid and the axis labels
  // one rect per weekend day: skipped over very long spans
  if (props.weekends === 'show' && layout.dayW >= fs * 0.3 && (layout.max - layout.min) / DAY <= MAX_WEEKEND_DAYS) {
    for (let time = layout.min; time < layout.max; time += DAY) {
      const weekday = new Date(time).getUTCDay();
      if (weekday === 0 || weekday === 6) {
        out.push(
          `<rect x="${f(toX(time))}" y="${f(box.y + layout.axisH * 0.8)}" width="${f(layout.dayW)}" height="${f(layout.h - layout.axisH * 0.8)}" fill="${grid}" opacity="0.14"/>`,
        );
      }
    }
  }
  const today = todayOf(props.today);
  const showToday = today >= layout.min && today <= layout.max;
  const tag = showToday ? `today · ${dateLabel(today)}` : '';
  const tagW = tag ? ctx.measure(tag, fs * 0.72, 650, theme.mono) + fs * 0.8 : 0;
  const plotR = box.x + layout.labelW + layout.plotW;
  // the today tag sits in the axis row, kept inside the plot
  const tagX = Math.max(box.x + layout.labelW, Math.min(toX(today) - tagW / 2, plotR - tagW));
  for (const tick of ticks(layout.min, layout.max, layout.dayW, fs * 5.5, props.scale)) {
    const tx = toX(tick.t);
    const labelWidth = ctx.measure(tick.label, fs * 0.82, 400, theme.mono);
    // labels near the ends are pinned inside; those under the today tag drop out
    const labelX = Math.max(box.x + layout.labelW + labelWidth / 2, Math.min(tx, plotR - labelWidth / 2));
    const hidden = tag && labelX + labelWidth / 2 > tagX - fs * 0.4 && labelX - labelWidth / 2 < tagX + tagW + fs * 0.4;
    if (props.grid !== 'hide') {
      out.push(
        `<path d="M${f(tx)},${f(box.y + layout.axisH * 0.75)}V${f(bottom)}" stroke="${grid}" stroke-width="1" opacity="0.45"/>`,
      );
    }
    if (!hidden) {
      out.push(
        `<text x="${f(labelX)}" y="${f(box.y + layout.axisH * 0.35)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.82)}" fill="${theme.node.sub}">${esc(tick.label)}</text>`,
      );
    }
  }
  out.push(
    `<path d="M${f(box.x + layout.labelW)},${f(box.y + layout.axisH * 0.75)}H${f(box.x + layout.labelW + layout.plotW)}" stroke="${grid}" stroke-width="1.5"/>`,
  );

  // where each task's row sits
  const rowOf = new Map<number, number>();
  for (const row of layout.rows) {
    if (row.task !== undefined) {
      rowOf.set(row.task, row.y);
    }
  }
  const top = (taskIndex: number) => box.y + rowOf.get(taskIndex)!;
  const cy = (taskIndex: number) => top(taskIndex) + layout.rowH / 2;

  const toneOf = (task: Task) => task.tone ?? gantt.sectionTones[task.section] ?? (task.crit ? 'red' : undefined);
  const rowW = layout.labelW + layout.plotW;
  // zebra rows, so a label lines up with its bar
  if (props.rows !== 'plain') {
    let stripe = 0;
    for (const row of layout.rows) {
      if (row.section !== undefined) {
        stripe = 0;
      } else if (stripe++ % 2) {
        out.push(
          `<rect x="${f(box.x - fs * 0.4)}" y="${f(box.y + row.y)}" width="${f(rowW + fs * 0.4)}" height="${f(layout.rowH)}" rx="3" fill="${grid}" opacity="0.16"/>`,
        );
      }
    }
  }
  for (const row of layout.rows) {
    if (row.section !== undefined) {
      const sectionY = box.y + row.y + layout.secH / 2;
      const sectionTone = gantt.sectionTones[row.section];
      const sectionInk = inkColor(sectionTone, theme, theme.node.sub);
      out.push(
        `<path d="M${f(box.x)},${f(box.y + row.y + 1)}H${f(box.x + rowW)}" stroke="${grid}" stroke-width="1" opacity="0.6"/>`,
        text(box.x, sectionY, gantt.sections[row.section], 700, sectionInk),
      );
      // summary bar over the section's tasks
      const sectionTasks = gantt.tasks.filter((task) => task.section === row.section);
      if (props.summary === 'show' ? sectionTasks.length : props.summary !== 'hide' && sectionTasks.length > 1) {
        const startX = toX(minOf(sectionTasks.map((task) => task.start)));
        const endX = Math.max(startX + 2, toX(maxOf(sectionTasks.map((task) => task.end))));
        const barHeight = fs * 0.32;
        out.push(
          `<path d="M${f(startX)},${f(sectionY + barHeight * 1.6)}V${f(sectionY - barHeight / 2)}H${f(endX)}V${f(sectionY + barHeight * 1.6)}" fill="none" stroke="${sectionInk}" stroke-width="1.2" opacity="0.7"/>`,
          `<rect x="${f(startX)}" y="${f(sectionY - barHeight / 2)}" width="${f(endX - startX)}" height="${f(barHeight)}" fill="${sectionInk}" opacity="0.55"/>`,
        );
      }
    }
  }

  // the today line runs under the bars and labels; its tag goes on top last
  if (showToday) {
    out.push(
      `<path d="M${f(toX(today))},${f(box.y + layout.axisH * 0.35)}V${f(bottom)}" stroke="${inkColor('red', theme, theme.accent)}" stroke-width="1.5" stroke-dasharray="4 3"/>`,
    );
  }

  // dependency arrows, under the bars, in the diagram's edge ink. A target
  // that starts right of its source gets an L: out, down, straight in. One
  // that starts earlier runs along the gap above its row, so the line never
  // sits on a row's centre. The line stops where the head starts.
  // `after` deps draw unless the header or the task hides them; `a -> b`
  // lines always draw.
  const ids = new Map(gantt.tasks.map((task, taskIndex) => [task.id, taskIndex]));
  const pairs: [number, number][] = [];
  const seen = new Set<string>();
  const pair = (afterId: string, taskIndex: number) => {
    const sourceIndex = ids.get(afterId);
    if (sourceIndex !== undefined && sourceIndex !== taskIndex && !seen.has(`${sourceIndex}>${taskIndex}`)) {
      seen.add(`${sourceIndex}>${taskIndex}`);
      pairs.push([sourceIndex, taskIndex]);
    }
  };
  if (props.arrows !== 'hide') {
    gantt.tasks.forEach((task, taskIndex) => {
      if (!task.noArrows) {
        task.after.forEach((afterId) => pair(afterId, taskIndex));
      }
    });
  }
  for (const link of gantt.links) {
    const taskIndex = ids.get(link.to);
    if (taskIndex !== undefined) {
      pair(link.from, taskIndex);
    }
  }
  if (pairs.length) {
    const stub = fs * 0.6;
    const arrowInk = theme.edge.stroke;
    const strokeWidth = Math.min(theme.edgeWidth, 1.5);
    const headLength = 4 + strokeWidth * 2;
    for (const [sourceIndex, taskIndex] of pairs) {
      const target = gantt.tasks[taskIndex];
      const from = gantt.tasks[sourceIndex];
      const sx = from.milestone ? toX(from.start) + layout.ms : toX(from.end);
      const sy = cy(sourceIndex);
      const tx = target.milestone ? toX(target.start) - layout.ms : toX(target.start);
      const ty = cy(taskIndex);
      const end = tx - headLength * 0.78;
      let path: string;
      if (props.arrows === 'curved') {
        const bend = Math.max(fs * 0.9, Math.abs(end - sx) / 2);
        path = `M${f(sx)},${f(sy)}C${f(sx + bend)},${f(sy)} ${f(end - bend)},${f(ty)} ${f(end)},${f(ty)}`;
      } else if (end - sx >= stub * 1.5) {
        const elbowX = Math.min(sx + stub, end - stub * 0.75);
        path = rounded(
          [
            [sx, sy],
            [elbowX, sy],
            [elbowX, ty],
            [end, ty],
          ],
          fs * 0.35,
        );
      } else {
        const lane = ty > sy ? top(taskIndex) : top(taskIndex) + layout.rowH;
        path = rounded(
          [
            [sx, sy],
            [sx + stub, sy],
            [sx + stub, lane],
            [end - stub, lane],
            [end - stub, ty],
            [end, ty],
          ],
          fs * 0.35,
        );
      }
      out.push(
        `<path d="${path}" fill="none" stroke="${arrowInk}" stroke-width="${f(strokeWidth)}" stroke-linejoin="round"/>`,
        renderHead({ x: tx, y: ty }, 0, 'arrow', arrowInk, strokeWidth, headLength),
      );
    }
  }

  const style = props.bars === 'solid' || props.bars === 'outline' || props.bars === 'thin' ? props.bars : 'soft';
  const hatches = new Map<string, string>();
  const hatch = (color: string) => {
    const key = `${color}|${style}`;
    let id = hatches.get(key);
    if (!id) {
      id = `${ctx.idPrefix ?? 'mg'}-hatch-${Math.round(box.x)}-${Math.round(box.y)}-${hatches.size}`;
      hatches.set(key, id);
      const stripeInk = style === 'solid' ? contrast(color) : color;
      out.push(
        `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)"><rect width="3" height="7" fill="${stripeInk}" opacity="${style === 'solid' ? 0.28 : 0.22}"/></pattern></defs>`,
      );
    }
    return id;
  };
  gantt.tasks.forEach((task, taskIndex) => {
    const y = cy(taskIndex);
    const base = toneOf(task);
    const toneColors = base ? theme.tone(base) : undefined;
    const solid = inkColor(base, theme, theme.accent);
    if (props.labels !== 'bar') {
      out.push(text(box.x, y, layout.name(task), 400, task.done ? theme.node.sub : undefined));
    }
    const fade = task.done ? ' opacity="0.55"' : '';
    const { inner, after } = layout.texts[taskIndex];
    for (const item of after) {
      out.push(
        item.kind === 'label'
          ? text(box.x + item.x, y, item.s, 400, task.done ? theme.node.sub : undefined)
          : note(box.x + item.x, y, item.s, theme.node.sub),
      );
    }
    if (task.milestone) {
      const milestoneX = toX(task.start);
      out.push(
        `<path d="M${f(milestoneX)},${f(y - layout.ms)}L${f(milestoneX + layout.ms)},${f(y)}L${f(milestoneX)},${f(y + layout.ms)}L${f(milestoneX - layout.ms)},${f(y)}Z" fill="${solid}" stroke="${paper(theme)}" stroke-width="1.5"${fade}/>`,
      );
      return;
    }
    const x0 = toX(task.start);
    const width = Math.max(2, toX(task.end) - x0);
    const barHeight = style === 'thin' ? Math.max(4, fs * 0.38) : layout.barH;
    const barTop = y - barHeight / 2;
    const rx = style === 'thin' ? barHeight / 2 : Math.min(barHeight / 3, width / 2);
    const stroke = task.crit ? inkColor('red', theme, solid) : solid;
    const hasProgress = !Number.isNaN(task.progress);
    const rect = (rectWidth: number, attrs: string) =>
      `<rect x="${f(x0)}" y="${f(barTop)}" width="${f(rectWidth)}" height="${f(barHeight)}" rx="${f(rx)}" ${attrs}${fade}/>`;
    // the track: soft tint, full color, outline or a slim line
    const strokeWidth = style === 'outline' ? 1.6 : task.crit || task.active ? 1.8 : style === 'soft' ? 1.2 : 0;
    const fill = style === 'soft' ? (toneColors?.fill ?? theme.node.fill) : style === 'outline' ? 'none' : solid;
    const faint = (style === 'solid' || style === 'thin') && hasProgress ? ' fill-opacity="0.3"' : '';
    out.push(
      rect(width, `fill="${fill}"${faint}${strokeWidth ? ` stroke="${stroke}" stroke-width="${strokeWidth}"` : ''}`),
    );
    // progress: the done share in the full color
    const progressWidth =
      hasProgress && task.progress > 0 ? Math.min(width, Math.max(rx * 2, width * task.progress)) : 0;
    if (progressWidth) {
      out.push(
        rect(progressWidth, `fill="${solid}"${style === 'soft' || style === 'outline' ? ' opacity="0.3"' : ''}`),
      );
    }
    // active: the work still open is striped
    if (task.active && style !== 'thin' && width - progressWidth > 2) {
      out.push(
        `<rect x="${f(x0 + progressWidth)}" y="${f(barTop)}" width="${f(width - progressWidth)}" height="${f(barHeight)}" rx="${f(rx)}" fill="url(#${hatch(solid)})"/>`,
      );
    }
    for (const item of inner) {
      // on a solid bar, text over the full color gets the contrast ink
      const right = box.x + item.x + (item.end ? 0 : item.w);
      const textInk =
        style === 'solid' && (!hasProgress || right <= x0 + progressWidth - fs * 0.2)
          ? contrast(solid)
          : (toneColors?.text ?? theme.node.text);
      out.push(
        item.kind === 'label'
          ? text(box.x + item.x, y, item.s, 500, textInk, item.end)
          : note(box.x + item.x, y, item.s, textInk, item.end),
      );
    }
  });

  if (showToday) {
    const tagColor = inkColor('red', theme, theme.accent);
    const ty = box.y + layout.axisH * 0.35;
    out.push(
      `<rect x="${f(tagX)}" y="${f(ty - fs * 0.55)}" width="${f(tagW)}" height="${f(fs * 1.1)}" rx="${f(fs * 0.55)}" fill="${tagColor}"/>`,
      `<text x="${f(tagX + tagW / 2)}" y="${f(ty)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.72)}" font-weight="650" fill="${contrast(tagColor)}">${esc(tag)}</text>`,
    );
  }
  return out.join('');
}

/** the panel size: what `measure` reports */
export function measureGantt(gantt: Gantt, ctx: PanelCtx): { w: number; h: number } {
  if (!gantt.tasks.length) {
    return { w: 0, h: 0 };
  }
  const layout = geometry(gantt, ctx);
  return { w: layout.w, h: layout.h };
}

/** a drag handle per task row, for the editor */
export function ganttHandles(gantt: Gantt, box: Box, ctx: PanelCtx): PanelHandle[] {
  if (!gantt.tasks.length) {
    return [];
  }
  const layout = geometry(gantt, ctx);
  return layout.rows.flatMap((row): PanelHandle[] =>
    row.task === undefined
      ? []
      : [
          {
            part: gantt.tasks[row.task].id,
            x: box.x + layout.labelW - layout.fs * 0.5,
            y: box.y + row.y + 2,
            axis: 'y',
            title: `move ${gantt.tasks[row.task].id}`,
          },
        ],
  );
}
