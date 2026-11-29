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
  edge: { stroke: string; text: string; labelBg: string; labelStroke?: string };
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
    edge: { stroke: '#8f8a7e', text: '#55524a', labelBg: '#fbfaf7' },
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

/** Add a theme (or replace one with the same name). Plugins call this through `use`. */
export function registerTheme(t: Theme): void {
  THEMES[t.name] = t;
  if (!THEME_NAMES.includes(t.name)) THEME_NAMES.push(t.name);
}

export function getTheme(name: string | undefined): Theme {
  return THEMES[name ?? 'paper'] ?? THEMES.paper;
}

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
