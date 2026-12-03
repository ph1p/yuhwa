/** Wardley map bodies: the OWM / Mermaid wardley-beta statements read into a map. */
import { onlyColor, splitTrailingProps, unquote } from '../../plugin.ts';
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
  /** the span along evolution, when written as `pipeline Name [lo, hi]` */
  span?: [number, number];
  line: number;
}

export interface Wardley {
  nodes: WNode[];
  links: WLink[];
  evolves: { name: string; evo: number; line: number }[];
  notes: { text: string; vis: number; evo: number; line: number }[];
  annotations: { n: string; at: [number, number][]; text: string; line: number }[];
  /** where the annotation list goes */
  annotationsAt?: [number, number];
  forces: { kind: 'accelerator' | 'deaccelerator'; text: string; vis: number; evo: number; line: number }[];
  pipelines: Pipeline[];
  /** the evolution stages, left to right, each ending at `end` (0 to 1) */
  stages: { label: string; end: number }[];
}

/** the classic stages and where they end, as Wardley draws them */
export const STAGES: Wardley['stages'] = [
  { label: 'Genesis', end: 0.174 },
  { label: 'Custom built', end: 0.4 },
  { label: 'Product (+rental)', end: 0.7 },
  { label: 'Commodity (+utility)', end: 1 },
];

const NUM = String.raw`-?\d*\.?\d+`;
const COORD = String.raw`\[\s*(${NUM})\s*,\s*(${NUM})\s*\]`;
const NAME = String.raw`("[^"]*"|[^"[\]]+?)`;
const NODE_RE = new RegExp(String.raw`^(anchor|component|market|submap|ecosystem)\s+${NAME}\s*${COORD}\s*(.*)$`, 'i');
const CHILD_RE = new RegExp(String.raw`^component\s+${NAME}\s*\[\s*(${NUM})\s*\]\s*(.*)$`, 'i');
const PIPELINE_RE = new RegExp(String.raw`^pipeline\s+${NAME}\s*(?:\[\s*(${NUM})\s*,\s*(${NUM})\s*\])?\s*\{?\s*$`, 'i');
const EVOLVE_RE = new RegExp(String.raw`^evolve\s+${NAME}\s+(${NUM})\s*(?:label\s*${COORD})?\s*$`, 'i');
const NOTE_RE = new RegExp(String.raw`^note\s+("[^"]*"|.+?)\s*${COORD}\s*$`, 'i');
const ANNOTATIONS_RE = new RegExp(String.raw`^annotations\s*${COORD}\s*$`, 'i');
const ANNOTATION_RE = /^annotation\s+(\d+)\s*,?\s*(\[.*\])\s*(.*)$/i;
const FORCE_RE = new RegExp(String.raw`^(accelerator|deaccelerator)\s+("[^"]*"|.+?)\s*${COORD}\s*$`, 'i');
const EVOLUTION_RE = /^evolution\s+(.+)$/i;
const LINK_RE = /^("[^"]*"|.+?)\s*(-\.->|-->|->|\+<>|\+<|\+'([^']*)'>|\+>)\s*("[^"]*"|.+?)\s*(?:;\s*(.*))?$/;
const LABEL_RE = new RegExp(String.raw`label\s*${COORD}`, 'i');

/** a coordinate from 0 to 1; outside that it is clamped with a warning */
function unit(v: number, what: string, i: number, warn: (i: number, msg: string) => void): number {
  if (!(v >= 0 && v <= 1)) {
    warn(i, `wardley: ${what} ${v} is outside 0 to 1`);
    return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  }
  return v;
}

/** `Genesis -> Custom@0.4 -> Product -> Commodity` */
function readStages(s: string, i: number, warn: (i: number, msg: string) => void): Wardley['stages'] | undefined {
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

export function parseWardley(body: string[], warn: (i: number, msg: string) => void): Wardley {
  const w: Wardley = {
    nodes: [],
    links: [],
    evolves: [],
    notes: [],
    annotations: [],
    forces: [],
    pipelines: [],
    stages: STAGES,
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

  /** decorators, `label [x, y]` and a colour after the coordinates */
  const tail = (rest: string, i: number) => {
    const [core, props] = splitTrailingProps(rest.trim(), onlyColor);
    let s = core;
    const lm = s.match(LABEL_RE);
    const label = lm ? { x: Number(lm[1]), y: Number(lm[2]) } : undefined;
    s = s.replace(LABEL_RE, '');
    const decorators: Decorator[] = [];
    for (const m of s.matchAll(/\(\s*([\w-]+)\s*\)/g)) {
      const d = m[1].toLowerCase() as Decorator;
      if (DECORATORS.includes(d)) {
        decorators.push(d);
      } else {
        warn(i, `wardley: unknown decorator "(${m[1]})" (use ${DECORATORS.map((x) => `(${x})`).join(', ')})`);
      }
    }
    s = s.replace(/\(\s*[\w-]+\s*\)/g, '').trim();
    if (s) {
      warn(i, `wardley: cannot read "${s}" after the coordinates`);
    }
    return { label, decorators, tone: props.color };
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
      w.evolves.push({ name: unquote(m[1]), evo: unit(Number(m[2]), 'evolution', i, warn), line: i });
      return;
    }
    if ((m = line.match(NOTE_RE))) {
      w.notes.push({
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
      const at = [...m[2].matchAll(new RegExp(COORD, 'g'))].map(
        (c) =>
          [unit(Number(c[1]), 'visibility', i, warn), unit(Number(c[2]), 'evolution', i, warn)] as [number, number],
      );
      if (!at.length) {
        warn(i, `wardley: annotation ${m[1]} needs a place, e.g. "annotation ${m[1]},[0.5, 0.5] text"`);
        return;
      }
      w.annotations.push({ n: m[1], at, text: unquote(m[3]), line: i });
      return;
    }
    if ((m = line.match(FORCE_RE))) {
      w.forces.push({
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
        dashed: op === '-.->',
        arrow: op === '+<>' ? 'both' : op === '+<' ? 'from' : op.startsWith('+') ? 'to' : 'none',
        label: m[3] ?? (m[5] ? unquote(m[5]) : undefined),
        line: i,
      });
      return;
    }
    warn(
      i,
      `wardley: cannot read "${line}" (expected "component Name [visibility, evolution]", "A -> B", "evolve Name 0.8" or "note text [v, e]")`,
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
  return w;
}
