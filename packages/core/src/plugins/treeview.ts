/**
 * File trees and other outlines as a panel:
 *
 *   treeview repo "my-app" [icons: color, sort: folders] {
 *     match *.test.ts [icon: test, dim]
 *     src/
 *       index.ts: entry point
 *       components/ [collapsed]
 *         Button.tsx
 *       util.ts [modified, size: 4 KB]
 *       ...
 *     package.json [icon: package]
 *     README.md [highlight]
 *   }
 *
 * Indentation is the tree, and there may be several top-level entries.
 * `- ` / `* ` bullets are optional, and so are the `├──`, `│` and `|--`
 * prefixes `tree` prints, so its output pastes as is. An entry is a folder
 * when it has children, ends in `/` or says `[folder]`. A `...` / `…` entry
 * stands for "more files".
 *
 * After the name: `: note` or `  # note` adds a note, and a trailing `[props]`
 * takes a colour, `icon: name | emoji`, `badge: text`, `note: text`,
 * `size: text`, `collapsed`, `highlight`, `dim`, `folder` / `file`, and a git
 * status: `added`, `modified`, `deleted`, `renamed`, `ignored`.
 *
 * `match <glob> [props]` gives every entry the glob matches those props
 * (`*`, `**`, `?` and `{a,b}`; a glob with a `/` matches the path, one ending
 * in `/` only folders). The entry's own props win over a rule's.
 *
 * Header options: `icons: color | mono | emoji | none`, `lines: solid |
 * rounded | dashed | dotted | none`, `sort: none | name | folders`,
 * `notes: column | inline`, `chevrons`, `rows: plain | striped`,
 * `spacing: compact | normal | relaxed` (the row height), `slashes: true |
 * false`, `compact` (folds a folder whose only child is a folder into one
 * `a/b/` row), `counts: collapsed | all | none`, `marks: letter | dot |
 * none`, `rollup`, `depth: N`, `indent: N`, and the colours `folder-color`,
 * `line-color`, `highlight-color`, `badge-color`, `note-color`, and
 * `strike-width: N` / `strike-color` for the line through deleted entries.
 * The panel's `edge-color` and `edge-width` draw the guide lines, and
 * `radius` also rounds the highlight.
 */
import { treeText } from './treeview/text.ts';
import type { YuhwaPlugin, PanelKind } from '../plugin.ts';
import { isFolder, parseTreeview, readStatus, STATUSES, TREE_ICONS, type TreeEntry, walk } from './treeview/parse.ts';
import { COUNTS, entryParts, ICONS, LINES, MARKS, measureTreeview, renderTreeview, SORTS } from './treeview/render.ts';
import { editTreeview, ENTRY_FIELDS } from './treeview/edit.ts';

export { compileGlob, type Glob } from './treeview/glob.ts';
export type { TreeEntry } from './treeview/parse.ts';

export const treeviewKind: PanelKind<TreeEntry[]> = {
  name: 'treeview',
  aliases: { tree: '', filetree: '' },
  guide:
    'indentation is the tree (several top-level entries are fine); `-` bullets and the `├──` / `│` prefixes of `tree` output are optional; `...` stands for more files. A folder has children, ends in `/` or says `[folder]`. `name: note` or `name  # note` adds a note. Trailing props: a colour, `icon: ' +
    TREE_ICONS.join('|') +
    '|<emoji>`, `badge: text`, `size: text`, `collapsed`, `highlight`, `dim`, `' +
    STATUSES.join('|') +
    '`. `match <glob> [props]` gives every matching entry those props (`*`, `**`, `?`, `{a,b}`; a trailing `/` matches folders only).',
  syntax:
    'treeview id "Title" [icons: color] { match *.test.ts [dim]\\n  src/\\n  index.ts: entry\\n  util.ts [modified] }',
  options: {
    icons: [...ICONS],
    lines: [...LINES],
    sort: [...SORTS],
    notes: ['column', 'inline'],
    chevrons: 'flag',
    rows: ['plain', 'striped'],
    spacing: ['compact', 'normal', 'relaxed'],
    // on by default (rollup) or three-state (slashes): a select, not a 'flag' checkbox
    slashes: ['true', 'false'],
    compact: 'flag',
    counts: [...COUNTS],
    marks: [...MARKS],
    rollup: ['true', 'false'],
    depth: 'number',
    indent: 'number',
    'folder-color': 'color',
    'line-color': 'color',
    'highlight-color': 'color',
    'badge-color': 'color',
    'note-color': 'color',
    'strike-color': 'color',
    'strike-width': 'number',
  },
  help: {
    icons: 'how files and folders are drawn: coloured glyphs, one colour, emoji or no icon',
    lines: 'the guide lines that join an entry to its folder',
    sort: 'reorder entries: as written, by name, or folders first',
    notes: 'notes in their own column, or right after the name',
    chevrons: 'an open/closed arrow before each folder',
    rows: 'every other row shaded',
    spacing: 'the row height',
    slashes: 'a `/` after folder names',
    compact: 'fold a folder whose only child is a folder into one `a/b/` row',
    counts: 'how many entries a folder holds: on collapsed folders, on all, or none',
    marks: 'the git status column on the right: letters (M, A, D, R), dots, or none',
    rollup: 'a dot on folders that hold changed files',
    depth: 'show this many levels; deeper folders are drawn collapsed',
    indent: 'how far each level is indented, in pixels',
    'folder-color': 'the folder icon colour',
    'line-color': 'the guide line colour',
    'highlight-color': 'the band behind highlighted entries',
    'badge-color': 'the badge colour',
    'note-color': 'the note text colour',
    'strike-color': 'the line through deleted entries',
    'strike-width': 'how thick the line through deleted entries is',
  },
  parse: parseTreeview,
  measure: measureTreeview,
  render: renderTreeview,
  parts(roots) {
    const all = walk(roots);
    return entryParts(all).map((id, i) => {
      const n = all[i];
      const p = n.own.props;
      const folder = isFolder(n);
      return {
        id,
        label: n.text,
        kind: 'entry',
        depth: n.depth,
        tone: n.tone,
        fields: ENTRY_FIELDS,
        values: {
          text: n.text,
          note: n.own.note ?? '',
          status: readStatus(p) ?? '',
          icon: p.icon ?? '',
          badge: p.badge ?? '',
          size: p.size ?? '',
          collapsed: p.collapsed === 'true' ? 'true' : '',
          highlight: p.highlight === 'true' ? 'true' : '',
          dim: p.dim === 'true' ? 'true' : '',
        },
        actions: folder ? ['up', 'down', 'remove', 'add'] : ['up', 'down', 'remove'],
        ...(folder ? { adds: 'entry' } : {}),
      };
    });
  },
  editPart: editTreeview,
  adds: 'entry',
  text: treeText,
};

export const treeview: YuhwaPlugin = {
  name: 'treeview',
  panels: [treeviewKind],
};
