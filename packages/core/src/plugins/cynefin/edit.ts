/** Cynefin edits: the parts an editor lists and the body changes it asks for. */
import type { PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, recolor, setLineProp, setTrailingProp, splitTrailingProps } from '../../plugin.ts';
import {
  ARROW_RE,
  BULLET_RE,
  type CItem,
  type Cynefin,
  DOMAIN_ALIASES,
  DOMAIN_INFO,
  DOMAIN_RE,
  DOMAINS,
  type DomainKey,
  parseCynefin,
} from './parse.ts';

/** a domain line: its word, an optional `[props]` group, then `: text` */
const HEAD_RE = /^(\s*[A-Za-z]+)(?:\s*\[([^\]]*)\])?(\s*(?::.*)?)$/;
/** the same, on the trimmed line without trailing props: the head before `: text` */
const DOMAIN_HEAD_RE = /^([A-Za-z]+\b\s*(?:\[[^\]]*\])?)\s*(?::.*)?$/;

/** the word a domain line is written with */
const wordOf = (key: DomainKey) => (key === 'confused' ? 'confusion' : key);
const WORDS = DOMAINS.map(wordOf);

const padOf = (line: string) => line.match(/^\s*/)![0];

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]): string[] {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

/** a trimmed line split into its text and the trailing colour group, as written */
function split(line: string): { pad: string; core: string; tail: string } {
  const t = line.trim();
  const [core] = splitTrailingProps(t, onlyColor);
  return { pad: padOf(line), core, tail: t.slice(core.length) };
}

/** the id of the item on body line `line` once `body` is read again */
const idAt = (body: string[], line: number) => parseCynefin(body, {}, () => {}).items.find((x) => x.line === line)?.id;

/** the domains, then the items in body order */
export function cynefinParts(cy: Cynefin): PanelPart[] {
  return [
    ...DOMAINS.map((key): PanelPart => ({
      id: key,
      label: DOMAIN_INFO[key].name,
      kind: 'domain',
      tone: cy.domains[key].tone,
      fields: { description: 'text' },
      values: cy.domains[key].text ? { description: cy.domains[key].text } : {},
      actions: ['add'],
      adds: 'item',
    })),
    ...cy.items.map((it): PanelPart => {
      const sibs = cy.domains[it.domain].items;
      const k = sibs.indexOf(it);
      return {
        id: it.id,
        label: it.name,
        kind: 'item',
        tone: it.tone,
        fields: { text: 'text', domain: WORDS },
        values: { text: it.name, domain: wordOf(it.domain) },
        actions: [...(k > 0 ? ['up' as const] : []), ...(k < sibs.length - 1 ? ['down' as const] : []), 'remove'],
      };
    }),
  ];
}

const recolorPart = recolor<Cynefin>((body, id, tone, cy) => {
  const dom = cy.domains[id as DomainKey];
  const out = [...body];
  if (dom) {
    if (dom.line === undefined || body[dom.line] === undefined) {
      // no line for that domain yet: add one
      return tone ? [...body, `${wordOf(dom.key)} [${tone}]`] : null;
    }
    out[dom.line] = setLineProp(body[dom.line], HEAD_RE, 'color', tone, onlyColor);
    return out;
  }
  const it = cy.items.find((x) => x.id === id);
  if (!it || body[it.line] === undefined) {
    return null;
  }
  out[it.line] = setTrailingProp(body[it.line], 'color', tone || null, onlyColor);
  return out;
});

/** set or clear a domain's description (`complex: text`); a domain without a line gets one */
function editDescription(body: string[], key: DomainKey, value: string, cy: Cynefin): PartChange | null {
  const tok = /\]\s*$|^"/.test(value) ? `"${value.replace(/"/g, "'")}"` : value;
  const dom = cy.domains[key];
  if (dom.line === undefined) {
    return value ? { body: [...body, `${wordOf(key)}: ${tok}`], id: key } : null;
  }
  const { pad, core, tail } = split(body[dom.line]);
  const m = core.match(DOMAIN_HEAD_RE);
  if (!m) {
    return null;
  }
  const head = m[1].trimEnd();
  const out = `${pad}${value ? `${head}: ${tok}` : head}${tail}`;
  return out === body[dom.line] ? null : { body: spliced(body, dom.line, 1, out), id: key };
}

/** `New item`, `New item 2`, … */
function freshName(cy: Cynefin): string {
  const names = new Set(cy.items.map((x) => x.name.toLowerCase()));
  let name = 'New item';
  for (let k = 2; names.has(name.toLowerCase()); k++) {
    name = `New item ${k}`;
  }
  return name;
}

/**
 * where a new item of domain `key` goes: after its last item, else right
 * under its line; null when the domain has no line yet
 */
function slotIn(body: string[], cy: Cynefin, key: DomainKey, skip?: CItem): { at: number; pad: string } | null {
  const items = cy.domains[key].items.filter((x) => x !== skip);
  if (items.length) {
    const last = items[items.length - 1].line;
    return { at: last + 1, pad: padOf(body[last]) };
  }
  const line = cy.domains[key].line;
  return line === undefined ? null : { at: line + 1, pad: `${padOf(body[line])}  ` };
}

/** a new item under a domain, written like the items around it (quoted, bullet or plain) */
function addItem(body: string[], key: DomainKey, cy: Cynefin): PartChange | null {
  const name = freshName(cy);
  const sample = cy.domains[key].items[0];
  let text = `"${name}"`;
  if (sample) {
    const { core } = split(body[sample.line]);
    const bullet = core.match(BULLET_RE)?.[0];
    text = bullet ? `${bullet}${name}` : core.startsWith('"') ? `"${name}"` : name;
  }
  const slot = slotIn(body, cy, key);
  if (!slot) {
    const next = [...body, wordOf(key), `  ${text}`];
    return { body: next, id: idAt(next, next.length - 1) };
  }
  const next = spliced(body, slot.at, 0, `${slot.pad}${text}`);
  return { body: next, id: idAt(next, slot.at) };
}

/** an item's name as an arrow end writes it */
const endTok = (name: string) => (/-\.?->|->|:|^\s|\s$/.test(name) ? `"${name}"` : name);

/** the arrows that start or end at item `id` */
const arrowsAt = (cy: Cynefin, id: string) =>
  cy.arrows.filter((a) => (a.from.kind === 'item' && a.from.id === id) || (a.to.kind === 'item' && a.to.id === id));

/** rename an item, keeping its bullet, quotes and colour; arrows to it follow */
function renameItem(body: string[], it: CItem, value: string, cy: Cynefin): PartChange | null {
  if (!value || value.includes('"') || value === it.name) {
    return null;
  }
  const { pad, core, tail } = split(body[it.line]);
  const bullet = core.match(BULLET_RE)?.[0] ?? '';
  const quoted = core.slice(bullet.length).startsWith('"');
  // a bare line that would read as something else is quoted
  const odd =
    !bullet &&
    (DOMAIN_RE.test(value) ||
      ARROW_RE.test(value) ||
      /^(title|acc(Title|Descr))\b|^%%|^[-*]\s/i.test(value) ||
      value !== value.trim());
  const tok = quoted || odd || /\]\s*$/.test(value) ? `"${value}"` : value;
  const out = [...body];
  out[it.line] = `${pad}${bullet}${tok}${tail}`;
  for (const a of arrowsAt(cy, it.id)) {
    const s = split(body[a.line]);
    const m = new RegExp(ARROW_RE.source, 'd').exec(s.core);
    if (!m?.indices?.[1] || !m.indices[3]) {
      continue;
    }
    const subs = [
      [a.to, m.indices[3]],
      [a.from, m.indices[1]],
    ] as const;
    let core = s.core;
    for (const [end, [x, y]] of subs) {
      if (end.kind === 'item' && end.id === it.id) {
        core = core.slice(0, x) + endTok(value) + core.slice(y);
      }
    }
    out[a.line] = `${s.pad}${core}${s.tail}`;
  }
  return { body: out, id: idAt(out, it.line) };
}

/** move an item under another domain: after that domain's items, else under its line, else a new line */
function moveItem(body: string[], it: CItem, value: string, cy: Cynefin): PartChange | null {
  const key = DOMAIN_ALIASES[value.toLowerCase()];
  if (!key || key === it.domain) {
    return null;
  }
  const text = body[it.line].trim();
  const slot = slotIn(body, cy, key, it);
  if (!slot) {
    const next = [...body.filter((_, i) => i !== it.line), wordOf(key), `  ${text}`];
    return { body: next, id: idAt(next, next.length - 1) };
  }
  const out = spliced(body, slot.at, 0, `${slot.pad}${text}`);
  const next = out.filter((_, i) => i !== (it.line < slot.at ? it.line : it.line + 1));
  return { body: next, id: idAt(next, it.line < slot.at ? slot.at - 1 : slot.at) };
}

/** an edit to an item: rename, domain, up, down, remove */
function editItem(body: string[], edit: PartEdit, it: CItem, cy: Cynefin): PartChange | null {
  if (edit.op === 'remove') {
    const drop = new Set([it.line, ...arrowsAt(cy, it.id).map((a) => a.line)]);
    return { body: body.filter((_, i) => !drop.has(i)) };
  }
  if (edit.op === 'up' || edit.op === 'down') {
    const sibs = cy.domains[it.domain].items;
    const o = sibs[sibs.indexOf(it) + (edit.op === 'up' ? -1 : 1)];
    if (!o) {
      return null;
    }
    // each line keeps its indentation; the texts trade places
    const next = [...body];
    next[it.line] = padOf(body[it.line]) + body[o.line].trim();
    next[o.line] = padOf(body[o.line]) + body[it.line].trim();
    return { body: next, id: idAt(next, o.line) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const v = edit.value?.trim() ?? '';
  if (edit.key === 'text') {
    return renameItem(body, it, v, cy);
  }
  if (edit.key === 'domain') {
    return moveItem(body, it, v, cy);
  }
  return null;
}

/**
 * One edit to the cynefin body:
 * - a domain: its description (`complex: text`), its colour; `add` puts a new
 *   item under it (its line comes when it has none);
 * - an item: rename it (arrows to it follow), move it to another domain, up
 *   or down among its domain's items, colour; remove drops it with its arrows.
 */
export function editCynefin(body: string[], edit: PartEdit, cy: Cynefin): PartChange | null {
  if (edit.op === 'set' && edit.key === 'color') {
    return recolorPart(body, edit, cy);
  }
  if (edit.id === undefined) {
    return null;
  }
  if ((DOMAINS as string[]).includes(edit.id)) {
    const key = edit.id as DomainKey;
    if (edit.op === 'add') {
      return addItem(body, key, cy);
    }
    return edit.op === 'set' && edit.key === 'description'
      ? editDescription(body, key, edit.value?.trim() ?? '', cy)
      : null;
  }
  const it = cy.items.find((x) => x.id === edit.id);
  return it ? editItem(body, edit, it, cy) : null;
}
