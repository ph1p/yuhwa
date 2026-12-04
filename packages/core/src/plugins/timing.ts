/**
 * Digital timing diagrams as a panel, with WaveDrom wave characters:
 *
 *   timing spi "SPI write" [step: 1] {
 *     clk: p.......
 *     cs [red]: 10.....1
 *     mosi: x.==.=x. | A0, A1, CRC
 *     miso: z.......
 *     ---
 *     ready: 0...1...
 *     marker 3 "start"
 *   }
 *
 * `name [color]: wave` is one signal lane, one character per step: `p`/`n` a
 * clock period (`P`/`N` with an arrow on the edge), `0`/`1` low and high,
 * `l`/`h` the same with a vertical edge, `x` unknown (hatched), `z` high
 * impedance, `=` and `2`-`9` a bus segment, `.` the previous state again and
 * `|` the same with a break drawn over it. `| a, b` after the wave labels
 * the bus segments in order. `---` leaves a gap between lanes, `marker N
 * "label"` a dashed line at step N.
 *
 * Draggable parts (`layout { spi:size 80 40 }`): `size DX DY` widens the
 * steps and spaces the lanes. Dragging a marker sideways rewrites its step,
 * dragging a lane's name up or down moves the lane.
 */
import type { PanelHandle, PanelKind, PanelPart, YuhwaPlugin } from '../plugin.ts';
import { moveActions } from './shared.ts';
import { TICKS, type Timing, parseTiming } from './timing/parse.ts';
import { dragLane, dragStep, geometry, renderTiming } from './timing/render.ts';
import { editTiming, moveLane, setMarkerAt } from './timing/edit.ts';

export const timingKind: PanelKind<Timing> = {
  name: 'timing',
  aliases: { wavedrom: '', waveform: '' },
  guide:
    'A digital timing (waveform) diagram with WaveDrom wave characters. `name [color]: wave` is one signal lane, one character per step: `p`/`n` a clock period with a rising/falling edge first (`P`/`N` add an arrow), `0` low, `1` high, `l`/`h` low/high with a vertical edge, `x` unknown (hatched), `z` high impedance (middle line), `=` or `2`-`9` a data bus segment (digits pick a colour), `.` repeats the previous state, `|` repeats it with a break mark. After the wave, `| A0, A1, CRC` labels the bus segments in order. `---` puts a gap between lanes; `marker 3 "label"` draws a dashed line at step 3 with a label on top.',
  layoutParts:
    '`size DX DY` widens the steps and spaces the lanes; dragging a marker sideways sets its step, dragging a lane name up or down moves the lane',
  syntax: 'timing spi "SPI" { clk: p.......; cs: 10.....1; mosi: x.==.=x. | A0, A1, CRC; marker 2 "start" }',
  options: { step: 'number', ticks: TICKS },
  help: {
    step: 'how wide one step is, as a multiple of the default (1)',
    ticks: 'step numbers above the waves',
  },
  parse: parseTiming,
  measure(t, ctx) {
    if (!t.lanes.length) {
      return { w: 0, h: 0 };
    }
    const g = geometry(t, ctx);
    return { w: g.w, h: g.h };
  },
  render: (t, box, ctx) => (t.lanes.length ? renderTiming(t, box, ctx) : ''),
  parts: (t) => [
    ...t.lanes.map((l, k): PanelPart => ({
      id: l.id,
      label: l.name,
      kind: 'lane',
      tone: l.tone,
      fields: { text: 'text', wave: 'text', data: 'text' },
      values: { text: l.name, wave: l.wave, data: l.labels.join(', ') },
      actions: [...moveActions(k, t.lanes.length), 'remove'],
    })),
    ...t.markers.map((m): PanelPart => ({
      id: m.id,
      label: m.label || `marker ${m.at}`,
      kind: 'marker',
      tone: m.tone,
      fields: { text: 'text', at: 'number' },
      values: { text: m.label, at: String(m.at) },
      actions: ['remove'],
    })),
  ],
  editPart: editTiming,
  adds: 'lane',
  handles(t, box, ctx) {
    if (!t.lanes.length) {
      return [];
    }
    const g = geometry(t, ctx);
    const steps = Math.max(1, t.steps);
    const laneRows = t.rows.flatMap((r, k) => (r.kind === 'lane' ? [g.ys[k]] : []));
    return [
      // one-axis offsets keep their distance in x
      ...t.markers.map((m): PanelHandle => ({
        part: m.id,
        x: box.x + g.nameW + Math.min(m.at, steps) * g.stepW,
        y: box.y + g.top,
        axis: 'x',
        title: `move ${m.label || `marker ${m.at}`}`,
        editPosition: (body, o) => setMarkerAt(body, m, dragStep(m.at, o.x, g, steps)),
      })),
      ...t.lanes.map((l, k): PanelHandle => ({
        part: l.id,
        x: box.x,
        y: box.y + laneRows[k] + g.pitch / 2,
        axis: 'y',
        title: `move ${l.name}`,
        editPosition: (body, o) => moveLane(body, t, k, dragLane(k, o.x, g, t.lanes.length)),
      })),
      { part: 'size', x: box.x + g.w, y: box.y + g.h, title: 'resize' },
    ];
  },
  text(t) {
    const nameW = Math.max(0, ...t.lanes.map((l) => l.name.length));
    const out: string[] = [];
    for (const r of t.rows) {
      if (r.kind === 'sep') {
        out.push('---');
        continue;
      }
      const l = r.lane;
      out.push(`${l.name.padEnd(nameW)}  ${l.wave}${l.labels.length ? `  ${l.labels.join(', ')}` : ''}`.trimEnd());
    }
    for (const m of t.markers) {
      out.push(`${' '.repeat(nameW + 2 + Math.floor(m.at))}^ ${m.label || `marker ${m.at}`}`.trimEnd());
    }
    return out;
  },
};

export const timing: YuhwaPlugin = {
  name: 'timing',
  panels: [timingKind],
};
