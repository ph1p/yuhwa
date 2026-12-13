/** Canvas body: block lines and the items under them. */
import type { Props } from '../../plugin.ts';
import { onlyColor, splitTrailingProps, unquote } from '../../plugin.ts';
import { colorOf, indentOf, isComment, isItemLine, itemName, partId, pick } from '../shared.ts';

type CanvasType = 'business' | 'lean' | 'swot';

export const TYPES: CanvasType[] = ['business', 'lean', 'swot'];

/** a block of a canvas type: its key (the part id and the word its line starts with), heading, hint and default tone */
interface BlockDef {
  key: string;
  name: string;
  hint: string;
  tone?: string;
  /** other names for the block: not accepted, the warning names the key to write */
  others: string[];
}

/** a block's place on the grid: columns of a 10-wide grid, rows 0 and 1 on top, row 2 underneath */
interface Cell {
  key: string;
  x: number;
  w: number;
  y: number;
  h: number;
}

const CHANNELS = ['channel'];
const SEGMENTS = ['customer segments', 'customer segment', 'customers'];
const COSTS = ['cost structure', 'cost'];
const REVENUE = ['revenue streams', 'revenue stream', 'revenues'];

/** each type's blocks, in reading order */
const BLOCKS: Record<CanvasType, BlockDef[]> = {
  business: [
    {
      key: 'partners',
      name: 'Key Partners',
      hint: 'Who are our key partners and suppliers?',
      others: ['key partners', 'key partner'],
    },
    {
      key: 'activities',
      name: 'Key Activities',
      hint: 'What key activities does our value proposition require?',
      others: ['key activities'],
    },
    {
      key: 'resources',
      name: 'Key Resources',
      hint: 'What key resources does our value proposition require?',
      others: ['key resources'],
    },
    {
      key: 'value',
      name: 'Value Propositions',
      hint: 'What value do we deliver to the customer?',
      others: ['value propositions', 'value proposition'],
    },
    {
      key: 'relationships',
      name: 'Customer Relationships',
      hint: 'What relationship does each customer segment expect?',
      others: ['customer relationships', 'customer relationship'],
    },
    {
      key: 'channels',
      name: 'Channels',
      hint: 'Through which channels do our customers want to be reached?',
      others: CHANNELS,
    },
    { key: 'segments', name: 'Customer Segments', hint: 'For whom are we creating value?', others: SEGMENTS },
    {
      key: 'costs',
      name: 'Cost Structure',
      hint: 'What are the most important costs in our business model?',
      others: COSTS,
    },
    {
      key: 'revenue',
      name: 'Revenue Streams',
      hint: 'For what value are our customers willing to pay?',
      others: REVENUE,
    },
  ],
  lean: [
    { key: 'problem', name: 'Problem', hint: 'Top three problems', others: ['problems'] },
    { key: 'solution', name: 'Solution', hint: 'Top three features', others: ['solutions'] },
    {
      key: 'metrics',
      name: 'Key Metrics',
      hint: 'Key activities you measure',
      others: ['key metrics', 'key metric'],
    },
    {
      key: 'uvp',
      name: 'Unique Value Proposition',
      hint: 'Single, clear, compelling message that says why you are different',
      others: ['unique value proposition', 'value proposition', 'value propositions', 'value'],
    },
    {
      key: 'advantage',
      name: 'Unfair Advantage',
      hint: 'Cannot be easily copied or bought',
      others: ['unfair advantage'],
    },
    { key: 'channels', name: 'Channels', hint: 'Path to customers', others: CHANNELS },
    { key: 'segments', name: 'Customer Segments', hint: 'Target customers', others: SEGMENTS },
    {
      key: 'costs',
      name: 'Cost Structure',
      hint: 'Customer acquisition, distribution, hosting, people',
      others: COSTS,
    },
    {
      key: 'revenue',
      name: 'Revenue Streams',
      hint: 'Revenue model, lifetime value, revenue, gross margin',
      others: REVENUE,
    },
  ],
  swot: [
    {
      key: 'strengths',
      name: 'Strengths',
      hint: 'What do we do well?',
      tone: 'green',
      others: ['strength'],
    },
    {
      key: 'weaknesses',
      name: 'Weaknesses',
      hint: 'Where do we fall short?',
      tone: 'red',
      others: ['weakness'],
    },
    {
      key: 'opportunities',
      name: 'Opportunities',
      hint: 'What could we take advantage of?',
      tone: 'blue',
      others: ['opportunity'],
    },
    { key: 'threats', name: 'Threats', hint: 'What could hurt us?', tone: 'amber', others: ['threat'] },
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

export const HINTS = ['auto', 'show', 'hide'] as const;

type Hints = (typeof HINTS)[number];

export interface Canvas {
  type: CanvasType;
  /** in the type's reading order, one per block whether written or not */
  blocks: CBlock[];
  hints: Hints;
}

/** every item, block by block */
export const itemsOf = (cv: Canvas): CItem[] => cv.blocks.flatMap((block) => block.items);

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** a block line: the block's word, an optional `[color]`, then `: hint` */
function headRe(words: string[]): RegExp {
  const alternatives = [...words]
    .sort((left, right) => right.length - left.length)
    .map((word) => escapeRegex(word).replace(/ /g, '[\\s_-]+'));
  return new RegExp(`^(${alternatives.join('|')})(?![\\w-])\\s*(?:\\[([^\\]]*)\\])?\\s*(?::\\s*(.*))?$`, 'i');
}

const norm = (text: string) => text.toLowerCase().replace(/[\s_-]+/g, ' ');

const HEADS = Object.fromEntries(TYPES.map((type) => [type, headRe(BLOCKS[type].map((block) => block.key))])) as Record<
  CanvasType,
  RegExp
>;

/** another name for a block of this type, mapped to the key to write */
const OTHERS = Object.fromEntries(
  TYPES.map((type) => [
    type,
    new Map(BLOCKS[type].flatMap((block) => block.others.map((other) => [other, block.key] as const))),
  ]),
) as Record<CanvasType, Map<string, string>>;

/** a block line of any type or another name for one, to warn about */
const ANY_HEAD = headRe([
  ...new Set(TYPES.flatMap((type) => BLOCKS[type].flatMap((block) => [block.key, ...block.others]))),
]);

/** the block a line opens for this type, with its color group and hint text */
export function readHead(
  core: string,
  type: CanvasType,
): { key: string; words: string; color?: string; text?: string } | null {
  const match = core.match(HEADS[type]);
  if (!match) {
    return null;
  }
  return { key: match[1].toLowerCase(), words: match[1], color: match[2], text: match[3] };
}

export function parseCanvas(body: string[], props: Props, warn: (line: number, message: string) => void): Canvas {
  const type = pick(props.type?.trim().toLowerCase(), TYPES);
  const blocks: CBlock[] = BLOCKS[type].map((def) => ({
    key: def.key,
    name: def.name,
    hint: def.hint,
    tone: def.tone,
    items: [],
  }));
  const byKey = new Map(blocks.map((block) => [block.key, block]));
  let items = 0;
  const seen = new Set<string>([...blocks.map((block) => block.key), 'size']);
  const lines = body.map((line) => line.trim());
  const indents = body.filter((_, index) => lines[index] && !isComment(lines[index])).map(indentOf);
  const base = Math.min(...indents);
  /** some lines are indented deeper: a plain line at the outer indent is then a block line */
  const nested = indents.some((indent) => indent > base);
  let current: CBlock | undefined;
  /** under an unknown block line: its items are dropped with it */
  let lost = false;
  body.forEach((raw, lineIndex) => {
    const line = lines[lineIndex];
    if (!line || isComment(line)) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    const item = isItemLine(core);
    const head = item ? null : readHead(core, type);
    if (head) {
      const block = byKey.get(head.key)!;
      block.line ??= lineIndex;
      const tone = tail.color ?? (head.color ? colorOf(head.color) : undefined);
      if (tone) {
        block.tone = tone;
      }
      if (head.text?.trim()) {
        block.text = unquote(head.text.trim());
      }
      current = block;
      lost = false;
      return;
    }
    if (!item && (ANY_HEAD.test(core) || (nested && indentOf(raw) === base))) {
      const word = core.match(ANY_HEAD)?.[1];
      const key = word && OTHERS[type].get(norm(word));
      const names = BLOCKS[type].map((def) => def.key).join(', ');
      warn(
        lineIndex,
        key
          ? `canvas: unknown block "${word}": write ${key}`
          : `canvas: "${core}" is not a ${type} canvas block (${names})`,
      );
      current = undefined;
      lost = true;
      return;
    }
    const text = itemName(core);
    if (!text || lost) {
      return;
    }
    if (!current) {
      return warn(lineIndex, `canvas: "${text}" comes before any block line`);
    }
    const id = partId(text, seen, `i${++items}`, /^i\d+$/);
    current.items.push({ id, text, block: current.key, tone: tail.color, line: lineIndex });
  });
  return { type, blocks, hints: pick(props.hints?.trim().toLowerCase(), HINTS) };
}
