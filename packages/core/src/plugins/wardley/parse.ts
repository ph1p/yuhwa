/** Wardley map bodies: the OWM / Mermaid wardley-beta statements read into a map. */
import type { Props } from '../../plugin.ts';
import { splitTrailingProps, unquote, words, wordsWithout } from '../../plugin.ts';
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
const NAME = String.raw`("[^"]*"|${wordsWithout(String.raw`"[\]`)})`;
/** a quoted name, or free text that may hold brackets: one group */
const TEXT = String.raw`("[^"]*"|${words()})`;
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
export const NOTE_RE: RegExp = new RegExp(String.raw`^note\s+${TEXT}${AT}\s*$`, 'id');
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
export const FORCE_RE: RegExp = new RegExp(String.raw`^(accelerator|deaccelerator)\s+${TEXT}${AT}\s*$`, 'id');
/** `Custom@0.4`: a stage and where it ends */
const STAGE_RE = new RegExp(String.raw`^(|${words()})\s*@\s*(${NUM})$`);
const EVOLUTION_RE = /^evolution\s+(.+)$/i;
export const LINK_RE: RegExp = new RegExp(
  String.raw`^${TEXT}\s*(->|\+<>|\+<|\+'([^']*)'>|\+>)\s*${TEXT}(\s*\[\s*dashed\s*\])?\s*(?::\s*(.*))?$`,
  'd',
);

/** the props a component's trailing `[ ]` takes: decorators, a color and the label offset */
export const nodeProps = (props: Props): boolean =>
  Object.keys(props).every(
    (key) => key === 'color' || key === 'label' || (DECORATORS as readonly string[]).includes(key),
  );

/** a coordinate from 0 to 1; outside that it is clamped with a warning */
function unit(value: number, what: string, i: number, warn: (i: number, msg: string) => void): number {
  if (!(value >= 0 && value <= 1)) {
    warn(i, `wardley: ${what} ${value} is outside 0 to 1`);
    return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  }
  return value;
}

