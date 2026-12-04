/** Timing part edits: a lane's name, wave, data labels and colour; a marker's label, step and colour. */
import type { PartChange, PartEdit } from '../../plugin.ts';
import { quote } from '../../plugin.ts';
import { indentOf } from '../shared.ts';
import { type Lane, type Marker, parseTiming, type Timing } from './parse.ts';

/** a lane as one body line */
export function laneLine(l: Pick<Lane, 'name' | 'tone' | 'wave' | 'labels'>, pad = ''): string {
  const name = /^[^:[\]"]+$/.test(l.name) && l.name.trim() === l.name ? l.name : quote(l.name);
  const labels = l.labels.map((x) => (/[,"]/.test(x) || x.trim() !== x ? quote(x) : x));
  return `${pad}${name}${l.tone ? ` [${l.tone}]` : ''}: ${l.wave}${labels.length ? ` | ${labels.join(', ')}` : ''}`;
}

/** a marker as one body line */
export function markerLine(m: Pick<Marker, 'at' | 'label' | 'tone'>, pad = ''): string {
  return `${pad}marker ${m.at}${m.label ? ` ${quote(m.label)}` : ''}${m.tone ? ` [${m.tone}]` : ''}`;
}

const read = (body: string[]) => {
  const bad = new Set<number>();
  const t = parseTiming(body, {}, (i) => bad.add(i));
  return { t, bad };
};

export function editTiming(body: string[], edit: PartEdit, t: Timing): PartChange | null {
  const li = t.lanes.findIndex((l) => l.id === edit.id);
  const lane = t.lanes[li];
  const mi = t.markers.findIndex((m) => m.id === edit.id);
  const marker = t.markers[mi];
  const pad = (line: number) => ' '.repeat(indentOf(body[line] ?? ''));
  /** the new body with the id of the lane (or marker) now at index `at`, refused when line `check` reads back wrong */
  const done = (
    out: string[],
    at?: { lane?: number; marker?: number },
    check?: (n: Timing) => boolean,
  ): PartChange | null => {
    const { t: n } = read(out);
    if (check && !check(n)) {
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
      const value = edit.value ?? '';
      if (/[\r\n]/.test(value)) {
        return null;
      }
      if (lane) {
        const next = { name: lane.name, tone: lane.tone, wave: lane.wave, labels: lane.labels };
        if (key === 'text') {
          if (!value.trim()) {
            return null;
          }
          next.name = value.trim();
        } else if (key === 'wave') {
          if (/\s/.test(value.trim()) || !value.trim()) {
            return null;
          }
          next.wave = value.trim();
        } else if (key === 'data') {
          next.labels = value
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean);
        } else if (key === 'color') {
          next.tone = value.trim() || undefined;
        } else {
          return null;
        }
        const out = [...body];
        out[lane.line] = laneLine(next, pad(lane.line));
        // a value that would read back as something else, or with a warning, is refused
        return done(out, { lane: li }, (n) => {
          const l = n.lanes[li];
          return (
            !read(out).bad.has(lane.line) &&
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
          next.label = value.trim();
        } else if (key === 'at') {
          const at = Number(value);
          if (!value.trim() || !(at >= 0)) {
            return null;
          }
          next.at = at;
        } else if (key === 'color') {
          next.tone = value.trim() || undefined;
        } else {
          return null;
        }
        const out = [...body];
        out[marker.line] = markerLine(next, pad(marker.line));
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
      const other = t.lanes[j];
      if (!lane || !other) {
        return null;
      }
      const out = [...body];
      [out[lane.line], out[other.line]] = [body[other.line], body[lane.line]];
      return done(out, { lane: j });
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
      const out = [...body];
      out.splice(
        at,
        0,
        laneLine(
          { name: `lane${t.lanes.length + 1}`, wave: '0' + '.'.repeat(steps - 1), labels: [] },
          last ? pad(last.line) : '',
        ),
      );
      return done(out, { lane: t.lanes.length });
    }
  }
}
