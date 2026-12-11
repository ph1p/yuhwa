/** A files panel as `tree`-style text: `├──` branches, notes and sizes in columns. */
import { type TreeEntry, isFolder } from './parse.ts';

const STATUS_MARK: Record<string, string> = { added: '+', modified: '~', deleted: '-', renamed: '>' };

export function filesText(entries: TreeEntry[], opts: { ascii: boolean }): string[] {
  const [branch, last, pipe] = opts.ascii ? ['|-- ', '`-- ', '|   '] : ['├── ', '└── ', '│   '];
  const rows: { name: string; note: string }[] = [];
  const walk = (list: TreeEntry[], lead: string, top: boolean) => {
    list.forEach((entry, i) => {
      const end = i === list.length - 1;
      const folder = isFolder(entry);
      const status = entry.status ? `${STATUS_MARK[entry.status] ?? '*'} ` : '';
      let name = (top ? '' : lead + (end ? last : branch)) + status + entry.text;
      if (folder && !entry.text.endsWith('/')) {
        name += '/';
      }
      if (entry.collapsed && entry.children.length) {
        name += ' …';
      }
      const note = [entry.size, entry.badge && `[${entry.badge}]`, entry.note].filter(Boolean).join('  ');
      rows.push({ name, note });
      if (!entry.collapsed) {
        walk(entry.children, top ? '' : lead + (end ? '    ' : pipe), false);
      }
    });
  };
  // one top-level folder roots the tree; several are drawn as siblings
  if (entries.length === 1) {
    walk(entries, '', true);
  } else {
    entries.forEach((entry) => walk([entry], '', true));
  }
  const width = Math.max(...rows.map((row) => [...row.name].length));
  return rows.map((row) =>
    row.note ? row.name.padEnd(width + 2 + row.name.length - [...row.name].length) + '# ' + row.note : row.name,
  );
}
