/** Mermaid `venn-beta` to a yuhwa venn panel. */
import { type Converter, cleanLabel, panel, panelId, quoteIf } from '../util.ts';
import { readStatements, type TitleState } from './common.ts';

const ID = String.raw`[\p{L}\p{N}_.-]+`;
const LABEL = String.raw`(?:\[\s*"([^"]*)"\s*\]|\[([^\]]*)\])`;
const SIZE = String.raw`(?:\s*:\s*(\d+(?:\.\d+)?))`;
const SET_RE = new RegExp(String.raw`^set\s+(${ID})\s*${LABEL}?${SIZE}?\s*$`, 'u');
const UNION_RE = new RegExp(String.raw`^union\s+(${ID}(?:\s*,\s*${ID})+)\s*${LABEL}?${SIZE}?\s*$`, 'u');
const TEXT_RE = new RegExp(String.raw`^text\s+(?:(${ID})\s*${LABEL}|"([^"]*)"|(.+))$`, 'u');
const STYLE_RE = new RegExp(String.raw`^style\s+(${ID}(?:\s*,\s*${ID})*)\s+(.*)$`, 'u');

interface Region {
  /** set ids, as written */
  ids: string[];
  label?: string;
  size?: string;
  color?: string;
  texts: string[];
}

/** a set name as a venn line reads it: quoted when it holds `:`, `&`, brackets or a quote */
const setName = (s: string) => quoteIf(s, /[:&[\]"]|^\s|\s$/);

export const venn: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const sets = new Map<string, Region>();
  const unions: Region[] = [];
  let last: Region | undefined;
  let opacity: string | undefined;
  const setOf = (id: string) => {
    let s = sets.get(id);
    if (!s) {
      s = { ids: [id], texts: [] };
      sets.set(id, s);
    }
    return s;
  };
  const regionOf = (ids: string[]) => {
    if (ids.length === 1) {
      return setOf(ids[0]);
    }
    const key = [...ids].sort().join(',');
    return unions.find((u) => [...u.ids].sort().join(',') === key);
  };

  readStatements(lines, ctx, state, (l) => {
    const set = l.text.match(SET_RE);
    if (set) {
      const s = setOf(set[1]);
      s.label = cleanLabel(set[2] ?? set[3] ?? '') || s.label;
      s.size = set[4] ?? s.size;
      last = s;
      return true;
    }
    const union = l.text.match(UNION_RE);
    if (union) {
      const ids = union[1].split(/\s*,\s*/);
      ids.forEach(setOf);
      let u = regionOf(ids);
      if (!u) {
        u = { ids, texts: [] };
        unions.push(u);
      }
      u.label = cleanLabel(union[2] ?? union[3] ?? '') || u.label;
      u.size = union[4] ?? u.size;
      last = u;
      return true;
    }
    const text = l.text.match(TEXT_RE);
    if (text) {
      const label = cleanLabel(text[2] ?? text[3] ?? text[4] ?? text[5] ?? text[1] ?? '');
      if (!last) {
        ctx.warn(l.line, `text "${label}" is not inside a set or union and was skipped`);
      } else if (label) {
        last.texts.push(label);
      }
      return true;
    }
    const style = l.text.match(STYLE_RE);
    if (style) {
      const ids = style[1].split(/\s*,\s*/);
      // `style a,b …` styles the overlap of a and b
      const target = ids.length > 1 ? regionOf(ids) : setOf(ids[0]);
      for (const decl of style[2].replace(/;$/, '').split(',')) {
        const [k, ...rest] = decl.split(':');
        const key = k.trim();
        const value = rest.join(':').trim();
        if (!key) {
          continue;
        }
        if (key === 'fill' && target) {
          target.color = value;
        } else if (key === 'fill-opacity') {
          opacity = value;
        } else {
          ctx.warnOnce(`style-${key}`, l.line, `venn style "${key}" is not supported and was skipped`);
        }
      }
      if (!target) {
        ctx.warn(l.line, `style for "${style[1]}" has no matching union and was skipped`);
      }
      return true;
    }
    return false;
  });

  if (sets.size > 4) {
    ctx.warnOnce('venn-sets', lines[0]?.line ?? 1, 'a yuhwa venn shows at most 4 sets; the rest are skipped');
  }
  const nameOf = (id: string) => setName(sets.get(id)?.label ?? id);
  const props = (r: Region) => {
    const p = [r.color, r.size !== undefined ? `size: ${r.size}` : undefined].filter(Boolean);
    return p.length ? ` [${p.join(', ')}]` : '';
  };
  const body: string[] = [];
  for (const s of sets.values()) {
    const head = nameOf(s.ids[0]);
    const extra = props(s);
    if (extra || !s.texts.length) {
      body.push(`${head}${extra}`);
    }
    body.push(...s.texts.map((t) => `${head}: ${t}`));
  }
  for (const u of unions) {
    const head = u.ids.map(nameOf).join(' & ');
    const extra = props(u);
    if (u.label || extra || !u.texts.length) {
      body.push(`${head}${extra}${u.label ? `: ${u.label}` : ''}`);
    }
    body.push(...u.texts.map((t) => `${head}: ${t}`));
  }
  return panel('venn', panelId(state.title, 'venn'), state.title, opacity ? [`opacity: ${opacity}`] : [], body);
};
