/** Venn body: one region (a set or an overlap) per line. */
import { isColor, parseProps } from '../../plugin.ts';
import { isComment, partId, unquote } from '../shared.ts';

export interface VSet {
  name: string;
  id: string;
  tone?: string;
  size?: number;
  /** body line of its first own line, if any */
  line?: number;
}

export interface VRegion {
  /** indexes into `sets`, ascending */
  sets: number[];
  texts: string[];
  tone?: string;
  size?: number;
  line?: number;
  /** every body line that names exactly this region */
  lines: number[];
}

export interface Venn {
  sets: VSet[];
  /** overlaps of two or more sets, and the text of every region, in order of first mention */
  regions: VRegion[];
}

export const MAX_SETS = 4;
const NAME = String.raw`(?:"(?:[^"\\]|\\.)*"|[^:"[\],])+?`;
/** a name keeps the blanks around it: a `\s*` beside the comma would backtrack exponentially */
const NAMES = String.raw`${NAME}(?:,${NAME})*`;
/** the `, ` between two names of a region, outside quotes; the group keeps it when splitting */
export const SPLIT_RE: RegExp = /(\s*,\s*)(?=(?:(?:[^"\\]|\\.)*"(?:[^"\\]|\\.)*")*(?:[^"\\]|\\.)*$)/;
export const LINE_RE: RegExp = new RegExp(String.raw`^(${NAMES})(?:\s*\[([^\]]*)\])?\s*(?::(.*))?$`);
export const HEAD_RE: RegExp = new RegExp(String.raw`^(${NAMES})(?:\s*\[([^\]]*)\])?(\s*(?::.*)?)$`);

const keyOf = (sets: number[]) => sets.join('&');

export function parseVenn(
  body: string[],
  _props: Record<string, string>,
  warn: (i: number, msg: string) => void,
): Venn {
  const sets: VSet[] = [];
  const regions: VRegion[] = [];
  const byKey = new Map<string, VRegion>();
  const seen = new Set<string>();
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || isComment(line)) {
      return;
    }
    const match = line.match(LINE_RE);
    if (!match) {
      return warn(i, `venn: cannot read "${line}" (expected "Set: text" or "A, B: text")`);
    }
    const names = match[1]
      .split(SPLIT_RE)
      .filter((_, k) => k % 2 === 0)
      .map(unquote);
    if (names.some((name) => !name)) {
      return warn(i, `venn: a set name is missing in "${line}"`);
    }
    // check before adding any, so a skipped line leaves no set behind
    const fresh = [...new Set(names.filter((name) => !sets.some((set) => set.name === name)))];
    if (sets.length + fresh.length > MAX_SETS) {
      return warn(i, `venn: at most ${MAX_SETS} sets, "${fresh[MAX_SETS - sets.length]}" is skipped`);
    }
    const props = parseProps(match[2]);
    const indexes: number[] = [];
    for (const name of names) {
      let k = sets.findIndex((set) => set.name === name);
      if (k < 0) {
        k = sets.length;
        sets.push({ name, id: partId(name, seen, `s${k + 1}`, /^size$/) });
      }
      if (!indexes.includes(k)) {
        indexes.push(k);
      }
    }
    indexes.sort((a, b) => a - b);
    let tone: string | undefined;
    let size: number | undefined;
    for (const [key, value] of Object.entries(props)) {
      if (key === 'color' && isColor(value)) {
        tone = value;
      } else if (key === 'size' && Number(value) >= 0) {
        size = Number(value);
      } else {
        warn(i, `venn: unknown prop "${key}${value === 'true' ? '' : `: ${value}`}" (use color or size)`);
      }
    }
    const key = keyOf(indexes);
    let region = byKey.get(key);
    if (!region) {
      region = { sets: indexes, texts: [], lines: [] };
      byKey.set(key, region);
      regions.push(region);
    }
    region.line ??= i;
    region.lines.push(i);
    const text = match[3]?.trim();
    if (text) {
      region.texts.push(text);
    }
    if (indexes.length === 1) {
      const set = sets[indexes[0]];
      set.tone = tone ?? set.tone;
      set.size = size ?? set.size;
      set.line ??= i;
    } else {
      region.tone = tone ?? region.tone;
      region.size = size ?? region.size;
    }
  });
  return { sets, regions };
}

/** a set name as written: quoted when it would not read back */
export const setName = (name: string): string =>
  /[:"[\],]|^\s|\s$|^(#|%%|\/\/)/.test(name) ? JSON.stringify(name) : name;

/** an overlap's part id: its sets' ids joined by `+` */
export const regionId = (data: Venn, region: VRegion): string => region.sets.map((k) => data.sets[k].id).join('+');
