/**
 * Digital timing diagrams as a panel, with WaveDrom wave characters:
 *
 *   timing spi "SPI write" {
 *     step: 1
 *     clk: p.......
 *     cs [red]: 10.....1
 *     mosi: x.==.=x. | A0, A1, CRC
 *     miso: z.......
 *     ---
 *     ready: 0...1...
 *     marker 3: start
 *   }
 *
 * `name [color]: wave` is one signal lane, one character per step: `p`/`n` a
 * clock period (`P`/`N` with an arrow on the edge), `0`/`1` low and high,
 * `l`/`h` the same with a vertical edge, `x` unknown (hatched), `z` high
 * impedance, `=` and `2`-`9` a bus segment, `.` the previous state again and
 * `|` the same with a break drawn over it. `| a, b` after the wave labels
 * the bus segments in order. `---` leaves a gap between lanes, `marker N:
 * label` a dashed line at step N.
 *
 * Draggable parts (`layout { spi size by 80 40 }`): `size DX DY` widens the
 * steps and spaces the lanes. Dragging a marker sideways rewrites its step,
 * dragging a lane's name up or down moves the lane.
 */
import type { PanelHandle, PanelEditing, PanelKind, PanelPart, YuhwaPlugin } from '../plugin.ts';
import { moveActions } from './shared.ts';
import { TICKS, type Timing, parseTiming } from './timing/parse.ts';
import { dragLane, dragStep, geometry, renderTiming } from './timing/render.ts';
import { editTiming, moveLane, setMarkerAt } from './timing/edit.ts';

const TIMING_EXAMPLE = `timing spi "SPI write" {
  step: 1
  clk: p.......
  cs [red]: 10.....1
  mosi: x.==.=x. | A0, A1, CRC
  miso: z.......
  ---
  ready: 0...1...
  marker 3: start
}`;

export const timingKind: PanelKind<Timing> = {
  name: 'timing',
  title: 'Timing diagram',
  description: 'Digital signal waveforms over time, in WaveDrom notation.',
  aliases: { wavedrom: '', waveform: '' },
  guide:
    'A digital timing (waveform) diagram with WaveDrom wave characters. `name [color]: wave` is one signal lane, one character per step: `p`/`n` a clock period with a rising/falling edge first (`P`/`N` add an arrow), `0` low, `1` high, `l`/`h` low/high with a vertical edge, `x` unknown (hatched), `z` high impedance (middle line), `=` or `2`-`9` a data bus segment (digits pick a color), `.` repeats the previous state, `|` repeats it with a break mark. After the wave, `| A0, A1, CRC` labels the bus segments in order. `---` puts a gap between lanes; `marker 3: label` draws a dashed line at step 3 with a label on top.',
  layoutParts:
    '`size DX DY` widens the steps and spaces the lanes; dragging a marker sideways sets its step, dragging a lane name up or down moves the lane',
  syntax: 'timing spi "SPI" { clk: p.......; cs: 10.....1; mosi: x.==.=x. | A0, A1, CRC; marker 2: start }',
  options: { step: 'number', ticks: TICKS },
  help: {
    step: 'how wide one step is, as a multiple of the default (1)',
    ticks: 'step numbers above the waves',
  },
  parse: parseTiming,
  measure(diagram, ctx) {
    if (!diagram.lanes.length) {
      return { w: 0, h: 0 };
    }
    const geo = geometry(diagram, ctx);
    return { w: geo.w, h: geo.h };
  },
  render: (diagram, box, ctx) => (diagram.lanes.length ? renderTiming(diagram, box, ctx) : ''),
  example: TIMING_EXAMPLE,
  text(diagram) {
    const nameW = Math.max(0, ...diagram.lanes.map((lane) => lane.name.length));
    const out: string[] = [];
    const seps = (count: number) => out.push(...Array<string>(count).fill('---'));
    for (const lane of diagram.lanes) {
      seps(lane.seps);
      out.push(
        `${lane.name.padEnd(nameW)}  ${lane.wave}${lane.labels.length ? `  ${lane.labels.join(', ')}` : ''}`.trimEnd(),
      );
    }
    seps(diagram.seps);
    for (const marker of diagram.markers) {
      out.push(`${' '.repeat(nameW + 2 + Math.floor(marker.at))}^ ${marker.label || `marker ${marker.at}`}`.trimEnd());
    }
    return out;
  },
};

/** The editor's half of {@link timingKind}: drag handles and part edits. */
export const timingEditing: PanelEditing<Timing> = {
  parts: (diagram) => [
    ...diagram.lanes.map((lane, k): PanelPart => ({
      id: lane.id,
      label: lane.name,
      kind: 'lane',
      tone: lane.tone,
      fields: { text: 'text', wave: 'text', data: 'text' },
      values: { text: lane.name, wave: lane.wave, data: lane.labels.join(', ') },
      actions: [...moveActions(k, diagram.lanes.length), 'remove'],
    })),
    ...diagram.markers.map((marker): PanelPart => ({
      id: marker.id,
      label: marker.label || `marker ${marker.at}`,
      kind: 'marker',
      tone: marker.tone,
      fields: { text: 'text', at: 'number' },
      values: { text: marker.label, at: String(marker.at) },
      actions: ['remove'],
    })),
  ],
  editPart: editTiming,
  adds: 'lane',
  handles(diagram, box, ctx) {
    if (!diagram.lanes.length) {
      return [];
    }
    const geo = geometry(diagram, ctx);
    const steps = Math.max(1, diagram.steps);
    return [
      // one-axis offsets keep their distance in x
      ...diagram.markers.map((marker): PanelHandle => ({
        part: marker.id,
        x: box.x + geo.nameW + Math.min(marker.at, steps) * geo.stepW,
        y: box.y + geo.top,
        axis: 'x',
        title: `move ${marker.label || `marker ${marker.at}`}`,
        editPosition: (body, offset) => setMarkerAt(body, marker, dragStep(marker.at, offset.x, geo, steps)),
      })),
      ...diagram.lanes.map((lane, k): PanelHandle => ({
        part: lane.id,
        x: box.x,
        y: box.y + geo.ys[k] + geo.pitch / 2,
        axis: 'y',
        title: `move ${lane.name}`,
        editPosition: (body, offset) => moveLane(body, diagram, k, dragLane(k, offset.x, geo, diagram.lanes.length)),
      })),
      { part: 'size', x: box.x + geo.w, y: box.y + geo.h, title: 'resize' },
    ];
  },
};

export const timing: YuhwaPlugin = {
  name: 'timing',
  description: 'Adds the timing diagram panel.',
  panels: [timingKind],
};
