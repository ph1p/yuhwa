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

/** a set name as a venn line reads it: quoted when it holds `:`, `,`, brackets or a quote */
const setName = (name: string) => quoteIf(name, /[:,[\]"]|^\s|\s$/);

export const venn: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const sets = new Map<string, Region>();
  const unions: Region[] = [];
  let last: Region | undefined;
  let opacity: string | undefined;
  const setOf = (id: string) => {
    let region = sets.get(id);
    if (!region) {
      region = { ids: [id], texts: [] };
      sets.set(id, region);
    }
    return region;
  };
  const regionOf = (ids: string[]) => {
    if (ids.length === 1) {
      return setOf(ids[0]);
    }
    const key = [...ids].sort().join(',');
    return unions.find((region) => [...region.ids].sort().join(',') === key);
  };

  readStatements(lines, ctx, state, (statement) => {
    const set = statement.text.match(SET_RE);
    if (set) {
      const region = setOf(set[1]);
      region.label = cleanLabel(set[2] ?? set[3] ?? '') || region.label;
      region.size = set[4] ?? region.size;
      last = region;
      return true;
    }
    const union = statement.text.match(UNION_RE);
    if (union) {
      const ids = union[1].split(/\s*,\s*/);
      ids.forEach(setOf);
      let region = regionOf(ids);
      if (!region) {
        region = { ids, texts: [] };
        unions.push(region);
      }
      region.label = cleanLabel(union[2] ?? union[3] ?? '') || region.label;
      region.size = union[4] ?? region.size;
      last = region;
      return true;
    }
    const text = statement.text.match(TEXT_RE);
    if (text) {
      const label = cleanLabel(text[2] ?? text[3] ?? text[4] ?? text[5] ?? text[1] ?? '');
      if (!last) {
        ctx.warn(statement.line, `text "${label}" is not inside a set or union and was skipped`);
      } else if (label) {
        last.texts.push(label);
      }
      return true;
    }
    const style = statement.text.match(STYLE_RE);
    if (style) {
      const ids = style[1].split(/\s*,\s*/);
      // `style a,b …` styles the overlap of a and b
      const target = ids.length > 1 ? regionOf(ids) : setOf(ids[0]);
      for (const decl of style[2].replace(/;$/, '').split(',')) {
        const [rawKey, ...rest] = decl.split(':');
        const key = rawKey.trim();
        const value = rest.join(':').trim();
        if (!key) {
          continue;
        }
        if (key === 'fill' && target) {
          target.color = value;
        } else if (key === 'fill-opacity') {
          opacity = value;
        } else {
          ctx.warnOnce(`style-${key}`, statement.line, `venn style "${key}" is not supported and was skipped`);
        }
      }
      if (!target) {
        ctx.warn(statement.line, `style for "${style[1]}" has no matching union and was skipped`);
      }
      return true;
    }
    return false;
  });

  if (sets.size > 4) {
    ctx.warnOnce('venn-sets', lines[0]?.line ?? 1, 'a yuhwa venn shows at most 4 sets; the rest are skipped');
  }
  const nameOf = (id: string) => setName(sets.get(id)?.label ?? id);
  const props = (region: Region) => {
    const parts = [region.color, region.size !== undefined ? `size: ${region.size}` : undefined].filter(Boolean);
    return parts.length ? ` [${parts.join(', ')}]` : '';
  };
  const body: string[] = [];
  for (const region of sets.values()) {
    const head = nameOf(region.ids[0]);
    const extra = props(region);
    if (extra || !region.texts.length) {
      body.push(`${head}${extra}`);
    }
    body.push(...region.texts.map((text) => `${head}: ${text}`));
  }
  for (const region of unions) {
    const head = region.ids.map(nameOf).join(', ');
    const extra = props(region);
    if (region.label || extra || !region.texts.length) {
      body.push(`${head}${extra}${region.label ? `: ${region.label}` : ''}`);
    }
    body.push(...region.texts.map((text) => `${head}: ${text}`));
  }
  return panel('venn', panelId(state.title, 'venn'), state.title, opacity ? [`opacity: ${opacity}`] : [], body);
};
