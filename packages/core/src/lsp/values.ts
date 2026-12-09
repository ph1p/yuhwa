/** What a setting, prop or theme key takes, in values and in words; what a `[...]` block styles. */
import {
  PANELS,
  SETTING_VALUES,
  PANEL_PROP_HELP,
  ENUMS,
  BOOLS,
  NUMBERS,
  COLORS,
  TONES,
  optionKind,
  THEME_KEYS,
  themeNames,
  plainThemeNames,
  SHAPES,
  type Diagram,
  type Tok,
} from '../index.ts';
import { parseSpanStyle } from '../core/inline.ts';
import { table } from '../core/guard.ts';
import { unexported } from './analysis.ts';

/** `tone` is the old name of `color`: still read, never offered */
export const DEPRECATED_PROPS: Set<string> = new Set(['tone']);
export { SIDES } from '../core/lint.ts';
export const ARROWS: Record<string, string> = table({
  '-': 'solid line',
  '--': 'dashed line',
  '..': 'dotted line',
  '=': 'thick line',
  '==': 'thick line',
});
export function settingValues(key: string, d?: Diagram): string[] {
  if (key === 'theme') {
    return themeNames(d?.themes);
  }
  if (key === 'accent') {
    return TONES;
  }
  if (key === 'shape') {
    return SHAPES;
  }
  return SETTING_VALUES[key] ?? [];
}

/** values for a key of a `theme name { … }` definition */
export function themeValues(key: string, d: Diagram): string[] {
  if (key === 'base') {
    // a pair as base (`base: auto`) makes the theme follow dark mode too
    return themeNames(d.themes);
  }
  if (key === 'light') {
    return plainThemeNames(d.themes);
  }
  if (key === 'dark') {
    // `dark: true` for a dark theme, or the dark side of a light/dark pair
    return ['true', 'false', ...plainThemeNames(d.themes)];
  }
  const k = THEME_KEYS[key];
  if (!k) {
    return TONES;
  }
  return k.kind === 'color' ? [...(k.values ?? []), ...TONES] : [...(k.values ?? [])];
}

export function propValues(key: string, panel?: string, d?: Diagram): string[] {
  const opt = panel ? PANELS.get(panel)?.options?.[key] : undefined;
  if (opt !== undefined) {
    const o = optionKind(opt);
    switch (o.kind) {
      case 'select':
        return [...o.values];
      case 'flag':
        return ['true', 'false'];
      case 'color':
        return TONES;
      case 'date':
        return ['now'];
      case 'number':
      case 'text':
        return [];
      default:
        return o satisfies never;
    }
  }
  if (panel && key === 'frame') {
    return ['false'];
  }
  if (panel && key === 'theme') {
    return plainThemeNames(d?.themes);
  }
  if (panel && key === 'border') {
    return ['none', ...TONES];
  }
  if (ENUMS[key]) {
    return ENUMS[key];
  }
  if (BOOLS.includes(key)) {
    return ['true', 'false'];
  }
  if (COLORS.includes(key)) {
    return TONES;
  }
  return [];
}

/** The open span spec (`{size: 18, red`) the cursor is typing, if any. */
export function openSpan(before: string): string | undefined {
  const m = before.match(/\{([^{}|"\n]*)$/);
  return m && /^[\w\s,:#.()%-]*$/.test(m[1]) ? m[1] : undefined;
}

/** The span spec (`{…|`) whose keys cover column `ch`, with its offset. */
export function spanAt(line: string, ch: number): { spec: string; at: number } | undefined {
  for (const m of line.matchAll(/\{([^{}|\n]+?)[ ]?\|/g)) {
    const at = m.index! + 1;
    if (ch >= at && ch <= at + m[1].length && parseSpanStyle(m[1])) {
      return { spec: m[1], at };
    }
  }
}

/** the values a panel option takes, in words */
function valuesText(o: ReturnType<typeof optionKind>): string {
  if (o.kind === 'select') {
    return `one of: ${o.values.join(', ')}`;
  }
  if (o.kind === 'flag') {
    return 'true or false';
  }
  if (o.kind === 'number') {
    return 'a number';
  }
  if (o.kind === 'date') {
    return 'a date: YYYY-MM-DD, YYYY-MM, YYYY-Q1 or now';
  }
  if (o.kind === 'color') {
    return 'a palette name or any CSS colour (#hex, rgb(), hsl())';
  }
  return 'text';
}

export function propInfo(key: string, panel?: string): string {
  const kind = panel ? PANELS.get(panel) : undefined;
  const opt = kind?.options?.[key];
  if (opt !== undefined) {
    const help = kind?.help?.[key];
    const values = valuesText(optionKind(opt));
    return help ? `${help}; ${values}` : values;
  }
  if (panel && PANEL_PROP_HELP[key]) {
    return PANEL_PROP_HELP[key];
  }
  if (BOOLS.includes(key)) {
    return 'true or false';
  }
  if (NUMBERS.includes(key)) {
    return 'a number';
  }
  if (ENUMS[key]) {
    return `one of: ${ENUMS[key].join(', ')}`;
  }
  if (DEPRECATED_PROPS.has(key)) {
    return 'old name of `color`';
  }
  if (COLORS.includes(key)) {
    return 'a palette name or any CSS colour (#hex, rgb(), hsl())';
  }
  if (key === 'padding') {
    return '1 to 4 numbers like CSS: all sides, y x, top x bottom, or top right bottom left';
  }
  return 'text';
}

/** what a `[...]` block on this line styles */
export function statementKind(toks: Tok[], props: Tok): string {
  toks = unexported(toks);
  const head = toks[0];
  if (head.kind === 'class') {
    return 'class';
  }
  if (head.value === 'group') {
    return 'group';
  }
  // `theme name [keys]`, or the `theme: auto [keys]` setting that tweaks the theme it names
  if (head.value === 'theme' && (toks[1]?.kind === 'ident' || toks[1]?.value === ':')) {
    return 'theme';
  }
  if (head.kind === 'ident' && PANELS.has(head.value) && toks[toks.length - 1].value === '{') {
    return 'panel:' + head.value;
  }
  let arrow = false;
  for (const t of toks) {
    if (t === props) {
      break;
    }
    if (t.kind === 'arrow') {
      arrow = true;
    } else if (arrow && t.kind === 'punct' && t.value === ':') {
      return 'edge';
    }
  }
  return 'node';
}
