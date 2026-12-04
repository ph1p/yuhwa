/** Canvas body: block lines and the items under them. */
import type { Props } from '../../plugin.ts';
import { onlyColor, splitTrailingProps, unquote } from '../../plugin.ts';
import { colorOf, indentOf, isItemLine, itemName, partId } from '../shared.ts';

export type CanvasType = 'business' | 'lean' | 'swot';

export const TYPES: CanvasType[] = ['business', 'lean', 'swot'];

/** a block of a canvas type: its key (the part id), heading, hint, default tone and other words for it */
interface BlockDef {
  key: string;
  name: string;
  hint: string;
  tone?: string;
  aliases: string[];
}

/** a block's place on the grid: columns of a 10-wide grid, rows 0 and 1 on top, row 2 underneath */
export interface Cell {
  key: string;
  x: number;
  w: number;
  y: number;
  h: number;
}

const CHANNELS = ['channels', 'channel'];
const SEGMENTS = ['customer segments', 'customer segment', 'segments', 'customers'];
const COSTS = ['cost structure', 'costs', 'cost'];
const REVENUE = ['revenue streams', 'revenue stream', 'revenue', 'revenues'];

/** each type's blocks, in reading order */
export const BLOCKS: Record<CanvasType, BlockDef[]> = {
  business: [
    {
      key: 'partners',
      name: 'Key Partners',
      hint: 'Who are our key partners and suppliers?',
      aliases: ['key partners', 'key partner', 'partners'],
    },
    {
      key: 'activities',
      name: 'Key Activities',
      hint: 'What key activities does our value proposition require?',
      aliases: ['key activities', 'activities'],
    },
    {
      key: 'resources',
      name: 'Key Resources',
      hint: 'What key resources does our value proposition require?',
      aliases: ['key resources', 'resources'],
    },
    {
      key: 'value',
      name: 'Value Propositions',
      hint: 'What value do we deliver to the customer?',
      aliases: ['value propositions', 'value proposition', 'value'],
    },
    {
      key: 'relationships',
      name: 'Customer Relationships',
      hint: 'What relationship does each customer segment expect?',
      aliases: ['customer relationships', 'customer relationship', 'relationships'],
    },
    {
      key: 'channels',
      name: 'Channels',
      hint: 'Through which channels do our customers want to be reached?',
      aliases: CHANNELS,
    },
    { key: 'segments', name: 'Customer Segments', hint: 'For whom are we creating value?', aliases: SEGMENTS },
    {
      key: 'costs',
      name: 'Cost Structure',
      hint: 'What are the most important costs in our business model?',
      aliases: COSTS,
    },
    {
      key: 'revenue',
      name: 'Revenue Streams',
      hint: 'For what value are our customers willing to pay?',
      aliases: REVENUE,
    },
  ],
  lean: [
    { key: 'problem', name: 'Problem', hint: 'Top three problems', aliases: ['problem', 'problems'] },
    { key: 'solution', name: 'Solution', hint: 'Top three features', aliases: ['solution', 'solutions'] },
    {
      key: 'metrics',
      name: 'Key Metrics',
      hint: 'Key activities you measure',
      aliases: ['key metrics', 'key metric', 'metrics'],
    },
    {
      key: 'uvp',
      name: 'Unique Value Proposition',
      hint: 'Single, clear, compelling message that says why you are different',
      aliases: ['unique value proposition', 'value proposition', 'value propositions', 'value', 'uvp'],
    },
    {
      key: 'advantage',
      name: 'Unfair Advantage',
      hint: 'Cannot be easily copied or bought',
      aliases: ['unfair advantage', 'advantage'],
    },
    { key: 'channels', name: 'Channels', hint: 'Path to customers', aliases: CHANNELS },
    { key: 'segments', name: 'Customer Segments', hint: 'Target customers', aliases: SEGMENTS },
    {
      key: 'costs',
      name: 'Cost Structure',
      hint: 'Customer acquisition, distribution, hosting, people',
      aliases: COSTS,
    },
    {
      key: 'revenue',
      name: 'Revenue Streams',
      hint: 'Revenue model, lifetime value, revenue, gross margin',
      aliases: REVENUE,
    },
  ],
  swot: [
    {
      key: 'strengths',
      name: 'Strengths',
      hint: 'What do we do well?',
      tone: 'green',
      aliases: ['strengths', 'strength'],
    },
    {
      key: 'weaknesses',
      name: 'Weaknesses',
      hint: 'Where do we fall short?',
      tone: 'red',
      aliases: ['weaknesses', 'weakness'],
    },
    {
      key: 'opportunities',
      name: 'Opportunities',
      hint: 'What could we take advantage of?',
      tone: 'blue',
      aliases: ['opportunities', 'opportunity'],
    },
    { key: 'threats', name: 'Threats', hint: 'What could hurt us?', tone: 'amber', aliases: ['threats', 'threat'] },
  ],
};

const top = (key: string, x: number, y = 0, h = 2): Cell => ({ key, x: x * 2, w: 2, y, h });
const BOTTOM = [
  { key: 'costs', x: 0, w: 5, y: 2, h: 1 },
  { key: 'revenue', x: 5, w: 5, y: 2, h: 1 },
];

