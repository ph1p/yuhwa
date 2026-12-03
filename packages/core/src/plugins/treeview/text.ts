/** A treeview panel as `tree`-style text: `├──` branches, notes and sizes in columns. */
import { type TreeEntry, isFolder } from './parse.ts';

const STATUS_MARK: Record<string, string> = { added: '+', modified: '~', deleted: '-', renamed: '>' };

export function treeText(entries: TreeEntry[], opts: { ascii: boolean }): string[] {
  const [branch, last, pipe] = opts.ascii ? ['|-- ', '`-- ', '|   '] : ['├── ', '└── ', '│   '];
  const rows: { name: string; note: string }[] = [];
  const walk = (list: TreeEntry[], lead: string, top: boolean) => {
    list.forEach((n, i) => {
      const end = i === list.length - 1;
      const folder = isFolder(n);
      const status = n.status ? `${STATUS_MARK[n.status] ?? '*'} ` : '';
      let name = (top ? '' : lead + (end ? last : branch)) + status + n.text;
      if (folder && !n.text.endsWith('/')) {
        name += '/';
      }
      if (n.collapsed && n.children.length) {
        name += ' …';
      }
      const note = [n.size, n.badge && `[${n.badge}]`, n.note].filter(Boolean).join('  ');
      rows.push({ name, note });
      if (!n.collapsed) {
        walk(n.children, top ? '' : lead + (end ? '    ' : pipe), false);
      }
    });
  };
  // one top-level folder roots the tree; several are drawn as siblings
  if (entries.length === 1) {
    walk(entries, '', true);
  } else {
    entries.forEach((n) => walk([n], '', true));
  }
  const width = Math.max(...rows.map((r) => [...r.name].length));
  return rows.map((r) =>
    r.note ? r.name.padEnd(width + 2 + r.name.length - [...r.name].length) + '# ' + r.note : r.name,
  );
}
