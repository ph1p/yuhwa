/** The files body: entries, their props and `match` rules, read into a tree. */
import type { Props } from '../../plugin.ts';
import { isSafeCss, parseProps, quote, unquote } from '../../plugin.ts';
import { indentTree } from '../shared.ts';
import { compileGlob, type Glob } from './glob.ts';

export interface TreeEntry {
  /** the name as written, minus prefixes, note and props */
  text: string;
  note?: string;
  tone?: string;
  icon?: string;
  badge?: string;
  /** free text in a right-aligned column, like `4 KB` */
  size?: string;
  status?: Status;
  collapsed: boolean;
  highlight: boolean;
  /** drawn faded: generated, vendored or unimportant */
  dim: boolean;
  /** `[folder]` / `[file]`; otherwise worked out from children and a trailing `/` */
  type?: 'folder' | 'file';
  /** body line of the entry */
  line: number;
  /** what comes before the name in its line: indentation, `├──` prefixes, a bullet */
  lead: string;
  /** nesting level, 0 for a top-level entry */
  depth: number;
  /** the props and note written on the entry itself, before `match` rules; `note` holds `[note: …]` too */
  own: { props: Props; note?: string };
  /** where the entry's own ` [props]` sit in its body line, leading space included */
  propSpan?: [number, number];
  children: TreeEntry[];
}

export type Status = 'added' | 'modified' | 'deleted' | 'renamed' | 'ignored';
export const STATUS_TONE: Record<Status, string> = {
  added: 'green',
  modified: 'amber',
  deleted: 'red',
  renamed: 'blue',
  ignored: 'gray',
};
export const STATUSES = Object.keys(STATUS_TONE) as Status[];
export const STATUS_MARK: Record<Status, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  ignored: '',
};
const FLAGS = ['collapsed', 'highlight', 'dim', 'folder', 'file', ...STATUSES];
const KEYS = ['color', 'icon', 'badge', 'note', 'size', 'status'];

/** a status from props: a flag (`[modified]`) or `status:` */
export const readStatus = (props: Props): Status | undefined =>
  STATUSES.find((status) => props[status] === 'true') ??
  (STATUSES.includes(props.status as Status) ? (props.status as Status) : undefined);

/** drop every way of writing a status from `props` */
export function clearStatus(props: Props): void {
  for (const status of STATUSES) {
    delete props[status];
  }
  delete props.status;
}

/** the icons drawn as vector glyphs; anything else in `icon:` is shown as text */
export const TREE_ICONS: string[] = [
  'folder',
  'folder-open',
  'file',
  'code',
  'doc',
  'image',
  'config',
  'lock',
  'package',
  'git',
  'database',
  'test',
  'font',
  'media',
  'terminal',
  'yuhwa',
];