/** the classic layouts, on a 10-column grid */
export const GRID: Record<CanvasType, Cell[]> = {
  business: [
    top('partners', 0),
    top('activities', 1, 0, 1),
    top('resources', 1, 1, 1),
    top('value', 2),
    top('relationships', 3, 0, 1),
    top('channels', 3, 1, 1),
    top('segments', 4),
    ...BOTTOM,
  ],
  lean: [
    top('problem', 0),
    top('solution', 1, 0, 1),
    top('metrics', 1, 1, 1),
    top('uvp', 2),
    top('advantage', 3, 0, 1),
    top('channels', 3, 1, 1),
    top('segments', 4),
    ...BOTTOM,
  ],
  swot: [
    { key: 'strengths', x: 0, w: 5, y: 0, h: 1 },
    { key: 'weaknesses', x: 5, w: 5, y: 0, h: 1 },
    { key: 'opportunities', x: 0, w: 5, y: 1, h: 1 },
    { key: 'threats', x: 5, w: 5, y: 1, h: 1 },
  ],
};

export interface CItem {
  id: string;
  text: string;
  block: string;
  tone?: string;
  line: number;
}

export interface CBlock {
  key: string;
  name: string;
  hint: string;
  tone?: string;
  /** replaces the hint */
  text?: string;
  /** the block line, when the body has one */
  line?: number;
  items: CItem[];
}

export type Hints = 'auto' | 'show' | 'hide';

export interface Canvas {
  type: CanvasType;
  /** in the type's reading order, one per block whether written or not */
  blocks: CBlock[];
  items: CItem[];
  hints: Hints;
}

/** the type a `type:` prop names, else business */
export const typeOf = (v: string | undefined): CanvasType => {
  const t = v?.trim().toLowerCase();
  return t === 'lean' || t === 'swot' ? t : 'business';
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** a block line: the block's words, an optional `[color]`, then `: hint` */
function headRe(aliases: string[]): RegExp {
  const words = [...aliases].sort((a, b) => b.length - a.length).map((a) => esc(a).replace(/ /g, '[\\s_-]+'));
  return new RegExp(`^(${words.join('|')})(?![\\w-])\\s*(?:\\[([^\\]]*)\\])?\\s*(?::\\s*(.*))?$`, 'i');
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, ' ');

const HEADS = Object.fromEntries(
  TYPES.map((t) => {
    const byAlias = new Map<string, string>();
    for (const b of BLOCKS[t]) {
      for (const a of b.aliases) {
        byAlias.set(a, b.key);
      }
    }
    return [t, { re: headRe([...byAlias.keys()]), byAlias }];
  }),
) as Record<CanvasType, { re: RegExp; byAlias: Map<string, string> }>;

/** a block line of any type, to warn about one that belongs to another */
const ANY_HEAD = headRe([...new Set(TYPES.flatMap((t) => BLOCKS[t].flatMap((b) => b.aliases)))]);

/** the block a line opens for this type, with its colour group and hint text */
export function readHead(
  core: string,
  type: CanvasType,
): { key: string; words: string; color?: string; text?: string } | null {
  const h = HEADS[type];
  const m = core.match(h.re);
  if (!m) {
    return null;
  }
  return { key: h.byAlias.get(norm(m[1]))!, words: m[1], color: m[2], text: m[3] };
}

export function parseCanvas(body: string[], props: Props, warn: (i: number, msg: string) => void): Canvas {
  const type = typeOf(props.type);
  const blocks: CBlock[] = BLOCKS[type].map((b) => ({
    key: b.key,
    name: b.name,
    hint: b.hint,
    tone: b.tone,
    items: [],
  }));
  const byKey = new Map(blocks.map((b) => [b.key, b]));
  const items: CItem[] = [];
  const seen = new Set<string>([...blocks.map((b) => b.key), 'size']);
  const lines = body.map((l) => l.trim());
  const ind = body.filter((l, i) => lines[i] && !lines[i].startsWith('%%')).map(indentOf);
  const base = Math.min(...ind);
  /** some lines are indented deeper: a plain line at the outer indent is then a block line */
  const nested = ind.some((n) => n > base);
  let current: CBlock | undefined;
  /** under an unknown block line: its items are dropped with it */
  let lost = false;
  body.forEach((raw, i) => {
    const line = lines[i];
    if (!line || line.startsWith('%%')) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const item = isItemLine(core);
    const head = item ? null : readHead(core, type);
    if (head) {
      const b = byKey.get(head.key)!;
      b.line ??= i;
      const tone = tail.color ?? (head.color ? colorOf(head.color) : undefined);
      if (tone) {
        b.tone = tone;
      }
      if (head.text?.trim()) {
        b.text = unquote(head.text.trim());
      }
      current = b;
      lost = false;
      return;
    }
    if (!item && (ANY_HEAD.test(core) || (nested && indentOf(raw) === base))) {
      const names = BLOCKS[type].map((b) => b.aliases[0]).join(', ');
      warn(i, `canvas: "${core}" is not a ${type} canvas block (${names})`);
      current = undefined;
      lost = true;
      return;
    }
    const text = itemName(core);
    if (!text || lost) {
      return;
    }
    if (!current) {
      return warn(i, `canvas: "${text}" comes before any block line`);
    }
    const id = partId(text, seen, `i${items.length + 1}`, /^i\d+$/);
    const it: CItem = { id, text, block: current.key, tone: tail.color, line: i };
    items.push(it);
    current.items.push(it);
  });
  const h = props.hints?.trim().toLowerCase();
  const hints: Hints = h === 'show' || h === 'hide' ? h : 'auto';
  return { type, blocks, items, hints };
}
