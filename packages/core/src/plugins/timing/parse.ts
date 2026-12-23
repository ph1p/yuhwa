/** Timing body: signal lanes with WaveDrom waves, `---` separators and markers. */
import type { Props } from '../../plugin.ts';
import { onlyColor, parseProps, splitTrailingProps, wordsWithout } from '../../plugin.ts';
import { isComment, partId, pick, splitList, unquote } from '../shared.ts';

/** what a stretch of a lane shows: a level, a bus segment, unknown or high impedance */
export type PieceKind = 'lo' | 'hi' | 'z' | 'x' | 'data';

/** a stretch of one lane, in steps (a clock step is two half-step pieces) */
export interface Piece {
  kind: PieceKind;
  from: number;
  to: number;
  /** `l` / `h`: the edge into it is vertical */
  sharp?: boolean;
  /** `P` / `N`: an arrow on the edge into it */
  arrow?: boolean;
  /** a data segment's label */
  label?: string;
  /** a data segment's palette tone (`2`-`9`) */
  tone?: string;
}

export interface Lane {
  id: string;
  name: string;
  tone?: string;
  wave: string;
  labels: string[];
  pieces: Piece[];
  /** the steps that hold a `|` break */
  gaps: number[];
  /** the `---` gaps right above it */
  seps: number;
  line: number;
}

export interface Marker {
  id: string;
  at: number;
  label: string;
  tone?: string;
  line: number;
}

export interface Timing {
  lanes: Lane[];
  /** the `---` gaps below the last lane */
  seps: number;
  markers: Marker[];
  /** the longest wave, in steps */
  steps: number;
  /** step width multiplier */
  step: number;
  ticks: boolean;
}

/** the tone each digit `2`-`9` gives a data segment */
export const DIGIT_TONES: Record<string, string> = {
  '2': 'blue',
  '3': 'amber',
  '4': 'green',
  '5': 'pink',
  '6': 'purple',
  '7': 'teal',
  '8': 'orange',
  '9': 'red',
};

/** the `ticks:` values */
export const TICKS = ['show', 'hide'] as const;

/** every character a wave may hold */
export const WAVE_CHARS = 'pnPN01lhxz=23456789.|';

