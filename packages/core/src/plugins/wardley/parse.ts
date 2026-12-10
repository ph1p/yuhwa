/** Wardley map bodies: the OWM / Mermaid wardley-beta statements read into a map. */
import type { Props } from '../../plugin.ts';
import { splitTrailingProps, unquote } from '../../plugin.ts';
import { partId } from '../shared.ts';

export const DECORATORS = ['build', 'buy', 'outsource', 'market', 'inertia'] as const;
export type Decorator = (typeof DECORATORS)[number];

export interface WNode {
  name: string;
  /** part id: the name in lower case with `-` for spaces, else `c<n>` */
  id: string;
  kind: 'anchor' | 'component';
  /** 0 at the bottom (invisible), 1 at the top (visible to the user) */
  vis: number;
  /** 0 at genesis (left), 1 at commodity (right) */
  evo: number;
  line: number;
  tone?: string;
  decorators: Decorator[];
  /** label offset in px from the default place */
  label?: { x: number; y: number };
  /** the component whose pipeline holds this one */
  pipeline?: string;
}

export interface WLink {
  from: string;
  to: string;
  dashed: boolean;
  /** a flow link draws arrow heads: at the target, the source or both */
  arrow: 'none' | 'to' | 'from' | 'both';
  label?: string;
  line: number;
}

export interface Pipeline {
  parent: string;
  /** the span along evolution, when written as `pipeline Name lo..hi` */
  span?: [number, number];
  line: number;
}

export interface Evolve {
  /** part id of the ghost a drag moves */
  id: string;
  name: string;
  evo: number;
  line: number;
}

export interface Note {
  id: string;
  text: string;
  vis: number;
  evo: number;
  line: number;
}

export interface Force extends Note {
  kind: 'accelerator' | 'deaccelerator';
}

/** what the panel props set: `grid: hide`, `x-label: Maturity`, `y-label: none`, `components: filled` */
export interface WStyle {
  /** the dashed lines between the stages */
  grid: boolean;
  /** the axis titles; empty hides one */
  xLabel: string;
  yLabel: string;
  /** components drawn as filled dots rather than rings */
  filled: boolean;
}

export interface Wardley {
  nodes: WNode[];
  links: WLink[];
  evolves: Evolve[];
  notes: Note[];
  annotations: { n: string; at: [number, number][]; text: string; line: number }[];
  /** where the annotation list goes */
  annotationsAt?: [number, number];
  forces: Force[];
  pipelines: Pipeline[];
  /** the evolution stages, left to right, each ending at `end` (0 to 1) */
  stages: { label: string; end: number }[];
  /** the `evolution` line and its stages as written, when the body has one */
  stagesLine?: number;
  stagesText?: string;
  style: WStyle;
}

/** the classic stages and where they end, as Wardley draws them */
export const STAGES: Wardley['stages'] = [
  { label: 'Genesis', end: 0.174 },
  { label: 'Custom built', end: 0.4 },
  { label: 'Product (+rental)', end: 0.7 },
  { label: 'Commodity (+utility)', end: 1 },
];

