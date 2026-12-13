/**
 * Mermaid `treeView-beta` → a yuhwa `files` panel.
 *
 * Indentation or `├──` / `└──` / `│` prefixes (light or heavy) give the depth.
 * A trailing `/` keeps its folder meaning, `"quoted names"` lose their quotes,
 * `## text` becomes a note, `:::highlight` the `highlight` prop and
 * `icon(folder)` / `icon(file)` the `folder` / `file` props. Other classes and
 * icon packs are reported.
 */
import { common, panel, panelId, type Converter } from '../util.ts';
import { indentTree } from '../../../plugins/shared.ts';
import { entryName } from '../../../plugins/files/parse.ts';

/** box-drawing branch prefixes: their width counts as indentation */
const PREFIX_RE = /^[│┃├└┣┗─━\s]*/;
const CLASS_RE = /:::([\w-]+)/g;
const ICON_RE = /\bicon\(([^)]*)\)/g;
const NOTE_RE = /\s*##\s*(.*)$/;

export const treeView: Converter = (lines, ctx) => {
  const body: string[] = [];
  // columns of the open ancestors of the current line
  const ancestors = indentTree();
  for (const statement of lines) {
    if (common(statement, ctx)) {
      continue;
    }
    const prefix = statement.text.match(PREFIX_RE)![0];
    const column = statement.indent + prefix.length;
    let rest = statement.text.slice(prefix.length);
    if (!rest) {
      continue;
    }
    const depth = ancestors.enter(column);

    const props: string[] = [];
    let note = '';
    const noteMatch = rest.match(NOTE_RE);
    if (noteMatch) {
      note = noteMatch[1].trim();
      rest = rest.slice(0, noteMatch.index);
    }
    rest = rest.replace(CLASS_RE, (_, className: string) => {
      if (className === 'highlight') {
        props.push('highlight');
      } else {
        ctx.warnOnce(`class:${className}`, statement.line, `treeView class :::${className} is skipped`);
      }
      return '';
    });
    rest = rest.replace(ICON_RE, (_, icon: string) => {
      const name = icon.trim();
      if (name === 'folder' || name === 'file') {
        props.push(name);
      } else if (name !== 'none') {
        ctx.warnOnce(
          `icon:${name}`,
          statement.line,
          `treeView icon ${name} is skipped; yuhwa picks icons from the file name`,
        );
      }
      return '';
    });
    let name = rest.trim();
    const quoted = name.match(/^"(.*)"$/) ?? name.match(/^'(.*)'$/);
    if (quoted) {
      name = quoted[1];
    }
    if (!name) {
      continue;
    }
    let line = '  '.repeat(depth) + entryName(name);
    if (note) {
      line += `: ${note}`;
    }
    if (props.length) {
      line += ` [${props.join(', ')}]`;
    }
    body.push(line);
  }
  return panel('files', panelId(ctx.title, 'repo'), ctx.title, [], body);
};
