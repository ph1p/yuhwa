import { table } from './guard.ts';
/** Color ramps: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] */
export const RAMPS: Record<string, string[]> = table({
  slate: [
    '#f8fafc',
    '#f1f5f9',
    '#e2e8f0',
    '#cbd5e1',
    '#94a3b8',
    '#64748b',
    '#475569',
    '#334155',
    '#1e293b',
    '#0f172a',
    '#020617',
  ],
  gray: [
    '#fafaf9',
    '#f5f5f4',
    '#e7e5e4',
    '#d6d3d1',
    '#a8a29e',
    '#78716c',
    '#57534e',
    '#44403c',
    '#292524',
    '#1c1917',
    '#0c0a09',
  ],
  red: [
    '#fff1f2',
    '#ffe4e6',
    '#fecdd3',
    '#fda4af',
    '#fb7185',
    '#f43f5e',
    '#e11d48',
    '#be123c',
    '#9f1239',
    '#881337',
    '#4c0519',
  ],
  orange: [
    '#fff7ed',
    '#ffedd5',
    '#fed7aa',
    '#fdba74',
    '#fb923c',
    '#f97316',
    '#ea580c',
    '#c2410c',
    '#9a3412',
    '#7c2d12',
    '#431407',
  ],
  amber: [
    '#fffbeb',
    '#fef3c7',
    '#fde68a',
    '#fcd34d',
    '#fbbf24',
    '#f59e0b',
    '#d97706',
    '#b45309',
    '#92400e',
    '#78350f',
    '#451a03',
  ],
  lime: [
    '#f7fee7',
    '#ecfccb',
    '#d9f99d',
    '#bef264',
    '#a3e635',
    '#84cc16',
    '#65a30d',
    '#4d7c0f',
    '#3f6212',
    '#365314',
    '#1a2e05',
  ],
  green: [
    '#ecfdf5',
    '#d1fae5',
    '#a7f3d0',
    '#6ee7b7',
    '#34d399',
    '#10b981',
    '#059669',
    '#047857',
    '#065f46',
    '#064e3b',
    '#022c22',
  ],
  teal: [
    '#f0fdfa',
    '#ccfbf1',
    '#99f6e4',
    '#5eead4',
    '#2dd4bf',
    '#14b8a6',
    '#0d9488',
    '#0f766e',
    '#115e59',
    '#134e4a',
    '#042f2e',
  ],
  cyan: [
    '#ecfeff',
    '#cffafe',
    '#a5f3fc',
    '#67e8f9',
    '#22d3ee',
    '#06b6d4',
    '#0891b2',
    '#0e7490',
    '#155e75',
    '#164e63',
    '#083344',
  ],
  blue: [
    '#eff6ff',
    '#dbeafe',
    '#bfdbfe',
    '#93c5fd',
    '#60a5fa',
    '#3b82f6',
    '#2563eb',
    '#1d4ed8',
    '#1e40af',
    '#1e3a8a',
    '#172554',
  ],
  indigo: [
    '#eef2ff',
    '#e0e7ff',
    '#c7d2fe',
    '#a5b4fc',
    '#818cf8',
    '#6366f1',
    '#4f46e5',
    '#4338ca',
    '#3730a3',
    '#312e81',
    '#1e1b4b',
  ],
  purple: [
    '#f5f3ff',
    '#ede9fe',
    '#ddd6fe',
    '#c4b5fd',
    '#a78bfa',
    '#8b5cf6',
    '#7c3aed',
    '#6d28d9',
    '#5b21b6',
    '#4c1d95',
    '#2e1065',
  ],
  pink: [
    '#fdf2f8',
    '#fce7f3',
    '#fbcfe8',
    '#f9a8d4',
    '#f472b6',
    '#ec4899',
    '#db2777',
    '#be185d',
    '#9d174d',
    '#831843',
    '#500724',
  ],
});
RAMPS.violet = RAMPS.purple;
RAMPS.rose = RAMPS.red;
RAMPS.emerald = RAMPS.green;
RAMPS.yellow = RAMPS.amber;
RAMPS.grey = RAMPS.gray;
RAMPS.sky = RAMPS.cyan;

/** true for a tone name such as `green` (aliases included) */
export const isTone = (name: string): boolean => Object.hasOwn(RAMPS, name);

export const TONES: string[] = [
  'slate',
  'gray',
  'red',
  'orange',
  'amber',
  'lime',
  'green',
  'teal',
  'cyan',
  'blue',
  'indigo',
  'purple',
  'pink',
];

const LEVEL_INDEX = { 50: 0, 100: 1, 200: 2, 300: 3, 400: 4, 500: 5, 600: 6, 700: 7, 800: 8, 900: 9, 950: 10 } as const;
type Level = keyof typeof LEVEL_INDEX;

export function ramp(tone: string, level: Level): string | undefined {
  return RAMPS[tone]?.[LEVEL_INDEX[level]];
}

/** a color name a theme defines (`color brand: #f97316`): the value as written and its eleven shades, 50 to 950 */
export interface PaletteColor {
  value: string;
  shades: string[];
  /** shades written one by one (`color brand-700: #9a3412`), by level, as written */
  set?: Record<string, string>;
}

/** the color names a theme defines or overrides, on top of the built-in ones (`RAMPS`) */
export type Palette = Record<string, PaletteColor>;

/** the shades of a color name: the theme's own first, then the built-in ones */
export const shadesOf = (name: string, palette?: Palette): string[] | undefined =>
  (palette && Object.hasOwn(palette, name) ? palette[name].shades : undefined) ??
  (isTone(name) ? RAMPS[name] : undefined);

/** how much of the color the lighter shades keep (50 to 400, mixed with white) and the darker ones (600 to 950, mixed with black) */
const TINTS = [0.06, 0.13, 0.27, 0.46, 0.73];
const DARKS = [0.83, 0.68, 0.55, 0.43, 0.25];

/** eleven shades around one color, which becomes shade 500 */
export function shadesAround(hex: string): string[] {
  const base = hex.slice(0, 7);
  return [
    ...TINTS.map((share) => mix(base, '#ffffff', share)),
    base,
    ...DARKS.map((share) => mix(base, '#000000', share)),
  ];
}

/** a color name a theme may define: lowercase words joined by `-`, never ending in a shade level */
export const COLOR_NAME_RE: RegExp = /^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/;

/** the name and level in a `color NAME-LEVEL` theme key, which sets one shade */
export function colorShadeKey(key: string): { name: string; level: Level } | undefined {
  const match = key.match(/^color\s+(\S+)-(50|[1-9]00|950)$/);
  return match && COLOR_NAME_RE.test(match[1]) ? { name: match[1], level: Number(match[2]) as Level } : undefined;
}

