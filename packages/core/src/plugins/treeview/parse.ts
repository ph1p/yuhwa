/** The treeview body: entries, their props and `match` rules, read into a tree. */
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
export const readStatus = (p: Props): Status | undefined =>
  STATUSES.find((s) => p[s] === 'true') ?? (STATUSES.includes(p.status as Status) ? (p.status as Status) : undefined);

/** drop every way of writing a status from `p` */
export function clearStatus(p: Props): void {
  for (const s of STATUSES) {
    delete p[s];
  }
  delete p.status;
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

/** `s` with a leading quoted name and every closed `[...]` blanked out, so a `: ` inside them is not a note */
function outsideBrackets(s: string): string {
  return s.replace(QUOTED, (m) => 'x'.repeat(m.length)).replace(/\[[^[\]]*\]/g, (m) => 'x'.repeat(m.length));
}

/** a name as an entry line writes it: quoted when it would read back as a note, props, a comment or a rule */
export function entryName(text: string): string {
  return /^["'#]|^match\s|:\s|:$|\[[^[\]]*\]$|^\s|\s$/.test(text) ? quote(text) : text;
}

export const bare = (text: string): string => text.replace(/\/$/, '');

function checkProps(props: Props, warn: (msg: string) => void) {
  for (const k of Object.keys(props)) {
    if (!FLAGS.includes(k) && !KEYS.includes(k)) {
      warn(`treeview: unknown prop "${k}" (use a colour, ${[...KEYS.slice(1), ...FLAGS].join(', ')})`);
    }
  }
  if (props.status && !STATUSES.includes(props.status as Status)) {
    warn(`treeview: unknown status "${props.status}" (use one of: ${STATUSES.join(', ')})`);
  }
  if (props.color && !isSafeCss(props.color)) {
    delete props.color;
  }
}

const MAX_DEPTH = 100;

export function parseTreeview(body: string[], _props: unknown, warn: (i: number, msg: string) => void): TreeEntry[] {
  const roots: TreeEntry[] = [];
  const tree = indentTree<TreeEntry>();
  const rules: Rule[] = [];
  let tooDeep = false;
  body.forEach((raw, i) => {
    if (!raw.trim() || /^\s*#/.test(raw)) {
      return;
    }
    const rule = raw.trim().match(MATCH);
    if (rule) {
      const props = parseProps(rule[2]);
      checkProps(props, (m) => warn(i, m));
      const glob = rule[1];
      rules.push({
        re: compileGlob(bare(glob)),
        path: bare(glob).includes('/'),
        folders: glob.endsWith('/'),
        props,
        line: i,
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
    const pm = rest.match(TRAILING_PROPS);
    if (pm) {
      props = parseProps(pm[1]);
      propSpan = [base + pm.index!, base + rest.length];
      rest = rest.slice(0, pm.index).trimEnd();
    }
    let note: string | undefined;
    const nm = outsideBrackets(rest).match(NOTE);
    if (nm && nm.index! > 0) {
      note = rest.slice(nm.index! + nm[0].length).trim() || undefined;
      rest = rest.slice(0, nm.index).trimEnd();
      // `name [props]: note`
      const hp = rest.match(TRAILING_PROPS);
      if (hp && !pm) {
        props = parseProps(hp[1]);
        propSpan = [base + hp.index!, base + rest.length];
        rest = rest.slice(0, hp.index).trimEnd();
      }
    }
    checkProps(props, (m) => warn(i, m));
    const node: TreeEntry = {
      text: quotedName && rest === quotedName ? unquote(rest) : rest,
      collapsed: false,
      highlight: false,
      dim: false,
      line: i,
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
        warn(i, `treeview: entries nest at most ${MAX_DEPTH} levels deep`);
      }
      tooDeep = true;
      parent = tree.cut(MAX_DEPTH - 1);
    }
    node.depth = tree.depth;
    (parent ? parent.children : roots).push(node);
    tree.push(indent, node);
  });

  const resolve = (list: TreeEntry[], dir: string) => {
    for (const n of list) {
      const path = dir + bare(n.text);
      const { props: mine, note } = n.own;
      // a type forced by the entry decides which folder-only rules apply
      const folder =
        mine.folder === 'true' || (mine.file !== 'true' && (n.children.length > 0 || n.text.endsWith('/')));
      const props: Props = {};
      for (const r of rules) {
        if ((!r.folders || folder) && r.re.test(r.path ? path : bare(n.text))) {
          r.hits++;
          Object.assign(props, r.props);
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
      if (STATUSES.some((s) => mine[s] === 'true') || mine.status) {
        clearStatus(props);
      }
      Object.assign(props, mine);
      n.note = note ?? props.note;
      n.tone = props.color;
      n.icon = props.icon;
      n.badge = props.badge;
      n.size = props.size;
      n.status = readStatus(props);
      n.collapsed = props.collapsed === 'true';
      n.highlight = props.highlight === 'true';
      n.dim = props.dim === 'true';
      n.type = props.folder === 'true' ? 'folder' : props.file === 'true' ? 'file' : undefined;
      resolve(n.children, path + '/');
    }
  };
  resolve(roots, '');
  for (const r of rules) {
    if (!r.hits) {
      warn(r.line, `treeview: "match ${r.glob}" matches no entry`);
    }
  }
  return roots;
}

/** every entry in reading order */
export function walk(list: TreeEntry[], out: TreeEntry[] = []): TreeEntry[] {
  for (const n of list) {
    out.push(n);
    walk(n.children, out);
  }
  return out;
}

export const isFolder = (n: TreeEntry): boolean =>
  n.type === 'folder' || (n.type !== 'file' && (n.children.length > 0 || n.text.endsWith('/')));
