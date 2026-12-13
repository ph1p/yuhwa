/** Cynefin edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, recolor, setLineProp, setTrailingProp, splitTrailingProps } from '../../plugin.ts';
import {
  ARROW_RE,
  type CItem,
  type Cynefin,
  DOMAIN_INFO,
  DOMAIN_WORDS,
  DOMAIN_RE,
  DOMAINS,
  type DomainKey,
  parseCynefin,
} from './parse.ts';
import { ITEM_BULLET, moveActions, padOf } from '../shared.ts';

/** a domain line: its word, an optional `[props]` group, then `: text` */
const HEAD_RE = /^(\s*[A-Za-z]+)(?:\s*\[([^\]]*)\])?(\s*(?::.*)?)$/;
/** the same, on the trimmed line without trailing props: the head before `: text` */
const DOMAIN_HEAD_RE = /^([A-Za-z]+\b\s*(?:\[[^\]]*\])?)\s*(?::.*)?$/;

/** the word a domain line is written with */
const wordOf = (key: DomainKey) => (key === 'confused' ? 'confusion' : key);
const WORDS = DOMAINS.map(wordOf);

/** a copy of `body` with `drop` lines at `at` replaced by `add` */
function spliced(body: string[], at: number, drop: number, ...add: string[]): string[] {
  const out = [...body];
  out.splice(at, drop, ...add);
  return out;
}

/** a trimmed line split into its text and the trailing color group, as written */
function split(line: string): { pad: string; core: string; tail: string } {
  const trimmed = line.trim();
  const [core] = splitTrailingProps(trimmed, onlyColor);
  return { pad: padOf(line), core, tail: trimmed.slice(core.length) };
}

/** the id of the item on body line `line` once `body` is read again */
const idAt = (body: string[], line: number) =>
  parseCynefin(body, {}, () => {}).items.find((entry) => entry.line === line)?.id;

/** the domains, then the items in body order */
export function cynefinParts(cynefin: Cynefin): PanelPart[] {
  return [
    ...DOMAINS.map((key): PanelPart => ({
      id: key,
      label: DOMAIN_INFO[key].name,
      kind: 'domain',
      tone: cynefin.domains[key].tone,
      fields: { description: 'text' },
      values: cynefin.domains[key].text ? { description: cynefin.domains[key].text } : {},
      actions: ['add'],
      adds: 'item',
    })),
    ...cynefin.items.map((item): PanelPart => {
      const siblings = cynefin.domains[item.domain].items;
      const index = siblings.indexOf(item);
      return {
        id: item.id,
        label: item.name,
        kind: 'item',
        tone: item.tone,
        fields: { text: 'text', domain: WORDS },
        values: { text: item.name, domain: wordOf(item.domain) },
        actions: [...moveActions(index, siblings.length), 'remove'],
      };
    }),
  ];
}

const recolorPart = recolor<Cynefin>((body, id, tone, cynefin) => {
  const domain = cynefin.domains[id as DomainKey];
  const out = [...body];
  if (domain) {
    if (domain.line === undefined || body[domain.line] === undefined) {
      // no line for that domain yet: add one
      return tone ? [...body, `${wordOf(domain.key)} [${tone}]`] : null;
    }
    out[domain.line] = setLineProp(body[domain.line], HEAD_RE, 'color', tone, onlyColor);
    return out;
  }
  const item = cynefin.items.find((entry) => entry.id === id);
  if (!item || body[item.line] === undefined) {
    return null;
  }
  out[item.line] = setTrailingProp(body[item.line], 'color', tone || null, onlyColor);
  return out;
});

