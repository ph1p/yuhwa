/**
 * File trees and other outlines as a panel:
 *
 *   files repo "my-app" {
 *     icons: color
 *     sort: folders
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
 * prefixes the `tree` command prints, so its output pastes as is. An entry is a folder
 * when it has children, ends in `/` or says `[folder]`. A `...` / `…` entry
 * stands for "more files".
 *
 * After the name: `: note` adds a note, and a trailing `[props]`
 * takes a color, `icon: name | emoji`, `badge: text`, `note: text`,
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
 * none`, `rollup`, `depth: N`, `indent: N`, and the colors `folder-color`,
 * `line-color`, `highlight-color`, `badge-color`, `note-color`, and
 * `strike-width: N` / `strike-color` for the line through deleted entries.
 * The panel's `edge-color` and `edge-width` draw the guide lines, and
 * `radius` also rounds the highlight.
 */
import { filesText } from './files/text.ts';
import type { YuhwaPlugin, PanelEditing, PanelKind } from '../plugin.ts';
import { isFolder, parseFiles, readStatus, STATUSES, TREE_ICONS, type TreeEntry, walk } from './files/parse.ts';
import { COUNTS, entryParts, ICONS, LINES, MARKS, measureFiles, renderFiles, SORTS } from './files/render.ts';
import { editFiles, ENTRY_FIELDS } from './files/edit.ts';

export { compileGlob, type Glob } from './files/glob.ts';
export type { TreeEntry } from './files/parse.ts';

const EXAMPLE = `files app "my-app" {
  src/
    index.ts: entry point
    components/ [collapsed]
      Button.tsx
    util.ts [modified]
    legacy.js [deleted]
  package.json
  README.md [highlight]
}`;

export const filesKind: PanelKind<TreeEntry[]> = {
  name: 'files',
  title: 'File tree',
  description: 'A folder and file tree drawn from an indented list.',
  keywords: [],
  aliases: { treeview: '', filetree: '' },
  guide:
    'indentation is the tree (several top-level entries are fine); `-` bullets and the `├──` / `│` prefixes of the `tree` command are optional; `...` stands for more files. A folder has children, ends in `/` or says `[folder]`. `name: note` adds a note; quote a name that holds `: `. Trailing props: a color, `icon: ' +
    TREE_ICONS.join('|') +
    '|<emoji>`, `badge: text`, `size: text`, `collapsed`, `highlight`, `dim`, `' +
    STATUSES.join('|') +
    '`. `match <glob> [props]` gives every matching entry those props (`*`, `**`, `?`, `{a,b}`; a trailing `/` matches folders only).',
  syntax:
    'files id "Title" { icons: color\\n  match *.test.ts [dim]\\n  src/\\n  index.ts: entry\\n  util.ts [modified] }',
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
    icons: 'how files and folders are drawn: colored glyphs, one color, emoji or no icon',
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
    'folder-color': 'the folder icon color',
    'line-color': 'the guide line color',
    'highlight-color': 'the band behind highlighted entries',
    'badge-color': 'the badge color',
    'note-color': 'the note text color',
    'strike-color': 'the line through deleted entries',
    'strike-width': 'how thick the line through deleted entries is',
  },
  parse: parseFiles,
  measure: measureFiles,
  render: renderFiles,
  example: EXAMPLE,
  text: filesText,
};

/** The editor's half of {@link filesKind}: drag handles and part edits. */
export const filesEditing: PanelEditing<TreeEntry[]> = {
  parts(roots) {
    const all = walk(roots);
    return entryParts(all).map((id, index) => {
      const entry = all[index];
      const props = entry.own.props;
      const folder = isFolder(entry);
      return {
        id,
        label: entry.text,
        kind: 'entry',
        depth: entry.depth,
        tone: entry.tone,
        fields: ENTRY_FIELDS,
        values: {
          text: entry.text,
          note: entry.own.note ?? '',
          status: readStatus(props) ?? '',
          icon: props.icon ?? '',
          badge: props.badge ?? '',
          size: props.size ?? '',
          collapsed: props.collapsed === 'true' ? 'true' : '',
          highlight: props.highlight === 'true' ? 'true' : '',
          dim: props.dim === 'true' ? 'true' : '',
        },
        actions: folder ? ['up', 'down', 'remove', 'add'] : ['up', 'down', 'remove'],
        ...(folder ? { adds: 'entry' } : {}),
      };
    });
  },
  editPart: editFiles,
  adds: 'entry',
};

export const files: YuhwaPlugin = {
  name: 'files',
  description: 'Adds the files panel.',
  panels: [filesKind],
};
