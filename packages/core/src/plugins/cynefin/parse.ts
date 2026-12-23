/** Cynefin body: domain lines, the items under them, and arrows. */
import type { Props } from '../../plugin.ts';
import { onlyColor, splitTrailingProps, unquote, words } from '../../plugin.ts';
import { colorOf, isItemLine, itemName, partId } from '../shared.ts';

export type DomainKey = 'complex' | 'complicated' | 'clear' | 'chaotic' | 'confused';

/** in drawing order: the four quadrants, then the centre */
export const DOMAINS: DomainKey[] = ['complex', 'complicated', 'chaotic', 'clear', 'confused'];

export const DOMAIN_INFO: Record<DomainKey, { name: string; text: string; tone: string }> = {
  complex: { name: 'Complex', text: 'Probe – Sense – Respond', tone: 'teal' },
  complicated: { name: 'Complicated', text: 'Sense – Analyze – Respond', tone: 'blue' },
  clear: { name: 'Clear', text: 'Sense – Categorize – Respond', tone: 'green' },
  chaotic: { name: 'Chaotic', text: 'Act – Sense – Respond', tone: 'orange' },
  confused: { name: 'Confusion', text: 'Disorder', tone: 'slate' },
};

/** the word each domain line starts with */
export const DOMAIN_WORDS: Record<string, DomainKey> = {
  complex: 'complex',
  complicated: 'complicated',
  clear: 'clear',
  chaotic: 'chaotic',
  confusion: 'confused',
};

/** other names for a domain: not accepted, the warning names the word to write */
const DOMAIN_HINTS: Record<string, string> = {
  obvious: 'clear',
  simple: 'clear',
  chaos: 'chaotic',
  confused: 'confusion',
  disorder: 'confusion',
};

export interface CItem {
  id: string;
  name: string;
  domain: DomainKey;
  tone?: string;
  line: number;
}

export interface CDomain {
  key: DomainKey;
  tone?: string;
  /** replaces the default description */
  text?: string;
  /** the domain line, when the body has one */
  line?: number;
  items: CItem[];
}

export type End = { kind: 'domain'; key: DomainKey } | { kind: 'item'; id: string };

export interface CArrow {
  from: End;
  to: End;
  label?: string;
  tone?: string;
  dashed: boolean;
  line: number;
}

export interface Cynefin {
  domains: Record<DomainKey, CDomain>;
  items: CItem[];
  arrows: CArrow[];
  descriptions: boolean;
  wavy: boolean;
}

export const DOMAIN_RE: RegExp = new RegExp(
  `^(${[...Object.keys(DOMAIN_WORDS), ...Object.keys(DOMAIN_HINTS)].join('|')})\\b\\s*(?:\\[([^\\]]*)\\])?\\s*(?::\\s*(.*))?$`,
  'i',
);
/** a quoted name, or free text that may hold brackets: one group */
const TEXT = String.raw`("[^"]*"|${words()})`;
export const ARROW_RE: RegExp = new RegExp(String.raw`^${TEXT}\s*(-->|->)\s*${TEXT}\s*(?::\s*(.*))?$`);

export function parseCynefin(body: string[], props: Props, warn: (line: number, message: string) => void): Cynefin {
  const domains = Object.fromEntries(DOMAINS.map((key) => [key, { key, items: [] }])) as unknown as Record<
    DomainKey,
    CDomain
  >;
  const items: CItem[] = [];
  const raw: { from: string; to: string; label?: string; tone?: string; dashed: boolean; line: number }[] = [];
  const seen = new Set<string>([...DOMAINS, 'size']);
  let current: DomainKey | undefined;
  /** under a domain line with another tool's word: its items are dropped with it */
  let lost = false;
  body.forEach((rawLine, lineIndex) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('%%')) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    // a bullet or a quoted line is always an item, even when it reads like a domain or an arrow
    const bullet = isItemLine(core);
    const domainMatch = bullet ? null : core.match(DOMAIN_RE);
    if (domainMatch) {
      const word = domainMatch[1].toLowerCase();
      const key = DOMAIN_WORDS[word];
      if (!key) {
        warn(lineIndex, `cynefin: unknown domain "${domainMatch[1]}": write ${DOMAIN_HINTS[word]}`);
        current = undefined;
        lost = true;
        return;
      }
      const domain = domains[key];
      domain.line = lineIndex;
      const tone = tail.color ?? (domainMatch[2] ? colorOf(domainMatch[2]) : undefined);
      if (tone) {
        domain.tone = tone;
      }
      if (domainMatch[3]?.trim()) {
        domain.text = unquote(domainMatch[3].trim());
      }
      current = key;
      lost = false;
      return;
    }
    const arrowMatch = bullet ? null : core.match(ARROW_RE);
    if (arrowMatch) {
      const label = arrowMatch[4]?.trim();
      raw.push({
        from: unquote(arrowMatch[1].trim()),
        to: unquote(arrowMatch[3].trim()),
        label: label ? unquote(label) : undefined,
        tone: tail.color,
        dashed: arrowMatch[2] === '-->',
        line: lineIndex,
      });
      return;
    }
    if (/^(title|acc(Title|Descr))\b/i.test(core)) {
      return warn(lineIndex, 'cynefin: write the title in the panel header');
    }
    const name = itemName(core);
    if (!name || lost) {
      return;
    }
    if (!current) {
      return warn(
        lineIndex,
        `cynefin: "${name}" comes before any domain line (complex, complicated, clear, chaotic, confusion)`,
      );
    }
    const id = partId(name, seen, `i${items.length + 1}`, /^i\d+$/);
    const item: CItem = { id, name, domain: current, tone: tail.color, line: lineIndex };
    items.push(item);
    domains[current].items.push(item);
  });
  const resolve = (name: string): End | undefined => {
    const low = name.toLowerCase();
    const key = DOMAIN_WORDS[low];
    if (key) {
      return { kind: 'domain', key };
    }
    const item = items.find((other) => other.id === low) ?? items.find((other) => other.name.toLowerCase() === low);
    return item && { kind: 'item', id: item.id };
  };
  const same = (left: End, right: End) =>
    left.kind === 'domain'
      ? right.kind === 'domain' && left.key === right.key
      : right.kind === 'item' && left.id === right.id;
  const arrows: CArrow[] = [];
  for (const pending of raw) {
    const from = resolve(pending.from);
    const to = resolve(pending.to);
    if (!from || !to) {
      const end = from ? pending.to : pending.from;
      const hint = DOMAIN_HINTS[end.toLowerCase()];
      warn(pending.line, `cynefin: no domain or item named "${end}"${hint ? `: write ${hint}` : ''}`);
      continue;
    }
    if (same(from, to)) {
      warn(pending.line, 'cynefin: an arrow needs two different ends');
      continue;
    }
    arrows.push({ from, to, label: pending.label, tone: pending.tone, dashed: pending.dashed, line: pending.line });
  }
  const off = (value: string | undefined) => value !== undefined && /^(hide|false|off|no|none)$/i.test(value);
  return {
    domains,
    items,
    arrows,
    descriptions: !off(props.descriptions),
    wavy: !/^straight$/i.test(props.boundary ?? ''),
  };
}