/** the name in a `color NAME` theme key */
export const colorKeyName = (key: string): string | undefined => {
  const match = key.match(/^color\s+(\S+)$/);
  return match && COLOR_NAME_RE.test(match[1]) ? match[1] : undefined;
};

/**
 * The shades `color NAME: VALUE` gives: a color name's shades (`orange`,
 * `brand`), shades made around one color (`#f97316`, `tomato`, `blue-600`),
 * or eleven colors written out from 50 to 950.
 */
export function paletteShades(value: string, palette?: Palette): string[] | undefined {
  const written = value.trim();
  const named = shadesOf(written.toLowerCase(), palette);
  if (named) {
    return [...named];
  }
  const one = cssHex(resolveColor(written, { palette }, 500) ?? '');
  if (one) {
    return shadesAround(one);
  }
  const each = written.split(/\s+/).map((word) => cssHex(resolveColor(word, { palette }, 500) ?? ''));
  return each.length === 11 && each.every((hex) => hex !== undefined) ? (each as string[]) : undefined;
}

/** the palette of a theme: its base's, plus the `color NAME: VALUE` keys among `props` */
function readPalette(props: Record<string, string>, base?: Palette) {
  let palette = base;
  const shadeKeys: { name: string; level: Level; value: string }[] = [];
  for (const [key, value] of Object.entries(props)) {
    const shadeKey = colorShadeKey(key);
    if (shadeKey) {
      shadeKeys.push({ ...shadeKey, value: value.trim() });
      continue;
    }
    const name = colorKeyName(key);
    const shades = name && paletteShades(value, palette);
    if (name && shades) {
      palette = { ...palette, [name]: { value: value.trim(), shades } };
    }
  }
  // one shade written by hand replaces the one made for it, after every whole color is known
  for (const { name, level, value } of shadeKeys) {
    const current =
      palette && Object.hasOwn(palette, name)
        ? palette[name]
        : isTone(name)
          ? { value: name, shades: RAMPS[name] }
          : undefined;
    const hex = cssHex(resolveColor(value, { palette }, 500) ?? '');
    if (!current || !hex) {
      continue;
    }
    const shades = [...current.shades];
    shades[LEVEL_INDEX[level]] = hex;
    palette = { ...palette, [name]: { ...current, shades, set: { ...current.set, [level]: value } } };
  }
  return palette;
}

/** the theme keys that write one color name back: `color brand: …` and each shade set by hand */
function paletteKeys(name: string, color: PaletteColor): [string, string][] {
  // a built-in color with only some shades set needs no `color red: red`
  return [
    ...(color.value === name ? [] : [[`color ${name}`, color.value] as [string, string]]),
    ...Object.entries(color.set ?? {}).map(([level, value]): [string, string] => [`color ${name}-${level}`, value]),
  ];
}

/** the color names the themes of a diagram define (`color NAME: …` in any of them) */
export function themeColorNames(themes?: Record<string, Record<string, string>>): Set<string> {
  const names = new Set<string>();
  for (const props of Object.values(themes ?? {})) {
    for (const key of Object.keys(props)) {
      const name = colorKeyName(key);
      if (name) {
        names.add(name);
      }
    }
  }
  return names;
}

/** the color names to offer: the built-in ones, then `own` (a theme's `color NAME` names) */
export const colorNames = (own: Iterable<string> = []): string[] => [...new Set([...TONES, ...own])];

/** `color NAME: VALUE` in a theme body, as lexed tokens: the line that names a theme color */
export const isThemeColorLine = (tokens: readonly { kind: string; value: string }[]): boolean =>
  tokens[0]?.value === 'color' && tokens[1]?.kind === 'ident' && tokens[2]?.value === ':';

/** a color value with a name from `names` (`brand`, `brand-600`) */
export const isNamedColor = (value: string, names: ReadonlySet<string>): boolean => {
  const match = value.toLowerCase().match(/^(.+?)(?:-(\d{2,3}))?$/);
  return !!match && names.has(match[1]) && (!match[2] || match[2] in LEVEL_INDEX);
};

export interface ToneColors {
  fill: string;
  stroke: string;
  text: string;
}

export interface Theme {
  name: string;
  /** a dark theme: keys left out and color names pick dark shades (`mode: dark`) */
  dark: boolean;
  /** the theme drawn in dark mode, when the diagram picks a pair (`theme: paper, midnight`) */
  darkSide?: Theme;
  background: string;
  font: string;
  mono: boolean;
  fontSize: number;
  node: ToneColors & { sub: string };
  group: ToneColors & { dash: string | null };
  /** the box behind every panel (`panel-fill`, `panel-stroke`); none, unless the theme asks for one */
  panel?: { fill: string; stroke: string };
  /**
   * `stroke` draws graph edges; `ink` is the stronger line color of panels
   * (sequence messages). `edge-color` sets both.
   */
  edge: { stroke: string; text: string; labelBg: string; labelStroke?: string; ink: string };
  title: string;
  /** highlight color for `code` spans, sparkbars and chips in card bodies */
  accent: string;
  /** color names the theme defines or overrides (`color brand: #f97316`), on top of the built-in ones */
  palette?: Palette;
  /** color names drawn in turn for chart series, git lanes, sankey, venn and the like (`series:`); unset: the default order */
  series?: string[];
  strokeWidth: number;
  edgeWidth: number;
  radius: number;
  shadow: string | null;
  grid: string | null;
  tone(name: string): ToneColors | undefined;
  groupTone(name: string): ToneColors | undefined;
  edgeTone(name: string): string | undefined;
  /** the specs `tone`, `groupTone` and `edgeTone` were built from (`node-tone`, `group-tone`, `edge-tone`), when known */
  toneSpecs?: ToneSpecs;
}

export const SANS = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
export const SERIF = "ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif";

/**
 * How a theme draws color names (`[blue]`): the shade levels of a node's
 * fill, stroke and text (`50 300 900`), the same for groups, and one level
 * for edges. A slot is a level, a level with an opacity (`950/50`), `none`
 * or a fixed color.
 */
export interface ToneSpecs {
  node: string;
  group: string;
  edge: string;
}

const LIGHT_TONES: ToneSpecs = { node: '50 300 900', group: '50/70 200 700', edge: '500' };
const DARK_TONES: ToneSpecs = { node: '950 600 100', group: '950/50 800 300', edge: '400' };

/** prop words that read as false */
const FALSE_WORDS = ['false', 'no', 'off', '0', 'none'];
const TRUE_WORDS = ['true', 'yes', 'on', '1'];

