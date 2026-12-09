import { table } from './guard.ts';
/** Colour ramps: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] */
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

const L = { 50: 0, 100: 1, 200: 2, 300: 3, 400: 4, 500: 5, 600: 6, 700: 7, 800: 8, 900: 9, 950: 10 } as const;
type Level = keyof typeof L;

export function ramp(tone: string, level: Level): string | undefined {
  return RAMPS[tone]?.[L[level]];
}

export interface ToneColors {
  fill: string;
  stroke: string;
  text: string;
}

export interface Theme {
  name: string;
  dark: boolean;
  background: string;
  font: string;
  mono: boolean;
  fontSize: number;
  node: ToneColors & { sub: string };
  group: ToneColors & { dash: string | null };
  /**
   * `stroke` draws graph edges; `ink` is the stronger line colour of panels
   * (sequence messages). `edge-color` sets both.
   */
  edge: { stroke: string; text: string; labelBg: string; labelStroke?: string; ink: string };
  title: string;
  /** highlight colour for `code` spans, sparkbars and chips in card bodies */
  accent: string;
  strokeWidth: number;
  edgeWidth: number;
  radius: number;
  shadow: string | null;
  grid: string | null;
  tone(t: string): ToneColors | undefined;
  groupTone(t: string): ToneColors | undefined;
  edgeTone(t: string): string | undefined;
  /** the specs `tone`, `groupTone` and `edgeTone` were built from (`node-tone`, `group-tone`, `edge-tone`), when known */
  toneSpecs?: ToneSpecs;
}

export const SANS = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
export const SERIF = "ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif";

/**
 * How a theme draws palette colours (`[blue]`): the shade levels of a node's
 * fill, stroke and text (`50 300 900`), the same for groups, and one level
 * for edges. A slot is a level, a level with an opacity (`950/50`), `none`
 * or a fixed colour.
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

/** the group border dash each named line style draws */
const GROUP_DASHES: Record<string, string> = { dashed: '6 4', dotted: '1.5 4' };

const TONE_SLOT_RE = /^(\d{2,3})(?:\/(\d{1,3})%?)?$/;

/** a percentage as the two hex digits of an alpha channel */
const alphaHex = (percent: number): string =>
  Math.round((Math.min(100, Math.max(0, percent)) * 255) / 100)
    .toString(16)
    .padStart(2, '0');

/** the colour one slot of a tone spec gives `tone`, a name in `RAMPS` */
type SlotColor = (tone: string) => string;

