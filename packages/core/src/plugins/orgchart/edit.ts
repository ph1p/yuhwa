/** Edits from the visual editor, written back into the org chart body. */
import type { PanelOption, PartChange, PartEdit, Props } from '../../plugin.ts';
import { isSafeCss, quote, serializeProps } from '../../plugin.ts';
import { addChild, blockEnd, childLead, freshText, moveBlock, parentOf, removeBlock } from '../mindmap/outline.ts';
import { type Org, type Person, parseOrgchart } from './parse.ts';

/** the fields an editor offers for a person */
export const PERSON_FIELDS: Record<string, PanelOption> = {
  text: 'text',
  role: 'text',
  assistant: 'flag',
  dashed: 'flag',
};

/** a name as written on its line: quoted when it would read as something else */
const writeName = (name: string): string => (/^["'\-*+]|[[\]]|\/\/|^\s|\s$/.test(name) ? quote(name) : name);

/** `p`'s line written out again from its name and props */
const writePerson = (p: Person, name: string, props: Props): string => {
  const s = serializeProps(props);
  return p.lead + writeName(name) + (s ? ` [${s}]` : '');
};

export const reparse = (body: string[]): Org => parseOrgchart(body, {}, () => {});

/** the people `p` sits among: its manager's reports, else the top level */
export const siblingsOf = (org: Org, p: Person): Person[] => parentOf(org.all, p)?.children ?? org.roots;

/** whether `x` is `p` or anyone under it */
export function within(p: Person, x: Person): boolean {
  return p === x || p.children.some((c) => within(c, x));
}

/**
 * `p` and everyone under it moved to body line `at` (a line index in `body`
 * before the move), its line starting with `lead`; the lines under it keep
 * their indentation relative to `p`
 */
function moveTo(body: string[], p: Person, at: number, lead = p.lead): string[] {
  const end = blockEnd(p);
  const pad = (s: string) => s.slice(0, s.length - (s.match(/[-*+]\s+$/)?.[0].length ?? 0));
  const [from, to] = [pad(p.lead), pad(lead)];
  const block = body.slice(p.line, end).map((line, k) => {
    if (!k) {
      return lead + line.slice(p.lead.length);
    }
    if (!line.trim()) {
      return line;
    }
    return line.startsWith(from) ? to + line.slice(from.length) : to + line.trimStart();
  });
  const out = [...body];
  out.splice(p.line, end - p.line);
  out.splice(at > p.line ? at - (end - p.line) : at, 0, ...block);
  return out;
}

/** `p` made the last report of `boss`; null onto itself or anyone under it */
export function reparent(body: string[], org: Org, id: string, bossId: string): string[] | null {
  const p = org.all.find((x) => x.id === id);
  const boss = org.all.find((x) => x.id === bossId);
  if (!p || !boss || within(p, boss)) {
    return null;
  }
  return moveTo(body, p, blockEnd(boss), childLead(body, boss));
}

/** `p` moved to place `k` among its siblings (counted without it) */
export function reorder(body: string[], org: Org, id: string, k: number): string[] | null {
  const p = org.all.find((x) => x.id === id);
  if (!p) {
    return null;
  }
  const rest = siblingsOf(org, p).filter((x) => x !== p);
  const at = k < rest.length ? rest[Math.max(0, k)].line : rest.length ? blockEnd(rest[rest.length - 1]) : p.line;
  return moveTo(body, p, at);
}

export function editOrgchart(body: string[], edit: PartEdit, org: Org): PartChange | null {
  const p = edit.id === undefined ? undefined : org.all.find((x) => x.id === edit.id);
  /** the new body, and the id of the person now on body line `line` */
  const done = (out: string[], line?: number, back?: Org): PartChange => {
    if (line === undefined) {
      return { body: out };
    }
    return { body: out, id: (back ?? reparse(out)).all.find((x) => x.line === line)?.id };
  };
  switch (edit.op) {
    case 'set': {
      // core already refuses line breaks and keys the part does not offer
      if (!p) {
        return null;
      }
      const { key } = edit;
      const value = edit.value?.trim() || null;
      if (key === 'color' && value && !isSafeCss(value)) {
        return null;
      }
      if (PERSON_FIELDS[key] === 'flag' && value && value !== 'true') {
        return null;
      }
      let name = p.name;
      const props: Props = { ...p.props };
      if (key === 'text') {
        if (!value) {
          return null;
        }
        name = value;
      } else if (value) {
        props[key] = value;
      } else {
        delete props[key];
      }
      const out = [...body];
      out[p.line] = writePerson(p, name, props);
      // a line that reads back as something else (another name, lost props, a new level) is refused
      const back = reparse(out);
      const now = back.all.find((x) => x.line === p.line);
      if (
        !now ||
        now.name !== name ||
        now.depth !== p.depth ||
        (now.role ?? null) !== ((key === 'role' ? value : p.role) ?? null) ||
        (key === 'color' && (now.tone ?? null) !== value)
      ) {
        return null;
      }
      return done(out, p.line, back);
    }
    case 'up':
    case 'down': {
      const r = p && moveBlock(body, siblingsOf(org, p), p, edit.op === 'up');
      return r ? done(r.body, r.line) : null;
    }
    case 'remove':
      return p ? done(removeBlock(body, p)) : null;
    case 'add': {
      if (edit.id !== undefined && !p) {
        return null;
      }
      const text = freshText(
        org.all.map((x) => x.name),
        'New person',
      );
      if (p) {
        const r = addChild(body, p, text);
        return done(r.body, r.line);
      }
      const last = org.roots[org.roots.length - 1];
      const line = last ? blockEnd(last) : body.length;
      const out = [...body];
      out.splice(line, 0, (org.roots[0]?.lead ?? '') + text);
      return done(out, line);
    }
  }
}