/** set or clear a domain's description (`complex: text`); a domain without a line gets one */
function editDescription(body: string[], key: DomainKey, value: string, cynefin: Cynefin): PartChange | null {
  const token = /\]\s*$|^"/.test(value) ? `"${value.replace(/"/g, "'")}"` : value;
  const domain = cynefin.domains[key];
  if (domain.line === undefined) {
    return value ? { body: [...body, `${wordOf(key)}: ${token}`], id: key } : null;
  }
  const { pad, core, tail } = split(body[domain.line]);
  const match = core.match(DOMAIN_HEAD_RE);
  if (!match) {
    return null;
  }
  const head = match[1].trimEnd();
  const out = `${pad}${value ? `${head}: ${token}` : head}${tail}`;
  return out === body[domain.line] ? null : { body: spliced(body, domain.line, 1, out), id: key };
}

/** `New item`, `New item 2`, … */
function freshName(cynefin: Cynefin): string {
  const names = new Set(cynefin.items.map((entry) => entry.name.toLowerCase()));
  let name = 'New item';
  for (let suffix = 2; names.has(name.toLowerCase()); suffix++) {
    name = `New item ${suffix}`;
  }
  return name;
}

/**
 * where a new item of domain `key` goes: after its last item, else right
 * under its line; null when the domain has no line yet
 */
function slotIn(body: string[], cynefin: Cynefin, key: DomainKey, skip?: CItem): { at: number; pad: string } | null {
  const items = cynefin.domains[key].items.filter((entry) => entry !== skip);
  if (items.length) {
    const last = items[items.length - 1].line;
    return { at: last + 1, pad: padOf(body[last]) };
  }
  const line = cynefin.domains[key].line;
  return line === undefined ? null : { at: line + 1, pad: `${padOf(body[line])}  ` };
}

/** a new item under a domain, written like the items around it (quoted, bullet or plain) */
function addItem(body: string[], key: DomainKey, cynefin: Cynefin): PartChange | null {
  const name = freshName(cynefin);
  const sample = cynefin.domains[key].items[0];
  let text = name;
  if (sample) {
    const { core } = split(body[sample.line]);
    const bullet = core.match(ITEM_BULLET)?.[0];
    text = bullet ? `${bullet}${name}` : core.startsWith('"') ? `"${name}"` : name;
  }
  const slot = slotIn(body, cynefin, key);
  if (!slot) {
    const next = [...body, wordOf(key), `  ${text}`];
    return { body: next, id: idAt(next, next.length - 1) };
  }
  const next = spliced(body, slot.at, 0, `${slot.pad}${text}`);
  return { body: next, id: idAt(next, slot.at) };
}

/** an item's name as an arrow end writes it */
const endTok = (name: string) => (/->|:|^\s|\s$/.test(name) ? `"${name}"` : name);

/** the arrows that start or end at item `id` */
const arrowsAt = (cynefin: Cynefin, id: string) =>
  cynefin.arrows.filter(
    (arrow) => (arrow.from.kind === 'item' && arrow.from.id === id) || (arrow.to.kind === 'item' && arrow.to.id === id),
  );

/** rename an item, keeping its bullet, quotes and color; arrows to it follow */
function renameItem(body: string[], item: CItem, value: string, cynefin: Cynefin): PartChange | null {
  if (!value || value.includes('"') || value === item.name) {
    return null;
  }
  const { pad, core, tail } = split(body[item.line]);
  const bullet = core.match(ITEM_BULLET)?.[0] ?? '';
  const quoted = core.slice(bullet.length).startsWith('"');
  // a bare line that would read as something else is quoted
  const odd =
    !bullet &&
    (DOMAIN_RE.test(value) ||
      ARROW_RE.test(value) ||
      /^(title|acc(Title|Descr))\b|^%%|^[-*]\s/i.test(value) ||
      value !== value.trim());
  const token = quoted || odd || /\]\s*$/.test(value) ? `"${value}"` : value;
  const out = [...body];
  out[item.line] = `${pad}${bullet}${token}${tail}`;
  for (const arrow of arrowsAt(cynefin, item.id)) {
    const arrowLine = split(body[arrow.line]);
    const match = new RegExp(ARROW_RE.source, 'd').exec(arrowLine.core);
    if (!match?.indices?.[1] || !match.indices[3]) {
      continue;
    }
    const subs = [
      [arrow.to, match.indices[3]],
      [arrow.from, match.indices[1]],
    ] as const;
    let core = arrowLine.core;
    for (const [end, [start, stop]] of subs) {
      if (end.kind === 'item' && end.id === item.id) {
        core = core.slice(0, start) + endTok(value) + core.slice(stop);
      }
    }
    out[arrow.line] = `${arrowLine.pad}${core}${arrowLine.tail}`;
  }
  return { body: out, id: idAt(out, item.line) };
}

/** move an item under another domain: after that domain's items, else under its line, else a new line */
function moveItem(body: string[], item: CItem, value: string, cynefin: Cynefin): PartChange | null {
  const key = DOMAIN_WORDS[value.toLowerCase()];
  if (!key || key === item.domain) {
    return null;
  }
  const text = body[item.line].trim();
  const slot = slotIn(body, cynefin, key, item);
  if (!slot) {
    const next = [...body.filter((_, index) => index !== item.line), wordOf(key), `  ${text}`];
    return { body: next, id: idAt(next, next.length - 1) };
  }
  const out = spliced(body, slot.at, 0, `${slot.pad}${text}`);
  const next = out.filter((_, index) => index !== (item.line < slot.at ? item.line : item.line + 1));
  return { body: next, id: idAt(next, item.line < slot.at ? slot.at - 1 : slot.at) };
}

/** an edit to an item: rename, domain, up, down, remove */
function editItem(body: string[], edit: PartEdit, item: CItem, cynefin: Cynefin): PartChange | null {
  if (edit.op === 'remove') {
    const drop = new Set([item.line, ...arrowsAt(cynefin, item.id).map((arrow) => arrow.line)]);
    return { body: body.filter((_, index) => !drop.has(index)) };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const siblings = cynefin.domains[item.domain].items;
    const neighbour = siblings[siblings.indexOf(item) + (edit.op === 'up' ? -1 : 1)];
    if (!neighbour) {
      return null;
    }
    // each line keeps its indentation; the texts trade places
    const next = [...body];
    next[item.line] = padOf(body[item.line]) + body[neighbour.line].trim();
    next[neighbour.line] = padOf(body[neighbour.line]) + body[item.line].trim();
    return { body: next, id: idAt(next, neighbour.line) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const value = edit.value?.trim() ?? '';
  if (edit.key === 'text') {
    return renameItem(body, item, value, cynefin);
  }
  if (edit.key === 'domain') {
    return moveItem(body, item, value, cynefin);
  }
  return null;
}

/**
 * One edit to the cynefin body:
 * - a domain: its description (`complex: text`), its color; `add` puts a new
 *   item under it (its line comes when it has none);
 * - an item: rename it (arrows to it follow), move it to another domain, up
 *   or down among its domain's items, color; remove drops it with its arrows.
 */
export function editCynefin(body: string[], edit: PartEdit, cynefin: Cynefin): PartChange | null {
  if (edit.op === 'set' && edit.key === 'color') {
    return recolorPart(body, edit, cynefin);
  }
  if (edit.id === undefined) {
    return null;
  }
  if ((DOMAINS as string[]).includes(edit.id)) {
    const key = edit.id as DomainKey;
    if (edit.op === 'add') {
      return addItem(body, key, cynefin);
    }
    return edit.op === 'set' && edit.key === 'description'
      ? editDescription(body, key, edit.value?.trim() ?? '', cynefin)
      : null;
  }
  const item = cynefin.items.find((entry) => entry.id === edit.id);
  return item ? editItem(body, edit, item, cynefin) : null;
}