// `│   ├── `, `|-- `, `` `-- ``: what `tree` and hand-drawn trees put before a name
const PREFIX = /^(?:[ \t │┃┆┊╎]|[├└┣┗╰][─━]*|[|`+\\]-+|\|)*/u;
const BULLET = /^[-*+]\s+/;
// `name [props]` at the end of the line: a lone `[id]` is a Next.js folder, not props.
// No `[` inside, so a line of unclosed `[`s stays linear
const TRAILING_PROPS = /\s\[([^[\]]*)\]\s*$/;
const NOTE = /:\s|:$/;
// a quoted name, for one that holds `: ` or ends in brackets
const QUOTED = /^"(?:[^"\\]|\\.)*"/;
const TREE_SUMMARY = /^\d+ director(?:y|ies)(?:, \d+ files?)?$/;
const MATCH = /^match\s+(\S+)\s+\[([^\]]*)\]\s*$/;
export const ELLIPSIS: RegExp = /^(?:\.{3}|…)$/;

interface Rule {
  re: Glob;
  /** the glob has a `/` inside: match the path, not the name */
  path: boolean;
  /** the glob ends in `/`: folders only */
  folders: boolean;
  props: Props;
  line: number;
  glob: string;
  hits: number;
}

/** `text` with a leading quoted name and every closed `[...]` blanked out, so a `: ` inside them is not a note */
function outsideBrackets(text: string): string {
  const blank = (match: string) => 'x'.repeat(match.length);
  return text.replace(QUOTED, blank).replace(/\[[^[\]]*\]/g, blank);
}

/** a name as an entry line writes it: quoted when it would read back as a note, props, a comment or a rule */
export function entryName(text: string): string {
  return /^["'#]|^match\s|:\s|:$|\[[^[\]]*\]$|^\s|\s$/.test(text) ? quote(text) : text;
}

export const bare = (text: string): string => text.replace(/\/$/, '');

function checkProps(props: Props, warn: (msg: string) => void) {
  for (const key of Object.keys(props)) {
    if (!FLAGS.includes(key) && !KEYS.includes(key)) {
      warn(`files: unknown prop "${key}" (use a color, ${[...KEYS.slice(1), ...FLAGS].join(', ')})`);
    }
  }
  if (props.status && !STATUSES.includes(props.status as Status)) {
    warn(`files: unknown status "${props.status}" (use one of: ${STATUSES.join(', ')})`);
  }
  if (props.color && !isSafeCss(props.color)) {
    delete props.color;
  }
}

const MAX_DEPTH = 100;

export function parseFiles(body: string[], _props: unknown, warn: (i: number, msg: string) => void): TreeEntry[] {
  const roots: TreeEntry[] = [];
  const tree = indentTree<TreeEntry>();
  const rules: Rule[] = [];
  let tooDeep = false;
  body.forEach((raw, lineIndex) => {
    if (!raw.trim() || /^\s*#/.test(raw)) {
      return;
    }
    const rule = raw.trim().match(MATCH);
    if (rule) {
      const props = parseProps(rule[2]);
      checkProps(props, (msg) => warn(lineIndex, msg));
      const glob = rule[1];
      rules.push({
        re: compileGlob(bare(glob)),
        path: bare(glob).includes('/'),
        folders: glob.endsWith('/'),
        props,
        line: lineIndex,
        glob,
        hits: 0,
      });
      return;
    }
    const prefix = raw.match(PREFIX)![0];
    let rest = raw.slice(prefix.length);
    const bullet = rest.match(BULLET);
    if (bullet) {
      rest = rest.slice(bullet[0].length);
    }
    // where `rest` starts in the raw line, for the props span
    const base = raw.length - rest.trimStart().length;
    rest = rest.trim();
    if (!rest || TREE_SUMMARY.test(rest)) {
      return;
    }
    const indent = (prefix + (bullet?.[0] ?? '')).replace(/\t/g, '  ').length;

    let props: Props = {};
    let propSpan: [number, number] | undefined;
    const quotedName = rest.match(QUOTED)?.[0];
    const propsMatch = rest.match(TRAILING_PROPS);
    if (propsMatch) {
      props = parseProps(propsMatch[1]);
      propSpan = [base + propsMatch.index!, base + rest.length];
      rest = rest.slice(0, propsMatch.index).trimEnd();
    }
    let note: string | undefined;
    const noteMatch = outsideBrackets(rest).match(NOTE);
    if (noteMatch && noteMatch.index! > 0) {
      note = rest.slice(noteMatch.index! + noteMatch[0].length).trim() || undefined;
      rest = rest.slice(0, noteMatch.index).trimEnd();
      // `name [props]: note`
      const headProps = rest.match(TRAILING_PROPS);
      if (headProps && !propsMatch) {
        props = parseProps(headProps[1]);
        propSpan = [base + headProps.index!, base + rest.length];
        rest = rest.slice(0, headProps.index).trimEnd();
      }
    }
    checkProps(props, (msg) => warn(lineIndex, msg));
    const node: TreeEntry = {
      text: quotedName && rest === quotedName ? unquote(rest) : rest,
      collapsed: false,
      highlight: false,
      dim: false,
      line: lineIndex,
      lead: raw.slice(0, base),
      depth: 0,
      own: { props, note: props.note ?? note },
      children: [],
    };
    if (propSpan) {
      node.propSpan = propSpan;
    }
    let parent = tree.parent(indent);
    // the tree is walked recursively: past MAX_DEPTH an entry stays at the deepest level
    if (tree.depth >= MAX_DEPTH) {
      if (!tooDeep) {
        warn(lineIndex, `files: entries nest at most ${MAX_DEPTH} levels deep`);
      }
      tooDeep = true;
      parent = tree.cut(MAX_DEPTH - 1);
    }
    node.depth = tree.depth;
    (parent ? parent.children : roots).push(node);
    tree.push(indent, node);
  });

  const resolve = (list: TreeEntry[], dir: string) => {
    for (const entry of list) {
      const path = dir + bare(entry.text);
      const { props: mine, note } = entry.own;
      // a type forced by the entry decides which folder-only rules apply
      const folder =
        mine.folder === 'true' || (mine.file !== 'true' && (entry.children.length > 0 || entry.text.endsWith('/')));
      const props: Props = {};
      for (const rule of rules) {
        if ((!rule.folders || folder) && rule.re.test(rule.path ? path : bare(entry.text))) {
          rule.hits++;
          Object.assign(props, rule.props);
        }
      }
      // the entry's own type flag replaces a rule's other one
      if (mine.folder === 'true') {
        delete props.file;
      }
      if (mine.file === 'true') {
        delete props.folder;
      }
      // a status written on the entry replaces any a rule gave
      if (STATUSES.some((status) => mine[status] === 'true') || mine.status) {
        clearStatus(props);
      }
      Object.assign(props, mine);
      entry.note = note ?? props.note;
      entry.tone = props.color;
      entry.icon = props.icon;
      entry.badge = props.badge;
      entry.size = props.size;
      entry.status = readStatus(props);
      entry.collapsed = props.collapsed === 'true';
      entry.highlight = props.highlight === 'true';
      entry.dim = props.dim === 'true';
      entry.type = props.folder === 'true' ? 'folder' : props.file === 'true' ? 'file' : undefined;
      resolve(entry.children, path + '/');
    }
  };
  resolve(roots, '');
  for (const rule of rules) {
    if (!rule.hits) {
      warn(rule.line, `files: "match ${rule.glob}" matches no entry`);
    }
  }
  return roots;
}

/** every entry in reading order */
export function walk(list: TreeEntry[], out: TreeEntry[] = []): TreeEntry[] {
  for (const entry of list) {
    out.push(entry);
    walk(entry.children, out);
  }
  return out;
}

export const isFolder = (entry: TreeEntry): boolean =>
  entry.type === 'folder' || (entry.type !== 'file' && (entry.children.length > 0 || entry.text.endsWith('/')));