/** one slot of a tone spec, read once; undefined when the slot is not valid */
function readSlot(slot: string): SlotColor | undefined {
  const match = slot.match(TONE_SLOT_RE);
  if (match && Number(match[1]) in L) {
    const level = Number(match[1]) as Level;
    const alpha = match[2] === undefined ? '' : alphaHex(Number(match[2]));
    return (tone) => RAMPS[tone][L[level]] + alpha;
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

/** the `tone` lookup a `fill stroke text` spec stands for */
export function toneFromSpec(spec: string): (tone: string) => ToneColors | undefined {
  const [fill, stroke, text] = (toneSlots(spec, 3) ?? LIGHT_TONES.node.split(' ')).map((slot) => readSlot(slot)!);
  return (tone) => RAMPS[tone] && { fill: fill(tone), stroke: stroke(tone), text: text(tone) };
}

/** the `edgeTone` lookup a one-slot spec stands for */
export function edgeToneFromSpec(spec: string): (tone: string) => string | undefined {
  const slot = readSlot(toneSlots(spec, 1)?.[0] ?? LIGHT_TONES.edge)!;
  return (tone) => (RAMPS[tone] ? slot(tone) : undefined);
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

/**
 * Light/dark pairs: a theme name that stands for two themes and follows the
 * reader's colour scheme. `render` draws both into one SVG (see
 * `core/scheme.ts`); the browser runtime draws the side the reader is on.
 */
export interface Scheme {
  light: string;
  dark: string;
}

export const SCHEMES: Record<string, Scheme> = { auto: { light: 'paper', dark: 'midnight' } };

/** registered theme names without the light/dark pairs: what `base:` and a panel's `theme:` take */
export const PLAIN_THEMES: string[] = Object.keys(THEMES);
/** every theme name `theme:` takes: the plain themes, then the light/dark pairs */
export const THEME_NAMES: string[] = [...PLAIN_THEMES, ...Object.keys(SCHEMES)];

/** words `bool` reads: a `dark:` holding anything else names the dark side of a light/dark pair */
const BOOL_WORDS = ['true', 'yes', 'on', '1', ...FALSE_WORDS];

/**
 * The light/dark pair a theme definition stands for: one with `light:`, or
 * with a `dark:` that names a theme instead of saying `true` or `false`.
 * The side left out is `auto`'s (paper or midnight).
 */
export function pairOf(props: Record<string, string> | undefined): Scheme | undefined {
  if (!props) {
    return undefined;
  }
  const dark = props.dark?.trim();
  const darkNamed = dark !== undefined && dark !== '' && !BOOL_WORDS.includes(dark.toLowerCase());
  if (props.light === undefined && !darkNamed) {
    return undefined;
  }
  return { light: props.light?.trim() || SCHEMES.auto.light, dark: darkNamed ? dark : SCHEMES.auto.dark };
}

/** keys that say which pair a theme is: every other key styles both sides */
const PAIR_KEYS = new Set(['light', 'dark', 'base']);
/** joins a theme's name to the side it draws: `brand~dark` */
const SIDE_MARK = '~';

/**
 * The pair a definition follows when it names none itself: its `base:`, or the
 * registered pair it shares its name with (`theme auto { accent: violet }`).
 */
function basePair(name: string, custom: Record<string, Record<string, string>>, seen: string[]): Scheme | undefined {
  const baseName = custom[name].base?.trim() ?? (Object.hasOwn(SCHEMES, name) ? name : undefined);
  if (baseName === name) {
    return SCHEMES[name];
  }
  if (!baseName || seen.includes(baseName)) {
    return undefined;
  }
  return schemeOf(baseName, custom, [...seen, name]);
}

function schemeOf(name: string, custom: Record<string, Record<string, string>>, seen: string[]): Scheme | undefined {
  const props = custom[name];
  if (!props) {
    return Object.hasOwn(SCHEMES, name) ? SCHEMES[name] : undefined;
  }
  const explicit = pairOf(props);
  const pair = explicit ?? basePair(name, custom, seen);
  if (!pair) {
    return undefined;
  }
  // keys besides the pair's own style both sides: each side becomes a theme of its own
  const styled = Object.keys(props).some((k) => !PAIR_KEYS.has(k)) || !explicit;
  return styled ? { light: `${name}${SIDE_MARK}light`, dark: `${name}${SIDE_MARK}dark` } : explicit;
}

/**
 * The light/dark pair `name` stands for: a pair the diagram defines
 * (`theme brand [light: day, dark: night]`, or a theme built on a pair:
 * `theme brand [base: auto, accent: violet]`) or a registered one (`auto`).
 */
export const getScheme = (
  name: string | undefined,
  custom?: Record<string, Record<string, string>>,
): Scheme | undefined => (name ? schemeOf(name, custom ?? {}, []) : undefined);

/** the side `brand~dark` names: brand's keys on the theme its pair draws in dark mode */
function sideTheme(name: string, custom: Record<string, Record<string, string>>, seen: string[]): Theme | undefined {
  const markAt = name.lastIndexOf(SIDE_MARK);
  const owner = name.slice(0, markAt);
  const side = name.slice(markAt + 1);
  const props = custom[owner];
  if (markAt < 0 || !props || (side !== 'light' && side !== 'dark')) {
    return undefined;
  }
  const pair = pairOf(props) ?? basePair(owner, custom, [...seen, owner]);
  if (!pair) {
    return undefined;
  }
  const own = Object.fromEntries(Object.entries(props).filter(([k]) => !PAIR_KEYS.has(k)));
  return createTheme(name, own, namedTheme(pair[side], custom, [...seen, owner]));
}

/** Add a light/dark pair (or replace one with the same name). Plugins call this through `use`. */
export function registerScheme(name: string, pair: Scheme): void {
  SCHEMES[name] = { light: pair.light, dark: pair.dark };
  if (!THEME_NAMES.includes(name)) {
    THEME_NAMES.push(name);
  }
}

/** a theme as plugins hand it in: `edge.ink` defaults to `edge.text` */
export type ThemeInput = Omit<Theme, 'edge'> & { edge: Omit<Theme['edge'], 'ink'> & { ink?: string } };

/** Add a theme (or replace one with the same name). Plugins call this through `use`. */
export function registerTheme(input: ThemeInput): void {
  const t = input as Theme;
  t.edge.ink ??= t.edge.text;
  THEMES[t.name] = t;
  if (!THEME_NAMES.includes(t.name)) {
    PLAIN_THEMES.push(t.name);
    // the light/dark pairs stay last
    THEME_NAMES.splice(PLAIN_THEMES.length - 1, 0, t.name);
  }
}

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** CSS named colours, as `name` + 6 hex digits, joined */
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
    .map((x) => x.split(' ') as [string, string]),
);

const hex2 = (n: number) =>
  Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, '0');

/** `rgb()` / `hsl()` channel: a number, a percentage of `max`, or an angle */
const channel = (v: string, max: number): number => (v.endsWith('%') ? (parseFloat(v) / 100) * max : parseFloat(v));

/**
 * Any CSS colour this library can mix, as `#rrggbb`: `#rgb`, `#rgba`,
 * `#rrggbb(aa)`, `rgb()`/`rgba()`, `hsl()`/`hsla()` (comma or space syntax)
 * and the CSS colour names. Palette names are not CSS colours: see `isColor`.
 */
export function cssHex(v: string): string | undefined {
  const c = v.trim().toLowerCase();
  const h = c.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)?.[1];
  if (h) {
    return (
      '#' +
      (h.length <= 4
        ? h
            .slice(0, 3)
            .split('')
            .map((x) => x + x)
            .join('')
        : h.slice(0, 6))
    );
  }
  const fn = c.match(/^(rgba?|hsla?)\(\s*([^)]*)\)$/);
  if (fn) {
    const a = fn[2].split(/\s*[,/]\s*|\s+/).filter(Boolean);
    if (a.length < 3 || a.slice(0, 3).some((x) => !Number.isFinite(parseFloat(x)))) {
      return undefined;
    }
    if (fn[1].startsWith('rgb')) {
      return (
        '#' +
        a
          .slice(0, 3)
          .map((x) => hex2(channel(x, 255)))
          .join('')
      );
    }
    const hue = (((parseFloat(a[0]) % 360) + 360) % 360) / 360;
    const sat = Math.min(1, channel(a[1], 1) / (a[1].endsWith('%') ? 1 : 100));
    const lig = Math.min(1, channel(a[2], 1) / (a[2].endsWith('%') ? 1 : 100));
    const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    const p = 2 * lig - q;
    const k = (t: number) => {
      t = (t + 1) % 1;
      return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    };
    return '#' + [hue + 1 / 3, hue, hue - 1 / 3].map((t) => hex2(k(t) * 255)).join('');
  }
  const named = NAMED.get(c);
  return named ? '#' + named : undefined;
}