/** the group border dash each named line style draws */
const GROUP_DASHES: Record<string, string> = { dashed: '6 4', dotted: '1.5 4' };

const TONE_SLOT_RE = /^(\d{2,3})(?:\/(\d{1,3})%?)?$/;

/** a percentage as the two hex digits of an alpha channel */
const alphaHex = (percent: number) =>
  Math.round((Math.min(100, Math.max(0, percent)) * 255) / 100)
    .toString(16)
    .padStart(2, '0');

/** the color one slot of a tone spec takes from the eleven shades of a color name */
type SlotColor = (shades: string[]) => string;

/** one slot of a tone spec, read once; undefined when the slot is not valid */
function readSlot(slot: string): SlotColor | undefined {
  const match = slot.match(TONE_SLOT_RE);
  if (match && Number(match[1]) in LEVEL_INDEX) {
    const level = Number(match[1]) as Level;
    const alpha = match[2] === undefined ? '' : alphaHex(Number(match[2]));
    return (shades) => shades[LEVEL_INDEX[level]] + alpha;
  }
  if (slot === 'none') {
    return () => 'none';
  }
  const color = isColor(slot) ? resolveColor(slot, THEMES.paper, 500) : undefined;
  return color === undefined ? undefined : () => color;
}

/** the slots of a tone spec when each is valid and there are `count` of them */
export function toneSlots(spec: string, count: number): string[] | undefined {
  const slots = spec.trim().split(/\s+/);
  return slots.length === count && slots.every((slot) => readSlot(slot) !== undefined) ? slots : undefined;
}

/** the shades of a color name, or undefined for a word that names none */
type ShadeLookup = (tone: string) => string[] | undefined;
const builtInShades: ShadeLookup = (tone) => shadesOf(tone);

/** the `tone` lookup a `fill stroke text` spec stands for */
export function toneFromSpec(
  spec: string,
  lookup: ShadeLookup = builtInShades,
): (tone: string) => ToneColors | undefined {
  const [fill, stroke, text] = (toneSlots(spec, 3) ?? LIGHT_TONES.node.split(' ')).map((slot) => readSlot(slot)!);
  return (tone) => {
    const shades = lookup(tone);
    return shades && { fill: fill(shades), stroke: stroke(shades), text: text(shades) };
  };
}

/** the `edgeTone` lookup a one-slot spec stands for */
export function edgeToneFromSpec(
  spec: string,
  lookup: ShadeLookup = builtInShades,
): (tone: string) => string | undefined {
  const slot = readSlot(toneSlots(spec, 1)?.[0] ?? LIGHT_TONES.edge)!;
  return (tone) => {
    const shades = lookup(tone);
    return shades && slot(shades);
  };
}

export const THEMES: Record<string, Theme> = table({
  paper: {
    name: 'paper',
    dark: false,
    background: '#fbfaf7',
    font: SANS,
    mono: false,
    fontSize: 14,
    node: { fill: '#ffffff', stroke: '#d9d4c7', text: '#2a2925', sub: '#7a766c' },
    group: { fill: '#f3f1ea', stroke: '#e4e0d4', text: '#7a766c', dash: null },
    edge: { stroke: '#8f8a7e', text: '#55524a', labelBg: '#fbfaf7', ink: '#55524a' },
    title: '#2a2925',
    accent: '#2563eb',
    strokeWidth: 1.25,
    edgeWidth: 1.5,
    radius: 10,
    shadow: 'rgba(60, 50, 30, 0.10)',
    grid: null,
    tone: toneFromSpec(LIGHT_TONES.node),
    groupTone: toneFromSpec(LIGHT_TONES.group),
    edgeTone: edgeToneFromSpec(LIGHT_TONES.edge),
    toneSpecs: LIGHT_TONES,
  },
});

/** every registered theme name: what `theme:`, `extends` and a panel's `theme:` take */
export const THEME_NAMES: string[] = Object.keys(THEMES);

/** the two sides of a theme that follows the reader's color scheme */
export type ColorScheme = 'light' | 'dark';

/** a theme drawn as itself: one side of a pair keeps no dark side of its own */
const alone = (theme: Theme): Theme => (theme.darkSide ? { ...theme, darkSide: undefined } : theme);

/** a theme as plugins hand it in: `edge.ink` defaults to `edge.text` */
export type ThemeInput = Omit<Theme, 'edge'> & { edge: Omit<Theme['edge'], 'ink'> & { ink?: string } };

/** Add a theme (or replace one with the same name). Plugins call this through `use`. */
export function registerTheme(input: ThemeInput): void {
  const theme = input as Theme;
  theme.edge.ink ??= theme.edge.text;
  THEMES[theme.name] = theme;
  if (!THEME_NAMES.includes(theme.name)) {
    THEME_NAMES.push(theme.name);
  }
}

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** CSS named colors, as `name` + 6 hex digits, joined */
const NAMED = new Map(
  (
    'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 ' +
    'black 000000 blanchedalmond ffebcd blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 ' +
    'chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c ' +
    'darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkkhaki bdb76b ' +
    'darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a ' +
    'darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 ' +
    'deeppink ff1493 deepskyblue 00bfff dimgray 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 ' +
    'forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 ' +
    'greenyellow adff2f honeydew f0fff0 hotpink ff69b4 indianred cd5c5c ivory fffff0 khaki f0e68c lavender e6e6fa ' +
    'lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff ' +
    'lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightpink ffb6c1 lightsalmon ffa07a ' +
    'lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightsteelblue b0c4de lightyellow ffffe0 ' +
    'limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd ' +
    'mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a ' +
    'mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 ' +
    'moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orangered ff4500 ' +
    'orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 ' +
    'peachpuff ffdab9 peru cd853f plum dda0dd powderblue b0e0e6 rebeccapurple 663399 rosybrown bc8f8f ' +
    'royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee ' +
    'sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 snow fffafa springgreen 00ff7f ' +
    'steelblue 4682b4 tan d2b48c thistle d8bfd8 tomato ff6347 turquoise 40e0d0 wheat f5deb3 white ffffff ' +
    'whitesmoke f5f5f5 yellowgreen 9acd32'
  )
    .match(/\S+ \S+/g)!
    .map((pair) => pair.split(' ') as [string, string]),
);

const hex2 = (value: number) =>
  Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, '0');

/** `rgb()` / `hsl()` channel: a number, a percentage of `max`, or an angle */
const channel = (value: string, max: number) =>
  value.endsWith('%') ? (parseFloat(value) / 100) * max : parseFloat(value);

