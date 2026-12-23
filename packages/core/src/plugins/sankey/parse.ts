import { onlyColor, splitTrailingProps, words, wordsWithout } from '../../plugin.ts';
import { partId, unquote, isComment } from '../shared.ts';

export interface SNode {
  name: string;
  id: string;
  tone?: string;
  /** body line of its `Name [color]` line, if any */
  line?: number;
}

export interface SLink {
  s: number;
  t: number;
  value: number;
  tone?: string;
  /** body lines of every flow that adds to it, the first one first */
  lines: number[];
}

export interface Sankey {
  nodes: SNode[];
  links: SLink[];
}

export const ALIGNS = ['justify', 'left', 'right', 'center'] as const;
export const LINK_MODES: string[] = ['source', 'target', 'gradient'];
const NUM = String.raw`-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?`;
/** `Source -> Target: value`; the `d` flag gives editors each part's place */
export const FLOW_RE: RegExp = new RegExp(String.raw`^(${words()})\s*-+>\s*(${words()})\s*:\s*(${NUM})\s*$`, 'id');
const NUM_RE = new RegExp(`^${NUM}$`, 'i');
export const NODE_HEAD_RE: RegExp = new RegExp(
  String.raw`^(\s*(?:"(?:[^"\\]|\\.)*"|${wordsWithout(String.raw`"[\]`)}))(?:\s*\[([^\]]*)\])?(\s*)$`,
);
/** larger values would overflow sums and scaling to Infinity */
export const MAX_VALUE = 1e300;

/** one body line read on its own: a flow, a node line, or what is wrong with it */
export type Row =
  | { kind: 'flow'; src: string; dst: string; raw: string; tone?: string; csv: boolean }
  | { kind: 'node'; name: string; tone?: string }
  | { kind: 'bad'; msg: string };

/** a trimmed body line as a row; null for blanks and comments */
export function readRow(line: string): Row | null {
  if (!line || isComment(line)) {
    return null;
  }
  const [core, tail] = splitTrailingProps(line, onlyColor);
  const flow = core.match(FLOW_RE);
  if (flow) {
    return { kind: 'flow', src: unquote(flow[1]), dst: unquote(flow[2]), raw: flow[3], tone: tail.color, csv: false };
  }
  // a whole quoted name is a node, even with a comma in it
  if (core.includes(',') && !/^"(?:[^"\\]|\\.)*"$/.test(core.trim())) {
    const cells = csvFields(core);
    if (cells.length !== 3 || !NUM_RE.test(cells[2])) {
      return { kind: 'bad', msg: `sankey: cannot read "${line}" (expected "source,target,value")` };
    }
    return { kind: 'flow', src: cells[0], dst: cells[1], raw: cells[2], tone: tail.color, csv: true };
  }
  const name = unquote(core);
  if (!name || /\[|\]|->/.test(core)) {
    return {
      kind: 'bad',
      msg: `sankey: cannot read "${line}" (expected "Source -> Target: value" or "Name [color]")`,
    };
  }
  return { kind: 'node', name, tone: tail.color };
}

/** one CSV row: commas split fields, `"…"` quotes them, `""` is a quote inside quotes */
export function csvFields(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"' && !current.trim()) {
      quoted = true;
      current = '';
    } else if (char === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseSankey(
  body: string[],
  _props: Record<string, string>,
  warn: (i: number, msg: string) => void,
): Sankey {
  const nodes: SNode[] = [];
  const byName = new Map<string, number>();
  const seen = new Set<string>();
  const node = (name: string) => {
    let index = byName.get(name);
    if (index === undefined) {
      index = nodes.length;
      byName.set(name, index);
      nodes.push({ name, id: partId(name, seen, `n${index + 1}`, /^(n\d+|size)$/) });
    }
    return index;
  };
  const links: SLink[] = [];
  // targets reachable from each node, to keep the graph free of loops
  const out = new Map<number, Set<number>>();
  const reaches = (from: number, to: number) => {
    const stack = [from];
    const visited = new Set<number>();
    while (stack.length) {
      const current = stack.pop()!;
      if (current === to) {
        return true;
      }
      if (visited.has(current)) {
        continue;
      }
      visited.add(current);
      for (const next of out.get(current) ?? []) {
        stack.push(next);
      }
    }
    return false;
  };
  /** a repeated source and target add to the first flow */
  const byPair = new Map<string, SLink>();
  const addLink = (i: number, src: string, dst: string, raw: string, tone?: string) => {
    const value = Number(raw);
    if (!src || !dst) {
      return warn(i, 'sankey: a flow needs a source and a target');
    }
    if (!(value > 0) || value > MAX_VALUE) {
      return warn(i, `sankey: "${raw.slice(0, 24)}" is not a positive number, flow skipped`);
    }
    const source = node(src);
    const target = node(dst);
    if (source === target || reaches(target, source)) {
      return warn(i, `sankey: "${src} -> ${dst}" would make a loop, flow skipped`);
    }
    const same = byPair.get(`${source}>${target}`);
    if (same) {
      same.value += value;
      same.tone = tone ?? same.tone;
      same.lines.push(i);
      return;
    }
    const link = { s: source, t: target, value, tone, lines: [i] };
    links.push(link);
    byPair.set(`${source}>${target}`, link);
    const targets = out.get(source) ?? new Set<number>();
    targets.add(target);
    out.set(source, targets);
  };
  body.forEach((raw, i) => {
    const row = readRow(raw.trim());
    if (!row) {
      return;
    }
    if (row.kind === 'bad') {
      return warn(i, row.msg);
    }
    if (row.kind === 'flow') {
      return addLink(i, row.src, row.dst, row.raw, row.tone);
    }
    const named = nodes[node(row.name)];
    named.tone = row.tone ?? named.tone;
    named.line ??= i;
  });
  return { nodes, links };
}