const LANE_RE = new RegExp(String.raw`^("[^"]*"|${wordsWithout(String.raw`:[\]"`)})(?:\s*\[([^\]]*)\])?\s*:\s*(.*)$`);
const MARKER_RE = /^marker\s+(-?\d+(?:\.\d+)?)\s*(?::\s*(.*))?$/i;
const SEP_RE = /^-{3,}$/;

/** a wave split into pieces; unknown characters go to `bad` and repeat the previous state */
export function readWave(
  wave: string,
  labels: string[],
): { pieces: Piece[]; gaps: number[]; bad: string[]; data: number } {
  const pieces: Piece[] = [];
  const gaps: number[] = [];
  const bad: string[] = [];
  let prev: string | undefined;
  let data = 0;
  const push = (piece: Piece, merge: boolean) => {
    const last = pieces[pieces.length - 1];
    if (merge && last && last.kind === piece.kind && last.to === piece.from && piece.kind !== 'data') {
      last.to = piece.to;
      return;
    }
    pieces.push(piece);
  };
  [...wave].forEach((written, i) => {
    let char = written;
    if (char === '|') {
      gaps.push(i);
      char = '.';
    } else if (!WAVE_CHARS.includes(char)) {
      if (!bad.includes(char)) {
        bad.push(char);
      }
      char = '.';
    }
    if (char === '.') {
      if (prev === undefined) {
        char = 'x';
      } else if ('pnPN'.includes(prev)) {
        // a clock repeats its period, arrows included
        char = prev;
      } else {
        // anything else runs on
        const last = pieces[pieces.length - 1];
        if (last) {
          last.to = i + 1;
        }
        return;
      }
    }
    prev = char;
    const at = (kind: PieceKind, from: number, to: number, extra: Partial<Piece> = {}) =>
      push({ kind, from, to, ...extra }, extra.arrow === undefined);
    switch (char) {
      case 'p':
      case 'P':
        at('hi', i, i + 0.5, char === 'P' ? { arrow: true } : {});
        at('lo', i + 0.5, i + 1);
        break;
      case 'n':
      case 'N':
        at('lo', i, i + 0.5, char === 'N' ? { arrow: true } : {});
        at('hi', i + 0.5, i + 1);
        break;
      case '0':
      case '1':
        at(char === '0' ? 'lo' : 'hi', i, i + 1);
        break;
      case 'l':
      case 'h': {
        const kind = char === 'l' ? 'lo' : 'hi';
        const last = pieces[pieces.length - 1];
        if (last?.kind === kind && last.to === i) {
          last.to = i + 1;
        } else {
          pieces.push({ kind, from: i, to: i + 1, sharp: true });
        }
        break;
      }
      case 'x':
      case 'z':
        at(char, i, i + 1);
        break;
      default: {
        // `=` and `2`-`9`: a new bus segment
        pieces.push({ kind: 'data', from: i, to: i + 1, label: labels[data], tone: DIGIT_TONES[char] });
        data++;
      }
    }
  });
  return { pieces, gaps, bad, data };
}

export function parseTiming(body: string[], props: Props, warn: (i: number, msg: string) => void): Timing {
  const lanes: Lane[] = [];
  const markers: Marker[] = [];
  const seen = new Set<string>(['size']);
  /** `---` lines since the last lane */
  let seps = 0;
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    if (SEP_RE.test(line)) {
      seps++;
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const markerMatch = core.match(MARKER_RE);
    if (markerMatch) {
      const at = Number(markerMatch[1]);
      if (at < 0) {
        return warn(i, `timing: marker ${markerMatch[1]} is before the first step`);
      }
      markers.push({
        id: `m${markers.length + 1}`,
        at,
        label: unquote((markerMatch[2] ?? '').trim()),
        tone: tail.color,
        line: i,
      });
      return;
    }
    const match = line.match(LANE_RE);
    if (!match) {
      return warn(i, `timing: cannot read "${line}" (expected "name: wave", "---" or "marker 3: label")`);
    }
    const name = unquote(match[1].trim());
    const rest = match[3].match(/^(\S*)(?:\s+\|\s*(.*))?$/);
    if (!rest) {
      return warn(i, `timing: write the data labels after the wave as "| a, b, c"`);
    }
    const wave = rest[1];
    const labels = rest[2] === undefined ? [] : splitList(rest[2]);
    const read = readWave(wave, labels);
    if (read.bad.length) {
      warn(
        i,
        `timing: unknown wave character${read.bad.length > 1 ? 's' : ''} ${read.bad.map((char) => `"${char}"`).join(', ')} in ${name} (use p n P N 0 1 l h x z = 2-9 . |)`,
      );
    }
    if (labels.length > read.data) {
      warn(i, `timing: ${labels.length} labels for ${read.data} data segment${read.data === 1 ? '' : 's'} in ${name}`);
    }
    const id = partId(name, seen, `l${lanes.length + 1}`, /^(l|m)\d+$/);
    const lane: Lane = {
      id,
      name,
      tone: match[2] ? parseProps(match[2]).color : undefined,
      wave,
      labels,
      pieces: read.pieces,
      gaps: read.gaps,
      seps,
      line: i,
    };
    seps = 0;
    lanes.push(lane);
  });
  const steps = lanes.reduce((longest, lane) => Math.max(longest, lane.wave.length), 0);
  for (const marker of markers) {
    if (marker.at > steps) {
      warn(marker.line, `timing: marker ${marker.at} is past the last step (${steps})`);
    }
  }
  let step = props.step === undefined ? 1 : Number(props.step);
  if (!(step > 0) || step > 10) {
    warn(-1, `timing: "step: ${props.step}" must be a number above 0 and up to 10; using 1`);
    step = 1;
  }
  return {
    lanes,
    seps,
    markers,
    steps,
    step,
    ticks: pick(props.ticks, TICKS) === 'show',
  };
}
