/** Colour ramps: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] */
export const RAMPS: Record<string, string[]> = {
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
};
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
}

export const SANS = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export const lightTone = (t: string): ToneColors | undefined =>
  RAMPS[t] && { fill: ramp(t, 50)!, stroke: ramp(t, 300)!, text: ramp(t, 900)! };
export const lightGroupTone = (t: string): ToneColors | undefined =>
  RAMPS[t] && { fill: ramp(t, 50)! + 'b3', stroke: ramp(t, 200)!, text: ramp(t, 700)! };
export const darkTone = (t: string): ToneColors | undefined =>
  RAMPS[t] && { fill: ramp(t, 950)!, stroke: ramp(t, 600)!, text: ramp(t, 100)! };
export const darkGroupTone = (t: string): ToneColors | undefined =>
  RAMPS[t] && { fill: ramp(t, 950)! + '80', stroke: ramp(t, 800)!, text: ramp(t, 300)! };

export const THEMES: Record<string, Theme> = {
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
    tone: lightTone,
    groupTone: lightGroupTone,
    edgeTone: (t) => ramp(t, 500),
  },
};

export const THEME_NAMES: string[] = Object.keys(THEMES);

/** a theme as plugins hand it in: `edge.ink` defaults to `edge.text` */
export type ThemeInput = Omit<Theme, 'edge'> & { edge: Omit<Theme['edge'], 'ink'> & { ink?: string } };

/** Add a theme (or replace one with the same name). Plugins call this through `use`. */
export function registerTheme(input: ThemeInput): void {
  const t = input as Theme;
  t.edge.ink ??= t.edge.text;
  THEMES[t.name] = t;
  if (!THEME_NAMES.includes(t.name)) THEME_NAMES.push(t.name);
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
  if (h)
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
  const fn = c.match(/^(rgba?|hsla?)\(\s*([^)]*)\)$/);
  if (fn) {
    const a = fn[2].split(/\s*[,/]\s*|\s+/).filter(Boolean);
    if (a.length < 3 || a.slice(0, 3).some((x) => !Number.isFinite(parseFloat(x)))) return undefined;
    if (fn[1].startsWith('rgb'))
      return (
        '#' +
        a
          .slice(0, 3)
          .map((x) => hex2(channel(x, 255)))
          .join('')
      );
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
const mix = (a: string, b: string, t: number): string =>
  '#' +
  rgb(a)
    .map((v, i) => Math.round(v * t + rgb(b)[i] * (1 - t)))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');

/** colours for any CSS colour (not a palette name): a tint of it on the theme background */
function hexTone(css: string, theme: Theme, group: boolean): ToneColors | undefined {
  const c = cssHex(css);
  if (!c) return undefined;
  const bg = HEX_RE.test(theme.background) ? theme.background : theme.dark ? '#000000' : '#ffffff';
  const tint = theme.dark ? (group ? 0.14 : 0.22) : group ? 0.07 : 0.12;
  return {
    fill: mix(c, bg, tint),
    stroke: c,
    text: theme.dark ? mix(c, '#ffffff', 0.45) : mix(c, '#000000', 0.55),
  };
}

const withHex = new WeakMap<Theme, Theme>();

/** a theme whose colour lookups also take any CSS colour (`#hex`, `rgb()`, `hsl()`, names) */
export function getTheme(name: string | undefined): Theme {
  const t = THEMES[name ?? 'paper'] ?? THEMES.paper;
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
  if (!v) return undefined;
  const m = v.match(/^([a-z]+)(?:-(\d{2,3}))?$/);
  if (m && RAMPS[m[1]]) {
    const lvl = (m[2] ? Number(m[2]) : fallbackLevel) as Level;
    return ramp(m[1], lvl in L ? lvl : fallbackLevel);
  }
  void theme;
  return v;
}
