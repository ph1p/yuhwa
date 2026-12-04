/** Edits from the visual editor, written back into the org chart body. */
import type { PanelOption, PartChange, PartEdit, Props } from '../../plugin.ts';
import { isSafeCss, quote, serializeProps } from '../../plugin.ts';
import { type Org, type Person, parseOrgchart } from './parse.ts';

/** the fields an editor offers for a person */
export const PERSON_FIELDS: Record<string, PanelOption> = {
  text: 'text',
  role: 'text',
  assistant: 'flag',
  dashed: 'flag',
};

/** the body line index just past `p` and everyone under it */
const blockEnd = (p: Person): number => (p.children.length ? blockEnd(p.children.at(-1)!) : p.line + 1);

/** a name as written on its line: quoted when it would read as something else */
const writeName = (name: string): string => (/^["'\-*+]|[[\]]|\/\/|^\s|\s$/.test(name) ? quote(name) : name);

/** `p`'s line written out again from its name and props */
const writePerson = (p: Person, name: string, props: Props): string => {
  const s = serializeProps(props);
  return p.lead + writeName(name) + (s ? ` [${s}]` : '');
};

/** the indentation a new report of `p`, or a new top-level person, gets */
function childLead(p: Person | undefined, roots: Person[]): string {
  const first = p ? p.children[0] : roots[0];
  if (first) {
    return first.lead;
  }
  if (!p) {
    return '';
  }
  const bullet = p.lead.match(/[-*+]\s+$/)?.[0] ?? '';
  return ' '.repeat(p.lead.length - bullet.length + 2) + bullet;
}

const reparse = (body: string[]) => parseOrgchart(body, {}, () => {});

export function editOrgchart(body: string[], edit: PartEdit, org: Org): PartChange | null {
  const p = edit.id === undefined ? undefined : org.all.find((x) => x.id === edit.id);
  /** the new body, and the id of the person now on body line `line` */
  const done = (out: string[], line?: number, back?: Org): PartChange => {
    if (line === undefined) {
      return { body: out };
    }
    return { body: out, id: (back ?? reparse(out)).all.find((x) => x.line === line)?.id };
  };
  const siblings = (x: Person) => org.all.find((m) => m.children.includes(x))?.children ?? org.roots;
  switch (edit.op) {
    case 'set': {
      if (!p) {
        return null;
      }
      const { key } = edit;
      const value = edit.value?.trim() || null;
      if (value && /[\r\n]/.test(value)) {
        return null;
      }
      if (key !== 'color' && !(key in PERSON_FIELDS)) {
        return null;
      }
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
      if (!p) {
        return null;
      }
      const list = siblings(p);
      const i = list.indexOf(p);
      const up = edit.op === 'up';
      const other = list[up ? i - 1 : i + 1];
      if (!other) {
        return null;
      }
      const [a, b] = up ? [other, p] : [p, other];
      const out = [...body];
      // swap the two neighbouring blocks: [a..b) and [b..end of b)
      const first = body.slice(a.line, b.line);
      const second = body.slice(b.line, blockEnd(b));
      out.splice(a.line, first.length + second.length, ...second, ...first);
      return done(out, up ? a.line : a.line + second.length);
    }
    case 'remove': {
      if (!p) {
        return null;
      }
      const out = [...body];
      out.splice(p.line, blockEnd(p) - p.line);
      return done(out);
    }
    case 'add': {
      if (edit.id !== undefined && !p) {
        return null;
      }
      const out = [...body];
      const roots = org.roots;
      const where = p ? blockEnd(p) : roots.length ? blockEnd(roots[roots.length - 1]) : body.length;
      out.splice(where, 0, childLead(p, roots) + 'New person');
      return done(out, where);
    }
  }
}