/**
 * Any CSS color this library can mix, as `#rrggbb`: `#rgb`, `#rgba`,
 * `#rrggbb(aa)`, `rgb()`/`rgba()`, `hsl()`/`hsla()` (comma or space syntax)
 * and the CSS color names. Color names are not CSS colors: see `isColor`.
 */
export function cssHex(value: string): string | undefined {
  const color = value.trim().toLowerCase();
  const digits = color.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)?.[1];
  if (digits) {
    return (
      '#' +
      (digits.length <= 4
        ? digits
            .slice(0, 3)
            .split('')
            .map((digit) => digit + digit)
            .join('')
        : digits.slice(0, 6))
    );
  }
  const func = color.match(/^(rgba?|hsla?)\(\s*([^)]*)\)$/);
  if (func) {
    const args = func[2].split(/\s*[,/]\s*|\s+/).filter(Boolean);
    if (args.length < 3 || args.slice(0, 3).some((arg) => !Number.isFinite(parseFloat(arg)))) {
      return undefined;
    }
    if (func[1].startsWith('rgb')) {
      return (
        '#' +
        args
          .slice(0, 3)
          .map((arg) => hex2(channel(arg, 255)))
          .join('')
      );
    }
    const hue = (((parseFloat(args[0]) % 360) + 360) % 360) / 360;
    const sat = Math.min(1, channel(args[1], 1) / (args[1].endsWith('%') ? 1 : 100));
    const lig = Math.min(1, channel(args[2], 1) / (args[2].endsWith('%') ? 1 : 100));
    const upper = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    const lower = 2 * lig - upper;
    const hueToChannel = (offset: number) => {
      offset = (offset + 1) % 1;
      return offset < 1 / 6
        ? lower + (upper - lower) * 6 * offset
        : offset < 1 / 2
          ? upper
          : offset < 2 / 3
            ? lower + (upper - lower) * (2 / 3 - offset) * 6
            : lower;
    };
    return '#' + [hue + 1 / 3, hue, hue - 1 / 3].map((shifted) => hex2(hueToChannel(shifted) * 255)).join('');
  }
  const named = NAMED.get(color);
  return named ? '#' + named : undefined;
}

const rgb = (hex: string) => {
  const digits =
    hex.length === 4
      ? hex
          .slice(1)
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
};

/** a dark background: its luminance is under half */
const isDarkHex = (hex: string) => {
  const [red, green, blue] = rgb(hex);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue < 128;
};

/** `color` mixed into `base` by `share` (0..1), both hex */
const mix = (color: string, base: string, share: number) => {
  const baseRgb = rgb(base);
  return (
    '#' +
    rgb(color)
      .map((channelValue, i) => Math.round(channelValue * share + baseRgb[i] * (1 - share)))
      .map((channelValue) => channelValue.toString(16).padStart(2, '0'))
      .join('')
  );
};

