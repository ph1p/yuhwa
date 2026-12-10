/** What a setting, prop or theme key takes, in values and in words; what a `[...]` block styles. */
import {
  PANELS,
  SETTING_VALUES,
  PANEL_PROP_HELP,
  ENUMS,
  BOOLS,
  NUMBERS,
  COLORS,
  optionKind,
  THEME_KEYS,
  themeNames,
  SHAPES,
  type Diagram,
  type Tok,
} from '../index.ts';
import { colorNames as allColorNames, isSettingThemeKey, themeColorNames } from '../core/theme.ts';
import { parseSpanStyle } from '../core/inline.ts';
import { unexported } from './analysis.ts';

export { SIDES } from '../core/lint.ts';

/** the color names: the built-in ones and those the diagram's themes add with `color NAME: VALUE` */
export function colorNames(d?: Diagram): string[] {
  return allColorNames(themeColorNames(d?.themes));
}

export function settingValues(key: string, d?: Diagram): string[] {
  if (key === 'theme') {
    return themeNames(d?.themes);
  }
  if (key === 'accent') {
    return colorNames(d);
  }
  if (key === 'shape') {
    return SHAPES;
  }
  // a theme key written as a setting takes the values it takes in a theme
  return SETTING_VALUES[key] ?? (isSettingThemeKey(key) ? themeValues(key, d) : []);
}

/** what a `color NAME: VALUE` line of a theme does */
export const COLOR_LINE_INFO =
  'names a color of the theme: color brand: #f97316 (shades 50 to 950 made around it), color ink: slate (a copy), or eleven colors from 50 to 950. Use it like a built-in one: [brand], fill: brand-100';

/** values for a key line of a `theme name extends base` definition */
export function themeValues(key: string, d?: Diagram): string[] {
  if (key === 'series') {
    // series colors: color names drawn in turn
    return colorNames(d);
  }
  const k = THEME_KEYS[key];
  if (!k) {
    return colorNames(d);
  }
  return k.kind === 'color' ? [...(k.values ?? []), ...colorNames(d)] : [...(k.values ?? [])];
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
        return colorNames(d);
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
    return ['true', 'false'];
  }
  if (panel && key === 'theme') {
    return themeNames(d?.themes);
  }
  if (panel && key === 'stroke') {
    return ['none', ...colorNames(d)];
  }
  if (ENUMS[key]) {
    return ENUMS[key];
  }
  if (BOOLS.includes(key)) {
    return ['true', 'false'];
  }
  if (COLORS.includes(key)) {
    return colorNames(d);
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
    return 'a color name or any CSS color (#hex, rgb(), hsl())';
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
  if (COLORS.includes(key)) {
    return 'a color name or any CSS color (#hex, rgb(), hsl())';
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
  // `theme name [keys]`, or the `theme: paper [keys]` setting that tweaks the theme it names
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
