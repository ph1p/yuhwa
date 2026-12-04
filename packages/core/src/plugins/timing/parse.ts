/** Timing body: signal lanes with WaveDrom waves, `---` separators and markers. */
import type { Props } from '../../plugin.ts';
import { onlyColor, parseProps, splitTrailingProps } from '../../plugin.ts';
import { isComment, partId, unquote } from '../shared.ts';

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
  /** how many steps the wave takes */
  steps: number;
  /** the steps that hold a `|` break */
  gaps: number[];
  line: number;
}

export interface Marker {
  id: string;
  at: number;
  label: string;
  tone?: string;
  line: number;
}

/** a lane, or a `---` gap between lanes, in reading order */
export type Row = { kind: 'lane'; lane: Lane } | { kind: 'sep'; line: number };

export interface Timing {
  lanes: Lane[];
  rows: Row[];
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

/** every character a wave may hold */
export const WAVE_CHARS = 'pnPN01lhxz=23456789.|';

const LANE_RE = /^("[^"]*"|[^:[\]"]+?)\s*(?:\[([^\]]*)\])?\s*:\s*(.*)$/;
const MARKER_RE = /^marker\s+(-?\d+(?:\.\d+)?)\s*(.*)$/i;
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
  const push = (p: Piece, merge: boolean) => {
    const last = pieces[pieces.length - 1];
    if (merge && last && last.kind === p.kind && last.to === p.from && p.kind !== 'data') {
      last.to = p.to;
      return;
    }
    pieces.push(p);
  };
  [...wave].forEach((c0, i) => {
    let c = c0;
    if (c === '|') {
      gaps.push(i);
      c = '.';
    } else if (!WAVE_CHARS.includes(c)) {
      if (!bad.includes(c)) {
        bad.push(c);
      }
      c = '.';
    }
    if (c === '.') {
      if (prev === undefined) {
        c = 'x';
      } else if ('pnPN'.includes(prev)) {
        // a clock repeats its period, arrows included
        c = prev;
      } else {
        // anything else runs on
        const last = pieces[pieces.length - 1];
        if (last) {
          last.to = i + 1;
        }
        return;
      }
    }
    prev = c;
    const at = (kind: PieceKind, from: number, to: number, extra: Partial<Piece> = {}) =>
      push({ kind, from, to, ...extra }, extra.arrow === undefined);
    switch (c) {
      case 'p':
      case 'P':
        at('hi', i, i + 0.5, c === 'P' ? { arrow: true } : {});
        at('lo', i + 0.5, i + 1);
        break;
      case 'n':
      case 'N':
        at('lo', i, i + 0.5, c === 'N' ? { arrow: true } : {});
        at('hi', i + 0.5, i + 1);
        break;
      case '0':
      case '1':
        at(c === '0' ? 'lo' : 'hi', i, i + 1);
        break;
      case 'l':
      case 'h': {
        const kind = c === 'l' ? 'lo' : 'hi';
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
        at(c, i, i + 1);
        break;
      default: {
        // `=` and `2`-`9`: a new bus segment
        pieces.push({ kind: 'data', from: i, to: i + 1, label: labels[data], tone: DIGIT_TONES[c] });
        data++;
      }
    }
  });
  return { pieces, gaps, bad, data };
}

export function parseTiming(body: string[], props: Props, warn: (i: number, msg: string) => void): Timing {
  const lanes: Lane[] = [];
  const rows: Row[] = [];
  const markers: Marker[] = [];
  const seen = new Set<string>(['size']);
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    if (SEP_RE.test(line)) {
      rows.push({ kind: 'sep', line: i });
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const mk = core.match(MARKER_RE);
    if (mk) {
      const at = Number(mk[1]);
      if (at < 0) {
        return warn(i, `timing: marker ${mk[1]} is before the first step`);
      }
      markers.push({ id: `m${markers.length + 1}`, at, label: unquote(mk[2].trim()), tone: tail.color, line: i });
      return;
    }
    const m = line.match(LANE_RE);
    if (!m) {
      return warn(i, `timing: cannot read "${line}" (expected "name: wave", "---" or "marker 3 \\"label\\"")`);
    }
    const name = unquote(m[1].trim());
    const rest = m[3].match(/^(\S*)(?:\s+\|\s*(.*))?$/);
    if (!rest) {
      return warn(i, `timing: write the data labels after the wave as "| a, b, c"`);
    }
    const wave = rest[1];
    const labels = rest[2] === undefined ? [] : splitLabels(rest[2]);
    const r = readWave(wave, labels);
    if (r.bad.length) {
      warn(
        i,
        `timing: unknown wave character${r.bad.length > 1 ? 's' : ''} ${r.bad.map((c) => `"${c}"`).join(', ')} in ${name} (use p n P N 0 1 l h x z = 2-9 . |)`,
      );
    }
    if (labels.length > r.data) {
      warn(i, `timing: ${labels.length} labels for ${r.data} data segment${r.data === 1 ? '' : 's'} in ${name}`);
    }
    const id = partId(name, seen, `l${lanes.length + 1}`, /^(l|m)\d+$/);
    const lane: Lane = {
      id,
      name,
      tone: m[2] ? parseProps(m[2]).color : undefined,
      wave,
      labels,
      pieces: r.pieces,
      steps: wave.length,
      gaps: r.gaps,
      line: i,
    };
    lanes.push(lane);
    rows.push({ kind: 'lane', lane });
  });
  const steps = lanes.reduce((n, l) => Math.max(n, l.steps), 0);
  for (const mk of markers) {
    if (mk.at > steps) {
      warn(mk.line, `timing: marker ${mk.at} is past the last step (${steps})`);
    }
  }
  let step = props.step === undefined ? 1 : Number(props.step);
  if (!(step > 0) || step > 10) {
    warn(-1, `timing: "step: ${props.step}" must be a number above 0 and up to 10; using 1`);
    step = 1;
  }
  return {
    lanes,
    rows,
    markers,
    steps,
    step,
    ticks: !/^(hide|false|off|no|none)$/i.test(props.ticks ?? ''),
  };
}

/** `a, "b, c", d` as its labels */
export function splitLabels(s: string): string[] {
  return (s.match(/\s*"(?:[^"\\]|\\.)*"\s*|[^,]+/g) ?? []).map((x) => unquote(x.trim())).filter((x) => x !== '');
}
