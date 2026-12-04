/** Chart edits: the parts an editor lists and the body changes it asks for. */
import type { PanelOption, PanelPart, PartChange, PartEdit } from '../plugin.ts';
import { onlyColor, quote, setLineProp, splitTrailingProps } from '../plugin.ts';
import { freshText } from './mindmap/outline.ts';
import { moveActions, padOf, replaceGroups, splitList } from './shared.ts';
import {
  AXES_RE,
  CHART_TYPES,
  type ChartData,
  HEAD_RE,
  isSeries,
  ITEM_RE,
  NUM_RE,
  parseChart,
  SERIES_RE,
  type SeriesChart,
} from './chart.ts';

const itemId = (k: number) => `i${k + 1}`;

/** an axis label as an `axes:` line writes it */
const axisTok = (s: string) => (/[,"]/.test(s) || s !== s.trim() ? quote(s) : s);

/** the field key of each axis: its label, or `axis N` when that is taken */
function axisKeys(axes: string[]): string[] {
  const seen = new Set(['text', 'color']);
  return axes.map((a, j) => {
    const key = a && !seen.has(a) ? a : `axis ${j + 1}`;
    seen.add(key);
    return key;
  });
}

/** the field key of each value of a series line */
const valueKeys = (c: SeriesChart): string[] => CHART_TYPES[c.type].values?.keys ?? axisKeys(c.axes);

/** what chart `c`'s `axes:` line means: nothing for a plain chart (see ChartType.axesRole) */
const axesRole = (c: ChartData) => (isSeries(c) ? (CHART_TYPES[c.type].axesRole ?? 'categories') : 'none');

/** whether chart `c` has an `axes:` line to edit: series charts, but not gauges and bullets */
const titled = (c: ChartData): c is SeriesChart => axesRole(c) !== 'none';

/** whether chart `c`'s series lines are lists of samples: titled, with no fixed values */
const sampled = (c: ChartData): c is SeriesChart => axesRole(c) === 'title' && !CHART_TYPES[c.type].values;

/** the chart's parts: series charts list their axes first, then every item or series */
export function chartParts(c: ChartData): PanelPart[] {
  const out: PanelPart[] = [];
  const samples = sampled(c);
  const keys = isSeries(c) && !samples ? valueKeys(c) : [];
  if (titled(c)) {
    out.push({
      id: 'axes',
      label: `axes: ${c.axes.join(', ')}`,
      kind: 'axes',
      color: false,
      fields: { axes: 'text' },
      values: { axes: c.axes.map(axisTok).join(', ') },
    });
  }
  const n = c.items.length;
  c.items.forEach((it, k) => {
    const fields: Record<string, PanelOption> = { text: 'text' };
    const values: Record<string, string> = { text: it.label };
    if ('values' in it && samples) {
      // samples are a list of any length, edited as one
      fields.values = 'text';
      values.values = it.values.join(', ');
    } else if ('values' in it) {
      keys.forEach((key, j) => {
        fields[key] = 'number';
        values[key] = it.values[j] === undefined ? '' : String(it.values[j]);
      });
    } else if (CHART_TYPES[c.type].totals) {
      // `=` draws the running total
      fields.value = 'text';
      values.value = it.total ? '=' : String(it.value);
    } else {
      fields.value = 'number';
      values.value = String(it.value);
    }
    out.push({
      id: itemId(k),
      label: it.label,
      kind: (isSeries(c) && CHART_TYPES[c.type].part) || 'item',
      tone: it.tone,
      fields,
      values,
      actions: [...moveActions(k, n), 'remove'],
    });
  });
  return out;
}

/** line `raw` with match groups of `re` replaced, before any trailing `[color]` as the parser reads it */
const rewrite = (
  raw: string,
  re: RegExp,
  subs: Record<number, string> | ((m: RegExpExecArray) => Record<number, string>),
): string | null => replaceGroups(raw, re, subs, (t) => splitTrailingProps(t, onlyColor)[0]);

/** the chart `body` reads as, and how many warnings it reads with */
function reread(body: string[], c: ChartData): [ChartData, number] {
  let warned = 0;
  return [parseChart(body, { type: c.type }, () => warned++), warned];
}

const BASELINE = new WeakMap<string[], number>();

/** how many warnings `body` reads with, counted once per body an edit starts from */
function baseline(body: string[], c: ChartData): number {
  let n = BASELINE.get(body);
  if (n === undefined) {
    n = reread(body, c)[1];
    BASELINE.set(body, n);
  }
  return n;
}

/**
 * the change from `before` to `body`, with the id of the item now on body
 * line `line`; null when it reads back wrong: another shape, more warnings
 * than `before` had, or `check` failing
 */
function done(
  before: string[],
  body: string[],
  c: ChartData,
  line?: number,
  check?: (now: ChartData) => boolean,
): PartChange | null {
  const [now, warned] = reread(body, c);
  if (isSeries(now) !== isSeries(c) || warned > baseline(before, c) || (check && !check(now))) {
    return null;
  }
  if (line === undefined) {
    return { body };
  }
  const k = now.items.findIndex((it) => it.line === line);
  return k < 0 ? null : { body, id: itemId(k) };
}

/** a new label not yet in the chart */
const freshLabel = (c: ChartData, base: string) =>
  freshText(
    c.items.map((it) => it.label),
    base,
  );

/** rewrite the `axes:` line, carrying each series' values over by axis name */
function setAxes(body: string[], c: ChartData, value: string | null): PartChange | null {
  if (!titled(c)) {
    return null;
  }
  const axes = splitList(value ?? '');
  // titles carry no values with them, and may go
  const titles = axesRole(c) === 'title';
  const at = body.findIndex((l) => AXES_RE.test(l.trim()));
  const first = c.items[0]?.line ?? body.length;
  const out = [...body];
  const same = (now: ChartData) => isSeries(now) && now.axes.join('\n') === axes.join('\n');
  if (!axes.length) {
    if (!titles) {
      return null;
    }
    if (at >= 0) {
      out.splice(at, 1);
    }
    return done(body, out, c, undefined, same);
  }
  const line = `axes: ${value!.trim()}`;
  if (at >= 0) {
    out[at] = padOf(body[at]) + line;
  } else {
    out.splice(first, 0, padOf(body[first] ?? '') + line);
  }
  if (titles) {
    return done(body, out, c, undefined, same);
  }
  const shift = at < 0 ? 1 : 0;
  for (const s of c.items) {
    // with no axes line before, the values keep their places
    const vals = axes.map((a, k) => {
      const j = at < 0 ? k : c.axes.indexOf(a);
      return s.values[j] ?? 0;
    });
    const i = s.line + (s.line >= first ? shift : 0);
    const next = rewrite(out[i], SERIES_RE, { 3: vals.join(', ') });
    if (next === null) {
      return null;
    }
    out[i] = next;
  }
  return done(body, out, c, undefined, same);
}

/** set one field of item `k` */
function setField(body: string[], c: ChartData, k: number, key: string, raw: string | null): PartChange | null {
  const it = c.items[k];
  const value = raw?.trim() || null;
  if (key === 'color') {
    const out = [...body];
    out[it.line] = setLineProp(body[it.line], HEAD_RE, 'color', value, onlyColor);
    return done(body, out, c, it.line);
  }
  if (key === 'text') {
    if (!value) {
      return null;
    }
    const re = 'values' in it ? SERIES_RE : ITEM_RE;
    // the bare label first; quoted when it would read back as something else
    for (const tok of [value, quote(value)]) {
      const line = rewrite(body[it.line], re, { 1: tok });
      const out = line === null ? null : body.map((l, i) => (i === it.line ? line : l));
      const r = out && done(body, out, c, it.line, (now) => now.items[k]?.label === value);
      if (r) {
        return r;
      }
    }
    return null;
  }
  if (key === 'values') {
    // a list of samples: numbers only, at least one
    const toks = (value ?? '').split(',').map((t) => t.trim());
    if (!('values' in it) || !sampled(c) || !toks.every((t) => NUM_RE.test(t))) {
      return null;
    }
    const line = rewrite(body[it.line], SERIES_RE, { 3: toks.join(', ') });
    return line === null
      ? null
      : done(
          body,
          body.map((l, i) => (i === it.line ? line : l)),
          c,
          it.line,
        );
  }
  // a value past the ones a line needs (a scatter point's size) drops when cleared
  const vals = isSeries(c) ? CHART_TYPES[c.type].values : undefined;
  const j = isSeries(c) ? valueKeys(c).indexOf(key) : -1;
  const drop = !!vals && !value && j >= vals.min;
  // range and where `=` works are the parser's to judge
  if (!drop && !(value && (NUM_RE.test(value) || value === '='))) {
    return null;
  }
  let line: string | null;
  if ('values' in it) {
    if (j < 0 || j > it.values.length) {
      return null;
    }
    const next = it.values.map(String);
    if (drop) {
      next.length = j;
    } else {
      next[j] = value!;
    }
    line = rewrite(body[it.line], SERIES_RE, { 3: next.join(', ') });
  } else if (key === 'value') {
    line = rewrite(body[it.line], ITEM_RE, { 3: value! });
  } else {
    return null;
  }
  return line === null
    ? null
    : done(
        body,
        body.map((l, i) => (i === it.line ? line : l)),
        c,
        it.line,
      );
}

/**
 * item `k`'s line with its values set to `values`, as a drag drops them;
 * only the numbers that changed are rewritten, the rest keep their spelling
 */
export function setValues(body: string[], c: ChartData, k: number, values: number[]): string[] | null {
  const it = c.items[k];
  if (!it) {
    return null;
  }
  const line =
    'values' in it
      ? rewrite(body[it.line], SERIES_RE, (m) => ({
          3: m[3]
            .split(',')
            .map((tok, j) =>
              values[j] === undefined || values[j] === it.values[j]
                ? tok
                : tok.replace(/\S(?:.*\S)?/, String(values[j])),
            )
            .join(','),
        }))
      : it.total || values[0] === it.value
        ? body[it.line]
        : rewrite(body[it.line], ITEM_RE, { 3: String(values[0]) });
  if (line === null) {
    return null;
  }
  const out = body.map((l, i) => (i === it.line ? line : l));
  return done(body, out, c, it.line) ? out : null;
}

export function editChart(body: string[], edit: PartEdit, c: ChartData): PartChange | null {
  if (edit.op === 'add') {
    if (edit.id !== undefined) {
      return null;
    }
    const last = c.items.at(-1)?.line ?? (isSeries(c) ? body.findIndex((l) => AXES_RE.test(l.trim())) : -1);
    const where = last < 0 ? body.length : last + 1;
    const pad = last < 0 ? '' : padOf(body[last]);
    const info = CHART_TYPES[c.type];
    const n = info.values?.min ?? ((isSeries(c) && c.axes.length) || info.minAxes || 1);
    const vals = info.fresh ?? Array.from({ length: n }, () => 0);
    const line = isSeries(c)
      ? `${freshLabel(c, `New ${info.part}`)}: ${vals.join(', ')}`
      : `${freshLabel(c, 'New item')}: 10`;
    const out = [...body];
    out.splice(where, 0, pad + line);
    return done(body, out, c, where);
  }
  if (edit.id === 'axes') {
    return edit.op === 'set' && edit.key === 'axes' ? setAxes(body, c, edit.value) : null;
  }
  const k = /^i\d+$/.test(edit.id) ? Number(edit.id.slice(1)) - 1 : -1;
  const it = c.items[k];
  if (!it) {
    return null;
  }
  switch (edit.op) {
    case 'set':
      return setField(body, c, k, edit.key, edit.value);
    case 'up':
    case 'down': {
      const other = c.items[edit.op === 'up' ? k - 1 : k + 1];
      if (!other) {
        return null;
      }
      const out = [...body];
      out[it.line] = body[other.line];
      out[other.line] = body[it.line];
      return done(body, out, c, other.line);
    }
    case 'remove': {
      const out = [...body];
      out.splice(it.line, 1);
      return done(body, out, c);
    }
  }
}