const rgb = (hex: string): number[] => {
  const h =
    hex.length === 4
      ? hex
          .slice(1)
          .split('')
          .map((c) => c + c)
          .join('')
      : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};

/** `a` mixed into `b` by `t` (0..1), both hex */
const mix = (a: string, b: string, t: number): string => {
  const rb = rgb(b);
  return (
    '#' +
    rgb(a)
      .map((v, i) => Math.round(v * t + rb[i] * (1 - t)))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
};

/** colours for any CSS colour (not a palette name): a tint of it on the theme background */
function hexTone(css: string, theme: Theme, group: boolean): ToneColors | undefined {
  const c = cssHex(css);
  if (!c) {
    return undefined;
  }
  const bg = HEX_RE.test(theme.background) ? theme.background : theme.dark ? '#000000' : '#ffffff';
  const tint = theme.dark ? (group ? 0.14 : 0.22) : group ? 0.07 : 0.12;
  return {
    fill: mix(c, bg, tint),
    stroke: c,
    text: theme.dark ? mix(c, '#ffffff', 0.45) : mix(c, '#000000', 0.55),
  };
}

const withHex = new WeakMap<Theme, Theme>();
const customThemes = new WeakMap<Record<string, Record<string, string>>, Map<string, Theme>>();

/** a `true` / `false` prop value: `false`, `no`, `off`, `0` and `none` are false */
export const bool = (v: string | undefined, d: boolean): boolean =>
  v === undefined ? d : !FALSE_WORDS.includes(v.toLowerCase());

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
    .map((f) => f.trim().replace(/^(['"])(.*)\1$/, '$2'))
    .filter(Boolean);

/**
 * a font setting as a CSS font stack: a family name or a fallback list such
 * as `Lora, Georgia, serif`. `sans`, `serif` and `mono` expand to their
 * stacks; a list that ends without a generic family gets one that matches
 * the first font
 */
/** a CSS font stack, and whether its first font is monospace */
export interface FontStack {
  font: string;
  mono: boolean;
}

export function fontStack(font: string): FontStack {
  const names = font
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  const first = fontFamilies(font)[0] ?? 'sans';
  const mono = first === 'mono' || /mono|code|courier/i.test(first);
  // a keyword's stack may repeat fonts the list already names: keep the first of each
  const stack = [...new Set(names.flatMap((f) => (FONT_KEYWORDS[f] ?? f).split(',').map((name) => name.trim())))];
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
export function textFamily(v: string | undefined): FontStack | undefined {
  if (!v || !/^[\w\s'",.-]+$/.test(v)) {
    return undefined;
  }
  let stack = FAMILIES.get(v);
  if (!stack) {
    FAMILIES.set(v, (stack = fontStack(v)));
  }
  return stack;
}
// a diagram uses a handful of font values; each is read once per element per render
const FAMILIES = new Map<string, FontStack>();

/**
 * A key of a `theme name { … }` block: what it sets, the kind of value it
 * takes, and the words it offers besides colours (`none`) or instead of them.
 */
export interface ThemeKey {
  info: string;
  kind: 'color' | 'number' | 'word' | 'tone';
  values?: readonly string[];
}

/**
 * The keys a `theme name { … }` block (or `createTheme`) takes. Colours take
 * palette names (`slate-800`) or any CSS colour.
 */
export const THEME_KEYS: Record<string, ThemeKey> = table({
  base: {
    info: 'the theme to start from (default: paper); a light/dark pair such as auto makes this one follow dark mode too',
    kind: 'word',
  },
  dark: {
    info: 'true for a dark theme: palette colours pick dark shades; or, with light, the theme for dark mode',
    kind: 'word',
    values: ['true', 'false'],
  },
  light: {
    info: 'makes this a light/dark pair that follows the reader, like auto: the theme for light mode (dark: names the other)',
    kind: 'word',
  },
  background: { info: 'page colour, or none', kind: 'color', values: ['none'] },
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
  'edge-color': { info: 'lines', kind: 'color' },
  'edge-text': { info: 'edge labels and panel ink', kind: 'color' },
  'label-bg': { info: 'background behind edge labels', kind: 'color' },
  'label-stroke': { info: 'border around edge labels, or none', kind: 'color', values: ['none'] },
  'title-color': { info: 'title and panel headings', kind: 'color' },
  accent: { info: 'code spans, chips and highlights', kind: 'color' },
  radius: { info: 'corner radius in px', kind: 'number' },
  'stroke-width': { info: 'box border width', kind: 'number' },
  'edge-width': { info: 'line width', kind: 'number' },
  shadow: { info: 'box shadow colour, or none', kind: 'color', values: ['none'] },
  grid: { info: 'background grid colour, or none', kind: 'color', values: ['none'] },
  'node-tone': {
    info: 'how [blue] colours a box: shade levels of fill, stroke and text, e.g. 50 300 900; 950/50 adds 50% opacity',
    kind: 'tone',
    values: [LIGHT_TONES.node, DARK_TONES.node],
  },
  'group-tone': {
    info: 'how [blue] colours a group: shade levels of fill, stroke and text, e.g. 50/70 200 700',
    kind: 'tone',
    values: [LIGHT_TONES.group, DARK_TONES.group],
  },
  'edge-tone': {
    info: 'how [blue] colours a line: one shade level, e.g. 500',
    kind: 'tone',
    values: [LIGHT_TONES.edge, DARK_TONES.edge],
  },
});

/** how many slots a tone key takes, as many as its default spec: fill, stroke and text, or one for edges */
export const toneSlotCount = (key: string): number => THEME_KEYS[key].values![0].split(' ').length;

const DASH_RE = /^\d+(?:\.\d+)?(?:[\s,]+\d+(?:\.\d+)?)+$/;

/**
 * Build a theme from flat `key: value` props (see `THEME_KEYS`) on top of a
 * base theme. Keys left out keep the base's value; palette colours in nodes
 * and groups (`[blue]`) follow `dark`.
 *
 * ```ts
 * use({ name: 'brand', themes: [createTheme('brand', { base: 'midnight', accent: '#ff5a1f' })] });
 * ```
 */
export function createTheme(name: string, props: Record<string, string>, base?: Theme): Theme {
  const b = base ?? THEMES[props.base] ?? THEMES.paper;
  const dark = bool(props.dark, b.dark);
  const col = (k: string, light: Level, darkLevel: Level) => resolveColor(props[k], b, dark ? darkLevel : light);
  const n = (k: string, d: number) => {
    const v = parseFloat(props[k]);
    return Number.isFinite(v) && v >= 0 ? v : d;
  };
  const off = (k: string) => !bool(props[k], true);
  const background = off('background') ? 'none' : (col('background', 50, 950) ?? b.background);
  const edgeText = col('edge-text', 700, 300) ?? b.edge.text;
  const flip = dark !== b.dark;
  const font = props.font?.trim();
  const stack = font ? fontStack(font) : { font: b.font, mono: b.mono };
  return {
    name,
    dark,
    background,
    font: stack.font,
    mono: stack.mono,
    fontSize: n('font-size', b.fontSize),
    node: {
      fill: col('node-fill', 50, 900) ?? b.node.fill,
      stroke: col('node-stroke', 300, 600) ?? b.node.stroke,
      text: col('node-text', 900, 100) ?? b.node.text,
      sub: col('node-sub', 500, 400) ?? b.node.sub,
    },
    group: {
      fill: off('group-fill') ? 'none' : (col('group-fill', 50, 950) ?? b.group.fill),
      stroke: col('group-stroke', 200, 800) ?? b.group.stroke,
      text: col('group-text', 700, 300) ?? b.group.text,
      dash: DASH_RE.test(props['group-border']?.trim() ?? '')
        ? props['group-border'].trim().replace(/[\s,]+/g, ' ')
        : groupDash(props['group-border'], b.group.dash),
    },
    edge: {
      stroke: col('edge-color', 500, 400) ?? b.edge.stroke,
      text: edgeText,
      labelBg:
        col('label-bg', 50, 950) ?? (b.edge.labelBg === b.background || props.background ? background : b.edge.labelBg),
      labelStroke: off('label-stroke') ? undefined : (col('label-stroke', 700, 300) ?? b.edge.labelStroke),
      ink: props['edge-text'] ? edgeText : (col('edge-color', 600, 300) ?? b.edge.ink),
    },
    title: col('title-color', 900, 100) ?? b.title,
    accent: col('accent', 600, 400) ?? b.accent,
    strokeWidth: n('stroke-width', b.strokeWidth),
    edgeWidth: n('edge-width', b.edgeWidth),
    radius: n('radius', b.radius),
    shadow: off('shadow')
      ? null
      : (col('shadow', 200, 950) ?? (flip ? (dark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.10)') : b.shadow)),
    grid: off('grid') ? null : (col('grid', 200, 800) ?? b.grid),
    ...themeTones(props, b, flip ? (dark ? DARK_TONES : LIGHT_TONES) : undefined),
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
  return {
    tone: node ? toneFromSpec(node) : base.tone,
    groupTone: group ? toneFromSpec(group) : base.groupTone,
    edgeTone: edge ? edgeToneFromSpec(edge) : base.edgeTone,
    toneSpecs: specs.node && specs.group && specs.edge ? (specs as ToneSpecs) : undefined,
  };
}

/** a font stack as the shortest `font:` value that gives it back */
const fontKey = (font: string): string =>
  Object.entries(FONT_KEYWORDS).find(([, stack]) => stack === font)?.[0] ?? font;

/** a group dash as a `group-border:` value */
const dashKey = (dash: string | null): string =>
  dash === null ? 'solid' : (Object.keys(GROUP_DASHES).find((style) => GROUP_DASHES[style] === dash) ?? dash);

/**
 * Every key of a theme as flat `key: value` props (see `THEME_KEYS`): what a
 * `theme name { … }` block needs to draw it from scratch. Built-in themes
 * give their whole definition, so they can be copied and changed like your
 * own. The tone keys are left out for a plugin theme that draws palette
 * colours with its own functions.
 */
export function themeKeys(theme: Theme): Record<string, string> {
  const keys: Record<string, string> = {
    dark: String(theme.dark),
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
    'edge-color': theme.edge.stroke,
    'edge-text': theme.edge.text,
    'label-bg': theme.edge.labelBg,
    'label-stroke': theme.edge.labelStroke ?? 'none',
    'title-color': theme.title,
    accent: theme.accent,
    radius: String(theme.radius),
    'stroke-width': String(theme.strokeWidth),
    'edge-width': String(theme.edgeWidth),
    shadow: theme.shadow ?? 'none',
    grid: theme.grid ?? 'none',
  };
  if (theme.toneSpecs) {
    keys['node-tone'] = theme.toneSpecs.node;
    keys['group-tone'] = theme.toneSpecs.group;
    keys['edge-tone'] = theme.toneSpecs.edge;
  }
  return keys;
}

/**
 * A theme the diagram defines (`theme name { … }`), built on its base. The
 * base may be another theme of the same diagram; cycles fall back to paper.
 */
function customTheme(name: string, custom: Record<string, Record<string, string>>, seen: string[] = []): Theme {
  const props = custom[name];
  const pair = getScheme(name, custom);
  if (pair) {
    // a pair on its own (a panel's `theme:`, a `base:`) draws its light side
    return namedTheme(pair.light, custom, [...seen, name]);
  }
  // `theme midnight { accent: red }` tweaks the built-in midnight
  const baseName = props.base ?? (THEMES[name] ? name : undefined);
  const base =
    baseName && baseName !== name ? namedTheme(baseName, custom, [...seen, name]) : THEMES[baseName ?? 'paper'];
  return createTheme(name, props, base ?? THEMES.paper);
}

/** a theme by name: the diagram's own, a registered one, or the light side of a pair; paper when unknown or circular */
function namedTheme(name: string, custom: Record<string, Record<string, string>>, seen: string[]): Theme {
  if (seen.includes(name)) {
    return THEMES.paper;
  }
  if (custom[name]) {
    return customTheme(name, custom, seen);
  }
  return sideTheme(name, custom, seen) ?? THEMES[name] ?? THEMES[getScheme(name)?.light ?? 'paper'] ?? THEMES.paper;
}

/** the theme names a diagram can use: built-in and registered ones, the light/dark pairs, plus its own */
export const themeNames = (custom?: Record<string, unknown>): string[] => [
  ...new Set([...THEME_NAMES, ...Object.keys(custom ?? {})]),
];

/** `themeNames` without the light/dark pairs: what `base:` and a panel's `theme:` offer */
export const plainThemeNames = (custom?: Record<string, Record<string, string>>): string[] => [
  ...new Set([...PLAIN_THEMES, ...Object.keys(custom ?? {}).filter((k) => !getScheme(k, custom))]),
];

/**
 * A theme whose colour lookups also take any CSS colour (`#hex`, `rgb()`,
 * `hsl()`, names). `custom` holds the diagram's own theme definitions
 * (`Diagram.themes`), which win over registered themes of the same name.
 */
export function getTheme(given: string | undefined, custom?: Record<string, Record<string, string>>): Theme {
  // no `theme:` setting draws paper: a diagram's own `theme paper { … }` included
  const name = given || 'paper';
  if (custom) {
    // built once per definitions object, so `withLookups` hits its cache on later calls;
    // a pair's side (`brand~dark`) resolves through the same definitions
    let built = customThemes.get(custom);
    if (!built) {
      customThemes.set(custom, (built = new Map()));
    }
    let t = built.get(name);
    if (!t) {
      built.set(name, (t = withLookups(namedTheme(name, custom, []))));
    }
    return t;
  }
  // a light/dark pair on its own draws its light side
  return withLookups(namedTheme(name, {}, []));
}

function withLookups(t: Theme): Theme {
  let w = withHex.get(t);
  if (!w) {
    w = {
      ...t,
      tone: (x) => t.tone(x) ?? hexTone(x, w!, false),
      groupTone: (x) => t.groupTone(x) ?? hexTone(x, w!, true),
      edgeTone: (x) => t.edgeTone(x) ?? (cssHex(x) ? x : undefined),
    };
    withHex.set(t, w);
  }
  return w;
}

/** true for a palette name (`blue`, `blue-600`) or any CSS colour `cssHex` reads */
export const isColor = (v: string): boolean => {
  const m = v.toLowerCase().match(/^([a-z]+)(?:-(\d{2,3}))?$/);
  return (!!m && isTone(m[1]) && (!m[2] || m[2] in L)) || !!cssHex(v);
};
/** @deprecated use `isColor` */
export const isToneOrHex: (v: string) => boolean = isColor;

/** regex source for one colour token inside `[...]`: `#hex`, `rgb(…)`, `hsl(…)` or a word */
export const COLOR_TOKEN: string = String.raw`#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^)]*\)|[a-zA-Z][\w-]*`;

/** Resolve a colour value: tone names (`blue`, `blue-500`) or any CSS colour. */
export function resolveColor(v: string | undefined, theme: Theme, fallbackLevel: Level): string | undefined {
  if (!v) {
    return undefined;
  }
  const m = v.match(/^([a-z]+)(?:-(\d{2,3}))?$/);
  if (m && RAMPS[m[1]]) {
    const lvl = (m[2] ? Number(m[2]) : fallbackLevel) as Level;
    return ramp(m[1], lvl in L ? lvl : fallbackLevel);
  }
  void theme;
  return isSafeCss(v) ? v : undefined;
}

/**
 * True when a value can sit inside an SVG attribute or a style rule as is:
 * any CSS colour or font list passes, quotes, angle brackets, `;`, braces,
 * `&` and backslashes do not. Colours outside the palette go through this.
 */
export const isSafeCss = (v: string): boolean => /^[\w\s#(),.%/+-]*$/.test(v);

/**
 * True for a link a diagram may carry: http(s), mailto, an anchor or a
 * relative path. Other schemes (`javascript:`, `data:`, …) run code when the
 * SVG is inlined in a page. Browsers drop whitespace and control characters
 * inside a scheme, so the check does too.
 */
export const isSafeLink = (v: string): boolean => {
  // oxlint-disable-next-line no-control-regex -- strip what browsers ignore in a URL
  const u = v.replace(/[\u0000-\u0020\u007f]/g, '');
  const scheme = u.match(/^([a-z][a-z0-9+.-]*):/i);
  return !scheme || ['http', 'https', 'mailto'].includes(scheme[1].toLowerCase());
};

/**
 * A theme written out as a `theme name { … }` block with every key, for any
 * theme `theme:` takes: built-in, registered or the diagram's own (`custom`).
 * A light/dark pair gives its two sides. Paste it into a diagram or a kit
 * and change what you like: a block named like a built-in tweaks that one.
 */
export function themeSource(name: string, custom?: Record<string, Record<string, string>>, as: string = name): string {
  const pair = getScheme(name, custom);
  const own = custom?.[name];
  // a pair stays a pair: the diagram's own as written, a registered one by its two sides
  const keys = pair && own ? own : pair ? { light: pair.light, dark: pair.dark } : themeKeys(getTheme(name, custom));
  const lines = Object.entries(keys).map(([key, value]) => `  ${key}: ${value}`);
  return `theme ${as} {\n${lines.join('\n')}\n}\n`;
}
