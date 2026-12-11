/** Timing part edits: a lane's name, wave, data labels and color; a marker's label, step and color. */
import type { PartChange, PartEdit } from '../../plugin.ts';
import { quote } from '../../plugin.ts';
import { freshText } from '../mindmap/outline.ts';
import { padOf, splitList } from '../shared.ts';
import { type Lane, type Marker, parseTiming, type Timing } from './parse.ts';

/** a lane as one body line */
export function laneLine(lane: Pick<Lane, 'name' | 'tone' | 'wave' | 'labels'>, pad = ''): string {
  const name = /^[^:[\]"]+$/.test(lane.name) && lane.name.trim() === lane.name ? lane.name : quote(lane.name);
  const labels = lane.labels.map((label) => (/[,"]/.test(label) || label.trim() !== label ? quote(label) : label));
  return `${pad}${name}${lane.tone ? ` [${lane.tone}]` : ''}: ${lane.wave}${labels.length ? ` | ${labels.join(', ')}` : ''}`;
}

/** a marker label as written after `marker 3:`: plain unless a quote, brackets or edge spaces would misread it */
const markerText = (label: string) => (/^["']|[[\]\n]|\s\/\/|^\s|\s$/.test(label) ? quote(label) : label);

/** a marker as one body line */
export function markerLine(marker: Pick<Marker, 'at' | 'label' | 'tone'>, pad = ''): string {
  return `${pad}marker ${marker.at}${marker.label ? `: ${markerText(marker.label)}` : ''}${marker.tone ? ` [${marker.tone}]` : ''}`;
}

/** the body with `marker` moved to step `at`; null when it stays */
export function setMarkerAt(body: string[], marker: Marker, at: number): string[] | null {
  if (at === marker.at || body[marker.line] === undefined) {
    return null;
  }
  const out = [...body];
  out[marker.line] = markerLine({ ...marker, at }, padOf(body[marker.line]));
  return out;
}

/**
 * the body with lane `k` moved to index `j` among the lanes; null when it
 * stays. The lanes shift through the lane lines, so `---` gaps keep their place.
 */
export function moveLane(body: string[], diagram: Timing, k: number, j: number): string[] | null {
  if (!diagram.lanes[k] || !diagram.lanes[j] || j === k) {
    return null;
  }
  const texts = diagram.lanes.map((lane) => body[lane.line]);
  texts.splice(j, 0, ...texts.splice(k, 1));
  const out = [...body];
  diagram.lanes.forEach((lane, i) => (out[lane.line] = texts[i]));
  return out;
}

export function editTiming(body: string[], edit: PartEdit, diagram: Timing): PartChange | null {
  const laneIndex = diagram.lanes.findIndex((candidate) => candidate.id === edit.id);
  const lane = diagram.lanes[laneIndex];
  const markerIndex = diagram.markers.findIndex((candidate) => candidate.id === edit.id);
  const marker = diagram.markers[markerIndex];
  /** the new body with the id of the lane (or marker) now at index `at`, refused when `check` fails on the read-back */
  const done = (
    out: string[],
    at?: { lane?: number; marker?: number },
    check?: (reparsed: Timing, bad: Set<number>) => boolean,
  ): PartChange | null => {
    const bad = new Set<number>();
    const reparsed = parseTiming(out, {}, (i) => bad.add(i));
    if (check && !check(reparsed, bad)) {
      return null;
    }
    if (!at) {
      return { body: out };
    }
    return { body: out, id: at.lane !== undefined ? reparsed.lanes[at.lane]?.id : reparsed.markers[at.marker!]?.id };
  };
  switch (edit.op) {
    case 'set': {
      const { key } = edit;
      const value = (edit.value ?? '').trim();
      if (lane) {
        const next = { name: lane.name, tone: lane.tone, wave: lane.wave, labels: lane.labels };
        if (key === 'text') {
          if (!value) {
            return null;
          }
          next.name = value;
        } else if (key === 'wave') {
          if (/\s/.test(value) || !value) {
            return null;
          }
          next.wave = value;
        } else if (key === 'data') {
          next.labels = splitList(value);
        } else {
          next.tone = value || undefined;
        }
        const out = [...body];
        out[lane.line] = laneLine(next, padOf(body[lane.line]));
        // a value that would read back as something else, or with a warning, is refused
        return done(out, { lane: laneIndex }, (reparsed, bad) => {
          const readBack = reparsed.lanes[laneIndex];
          return (
            !bad.has(lane.line) &&
            !!readBack &&
            readBack.line === lane.line &&
            readBack.name === next.name &&
            readBack.wave === next.wave &&
            readBack.tone === next.tone &&
            readBack.labels.join('\n') === next.labels.join('\n')
          );
        });
      }
      if (marker) {
        const next = { at: marker.at, label: marker.label, tone: marker.tone };
        if (key === 'text') {
          next.label = value;
        } else if (key === 'at') {
          const at = Number(value);
          if (!value || !(at >= 0)) {
            return null;
          }
          next.at = at;
        } else {
          next.tone = value || undefined;
        }
        const out = [...body];
        out[marker.line] = markerLine(next, padOf(body[marker.line]));
        return done(out, { marker: markerIndex }, (reparsed) => {
          const readBack = reparsed.markers[markerIndex];
          return (
            !!readBack &&
            readBack.line === marker.line &&
            readBack.at === next.at &&
            readBack.label === next.label &&
            readBack.tone === next.tone
          );
        });
      }
      return null;
    }
    case 'up':
    case 'down': {
      const j = edit.op === 'up' ? laneIndex - 1 : laneIndex + 1;
      const out = lane ? moveLane(body, diagram, laneIndex, j) : null;
      return out && done(out, { lane: j });
    }
    case 'remove': {
      const part = lane ?? marker;
      if (!part) {
        return null;
      }
      const out = [...body];
      out.splice(part.line, 1);
      return done(out);
    }
    case 'add': {
      if (edit.id !== undefined) {
        return null;
      }
      const last = diagram.lanes[diagram.lanes.length - 1];
      const at = last ? last.line + 1 : body.length;
      const steps = Math.max(4, diagram.steps);
      const name = freshText(
        diagram.lanes.map((other) => other.name),
        'lane',
      );
      const out = [...body];
      out.splice(
        at,
        0,
        laneLine({ name, wave: '0' + '.'.repeat(steps - 1), labels: [] }, last ? padOf(body[last.line]) : ''),
      );
      return done(out, { lane: diagram.lanes.length });
    }
  }
}
