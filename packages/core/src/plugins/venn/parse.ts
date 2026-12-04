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
const NAME = String.raw`(?:"(?:[^"\\]|\\.)*"|[^:"[\]&])+?`;
/** the ` & ` between two names of a region, outside quotes; the group keeps it when splitting */
export const SPLIT_RE: RegExp = /(\s*&\s*)(?=(?:(?:[^"\\]|\\.)*"(?:[^"\\]|\\.)*")*(?:[^"\\]|\\.)*$)/;
export const LINE_RE: RegExp = new RegExp(String.raw`^(${NAME}(?:\s*&\s*${NAME})*)(?:\s*\[([^\]]*)\])?\s*(?::(.*))?$`);
export const HEAD_RE: RegExp = new RegExp(
  String.raw`^(\s*${NAME}(?:\s*&\s*${NAME})*)(?:\s*\[([^\]]*)\])?(\s*(?::.*)?)$`,
);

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
    const m = line.match(LINE_RE);
    if (!m) {
      return warn(i, `venn: cannot read "${line}" (expected "Set: text" or "A & B: text")`);
    }
    const names = m[1]
      .split(SPLIT_RE)
      .filter((_, k) => k % 2 === 0)
      .map(unquote);
    if (names.some((n) => !n)) {
      return warn(i, `venn: a set name is missing in "${line}"`);
    }
    const props = parseProps(m[2]);
    const idx: number[] = [];
    for (const name of names) {
      let k = sets.findIndex((s) => s.name === name);
      if (k < 0) {
        if (sets.length >= MAX_SETS) {
          return warn(i, `venn: at most ${MAX_SETS} sets, "${name}" is skipped`);
        }
        k = sets.length;
        sets.push({ name, id: partId(name, seen, `s${k + 1}`, /^size$/) });
      }
      if (!idx.includes(k)) {
        idx.push(k);
      }
    }
    idx.sort((a, b) => a - b);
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
    const key = keyOf(idx);
    let r = byKey.get(key);
    if (!r) {
      r = { sets: idx, texts: [], lines: [] };
      byKey.set(key, r);
      regions.push(r);
    }
    r.line ??= i;
    r.lines.push(i);
    const text = m[3]?.trim();
    if (text) {
      r.texts.push(text);
    }
    if (idx.length === 1) {
      const s = sets[idx[0]];
      s.tone = tone ?? s.tone;
      s.size = size ?? s.size;
      s.line ??= i;
    } else {
      r.tone = tone ?? r.tone;
      r.size = size ?? r.size;
    }
  });
  return { sets, regions };
}

/** a set name as written: quoted when it would not read back */
export const setName = (name: string): string =>
  /[:"[\]&]|^\s|\s$|^(#|%%|\/\/)/.test(name) ? JSON.stringify(name) : name;

/** an overlap's part id: its sets' ids joined by `+` */
export const regionId = (v: Venn, g: VRegion): string => g.sets.map((k) => v.sets[k].id).join('+');
