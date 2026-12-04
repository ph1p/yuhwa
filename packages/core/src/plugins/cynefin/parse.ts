/** Cynefin body: domain lines, the items under them, and arrows. */
import type { Props } from '../../plugin.ts';
import { onlyColor, splitTrailingProps, unquote } from '../../plugin.ts';
import { partId } from '../shared.ts';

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

/** every word a domain line may start with */
export const DOMAIN_ALIASES: Record<string, DomainKey> = {
  complex: 'complex',
  complicated: 'complicated',
  clear: 'clear',
  obvious: 'clear',
  simple: 'clear',
  chaotic: 'chaotic',
  chaos: 'chaotic',
  confused: 'confused',
  confusion: 'confused',
  disorder: 'confused',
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
  `^(${Object.keys(DOMAIN_ALIASES).join('|')})\\b\\s*(?:\\[([^\\]]*)\\])?\\s*(?::\\s*(.*))?$`,
  'i',
);
export const ARROW_RE: RegExp = /^("[^"]*"|.+?)\s*(-\.->|-->|->)\s*("[^"]*"|.+?)\s*(?::\s*(.*))?$/;
export const BULLET_RE: RegExp = /^[-*]\s+/;

export function parseCynefin(body: string[], props: Props, warn: (i: number, msg: string) => void): Cynefin {
  const domains = Object.fromEntries(DOMAINS.map((key) => [key, { key, items: [] }])) as unknown as Record<
    DomainKey,
    CDomain
  >;
  const items: CItem[] = [];
  const raw: { from: string; to: string; label?: string; tone?: string; dashed: boolean; line: number }[] = [];
  const seen = new Set<string>([...DOMAINS, 'size']);
  let current: DomainKey | undefined;
  body.forEach((line0, i) => {
    const line = line0.trim();
    if (!line || line.startsWith('%%')) {
      return;
    }
    const [core, tail] = splitTrailingProps(line, onlyColor);
    // a bullet or a quoted line is always an item, even when it reads like a domain or an arrow
    const bullet = BULLET_RE.test(core) || /^"[^"]*"$/.test(core);
    const d = bullet ? null : core.match(DOMAIN_RE);
    if (d) {
      const key = DOMAIN_ALIASES[d[1].toLowerCase()];
      const dom = domains[key];
      dom.line = i;
      const tone = tail.color ?? (d[2] ? onlyColorOf(d[2]) : undefined);
      if (tone) {
        dom.tone = tone;
      }
      if (d[3]?.trim()) {
        dom.text = unquote(d[3].trim());
      }
      current = key;
      return;
    }
    const a = bullet ? null : core.match(ARROW_RE);
    if (a) {
      const label = a[4]?.trim();
      raw.push({
        from: unquote(a[1].trim()),
        to: unquote(a[3].trim()),
        label: label ? unquote(label) : undefined,
        tone: tail.color,
        dashed: a[2] === '-.->',
        line: i,
      });
      return;
    }
    if (/^(title|acc(Title|Descr))\b/i.test(core)) {
      return warn(i, 'cynefin: write the title in the panel header');
    }
    const name = unquote(core.replace(BULLET_RE, '').trim());
    if (!name) {
      return;
    }
    if (!current) {
      return warn(
        i,
        `cynefin: "${name}" comes before any domain line (complex, complicated, clear, chaotic, confusion)`,
      );
    }
    const id = partId(name, seen, `i${items.length + 1}`, /^i\d+$/);
    const item: CItem = { id, name, domain: current, tone: tail.color, line: i };
    items.push(item);
    domains[current].items.push(item);
  });
  const resolve = (s: string): End | undefined => {
    const low = s.toLowerCase();
    const key = DOMAIN_ALIASES[low];
    if (key) {
      return { kind: 'domain', key };
    }
    const it = items.find((x) => x.id === low) ?? items.find((x) => x.name.toLowerCase() === low);
    return it && { kind: 'item', id: it.id };
  };
  const same = (a: End, b: End) =>
    a.kind === 'domain' ? b.kind === 'domain' && a.key === b.key : b.kind === 'item' && a.id === b.id;
  const arrows: CArrow[] = [];
  for (const r of raw) {
    const from = resolve(r.from);
    const to = resolve(r.to);
    if (!from || !to) {
      warn(r.line, `cynefin: no domain or item named "${from ? r.to : r.from}"`);
      continue;
    }
    if (same(from, to)) {
      warn(r.line, 'cynefin: an arrow needs two different ends');
      continue;
    }
    arrows.push({ from, to, label: r.label, tone: r.tone, dashed: r.dashed, line: r.line });
  }
  const off = (v: string | undefined) => v !== undefined && /^(hide|false|off|no|none)$/i.test(v);
  return {
    domains,
    items,
    arrows,
    descriptions: !off(props.descriptions),
    wavy: !/^straight$/i.test(props.boundary ?? ''),
  };
}

/** the colour in a `[teal]` or `[color: teal]` group */
function onlyColorOf(s: string): string | undefined {
  const [, p] = splitTrailingProps(`x [${s}]`, onlyColor);
  return p.color;
}
