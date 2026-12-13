/** Edits from the visual editor, written back into the files body. */
import type { PanelOption, PartEdit, PartChange, Props } from '../../plugin.ts';
import { isSafeCss, serializeProps } from '../../plugin.ts';
import { clearStatus, entryName, parseFiles, STATUSES, TREE_ICONS, type TreeEntry, walk } from './parse.ts';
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

/** the body line index just past `entry` and everything nested under it */
const blockEnd = (entry: TreeEntry): number =>
  entry.children.length ? blockEnd(entry.children.at(-1)!) : entry.line + 1;

/** `entry`'s line written out again from its name, note and props */
function writeEntry(entry: TreeEntry, text: string, note: string | undefined, props: Props): string {
  const serialized = serializeProps(props);
  return entry.lead + entryName(text) + (note ? `: ${note}` : '') + (serialized ? ` [${serialized}]` : '');
}

/** the indentation (and bullet) a new child of `entry`, or a new top-level entry, gets */
function childLead(entry: TreeEntry | undefined, roots: TreeEntry[]): string {
  const first = entry ? entry.children[0] : roots[0];
  // a `├──` prefix belongs to its row: a new row gets plain spaces of the same width
  const plain = (lead: string) => lead.replace(/[^\s\-*+]/gu, ' ').replace(/[-*+](?!\s)/g, ' ');
  if (first) {
    return plain(first.lead);
  }
  if (!entry) {
    return '';
  }
  const bullet = entry.lead.match(/[-*+]\s+$/)?.[0] ?? '';
  return ' '.repeat(plain(entry.lead).length - bullet.length + 2) + bullet;
}

export function editFiles(body: string[], edit: PartEdit, roots: TreeEntry[]): PartChange | null {
  const all = walk(roots);
  const ids = entryParts(all);
  const at = edit.id === undefined ? -1 : ids.indexOf(edit.id);
  const entry = all[at];
  /** the new body, and the id of the entry now on body line `line` (ids follow position) */
  const done = (out: string[], line?: number, parsed?: TreeEntry[]): PartChange => {
    if (line === undefined) {
      return { body: out };
    }
    const list = walk(parsed ?? parseFiles(out, {}, () => {}));
    return { body: out, id: entryParts(list)[list.findIndex((item) => item.line === line)] };
  };
  const siblings = (child: TreeEntry) => all.find((parent) => parent.children.includes(child))?.children ?? roots;
  switch (edit.op) {
    case 'set': {
      if (!entry) {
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
      const options = ENTRY_FIELDS[key];
      const listed = options === 'flag' ? ['true'] : typeof options === 'object' && key !== 'icon' ? options : null;
      if (value && listed && !listed.includes(value)) {
        return null;
      }
      if (key === 'color' && value && !isSafeCss(value)) {
        return null;
      }
      const out = [...body];
      let text = entry.text;
      let note = entry.own.note;
      if (key === 'text' || key === 'note') {
        if (key === 'text') {
          if (!value) {
            return null;
          }
          text = value;
        } else {
          note = value ?? undefined;
        }
        const { note: _, ...props } = entry.own.props;
        out[entry.line] = writeEntry(entry, text, note, props);
      } else {
        // only the span the parser read the props from is rewritten; without one they go at the end
        const { color: tone, ...props } = entry.own.props;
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
        const serialized = serializeProps(color ? { color, ...props } : props);
        const line = body[entry.line];
        const [from, to] = entry.propSpan ?? [line.trimEnd().length, line.trimEnd().length];
        out[entry.line] = line.slice(0, from) + (serialized ? ` [${serialized}]` : '') + line.slice(to);
      }
      // text that reads back as something else (a note, props, a `match` rule) is refused
      const back = parseFiles(out, {}, () => {});
      const now = walk(back)[at];
      if (!now || now.text !== text || now.own.note !== note) {
        return null;
      }
      return done(out, entry.line, back);
    }
    case 'up':
    case 'down': {
      if (!entry) {
        return null;
      }
      const list = siblings(entry);
      const index = list.indexOf(entry);
      const up = edit.op === 'up';
      const other = list[up ? index - 1 : index + 1];
      if (!other) {
        return null;
      }
      const [upper, lower] = up ? [other, entry] : [entry, other];
      const out = [...body];
      // swap the two neighbouring blocks: [upper..lower) and [lower..end of lower)
      const first = body.slice(upper.line, lower.line);
      const second = body.slice(lower.line, blockEnd(lower));
      out.splice(upper.line, first.length + second.length, ...second, ...first);
      return done(out, up ? upper.line : upper.line + second.length);
    }
    case 'remove': {
      if (!entry) {
        return null;
      }
      const out = [...body];
      out.splice(entry.line, blockEnd(entry) - entry.line);
      return done(out);
    }
    case 'add': {
      if (edit.id !== undefined && !entry) {
        return null;
      }
      const out = [...body];
      const where = entry ? blockEnd(entry) : roots.length ? blockEnd(roots[roots.length - 1]) : body.length;
      out.splice(where, 0, childLead(entry, roots) + 'new-file');
      return done(out, where);
    }
  }
}