/** WCAG relative luminance of a `#rrggbb` color, 0 (black) to 1 (white) */
const luminance = (hex: string) => {
  const [red, green, blue] = rgb(hex).map((value) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** WCAG contrast ratio of two `#rrggbb` colors, 1 to 21 */
const contrast = (first: string, second: string) => {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};

/**
 * `ink` when it reads on `fill`, else a dark or light shade of it that does:
 * a `fill:` set on its own keeps the theme's text color, which a light fill
 * under a dark theme (or a dark fill under a light one) would hide.
 */
export function readableOn(fill: string, ink: string): string {
  const fillHex = cssHex(fill);
  const inkHex = cssHex(ink);
  if (!fillHex || !inkHex || contrast(fillHex, inkHex) >= 3) {
    return ink;
  }
  return isDarkHex(fillHex) ? mix(inkHex, '#ffffff', 0.12) : mix(inkHex, '#000000', 0.18);
}

/** colors for any CSS color (not a color name): a tint of it on the theme background */
function hexTone(css: string, theme: Theme, group: boolean): ToneColors | undefined {
  const hex = cssHex(css);
  if (!hex) {
    return undefined;
  }
  const background = HEX_RE.test(theme.background) ? theme.background : theme.dark ? '#000000' : '#ffffff';
  const tint = theme.dark ? (group ? 0.14 : 0.22) : group ? 0.07 : 0.12;
  return {
    fill: mix(hex, background, tint),
    stroke: hex,
    text: theme.dark ? mix(hex, '#ffffff', 0.45) : mix(hex, '#000000', 0.55),
  };
}

const withHex = new WeakMap<Theme, Theme>();
const customThemes = new WeakMap<Record<string, Record<string, string>>, Map<string, Theme>>();
const pairs = new WeakMap<Theme, WeakMap<Theme, Theme>>();

/** a `true` / `false` prop value: `false`, `no`, `off`, `0` and `none` are false */
export const bool = (value: string | undefined, fallback: boolean): boolean =>
  value === undefined ? fallback : !FALSE_WORDS.includes(value.toLowerCase());

export type LineStyle = 'solid' | 'dashed' | 'dotted';
export const LINE_STYLES: string[] = ['solid', 'dashed', 'dotted'];

/** the group border dash for a line style; `fallback` when no style is set */
export const groupDash = (style: string | undefined, fallback: string | null): string | null =>
  style === 'solid' ? null : style && Object.hasOwn(GROUP_DASHES, style) ? GROUP_DASHES[style] : fallback;

const FONT_KEYWORDS: Record<string, string> = { sans: SANS, serif: SERIF, mono: MONO };
const GENERIC_FONT =
  /^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-(serif|sans-serif|monospace|rounded))$/i;

/** whether `family` is a CSS generic family such as `serif` or `system-ui` */
export const isGenericFont = (family: string): boolean => GENERIC_FONT.test(family);

/** the family names of a CSS font stack, unquoted */
export const fontFamilies = (stack: string): string[] =>
  stack
    .split(',')
    .map((family) => family.trim().replace(/^(['"])(.*)\1$/, '$2'))
    .filter(Boolean);

/** a CSS font stack, and whether its first font is monospace */
export interface FontStack {
  font: string;
  mono: boolean;
}

/**
 * a font setting as a CSS font stack: a family name or a fallback list such
 * as `Lora, Georgia, serif`. `sans`, `serif` and `mono` expand to their
 * stacks; a list that ends without a generic family gets one that matches
 * the first font
 */
export function fontStack(font: string): FontStack {
  const names = font
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const first = fontFamilies(font)[0] ?? 'sans';
  const mono = first === 'mono' || /mono|code|courier/i.test(first);
  // a keyword's stack may repeat fonts the list already names: keep the first of each
  const stack = [
    ...new Set(names.flatMap((name) => (FONT_KEYWORDS[name] ?? name).split(',').map((part) => part.trim()))),
  ];
  const last = names.at(-1) ?? '';
  if (!FONT_KEYWORDS[last] && !isGenericFont(last)) {
    stack.push(mono ? 'ui-monospace, monospace' : 'ui-sans-serif, system-ui, sans-serif');
  }
  return { font: stack.join(', '), mono };
}

/**
 * An element's or a span's `font` as a stack: `sans`, `serif`, `mono` or font
 * names. Undefined when unset, or when it holds more than names, quotes and commas.
 */
export function textFamily(value: string | undefined): FontStack | undefined {
  if (!value || !/^[\w\s'",.-]+$/.test(value)) {
    return undefined;
  }
  let stack = FAMILIES.get(value);
  if (!stack) {
    FAMILIES.set(value, (stack = fontStack(value)));
  }
  return stack;
}
// a diagram uses a handful of font values; each is read once per element per render
const FAMILIES = new Map<string, FontStack>();

/**
 * A key of a theme definition (`theme name extends paper`): what it sets, the kind of value it
 * takes, and the words it offers besides colors (`none`) or instead of them.
 */
export interface ThemeKey {
  info: string;
  kind: 'color' | 'number' | 'word' | 'tone';
  values?: readonly string[];
}

/**
 * The keys a theme definition (or `createTheme`) takes. Colors take
 * color names (`slate-800`) or any CSS color.
 */
export const THEME_KEYS: Record<string, ThemeKey> = table({
  mode: {
    info: "light or dark: keys left out and color names such as [blue] get shades for it. Defaults to what the background color is, else the base's",
    kind: 'word',
    values: ['light', 'dark'],
  },
  background: { info: 'page color, or none', kind: 'color', values: ['none'] },
  font: { info: 'font family; a name with "mono" in it switches to monospace', kind: 'word', values: ['sans', 'mono'] },
  'font-size': { info: 'base text size in px', kind: 'number' },
  'node-fill': { info: 'box fill', kind: 'color' },
  'node-stroke': { info: 'box border', kind: 'color' },
  'node-text': { info: 'box label', kind: 'color' },
  'node-sub': { info: 'second line of a box (sub:)', kind: 'color' },
  'group-fill': { info: 'group background', kind: 'color', values: ['none'] },
  'group-stroke': { info: 'group border', kind: 'color' },
  'group-text': { info: 'group label', kind: 'color' },
  'group-border': {
    info: 'group border style: solid, dashed, dotted or a dash pattern such as 4 4',
    kind: 'word',
    values: LINE_STYLES,
  },
  'panel-fill': {
    info: 'box behind every panel (chart, git, sequence, …); none by default, so panels sit on the page',
    kind: 'color',
    values: ['none'],
  },
  'panel-stroke': { info: 'border of every panel box, or none (the default)', kind: 'color', values: ['none'] },
  'edge-color': { info: 'lines', kind: 'color' },
  'edge-text': { info: 'edge labels and panel ink', kind: 'color' },
  'label-fill': { info: 'background behind edge labels', kind: 'color' },
  'label-stroke': { info: 'border around edge labels, or none', kind: 'color', values: ['none'] },
  'title-color': { info: 'title and panel headings', kind: 'color' },
  accent: { info: 'code spans, chips and highlights', kind: 'color' },
  series: {
    info: 'colors in turn for chart series, git lanes, sankey, venn, treemap and journey: names or hex, such as blue, teal, #f59e0b',
    kind: 'word',
  },
  radius: { info: 'corner radius in px', kind: 'number' },
  'stroke-width': { info: 'box border width', kind: 'number' },
  'edge-width': { info: 'line width', kind: 'number' },
  shadow: { info: 'box shadow color, or true or false', kind: 'color', values: ['true', 'false', 'none'] },
  grid: { info: 'background grid color, or true or false', kind: 'color', values: ['true', 'false', 'none'] },
  'node-tone': {
    info: 'how [blue] colors a box: shade levels of fill, stroke and text, e.g. 50 300 900; 950/50 adds 50% opacity',
    kind: 'tone',
    values: [LIGHT_TONES.node, DARK_TONES.node],
  },
  'group-tone': {
    info: 'how [blue] colors a group: shade levels of fill, stroke and text, e.g. 50/70 200 700',
    kind: 'tone',
    values: [LIGHT_TONES.group, DARK_TONES.group],
  },
  'edge-tone': {
    info: 'how [blue] colors a line: one shade level, e.g. 500',
    kind: 'tone',
    values: [LIGHT_TONES.edge, DARK_TONES.edge],
  },
});

/** how many slots a tone key takes, as many as its default spec: fill, stroke and text, or one for edges */
export const toneSlotCount = (key: string): number => THEME_KEYS[key].values![0].split(' ').length;

/** the colors chart series and git branches take in turn */
export const SERIES_PALETTE: string[] = [
  'blue',
  'purple',
  'teal',
  'amber',
  'pink',
  'lime',
  'orange',
  'cyan',
  'indigo',
  'red',
  'green',
];

/** series `index`'s own tone, else the theme's `series:` (or the default order) in turn */
export const seriesTone = (theme: Pick<Theme, 'series'>, index: number, tone?: string): string => {
  const series = theme.series?.length ? theme.series : SERIES_PALETTE;
  return tone ?? series[index % series.length];
};

/** the words of a `series:` value, split on spaces or commas */
export const seriesWords = (value: string): string[] => value.split(/[\s,]+/).filter(Boolean);

/** `series: blue, teal, #f59e0b`: the colors in it, or nothing when it names none */
function seriesOf(value: string | undefined, palette?: Palette) {
  const own = new Set(Object.keys(palette ?? {}));
  const names =
    value === undefined ? [] : seriesWords(value).filter((word) => isColor(word) || isNamedColor(word, own));
  return names.length ? names : undefined;
}

const DASH_RE = /^\d+(?:\.\d+)?(?:[\s,]+\d+(?:\.\d+)?)+$/;

/**
 * Build a theme from flat `key: value` props (see `THEME_KEYS`) on top of a
 * base theme. Keys left out keep the base's value; color names in nodes
 * and groups (`[blue]`) follow `mode`.
 *
 * ```ts
 * use({ name: 'brand', themes: [createTheme('brand', { base: 'midnight', accent: '#ff5a1f' })] });
 * ```
 */
export function createTheme(name: string, props: Record<string, string>, base?: Theme, darkSide?: Theme): Theme {
  const baseTheme = base ?? THEMES[props.base] ?? THEMES.paper;
  const mode = props.mode?.trim().toLowerCase();
  // light or dark: `mode:`, else what the background color is, else the base's
  const backgroundHex = cssHex(props.background ?? '');
  const dark =
    mode === 'dark' || mode === 'light' ? mode === 'dark' : backgroundHex ? isDarkHex(backgroundHex) : baseTheme.dark;
  const palette = readPalette(props, baseTheme.palette);
  const colorOf = (key: string, light: Level, darkLevel: Level) =>
    resolveColor(props[key], { palette }, dark ? darkLevel : light);
  const numberOf = (key: string, fallback: number) => {
    const value = parseFloat(props[key]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const off = (key: string) => !bool(props[key], true);
  /** grid or shadow: off, `true` (the base's, else `fallback`), a color, else the base's */
  const onOff = (key: 'grid' | 'shadow', fallback: string, inherited: string | null) =>
    off(key)
      ? null
      : TRUE_WORDS.includes(props[key]?.trim().toLowerCase() ?? '')
        ? (baseTheme[key] ?? fallback)
        : (colorOf(key, 200, key === 'grid' ? 800 : 950) ?? inherited);
  const transparent = props.background?.trim() === 'transparent';
  const background =
    off('background') || transparent ? 'none' : (colorOf('background', 50, 950) ?? baseTheme.background);
  const edgeText = colorOf('edge-text', 700, 300) ?? baseTheme.edge.text;
  const flip = dark !== baseTheme.dark;
  const font = props.font?.trim();
  const stack = font ? fontStack(font) : { font: baseTheme.font, mono: baseTheme.mono };
  return {
    name,
    dark,
    background,
    font: stack.font,
    mono: stack.mono,
    fontSize: numberOf('font-size', baseTheme.fontSize),
    node: {
      fill: colorOf('node-fill', 50, 900) ?? baseTheme.node.fill,
      stroke: colorOf('node-stroke', 300, 600) ?? baseTheme.node.stroke,
      text: colorOf('node-text', 900, 100) ?? baseTheme.node.text,
      sub: colorOf('node-sub', 500, 400) ?? baseTheme.node.sub,
    },
    group: {
      fill: off('group-fill') ? 'none' : (colorOf('group-fill', 50, 950) ?? baseTheme.group.fill),
      stroke: colorOf('group-stroke', 200, 800) ?? baseTheme.group.stroke,
      text: colorOf('group-text', 700, 300) ?? baseTheme.group.text,
      dash: DASH_RE.test(props['group-border']?.trim() ?? '')
        ? props['group-border'].trim().replace(/[\s,]+/g, ' ')
        : groupDash(props['group-border'], baseTheme.group.dash),
    },
    panel: {
      fill: off('panel-fill') ? 'none' : (colorOf('panel-fill', 50, 950) ?? baseTheme.panel?.fill ?? 'none'),
      stroke: off('panel-stroke') ? 'none' : (colorOf('panel-stroke', 200, 800) ?? baseTheme.panel?.stroke ?? 'none'),
    },
    edge: {
      stroke: colorOf('edge-color', 500, 400) ?? baseTheme.edge.stroke,
      text: edgeText,
      labelBg:
        colorOf('label-fill', 50, 950) ??
        (baseTheme.edge.labelBg === baseTheme.background || props.background ? background : baseTheme.edge.labelBg),
      labelStroke: off('label-stroke') ? undefined : (colorOf('label-stroke', 700, 300) ?? baseTheme.edge.labelStroke),
      ink: props['edge-text'] ? edgeText : (colorOf('edge-color', 600, 300) ?? baseTheme.edge.ink),
    },
    title: colorOf('title-color', 900, 100) ?? baseTheme.title,
    accent: colorOf('accent', 600, 400) ?? baseTheme.accent,
    series: seriesOf(props.series, palette) ?? baseTheme.series,
    strokeWidth: numberOf('stroke-width', baseTheme.strokeWidth),
    edgeWidth: numberOf('edge-width', baseTheme.edgeWidth),
    radius: numberOf('radius', baseTheme.radius),
    shadow: onOff(
      'shadow',
      dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(15, 23, 42, 0.12)',
      // a base without a shadow keeps none when the mode flips
      flip && baseTheme.shadow ? (dark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.10)') : baseTheme.shadow,
    ),
    grid: onOff('grid', dark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)', baseTheme.grid),
    ...themeTones(props, baseTheme, flip ? (dark ? DARK_TONES : LIGHT_TONES) : undefined, palette, dark),
    palette,
    darkSide: darkSide && alone(darkSide),
  };
}

/**
 * The palette lookups of a theme built on `base`: from its own tone keys,
 * else the light or dark defaults when it flips `dark`, else the base's.
 */
function themeTones(
  props: Record<string, string>,
  base: Theme,
  flipped: ToneSpecs | undefined,
  palette: Palette | undefined,
  dark: boolean,
): Pick<Theme, 'tone' | 'groupTone' | 'edgeTone' | 'toneSpecs'> {
  const own = (key: string) => toneSlots(props[key] ?? '', toneSlotCount(key))?.join(' ');
  const node = own('node-tone') ?? flipped?.node;
  const group = own('group-tone') ?? flipped?.group;
  const edge = own('edge-tone') ?? flipped?.edge;
  const specs = {
    node: node ?? base.toneSpecs?.node,
    group: group ?? base.toneSpecs?.group,
    edge: edge ?? base.toneSpecs?.edge,
  };
  // the theme's own color names go through its specs; a base drawn without specs keeps its lookup for the rest
  const lookup: ShadeLookup = (tone) => shadesOf(tone, palette);
  const defaults = dark ? DARK_TONES : LIGHT_TONES;
  const ownName = (tone: string) => !!palette && Object.hasOwn(palette, tone);
  const either = <T>(
    fromSpec: (tone: string) => T | undefined,
    inherited: (tone: string) => T | undefined,
    spec?: string,
  ) => (spec ? fromSpec : (tone: string) => (ownName(tone) ? fromSpec(tone) : inherited(tone)));
  return {
    tone: either(toneFromSpec(specs.node ?? defaults.node, lookup), base.tone, specs.node),
    groupTone: either(toneFromSpec(specs.group ?? defaults.group, lookup), base.groupTone, specs.group),
    edgeTone: either(edgeToneFromSpec(specs.edge ?? defaults.edge, lookup), base.edgeTone, specs.edge),
    toneSpecs: specs.node && specs.group && specs.edge ? (specs as ToneSpecs) : undefined,
  };
}

/** a font stack as the shortest `font:` value that gives it back */
const fontKey = (font: string) => Object.entries(FONT_KEYWORDS).find(([, stack]) => stack === font)?.[0] ?? font;

/** a group dash as a `group-border:` value */
const dashKey = (dash: string | null) =>
  dash === null ? 'solid' : (Object.keys(GROUP_DASHES).find((style) => GROUP_DASHES[style] === dash) ?? dash);

/**
 * Every key of a theme as flat `key: value` props (see `THEME_KEYS`): what a
 * theme definition needs to draw it from scratch. Built-in themes
 * give their whole definition, so they can be copied and changed like your
 * own. The tone keys are left out for a plugin theme that draws palette
 * colors with its own functions.
 */
export function themeKeys(theme: Theme): Record<string, string> {
  const keys: Record<string, string> = {
    mode: theme.dark ? 'dark' : 'light',
    background: theme.background,
    font: fontKey(theme.font),
    'font-size': String(theme.fontSize),
    'node-fill': theme.node.fill,
    'node-stroke': theme.node.stroke,
    'node-text': theme.node.text,
    'node-sub': theme.node.sub,
    'group-fill': theme.group.fill,
    'group-stroke': theme.group.stroke,
    'group-text': theme.group.text,
    'group-border': dashKey(theme.group.dash),
    'panel-fill': theme.panel?.fill ?? 'none',
    'panel-stroke': theme.panel?.stroke ?? 'none',
    'edge-color': theme.edge.stroke,
    'edge-text': theme.edge.text,
    'label-fill': theme.edge.labelBg,
    'label-stroke': theme.edge.labelStroke ?? 'none',
    'title-color': theme.title,
    accent: theme.accent,
    radius: String(theme.radius),
    'stroke-width': String(theme.strokeWidth),
    'edge-width': String(theme.edgeWidth),
    shadow: theme.shadow ?? 'none',
    grid: theme.grid ?? 'none',
  };
  if (theme.series) {
    keys.series = theme.series.join(', ');
  }
  if (theme.toneSpecs) {
    keys['node-tone'] = theme.toneSpecs.node;
    keys['group-tone'] = theme.toneSpecs.group;
    keys['edge-tone'] = theme.toneSpecs.edge;
  }
  for (const [name, color] of Object.entries(theme.palette ?? {})) {
    Object.assign(keys, Object.fromEntries(paletteKeys(name, color)));
  }
  return keys;
}

/**
 * A theme the diagram defines (`theme name extends paper`), built on its base. The
 * base may be another theme of the same diagram; cycles fall back to paper.
 */
function customTheme(name: string, custom: Record<string, Record<string, string>>, seen: string[] = []): Theme {
  const props = custom[name];
  // `theme midnight [accent: red]` tweaks the built-in midnight
  const baseName = props.base?.trim() || (THEMES[name] ? name : 'paper');
  const base = baseName === name ? THEMES[name] : namedTheme(baseName, custom, [...seen, name]);
  // a base is one theme: a pair starts from its light side
  return createTheme(name, props, alone(base ?? THEMES.paper));
}

/** a theme by name: the diagram's own or a registered one; paper when unknown or circular */
function namedTheme(name: string, custom: Record<string, Record<string, string>>, seen: string[]): Theme {
  if (seen.includes(name)) {
    return THEMES.paper;
  }
  if (custom[name]) {
    return customTheme(name, custom, seen);
  }
  return THEMES[name] ?? THEMES.paper;
}

/** the theme names a diagram can use: built-in and registered ones, plus its own */
export const themeNames = (custom?: Record<string, unknown>): string[] => [
  ...new Set([...THEME_NAMES, ...Object.keys(custom ?? {})]),
];

/** what a diagram without a theme draws where the page has a dark mode */
export const DEFAULT_PAIR = 'paper, midnight';

/**
 * The two names of a `theme:` value: `sepia, ocean` draws sepia in light mode
 * and ocean in dark mode; a single name draws that theme in both.
 */
export function themePair(value: string): string[] {
  const [light, dark] = value.split(',').map((name) => name.trim());
  return dark ? [light, dark] : [light];
}

/** one theme the diagram can name, built once per definitions object */
function oneTheme(name: string, custom?: Record<string, Record<string, string>>): Theme {
  if (!custom) {
    return namedTheme(name, {}, []);
  }
  // built once per definitions object, so `withLookups` hits its cache on later calls
  let built = customThemes.get(custom);
  if (!built) {
    customThemes.set(custom, (built = new Map()));
  }
  let theme = built.get(name);
  if (!theme) {
    built.set(name, (theme = namedTheme(name, custom, [])));
  }
  return theme;
}

/** `dark` with the color names of `light` it does not define itself, so `[brand]` draws on both sides of a pair */
function withPaletteOf(dark: Theme, light: Theme): Theme {
  const missing = Object.entries(light.palette ?? {}).filter(
    ([name]) => !dark.palette || !Object.hasOwn(dark.palette, name),
  );
  if (!missing.length) {
    return dark;
  }
  return createTheme(dark.name, Object.fromEntries(missing.flatMap(([name, color]) => paletteKeys(name, color))), dark);
}

/** `light` drawn in light mode and `dark` in dark mode, the same object for the same two */
function pairTheme(light: Theme, dark: Theme): Theme {
  let byDark = pairs.get(light);
  if (!byDark) {
    pairs.set(light, (byDark = new WeakMap()));
  }
  let pair = byDark.get(dark);
  if (!pair) {
    byDark.set(dark, (pair = { ...light, darkSide: withPaletteOf(alone(dark), light) }));
  }
  return pair;
}

/**
 * The theme a `theme:` value names, with color lookups that take any CSS
 * color (`#hex`, `rgb()`, `hsl()`, names). `custom` holds the diagram's own
 * theme definitions (`Diagram.themes`), which win over registered themes of
 * the same name. A pair (`sepia, ocean`) gives its light theme with the dark
 * one as `darkSide`; `side: 'dark'` gives the theme drawn in dark mode.
 */
export function getTheme(
  given: string | undefined,
  custom?: Record<string, Record<string, string>>,
  side?: ColorScheme,
): Theme {
  // no `theme:` setting draws paper: a diagram's own `theme paper` included
  const [light, dark] = themePair(given || 'paper');
  const theme = oneTheme(light || 'paper', custom);
  return sideOf(dark ? pairTheme(alone(theme), oneTheme(dark, custom)) : theme, side);
}

/** the theme values layout reads: two themes that agree on these place everything alike */
export const LAYOUT_METRICS: readonly (keyof Theme)[] = [
  'font',
  'mono',
  'fontSize',
  'strokeWidth',
  'edgeWidth',
  'radius',
];

/**
 * `theme` as drawn on `side`, with color lookups that take any CSS color.
 * A pair draws one shape: its dark side keeps the light theme's font, sizes
 * and corners, and changes only the colors.
 */
export function sideOf(theme: Theme, side?: ColorScheme): Theme {
  if (side !== 'dark' || !theme.darkSide) {
    return withLookups(theme);
  }
  const shape = Object.fromEntries(LAYOUT_METRICS.map((key) => [key, theme[key]]));
  return withLookups({ ...theme.darkSide, ...shape });
}

/**
 * The theme keys that also work as diagram settings (`accent: violet`), the
 * quick tweaks. Every other key lives in a theme definition.
 */
export const SETTING_THEME_KEYS: readonly string[] = [
  'accent',
  'background',
  'font',
  'font-size',
  'radius',
  'stroke-width',
  'edge-color',
  'edge-width',
  'shadow',
  'grid',
];

export const isSettingThemeKey = (key: string): boolean => SETTING_THEME_KEYS.includes(key);

export function settingThemeKeys(settings: Record<string, string>): Record<string, string> | undefined {
  const keys = Object.entries(settings).filter(([key]) => isSettingThemeKey(key));
  return keys.length ? Object.fromEntries(keys) : undefined;
}

/**
 * The theme a diagram draws on `side`: `name` (else its `theme:` setting),
 * with the theme keys it sets at the top level on top of both sides.
 */
export function diagramTheme(
  settings: Record<string, string>,
  custom: Record<string, Record<string, string>> | undefined,
  name: string | undefined = settings.theme,
  side?: ColorScheme,
): Theme {
  const keys = settingThemeKeys(settings);
  const theme = getTheme(name, custom);
  if (!keys) {
    return sideOf(theme, side);
  }
  const tweak = (sideTheme: Theme) => createTheme(sideTheme.name, keys, sideTheme);
  return sideOf(createTheme(theme.name, keys, theme, theme.darkSide && tweak(theme.darkSide)), side);
}

/** whether a diagram draws a dark side: no theme means the default pair, which does; `settings` adds its theme keys */
export const hasDarkSide = (
  name: string | undefined,
  custom?: Record<string, Record<string, string>>,
  settings: Record<string, string> = {},
): boolean => !!diagramTheme(settings, custom, name ?? settings.theme ?? DEFAULT_PAIR).darkSide;

/** the one color a shade or a CSS color stands for, as a hex code; undefined for anything else */
const exactColor = (value: string, theme: Theme) => {
  const color = resolveColor(value, theme, 500);
  return color && cssHex(color) ? color : undefined;
};

/** `red-600`: the tone of `red` with that shade as its stroke */
function shadeTone(
  color: string,
  theme: Theme,
  toneOf: (tone: string) => ToneColors | undefined,
): ToneColors | undefined {
  const match = color.toLowerCase().match(/^(.+)-(\d{2,3})$/);
  const tone = match && match[2] in LEVEL_INDEX ? toneOf(match[1]) : undefined;
  return tone && { ...tone, stroke: resolveColor(color, theme, 500) ?? tone.stroke };
}

function withLookups(theme: Theme): Theme {
  let wrapped = withHex.get(theme);
  if (!wrapped) {
    wrapped = {
      ...theme,
      // a shade (`blue-600`) is the border of its color's tone: fill and text follow the theme's spec;
      // any other CSS color is one exact color, with a fill and text mixed from it
      tone: (color) =>
        theme.tone(color) ??
        shadeTone(color, theme, theme.tone) ??
        hexTone(resolveColor(color, theme, 500) ?? color, wrapped!, false),
      groupTone: (color) =>
        theme.groupTone(color) ??
        shadeTone(color, theme, theme.groupTone) ??
        hexTone(resolveColor(color, theme, 500) ?? color, wrapped!, true),
      edgeTone: (color) => theme.edgeTone(color) ?? exactColor(color, theme),
    };
    withHex.set(theme, wrapped);
  }
  return wrapped;
}

/** true for a color name (`blue`, `blue-600`) or any CSS color `cssHex` reads */
export const isColor = (value: string): boolean => {
  const match = value.toLowerCase().match(/^([a-z]+)(?:-(\d{2,3}))?$/);
  return (!!match && isTone(match[1]) && (!match[2] || match[2] in LEVEL_INDEX)) || !!cssHex(value);
};

/** regex source for one color token inside `[...]`: `#hex`, `rgb(…)`, `hsl(…)` or a word */
export const COLOR_TOKEN: string = String.raw`#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^)]*\)|[a-zA-Z][\w-]*`;

/**
 * Resolve a color value: a color name (`blue`, `blue-500`), the theme's own
 * included (`brand`, `brand-700`), or any CSS color.
 */
export function resolveColor(
  value: string | undefined,
  theme: Pick<Theme, 'palette'>,
  fallbackLevel: Level,
): string | undefined {
  if (!value) {
    return undefined;
  }
  const match = value.match(/^([a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*)(?:-(\d{2,3}))?$/);
  const shades = match ? shadesOf(match[1], theme.palette) : undefined;
  if (shades) {
    const level = (match![2] ? Number(match![2]) : fallbackLevel) as Level;
    return shades[LEVEL_INDEX[level in LEVEL_INDEX ? level : fallbackLevel]];
  }
  return isSafeCss(value) ? value : undefined;
}

/**
 * True when a value can sit inside an SVG attribute or a style rule as is:
 * any CSS color or font list passes, quotes, angle brackets, `;`, braces,
 * `&` and backslashes do not. Colors outside the palette go through this.
 */
export const isSafeCss = (value: string): boolean => /^[\w\s#(),.%/+-]*$/.test(value);

/**
 * True for a link a diagram may carry: http(s), mailto, an anchor or a
 * relative path. Other schemes (`javascript:`, `data:`, …) run code when the
 * SVG is inlined in a page. Browsers drop whitespace and control characters
 * inside a scheme, so the check does too.
 */
export const isSafeLink = (value: string): boolean => {
  // oxlint-disable-next-line no-control-regex -- strip what browsers ignore in a URL
  const stripped = value.replace(/[\u0000-\u0020\u007f]/g, '');
  const scheme = stripped.match(/^([a-z][a-z0-9+.-]*):/i);
  return !scheme || ['http', 'https', 'mailto'].includes(scheme[1].toLowerCase());
};

/**
 * A theme written out as `theme name` with every key on an indented line, for any
 * theme `theme:` takes: built-in, registered or the diagram's own (`custom`).
 * A pair such as `paper, midnight` gives its light theme. Paste it into a diagram or a
 * kit and change what you like: a theme named like a built-in tweaks that one.
 */
export function themeSource(name: string, custom?: Record<string, Record<string, string>>, as: string = name): string {
  const lines = Object.entries(themeKeys(getTheme(name, custom))).map(([key, value]) => `  ${key}: ${value}`);
  return `theme ${as}\n${lines.join('\n')}\n`;
}
