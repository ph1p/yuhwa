/** Edits from the visual editor, written back into the treeview body. */
import type { PanelOption, PartEdit, PartChange, Props } from '../../plugin.ts';
import { isSafeCss, serializeProps } from '../../plugin.ts';
import { clearStatus, entryName, parseTreeview, STATUSES, TREE_ICONS, type TreeEntry, walk } from './parse.ts';
import { entryParts } from './render.ts';

/** the fields an editor offers for an entry */
export const ENTRY_FIELDS: Record<string, PanelOption> = {
  text: 'text',
  note: 'text',
  status: ['', ...STATUSES],
  icon: ['', ...TREE_ICONS],
  badge: 'text',
  size: 'text',
  collapsed: 'flag',
  highlight: 'flag',
  dim: 'flag',
};

/** the body line index just past `n` and everything nested under it */
const blockEnd = (n: TreeEntry): number => (n.children.length ? blockEnd(n.children.at(-1)!) : n.line + 1);

/** `n`'s line written out again from its name, note and props */
function writeEntry(n: TreeEntry, text: string, note: string | undefined, props: Props): string {
  const p = serializeProps(props);
  return n.lead + entryName(text) + (note ? `: ${note}` : '') + (p ? ` [${p}]` : '');
}

/** the indentation (and bullet) a new child of `n`, or a new top-level entry, gets */
function childLead(n: TreeEntry | undefined, roots: TreeEntry[]): string {
  const first = n ? n.children[0] : roots[0];
  // a `├──` prefix belongs to its row: a new row gets plain spaces of the same width
  const plain = (lead: string) => lead.replace(/[^\s\-*+]/gu, ' ').replace(/[-*+](?!\s)/g, ' ');
  if (first) {
    return plain(first.lead);
  }
  if (!n) {
    return '';
  }
  const bullet = n.lead.match(/[-*+]\s+$/)?.[0] ?? '';
  return ' '.repeat(plain(n.lead).length - bullet.length + 2) + bullet;
}

export function editTreeview(body: string[], edit: PartEdit, roots: TreeEntry[]): PartChange | null {
  const all = walk(roots);
  const ids = entryParts(all);
  const at = edit.id === undefined ? -1 : ids.indexOf(edit.id);
  const n = all[at];
  /** the new body, and the id of the entry now on body line `line` (ids follow position) */
  const done = (out: string[], line?: number, parsed?: TreeEntry[]): PartChange => {
    if (line === undefined) {
      return { body: out };
    }
    const list = walk(parsed ?? parseTreeview(out, {}, () => {}));
    return { body: out, id: entryParts(list)[list.findIndex((e) => e.line === line)] };
  };
  const siblings = (e: TreeEntry) => all.find((p) => p.children.includes(e))?.children ?? roots;
  switch (edit.op) {
    case 'set': {
      if (!n) {
        return null;
      }
      const { key } = edit;
      const value = edit.value?.trim() || null;
      if (value && /[\r\n]/.test(value)) {
        return null;
      }
      if (key !== 'color' && !(key in ENTRY_FIELDS)) {
        return null;
      }
      const opts = ENTRY_FIELDS[key];
      const listed = opts === 'flag' ? ['true'] : typeof opts === 'object' && key !== 'icon' ? opts : null;
      if (value && listed && !listed.includes(value)) {
        return null;
      }
      if (key === 'color' && value && !isSafeCss(value)) {
        return null;
      }
      const out = [...body];
      let text = n.text;
      let note = n.own.note;
      if (key === 'text' || key === 'note') {
        if (key === 'text') {
          if (!value) {
            return null;
          }
          text = value;
        } else {
          note = value ?? undefined;
        }
        const { note: _, ...props } = n.own.props;
        out[n.line] = writeEntry(n, text, note, props);
      } else {
        // only the span the parser read the props from is rewritten; without one they go at the end
        const { color: tone, ...props } = n.own.props;
        if (key === 'status') {
          clearStatus(props);
          if (value) {
            props[value] = 'true';
          }
        } else if (key !== 'color') {
          if (value) {
            props[key] = value;
          } else {
            delete props[key];
          }
        }
        const color = key === 'color' ? value : tone;
        const p = serializeProps(color ? { color, ...props } : props);
        const line = body[n.line];
        const [from, to] = n.propSpan ?? [line.trimEnd().length, line.trimEnd().length];
        out[n.line] = line.slice(0, from) + (p ? ` [${p}]` : '') + line.slice(to);
      }
      // text that reads back as something else (a note, props, a `match` rule) is refused
      const back = parseTreeview(out, {}, () => {});
      const now = walk(back)[at];
      if (!now || now.text !== text || now.own.note !== note) {
        return null;
      }
      return done(out, n.line, back);
    }
    case 'up':
    case 'down': {
      if (!n) {
        return null;
      }
      const list = siblings(n);
      const i = list.indexOf(n);
      const up = edit.op === 'up';
      const other = list[up ? i - 1 : i + 1];
      if (!other) {
        return null;
      }
      const [a, b] = up ? [other, n] : [n, other];
      const out = [...body];
      // swap the two neighbouring blocks: [a..b) and [b..end of b)
      const first = body.slice(a.line, b.line);
      const second = body.slice(b.line, blockEnd(b));
      out.splice(a.line, first.length + second.length, ...second, ...first);
      return done(out, up ? a.line : a.line + second.length);
    }
    case 'remove': {
      if (!n) {
        return null;
      }
      const out = [...body];
      out.splice(n.line, blockEnd(n) - n.line);
      return done(out);
    }
    case 'add': {
      if (edit.id !== undefined && !n) {
        return null;
      }
      const out = [...body];
      const where = n ? blockEnd(n) : roots.length ? blockEnd(roots[roots.length - 1]) : body.length;
      out.splice(where, 0, childLead(n, roots) + 'new-file');
      return done(out, where);
    }
  }
}
