/** Mermaid radar-beta to a yuhwa `chart` panel of type radar. */
import { type Converter, oneLine, panel, panelId, q, splitList } from '../util.ts';
import { chartLabel, readStatements, type TitleState } from './common.ts';

/** `id["Label"]` or `id`, then the rest of the line */
const ENTRY_RE = /^\s*([\p{L}\p{N}_-]+)\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?\s*/u;
const NUM_RE = /^-?\d+(?:\.\d+)?$/;

interface Axis {
  id: string;
  label: string;
}

/** `a["A"], b, c["C"]` → axes */
function readAxes(s: string): Axis[] | undefined {
  const out: Axis[] = [];
  let rest = s;
  while (rest.trim()) {
    const m = rest.match(ENTRY_RE);
    if (!m) {
      return undefined;
    }
    out.push({ id: m[1], label: m[2] ? oneLine(m[2]) : m[1] });
    rest = rest.slice(m[0].length).replace(/^,\s*/, '');
  }
  return out;
}

interface Curve {
  label: string;
  /** positional values, or `axis: value` pairs */
  values: string[];
  line: number;
}

/** `a["A"]{1, 2}, b{x: 3}` → curves */
function readCurves(s: string, line: number): Curve[] | undefined {
  const out: Curve[] = [];
  let rest = s;
  while (rest.trim()) {
    const m = rest.match(/^\s*([\p{L}\p{N}_-]+)\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?\s*\{([^}]*)\}\s*,?\s*/u);
    if (!m) {
      return undefined;
    }
    out.push({ label: m[2] ? oneLine(m[2]) : m[1], values: splitList(m[3]), line });
    rest = rest.slice(m[0].length);
  }
  return out;
}

const OPTION_RE = /^(showLegend|max|min|graticule|ticks)\s+(\S+)\s*$/;

export const radar: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const axes: Axis[] = [];
  const curves: Curve[] = [];
  const props: string[] = ['type: radar'];
  readStatements(lines, ctx, state, (l) => {
    const t = l.text;
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^axis\s+(.*)$/))) {
      const list = readAxes(m[1]);
      list?.forEach((a) => axes.push(a));
      return !!list;
    }
    if ((m = t.match(/^curve\s+(.*)$/))) {
      const list = readCurves(m[1], l.line);
      list?.forEach((c) => curves.push(c));
      return !!list;
    }
    if ((m = t.match(OPTION_RE))) {
      const [, key, value] = m;
      if (key === 'showLegend') {
        if (value === 'false') {
          props.push('legend: none');
        }
      } else if (key === 'graticule') {
        props.push(`grid: ${value === 'polygon' ? 'polygon' : 'circle'}`);
      } else if (NUM_RE.test(value)) {
        props.push(`${key}: ${value}`);
      } else {
        ctx.warn(l.line, `${key} expects a number, got "${value}"`);
      }
      return true;
    }
    return false;
  });
  const body: string[] = [];
  if (axes.length) {
    body.push(`axes: ${axes.map((a) => (/[,[\]:"]/.test(a.label) ? q(a.label) : a.label)).join(', ')}`);
  }
  const index = new Map(axes.map((a, i) => [a.id, i]));
  for (const c of curves) {
    let values: string[];
    if (c.values.some((v) => v.includes(':'))) {
      values = axes.map(() => '0');
      for (const pair of c.values) {
        const [k, v = ''] = pair.split(':').map((s) => s.trim());
        const i = index.get(k);
        if (i === undefined) {
          ctx.warn(c.line, `curve "${c.label}": unknown axis "${k}" was skipped`);
        } else if (NUM_RE.test(v)) {
          values[i] = v;
        }
      }
    } else {
      values = c.values.filter((v) => NUM_RE.test(v));
      if (values.length !== c.values.length) {
        ctx.warn(c.line, `curve "${c.label}": values that are not numbers were skipped`);
      }
    }
    if (!values.length) {
      ctx.warn(c.line, `curve "${c.label}" has no values and was skipped`);
      continue;
    }
    body.push(`${chartLabel(c.label)}: ${values.join(', ')}`);
  }
  return panel('chart', panelId(state.title, 'radar'), state.title, props, body);
};
