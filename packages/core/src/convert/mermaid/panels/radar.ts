/** Mermaid radar-beta to a yuhwa `chart` panel of type radar. */
import { type Converter, oneLine, panel, panelId, splitList } from '../util.ts';
import { axisLabel, chartLabel, readStatements, type TitleState } from './common.ts';

/** `id["Label"]` or `id`, then the rest of the line */
const ENTRY = String.raw`^\s*([\p{L}\p{N}_-]+)(?:\s*\[(\s*"[^"]*"\s*|[^\]]*)\])?\s*`;
const ENTRY_RE = new RegExp(ENTRY, 'u');
/** an entry with its `{values}` */
const CURVE_RE = new RegExp(String.raw`${ENTRY}\{([^}]*)\}\s*,?\s*`, 'u');
const NUM_RE = /^-?\d+(?:\.\d+)?$/;

interface Axis {
  id: string;
  label: string;
}

/** `a["A"], b, c["C"]` → axes */
function readAxes(text: string): Axis[] | undefined {
  const out: Axis[] = [];
  let rest = text;
  while (rest.trim()) {
    const match = rest.match(ENTRY_RE);
    if (!match) {
      return undefined;
    }
    out.push({ id: match[1], label: oneLine(match[2]?.trim() || match[1]) });
    rest = rest.slice(match[0].length).replace(/^,\s*/, '');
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
function readCurves(text: string, line: number): Curve[] | undefined {
  const out: Curve[] = [];
  let rest = text;
  while (rest.trim()) {
    const match = rest.match(CURVE_RE);
    if (!match) {
      return undefined;
    }
    out.push({ label: oneLine(match[2]?.trim() || match[1]), values: splitList(match[3]), line });
    rest = rest.slice(match[0].length);
  }
  return out;
}

const OPTION_RE = /^(showLegend|max|min|graticule|ticks)\s+(\S+)\s*$/;

export const radar: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const axes: Axis[] = [];
  const curves: Curve[] = [];
  const props = ['type: radar'];
  readStatements(lines, ctx, state, (statement) => {
    const text = statement.text;
    let match: RegExpMatchArray | null;
    if ((match = text.match(/^axis\s+(.*)$/))) {
      const list = readAxes(match[1]);
      list?.forEach((axis) => axes.push(axis));
      return !!list;
    }
    if ((match = text.match(/^curve\s+(.*)$/))) {
      const list = readCurves(match[1], statement.line);
      list?.forEach((curve) => curves.push(curve));
      return !!list;
    }
    if ((match = text.match(OPTION_RE))) {
      const [, key, value] = match;
      if (key === 'showLegend') {
        if (value === 'false') {
          props.push('legend: none');
        }
      } else if (key === 'graticule') {
        props.push(`grid: ${value === 'polygon' ? 'polygon' : 'circle'}`);
      } else if (NUM_RE.test(value)) {
        props.push(`${key}: ${value}`);
      } else {
        ctx.warn(statement.line, `${key} expects a number, got "${value}"`);
      }
      return true;
    }
    return false;
  });
  const body: string[] = [];
  if (axes.length) {
    body.push(`axes: ${axes.map((axis) => axisLabel(axis.label)).join(', ')}`);
  }
  const axisIndex = new Map(axes.map((axis, position) => [axis.id, position]));
  for (const curve of curves) {
    let values: string[];
    if (curve.values.some((value) => value.includes(':'))) {
      values = axes.map(() => '0');
      for (const pair of curve.values) {
        const [axisId, value = ''] = pair.split(':').map((part) => part.trim());
        const position = axisIndex.get(axisId);
        if (position === undefined) {
          ctx.warn(curve.line, `curve "${curve.label}": unknown axis "${axisId}" was skipped`);
        } else if (NUM_RE.test(value)) {
          values[position] = value;
        }
      }
    } else {
      values = curve.values.filter((value) => NUM_RE.test(value));
      if (values.length !== curve.values.length) {
        ctx.warn(curve.line, `curve "${curve.label}": values that are not numbers were skipped`);
      }
    }
    if (!values.length) {
      ctx.warn(curve.line, `curve "${curve.label}" has no values and was skipped`);
      continue;
    }
    body.push(`${chartLabel(curve.label)}: ${values.join(', ')}`);
  }
  return panel('chart', panelId(state.title, 'radar'), state.title, props, body);
};