// matched against the trimmed line; `d` gives the group spans that edits replace
const NUM = String.raw`-?\d*\.?\d+`;
/** ` at visibility evolution`: two groups */
const AT = String.raw`\s+at\s+(${NUM})(?:\s*,\s*|\s+)(${NUM})`;
const NAME = String.raw`("[^"]*"|[^"[\]]+?)`;
export const NODE_RE: RegExp = new RegExp(
  String.raw`^(anchor|component|market|submap|ecosystem)\s+${NAME}${AT}\s*(.*)$`,
  'id',
);
// one number only: a second one makes it a component of its own
export const CHILD_RE: RegExp = new RegExp(
  String.raw`^component\s+${NAME}\s+at\s+(${NUM})(?![\d.]|\s*,?\s*-?\.?\d)\s*(.*)$`,
  'id',
);
export const PIPELINE_RE: RegExp = new RegExp(
  String.raw`^pipeline\s+${NAME}(?:\s+(${NUM})\s*\.\.\s*(${NUM}))?\s*$`,
  'id',
);
export const EVOLVE_RE: RegExp = new RegExp(String.raw`^evolve\s+${NAME}\s+to\s+(${NUM})\s*$`, 'id');
export const NOTE_RE: RegExp = new RegExp(String.raw`^note\s+("[^"]*"|.+?)${AT}\s*$`, 'id');
const ANNOTATIONS_RE = new RegExp(String.raw`^annotations${AT}\s*$`, 'i');
const PAIR = String.raw`${NUM}\s+${NUM}`;
/** a label offset: `x y` */
const OFFSET_RE = new RegExp(String.raw`^(${NUM})\s+(${NUM})$`);
/** each `x y` pair of an annotation's places */
const PAIR_ALL_RE = new RegExp(String.raw`(${NUM})\s+(${NUM})`, 'g');
export const ANNOTATION_RE: RegExp = new RegExp(
  String.raw`^annotation\s+(\d+)\s+at\s+(${PAIR}(?:\s*,\s*${PAIR})*)\s*:\s*(.*)$`,
  'di',
);
export const FORCE_RE: RegExp = new RegExp(String.raw`^(accelerator|deaccelerator)\s+("[^"]*"|.+?)${AT}\s*$`, 'id');
const EVOLUTION_RE = /^evolution\s+(.+)$/i;
export const LINK_RE: RegExp =
  /^("[^"]*"|.+?)\s*(->|\+<>|\+<|\+'([^']*)'>|\+>)\s*("[^"]*"|.+?)(\s*\[\s*dashed\s*\])?\s*(?::\s*(.*))?$/d;

/** the props a component's trailing `[ ]` takes: decorators, a colour and the label offset */
export const nodeProps = (p: Props): boolean =>
  Object.keys(p).every((k) => k === 'color' || k === 'label' || (DECORATORS as readonly string[]).includes(k));

/** a coordinate from 0 to 1; outside that it is clamped with a warning */
function unit(v: number, what: string, i: number, warn: (i: number, msg: string) => void): number {
  if (!(v >= 0 && v <= 1)) {
    warn(i, `wardley: ${what} ${v} is outside 0 to 1`);
    return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  }
  return v;
}

/** `Genesis -> Custom@0.4 -> Product -> Commodity` */
export function readStages(
  s: string,
  i: number,
  warn: (i: number, msg: string) => void,
): Wardley['stages'] | undefined {
  const parts = s.split(/\s*->\s*/).map((p) => p.trim());
  if (parts.length < 2) {
    warn(i, 'wardley: evolution needs at least two stages, e.g. "evolution Genesis -> Custom -> Product -> Commodity"');
    return undefined;
  }
  const out = parts.map((p) => {
    const m = p.match(/^(.*?)\s*@\s*(-?\d*\.?\d+)$/);
    return { label: unquote(m ? m[1] : p), end: m ? Number(m[2]) : NaN };
  });
  // stages without a width share what is left evenly
  out[out.length - 1].end = Number.isFinite(out[out.length - 1].end) ? out[out.length - 1].end : 1;
  let prev = 0;
  for (let k = 0; k < out.length; k++) {
    if (!Number.isFinite(out[k].end)) {
      let j = k;
      while (!Number.isFinite(out[j].end)) {
        j++;
      }
      out[k].end = prev + (out[j].end - prev) / (j - k + 1);
    }
    if (out[k].end <= prev || out[k].end > 1) {
      warn(i, `wardley: stage "${out[k].label}" must end after the one before it and at most at 1`);
      return undefined;
    }
    prev = out[k].end;
  }
  out[out.length - 1].end = 1;
  return out;
}

/** the header props an editor offers, read into the map's style */
function readStyle(props: Props): WStyle {
  const label = (v: string | undefined, dflt: string) => (v === undefined ? dflt : v === 'none' ? '' : v);
  return {
    grid: props.grid !== 'hide',
    xLabel: label(props['x-label'], 'Evolution'),
    yLabel: label(props['y-label'], 'Value chain'),
    filled: props.components === 'filled',
  };
}