/** `Genesis -> Custom@0.4 -> Product -> Commodity` */
export function readStages(
  text: string,
  i: number,
  warn: (i: number, msg: string) => void,
): Wardley['stages'] | undefined {
  const parts = text.split('->').map((part) => part.trim());
  if (parts.length < 2) {
    warn(i, 'wardley: evolution needs at least two stages, e.g. "evolution Genesis -> Custom -> Product -> Commodity"');
    return undefined;
  }
  const out = parts.map((part) => {
    const match = part.match(STAGE_RE);
    return { label: unquote(match ? match[1] : part), end: match ? Number(match[2]) : NaN };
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
  const label = (value: string | undefined, fallback: string) =>
    value === undefined ? fallback : value === 'none' ? '' : value;
  return {
    grid: props.grid !== 'hide',
    xLabel: label(props['x-label'], 'Evolution'),
    yLabel: label(props['y-label'], 'Value chain'),
    filled: props.components === 'filled',
  };
}

export function parseWardley(body: string[], warn: (i: number, msg: string) => void, props: Props = {}): Wardley {
  const map: Wardley = {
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

  const addNode = (node: Omit<WNode, 'id'>) => {
    if (map.nodes.some((other) => other.name === node.name)) {
      warn(node.line, `wardley: "${node.name}" is already on the map`);
      return;
    }
    map.nodes.push({ ...node, id: partId(node.name, ids, `c${map.nodes.length + 1}`, /^c\d+$/) });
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
      const decorator = key.toLowerCase() as Decorator;
      if (DECORATORS.includes(decorator)) {
        decorators.push(decorator);
      } else if (key === 'color') {
        tone = value;
      } else if (key === 'label') {
        const offset = value.match(OFFSET_RE);
        if (offset) {
          label = { x: Number(offset[1]), y: Number(offset[2]) };
        } else {
          warn(i, `wardley: label takes an offset in px, e.g. [label: 10 -5], not "${value}"`);
        }
      } else {
        warn(i, `wardley: unknown prop "${key}" (use ${DECORATORS.join(', ')}, a color or label: x y)`);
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
    let match: RegExpMatchArray | null;
    if (pipe && (match = line.match(CHILD_RE))) {
      const parent = map.nodes.find((node) => node.name === pipe!.parent);
      addNode({
        name: unquote(match[1]),
        kind: 'component',
        vis: parent?.vis ?? 0.5,
        evo: unit(Number(match[2]), 'evolution', i, warn),
        line: i,
        pipeline: pipe.parent,
        ...tail(match[3], i),
      });
      return;
    }
    if ((match = line.match(NODE_RE))) {
      const kind = match[1].toLowerCase();
      const extras = tail(match[5], i);
      if (kind === 'market' && !extras.decorators.includes('market')) {
        extras.decorators.unshift('market');
      }
      addNode({
        name: unquote(match[2]),
        kind: kind === 'anchor' ? 'anchor' : 'component',
        vis: unit(Number(match[3]), 'visibility', i, warn),
        evo: unit(Number(match[4]), 'evolution', i, warn),
        line: i,
        ...extras,
      });
      return;
    }
    if ((match = line.match(PIPELINE_RE))) {
      const parent = unquote(match[1]);
      map.pipelines.push({
        parent,
        span:
          match[2] !== undefined
            ? [unit(Number(match[2]), 'evolution', i, warn), unit(Number(match[3]), 'evolution', i, warn)]
            : undefined,
        line: i,
      });
      pipe = match[2] === undefined ? { parent, indent } : undefined;
      return;
    }
    if ((match = line.match(EVOLVE_RE))) {
      map.evolves.push({ id: '', name: unquote(match[1]), evo: unit(Number(match[2]), 'evolution', i, warn), line: i });
      return;
    }
    if ((match = line.match(NOTE_RE))) {
      map.notes.push({
        id: '',
        text: unquote(match[1]),
        vis: unit(Number(match[2]), 'visibility', i, warn),
        evo: unit(Number(match[3]), 'evolution', i, warn),
        line: i,
      });
      return;
    }
    if ((match = line.match(ANNOTATIONS_RE))) {
      map.annotationsAt = [unit(Number(match[1]), 'visibility', i, warn), unit(Number(match[2]), 'evolution', i, warn)];
      return;
    }
    if ((match = line.match(ANNOTATION_RE))) {
      const at = [...match[2].matchAll(PAIR_ALL_RE)].map(
        (pair) =>
          [unit(Number(pair[1]), 'visibility', i, warn), unit(Number(pair[2]), 'evolution', i, warn)] as [
            number,
            number,
          ],
      );
      if (!at.length) {
        warn(i, `wardley: annotation ${match[1]} needs a place, e.g. "annotation ${match[1]} at 0.5 0.5: text"`);
        return;
      }
      map.annotations.push({ n: match[1], at, text: unquote(match[3]), line: i });
      return;
    }
    if ((match = line.match(FORCE_RE))) {
      map.forces.push({
        id: '',
        kind: match[1].toLowerCase() as 'accelerator' | 'deaccelerator',
        text: unquote(match[2]),
        vis: unit(Number(match[3]), 'visibility', i, warn),
        evo: unit(Number(match[4]), 'evolution', i, warn),
        line: i,
      });
      return;
    }
    if ((match = line.match(EVOLUTION_RE))) {
      map.stages = readStages(match[1], i, warn) ?? map.stages;
      map.stagesLine = i;
      map.stagesText = match[1].trim();
      return;
    }
    if (/^(title|size|style)\b/i.test(line)) {
      warn(i, `wardley: "${line.split(/\s/)[0]}" is not part of the body (use the panel title and the size handle)`);
      return;
    }
    if ((match = line.match(LINK_RE))) {
      const op = match[2];
      map.links.push({
        from: unquote(match[1]),
        to: unquote(match[4]),
        dashed: match[5] !== undefined,
        arrow: op === '+<>' ? 'both' : op === '+<' ? 'from' : op.startsWith('+') ? 'to' : 'none',
        label: match[3] ?? (match[6] ? unquote(match[6]) : undefined),
        line: i,
      });
      return;
    }
    warn(
      i,
      `wardley: cannot read "${line}" (expected "component Name at visibility evolution", "A -> B", "evolve Name to 0.8" or "note text at v e")`,
    );
  });

  const known = new Set(map.nodes.map((node) => node.name));
  map.links = map.links.filter((link) => {
    const missing = [link.from, link.to].find((name) => !known.has(name));
    if (missing) {
      warn(link.line, `wardley: link to unknown component "${missing}"`);
    }
    return !missing;
  });
  map.evolves = map.evolves.filter((evolve) => {
    if (!known.has(evolve.name)) {
      warn(evolve.line, `wardley: cannot evolve unknown component "${evolve.name}"`);
    }
    return known.has(evolve.name);
  });
  map.pipelines = map.pipelines.filter((pipeline) => {
    if (!known.has(pipeline.parent)) {
      warn(pipeline.line, `wardley: pipeline for unknown component "${pipeline.parent}"`);
    }
    return known.has(pipeline.parent);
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
  for (const evolve of map.evolves) {
    evolve.id = fresh(`evolve-${map.nodes.find((node) => node.name === evolve.name)!.id}`);
  }
  map.notes.forEach((note, k) => (note.id = fresh(`note${k + 1}`)));
  // not named after the direction, so flipping it keeps the id and its layout offset
  map.forces.forEach((force, k) => (force.id = fresh(`force${k + 1}`)));
  return map;
}
