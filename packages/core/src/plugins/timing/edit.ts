/** Timing part edits: a lane's name, wave, data labels and colour; a marker's label, step and colour. */
import type { PartChange, PartEdit } from '../../plugin.ts';
import { quote } from '../../plugin.ts';
import { freshText } from '../mindmap/outline.ts';
import { padOf, splitList } from '../shared.ts';
import { type Lane, type Marker, parseTiming, type Timing } from './parse.ts';

/** a lane as one body line */
export function laneLine(l: Pick<Lane, 'name' | 'tone' | 'wave' | 'labels'>, pad = ''): string {
  const name = /^[^:[\]"]+$/.test(l.name) && l.name.trim() === l.name ? l.name : quote(l.name);
  const labels = l.labels.map((x) => (/[,"]/.test(x) || x.trim() !== x ? quote(x) : x));
  return `${pad}${name}${l.tone ? ` [${l.tone}]` : ''}: ${l.wave}${labels.length ? ` | ${labels.join(', ')}` : ''}`;
}

/** a marker label as written after `marker 3:`: plain unless a quote, brackets or edge spaces would misread it */
const markerText = (label: string): string => (/^["']|[[\]\n]|\s\/\/|^\s|\s$/.test(label) ? quote(label) : label);

/** a marker as one body line */
export function markerLine(m: Pick<Marker, 'at' | 'label' | 'tone'>, pad = ''): string {
  return `${pad}marker ${m.at}${m.label ? `: ${markerText(m.label)}` : ''}${m.tone ? ` [${m.tone}]` : ''}`;
}

/** the body with marker `m` moved to step `at`; null when it stays */
export function setMarkerAt(body: string[], m: Marker, at: number): string[] | null {
  if (at === m.at || body[m.line] === undefined) {
    return null;
  }
  const out = [...body];
  out[m.line] = markerLine({ ...m, at }, padOf(body[m.line]));
  return out;
}

/**
 * the body with lane `k` moved to index `j` among the lanes; null when it
 * stays. The lanes shift through the lane lines, so `---` gaps keep their place.
 */
export function moveLane(body: string[], t: Timing, k: number, j: number): string[] | null {
  if (!t.lanes[k] || !t.lanes[j] || j === k) {
    return null;
  }
  const texts = t.lanes.map((l) => body[l.line]);
  texts.splice(j, 0, ...texts.splice(k, 1));
  const out = [...body];
  t.lanes.forEach((l, i) => (out[l.line] = texts[i]));
  return out;
}

export function editTiming(body: string[], edit: PartEdit, t: Timing): PartChange | null {
  const li = t.lanes.findIndex((l) => l.id === edit.id);
  const lane = t.lanes[li];
  const mi = t.markers.findIndex((m) => m.id === edit.id);
  const marker = t.markers[mi];
  /** the new body with the id of the lane (or marker) now at index `at`, refused when `check` fails on the read-back */
  const done = (
    out: string[],
    at?: { lane?: number; marker?: number },
    check?: (n: Timing, bad: Set<number>) => boolean,
  ): PartChange | null => {
    const bad = new Set<number>();
    const n = parseTiming(out, {}, (i) => bad.add(i));
    if (check && !check(n, bad)) {
      return null;
    }
    if (!at) {
      return { body: out };
    }
    return { body: out, id: at.lane !== undefined ? n.lanes[at.lane]?.id : n.markers[at.marker!]?.id };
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
        return done(out, { lane: li }, (n, bad) => {
          const l = n.lanes[li];
          return (
            !bad.has(lane.line) &&
            !!l &&
            l.line === lane.line &&
            l.name === next.name &&
            l.wave === next.wave &&
            l.tone === next.tone &&
            l.labels.join('\n') === next.labels.join('\n')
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
        return done(out, { marker: mi }, (n) => {
          const m = n.markers[mi];
          return !!m && m.line === marker.line && m.at === next.at && m.label === next.label && m.tone === next.tone;
        });
      }
      return null;
    }
    case 'up':
    case 'down': {
      const j = edit.op === 'up' ? li - 1 : li + 1;
      const out = lane ? moveLane(body, t, li, j) : null;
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
      const last = t.lanes[t.lanes.length - 1];
      const at = last ? last.line + 1 : body.length;
      const steps = Math.max(4, t.steps);
      const name = freshText(
        t.lanes.map((l) => l.name),
        'lane',
      );
      const out = [...body];
      out.splice(
        at,
        0,
        laneLine({ name, wave: '0' + '.'.repeat(steps - 1), labels: [] }, last ? padOf(body[last.line]) : ''),
      );
      return done(out, { lane: t.lanes.length });
    }
  }
}