export function parseWardley(body: string[], warn: (i: number, msg: string) => void, props: Props = {}): Wardley {
  const w: Wardley = {
    nodes: [],
    links: [],
    evolves: [],
    notes: [],
    annotations: [],
    forces: [],
    pipelines: [],
    stages: STAGES,
    style: readStyle(props),
  };
  const ids = new Set<string>(['size']);
  let pipe: { parent: string; indent: number } | undefined;

  const addNode = (n: Omit<WNode, 'id'>) => {
    if (w.nodes.some((o) => o.name === n.name)) {
      warn(n.line, `wardley: "${n.name}" is already on the map`);
      return;
    }
    w.nodes.push({ ...n, id: partId(n.name, ids, `c${w.nodes.length + 1}`, /^c\d+$/) });
  };

  /** the trailing `[build, #f59e0b, label: 10 -5]` after the place */
  const tail = (rest: string, i: number) => {
    const [core, props] = splitTrailingProps(rest.trim());
    if (core) {
      warn(i, `wardley: cannot read "${core}" after the place (write props in [ ], e.g. [build, #f59e0b])`);
    }
    const decorators: Decorator[] = [];
    let label: { x: number; y: number } | undefined;
    let tone: string | undefined;
    for (const [key, value] of Object.entries(props)) {
      const d = key.toLowerCase() as Decorator;
      if (DECORATORS.includes(d)) {
        decorators.push(d);
      } else if (key === 'color') {
        tone = value;
      } else if (key === 'label') {
        const m = value.match(OFFSET_RE);
        if (m) {
          label = { x: Number(m[1]), y: Number(m[2]) };
        } else {
          warn(i, `wardley: label takes an offset in px, e.g. [label: 10 -5], not "${value}"`);
        }
      } else {
        warn(i, `wardley: unknown prop "${key}" (use ${DECORATORS.join(', ')}, a colour or label: x y)`);
      }
    }
    return { label, decorators, tone };
  };

  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      return;
    }
    const indent = raw.length - raw.trimStart().length;
    if (pipe && indent <= pipe.indent) {
      pipe = undefined;
    }
    let m: RegExpMatchArray | null;
    if (pipe && (m = line.match(CHILD_RE))) {
      const parent = w.nodes.find((n) => n.name === pipe!.parent);
      addNode({
        name: unquote(m[1]),
        kind: 'component',
        vis: parent?.vis ?? 0.5,
        evo: unit(Number(m[2]), 'evolution', i, warn),
        line: i,
        pipeline: pipe.parent,
        ...tail(m[3], i),
      });
      return;
    }
    if ((m = line.match(NODE_RE))) {
      const kind = m[1].toLowerCase();
      const t = tail(m[5], i);
      if (kind === 'market' && !t.decorators.includes('market')) {
        t.decorators.unshift('market');
      }
      addNode({
        name: unquote(m[2]),
        kind: kind === 'anchor' ? 'anchor' : 'component',
        vis: unit(Number(m[3]), 'visibility', i, warn),
        evo: unit(Number(m[4]), 'evolution', i, warn),
        line: i,
        ...t,
      });
      return;
    }
    if ((m = line.match(PIPELINE_RE))) {
      const parent = unquote(m[1]);
      w.pipelines.push({
        parent,
        span:
          m[2] !== undefined
            ? [unit(Number(m[2]), 'evolution', i, warn), unit(Number(m[3]), 'evolution', i, warn)]
            : undefined,
        line: i,
      });
      pipe = m[2] === undefined ? { parent, indent } : undefined;
      return;
    }
    if ((m = line.match(EVOLVE_RE))) {
      w.evolves.push({ id: '', name: unquote(m[1]), evo: unit(Number(m[2]), 'evolution', i, warn), line: i });
      return;
    }
    if ((m = line.match(NOTE_RE))) {
      w.notes.push({
        id: '',
        text: unquote(m[1]),
        vis: unit(Number(m[2]), 'visibility', i, warn),
        evo: unit(Number(m[3]), 'evolution', i, warn),
        line: i,
      });
      return;
    }
    if ((m = line.match(ANNOTATIONS_RE))) {
      w.annotationsAt = [unit(Number(m[1]), 'visibility', i, warn), unit(Number(m[2]), 'evolution', i, warn)];
      return;
    }
    if ((m = line.match(ANNOTATION_RE))) {
      const at = [...m[2].matchAll(PAIR_ALL_RE)].map(
        (c) =>
          [unit(Number(c[1]), 'visibility', i, warn), unit(Number(c[2]), 'evolution', i, warn)] as [number, number],
      );
      if (!at.length) {
        warn(i, `wardley: annotation ${m[1]} needs a place, e.g. "annotation ${m[1]} at 0.5 0.5: text"`);
        return;
      }
      w.annotations.push({ n: m[1], at, text: unquote(m[3]), line: i });
      return;
    }
    if ((m = line.match(FORCE_RE))) {
      w.forces.push({
        id: '',
        kind: m[1].toLowerCase() as 'accelerator' | 'deaccelerator',
        text: unquote(m[2]),
        vis: unit(Number(m[3]), 'visibility', i, warn),
        evo: unit(Number(m[4]), 'evolution', i, warn),
        line: i,
      });
      return;
    }
    if ((m = line.match(EVOLUTION_RE))) {
      w.stages = readStages(m[1], i, warn) ?? w.stages;
      w.stagesLine = i;
      w.stagesText = m[1].trim();
      return;
    }
    if (/^(title|size|style)\b/i.test(line)) {
      warn(i, `wardley: "${line.split(/\s/)[0]}" is not part of the body (use the panel title and the size handle)`);
      return;
    }
    if ((m = line.match(LINK_RE))) {
      const op = m[2];
      w.links.push({
        from: unquote(m[1]),
        to: unquote(m[4]),
        dashed: m[5] !== undefined,
        arrow: op === '+<>' ? 'both' : op === '+<' ? 'from' : op.startsWith('+') ? 'to' : 'none',
        label: m[3] ?? (m[6] ? unquote(m[6]) : undefined),
        line: i,
      });
      return;
    }
    warn(
      i,
      `wardley: cannot read "${line}" (expected "component Name at visibility evolution", "A -> B", "evolve Name to 0.8" or "note text at v e")`,
    );
  });

  const known = new Set(w.nodes.map((n) => n.name));
  w.links = w.links.filter((l) => {
    const missing = [l.from, l.to].find((n) => !known.has(n));
    if (missing) {
      warn(l.line, `wardley: link to unknown component "${missing}"`);
    }
    return !missing;
  });
  w.evolves = w.evolves.filter((e) => {
    if (!known.has(e.name)) {
      warn(e.line, `wardley: cannot evolve unknown component "${e.name}"`);
    }
    return known.has(e.name);
  });
  w.pipelines = w.pipelines.filter((p) => {
    if (!known.has(p.parent)) {
      warn(p.line, `wardley: pipeline for unknown component "${p.parent}"`);
    }
    return known.has(p.parent);
  });
  // ids for the other draggable things, after the components so a name keeps its id
  const fresh = (base: string) => {
    let id = base;
    for (let k = 2; ids.has(id); k++) {
      id = `${base}-${k}`;
    }
    ids.add(id);
    return id;
  };
  for (const e of w.evolves) {
    e.id = fresh(`evolve-${w.nodes.find((n) => n.name === e.name)!.id}`);
  }
  w.notes.forEach((n, k) => (n.id = fresh(`note${k + 1}`)));
  // not named after the direction, so flipping it keeps the id and its layout offset
  w.forces.forEach((f, k) => (f.id = fresh(`force${k + 1}`)));
  return w;
}
