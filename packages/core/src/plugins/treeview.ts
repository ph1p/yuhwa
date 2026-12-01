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
import type { YuhwaPlugin, PanelCtx, PanelKind, PartEdit, PartChange, Box, Props, Theme } from '../plugin.ts';
import {
  isSafeCss,
  dashFor,
  perPass,
  parseProps,
  serializeProps,
  esc,
  f,
  inkColor,
  nodeInk,
  parseInline,
  segsW,
  tspans,
  edgeWidthOf,
  table,
} from '../plugin.ts';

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

type Status = 'added' | 'modified' | 'deleted' | 'renamed' | 'ignored';
const STATUS_TONE: Record<Status, string> = {
  added: 'green',
  modified: 'amber',
  deleted: 'red',
  renamed: 'blue',
  ignored: 'gray',
};
const STATUSES = Object.keys(STATUS_TONE) as Status[];
const STATUS_MARK: Record<Status, string> = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R', ignored: '' };
const FLAGS = ['collapsed', 'highlight', 'dim', 'folder', 'file', ...STATUSES];
const KEYS = ['color', 'icon', 'badge', 'note', 'size', 'status'];

/** a status from props: a flag (`[modified]`) or `status:` */
const readStatus = (p: Props): Status | undefined =>
  STATUSES.find((s) => p[s] === 'true') ?? (STATUSES.includes(p.status as Status) ? (p.status as Status) : undefined);

/** drop every way of writing a status from `p` */
function clearStatus(p: Props): void {
  for (const s of STATUSES) {
    delete p[s];
  }
  delete p.status;
}

/** the icons drawn as vector glyphs; anything else in `icon:` is shown as text */
const TREE_ICONS: string[] = [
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
// single blanks only: callers trim, and `\s+#` is quadratic on long blank runs
const NOTE = /:\s|\s#\s|:$/;
const TREE_SUMMARY = /^\d+ director(?:y|ies)(?:, \d+ files?)?$/;
const MATCH = /^match\s+(\S+)\s+\[([^\]]*)\]\s*$/;
const ELLIPSIS = /^(?:\.{3}|…)$/;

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

/** a compiled glob: `test` is true when the whole name or path matches */
export interface Glob {
  test(s: string): boolean;
}

// one NFA state: a character, any character but `/`, any character, or a fork
type GlobState =
  | { k: 'char'; c: string; next: number }
  | { k: 'seg'; next: number }
  | { k: 'any'; next: number }
  | { k: 'split'; outs: number[] }
  | { k: 'end' };

/**
 * `*`, `**`, `?` and `{a,b}` over a name or a `/` path, case-insensitive:
 * `*` and `?` stay inside one segment, `**` crosses `/`, and `**` right
 * before a `/` may also match nothing. Run as a state set, not a backtracking regex, so it is linear in
 * the name whatever the glob.
 */
export function compileGlob(glob: string): Glob {
  const states: GlobState[] = [];
  const add = (st: GlobState) => states.push(st) - 1;
  // fragments are built back to front: each item gets the state after it
  type Item =
    | { t: 'lit'; c: string }
    | { t: '?' }
    | { t: '*' }
    | { t: '**' }
    | { t: '**/' }
    | { t: 'alt'; alts: Item[][] };
  let i = 0;
  const seq = (inBraces: boolean): Item[][] => {
    const alts: Item[][] = [[]];
    while (i < glob.length) {
      const c = glob[i++];
      const cur = alts[alts.length - 1];
      if (c === '*') {
        if (glob[i] === '*') {
          i++;
          if (glob[i] === '/') {
            i++;
            cur.push({ t: '**/' });
          } else {
            cur.push({ t: '**' });
          }
        } else {
          cur.push({ t: '*' });
        }
      } else if (c === '?') {
        cur.push({ t: '?' });
      } else if (c === '{') {
        cur.push({ t: 'alt', alts: seq(true) });
      } else if (c === '}' && inBraces) {
        return alts;
      } else if (c === ',' && inBraces) {
        alts.push([]);
      } else {
        cur.push({ t: 'lit', c: c.toLowerCase() });
      }
    }
    // an unclosed `{` runs to the end
    return alts;
  };
  const build = (items: Item[], next: number): number => {
    for (let k = items.length - 1; k >= 0; k--) {
      const it = items[k];
      if (it.t === 'lit') {
        next = add({ k: 'char', c: it.c, next });
      } else if (it.t === '?') {
        next = add({ k: 'seg', next });
      } else if (it.t === '*' || it.t === '**') {
        const fork = add({ k: 'split', outs: [] });
        const loop = add({ k: it.t === '*' ? 'seg' : 'any', next: fork });
        (states[fork] as { outs: number[] }).outs.push(loop, next);
        next = fork;
      } else if (it.t === '**/') {
        // (.*/)?: skip, or any run that ends in `/`
        const inner = add({ k: 'split', outs: [] });
        const loop = add({ k: 'any', next: inner });
        const slash = add({ k: 'char', c: '/', next });
        (states[inner] as { outs: number[] }).outs.push(loop, slash);
        next = add({ k: 'split', outs: [inner, next] });
      } else {
        next = add({ k: 'split', outs: it.alts.map((a) => build(a, next)) });
      }
    }
    return next;
  };
  const top = seq(false);
  const start = build(top.length > 1 ? [{ t: 'alt', alts: top }] : top[0], add({ k: 'end' }));
  // the states reachable from `from` without reading a character
  const close = (from: number[]): Set<number> => {
    const seen = new Set<number>();
    const todo = [...from];
    while (todo.length) {
      const n = todo.pop()!;
      if (seen.has(n)) {
        continue;
      }
      seen.add(n);
      const st = states[n];
      if (st.k === 'split') {
        todo.push(...st.outs);
      }
    }
    return seen;
  };
  const first = close([start]);
  return {
    test(s: string) {
      let cur = first;
      const low = s.toLowerCase();
      for (let k = 0; k < low.length; k++) {
        const ch = low[k];
        const next: number[] = [];
        for (const n of cur) {
          const st = states[n];
          if (st.k === 'split' || st.k === 'end') {
            continue;
          }
          if (st.k === 'char' ? st.c === ch : st.k === 'seg' ? ch !== '/' : true) {
            next.push(st.next);
          }
        }
        if (!next.length) {
          return false;
        }
        cur = close(next);
      }
      for (const n of cur) {
        if (states[n].k === 'end') {
          return true;
        }
      }
      return false;
    },
  };
}

/** `s` with every closed `[...]` blanked out, so a `: ` inside props is not a note */
function outsideBrackets(s: string): string {
  return s.replace(/\[[^[\]]*\]/g, (m) => 'x'.repeat(m.length));
}

const bare = (text: string) => text.replace(/\/$/, '');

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

function parseTreeview(body: string[], _props: unknown, warn: (i: number, msg: string) => void): TreeEntry[] {
  const roots: TreeEntry[] = [];
  const stack: { indent: number; node: TreeEntry }[] = [];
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
      text: rest,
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
    while (stack.length && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    // the tree is walked recursively: past MAX_DEPTH an entry stays at the deepest level
    if (stack.length >= MAX_DEPTH) {
      if (!tooDeep) {
        warn(i, `treeview: entries nest at most ${MAX_DEPTH} levels deep`);
      }
      tooDeep = true;
      stack.length = MAX_DEPTH - 1;
    }
    node.depth = stack.length;
    (stack.length ? stack[stack.length - 1].node.children : roots).push(node);
    stack.push({ indent, node });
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
function walk(list: TreeEntry[], out: TreeEntry[] = []): TreeEntry[] {
  for (const n of list) {
    out.push(n);
    walk(n.children, out);
  }
  return out;
}

const isFolder = (n: TreeEntry) =>
  n.type === 'folder' || (n.type !== 'file' && (n.children.length > 0 || n.text.endsWith('/')));

const ext = (base: string) => {
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1) : '';
};

const BY_EXT: Record<string, [string, string]> = {};
const byExt = (tone: string, icon: string, exts: string) => {
  for (const e of exts.split(' ')) {
    BY_EXT[e] = [icon, tone];
  }
};
byExt('blue', 'code', 'ts tsx mts cts py c cpp');
byExt('amber', 'code', 'js jsx mjs cjs zig');
byExt('green', 'code', 'vue');
byExt('orange', 'code', 'svelte rs swift html');
byExt('purple', 'code', 'astro kt h cs css');
byExt('cyan', 'code', 'go');
byExt('red', 'code', 'java rb');
byExt('indigo', 'code', 'php lua');
byExt('pink', 'code', 'scss');
byExt('green', 'terminal', 'sh bash zsh fish ps1');
byExt('blue', 'doc', 'md');
byExt('amber', 'doc', 'mdx');
byExt('gray', 'doc', 'txt rst');
byExt('red', 'doc', 'pdf');
byExt('green', 'doc', 'csv');
byExt('purple', 'image', 'png jpg jpeg gif webp avif ico');
byExt('amber', 'image', 'svg');
byExt('red', 'font', 'woff woff2 ttf otf');
byExt('pink', 'media', 'mp3 wav ogg flac mp4 mov webm mkv');
byExt('amber', 'config', 'json');
byExt('purple', 'config', 'yaml yml');
byExt('gray', 'config', 'toml ini');
byExt('orange', 'config', 'xml');
byExt('slate', 'config', 'env');
byExt('cyan', 'database', 'sql db sqlite');
byExt('amber', 'package', 'zip tar gz');
byExt('pink', 'yuhwa', 'yu yuhwa');

/** folders that hold generated or vendored files get a grey icon */
const QUIET_FOLDERS = /^(node_modules|dist|build|out|target|coverage|vendor|\.git|\.next|\.nuxt|\.cache|__pycache__)$/;

/** icon and tone for a file by its name */
function fileIcon(name: string): [string, string | undefined] {
  const base = bare(name).toLowerCase();
  if (/(^|\.)lock$|-lock\.(json|yaml)$|^lockfile$/.test(base)) {
    return ['lock', 'gray'];
  }
  if (/^\.git(ignore|attributes|modules|keep)?$/.test(base)) {
    return ['git', 'orange'];
  }
  if (
    /^(package\.json|cargo\.toml|go\.mod|pyproject\.toml|gemfile|composer\.json|pom\.xml|build\.gradle)$/.test(base)
  ) {
    return ['package', 'red'];
  }
  if (/^(dockerfile|makefile|\.env.*|\.editorconfig|\.npmrc|\.prettierrc.*|tsconfig.*\.json)$/.test(base)) {
    return ['config', 'slate'];
  }
  if (/^(readme|license|licence|changelog|contributing)(\..*)?$/.test(base)) {
    return ['doc', 'blue'];
  }
  if (/\.(test|spec)\.[a-z]+$|^test_.*\.py$|_test\.go$/.test(base)) {
    return ['test', 'green'];
  }
  return BY_EXT[ext(base)] ?? ['file', undefined];
}

/** the glyphs, drawn in a 16 × 16 box */
const PAGE = 'M3.5 1.5h6l3.5 3.5v9.5h-9.5z';
const FOLD = 'M9.5 1.5v3.5h3.5';
function glyph(name: string, fill: string, ink: string): string {
  const line = (d: string) => `<path d="${d}" fill="none" stroke="${ink}"/>`;
  const page = `<path d="${PAGE}" fill="${fill}" stroke="${ink}"/>${line(FOLD)}`;
  switch (name) {
    case 'folder':
      return `<path d="M1.5 4.5a1 1 0 0 1 1-1h3.6l1.6 1.8h5.8a1 1 0 0 1 1 1v6.7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill="${fill}" stroke="${ink}"/>`;
    case 'folder-open':
      return (
        `<path d="M1.5 12.5v-8a1 1 0 0 1 1-1h3.6l1.6 1.8h5a1 1 0 0 1 1 1v1.2" fill="none" stroke="${ink}"/>` +
        `<path d="M3.4 7.5h11.3l-1.9 6H1.5z" fill="${fill}" stroke="${ink}" stroke-linejoin="round"/>`
      );
    case 'code':
      return page + line('M6.6 8.2l-1.6 1.9 1.6 1.9M9.4 8.2l1.6 1.9-1.6 1.9');
    case 'doc':
      return page + line('M5.8 8h4.4M5.8 10.2h4.4M5.8 12.4h2.8');
    case 'image':
      return (
        page +
        `<path d="M5 13l2.1-2.8 1.5 1.6 1.4-1.8L11.8 13z" fill="${ink}"/><circle cx="6.4" cy="7.8" r="1" fill="${ink}"/>`
      );
    case 'config':
      return (
        page +
        line('M5.5 8.6h5M5.5 11.6h5') +
        `<circle cx="7" cy="8.6" r="1.1" fill="${fill}" stroke="${ink}"/><circle cx="9" cy="11.6" r="1.1" fill="${fill}" stroke="${ink}"/>`
      );
    case 'lock':
      return `<rect x="3.5" y="7" width="9" height="7.5" rx="1.3" fill="${fill}" stroke="${ink}"/>${line('M5.5 7V5a2.5 2.5 0 0 1 5 0v2')}<circle cx="8" cy="10.7" r="1" fill="${ink}"/>`;
    case 'package':
      return `<path d="M8 1.8l5.6 3.1v6.2L8 14.2l-5.6-3.1V4.9z" fill="${fill}" stroke="${ink}" stroke-linejoin="round"/>${line('M2.4 4.9L8 8l5.6-3.1M8 8v6.2')}`;
    case 'git':
      return (
        line('M5 5.6v4.8M11 7.6c0 2.4-6 1.6-6 2.8') +
        [
          [5, 4],
          [5, 12],
          [11, 6],
        ]
          .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="${fill}" stroke="${ink}"/>`)
          .join('')
      );
    case 'database':
      return (
        `<path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4" fill="${fill}" stroke="${ink}"/>` +
        `<ellipse cx="8" cy="4" rx="5" ry="2" fill="${fill}" stroke="${ink}"/>` +
        line('M3 8c0 1.1 2.2 2 5 2s5-.9 5-2')
      );
    case 'test':
      return (
        `<path d="M6.4 2v4.3L2.9 12.4a1.2 1.2 0 0 0 1 1.8h8.2a1.2 1.2 0 0 0 1-1.8L9.6 6.3V2" fill="${fill}" stroke="${ink}"/>` +
        line('M5.4 2h5.2M4.6 9.8h6.8')
      );
    case 'font':
      return page + line('M5.5 13l2.5-6 2.5 6M6.4 11h3.2');
    case 'media':
      return page + `<path d="M6.6 7.8l4 2.4-4 2.4z" fill="${ink}"/>`;
    case 'terminal':
      return (
        `<rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="${fill}" stroke="${ink}"/>` +
        line('M4.5 6.3l2.2 1.9-2.2 1.9M8.3 10.6h3.2')
      );
    case 'yuhwa':
      return (
        page +
        `<circle cx="6.2" cy="9" r="1.2" fill="${ink}"/><circle cx="9.8" cy="11.6" r="1.2" fill="${ink}"/>${line('M7.1 9.7l1.8 1.3')}`
      );
    default:
      return page;
  }
}

const EMOJI: Record<string, string> = table({
  folder: '📁',
  'folder-open': '📂',
  image: '🖼️',
  lock: '🔒',
  package: '📦',
  database: '🗄️',
  config: '⚙️',
  git: '🔀',
  test: '🧪',
  font: '🔤',
  media: '🎬',
  terminal: '💻',
});

interface Row {
  node: TreeEntry;
  part: string;
  depth: number;
  folder: boolean;
  open: boolean;
  /** last visible child of its parent: the guide line stops here */
  last: boolean;
  parent?: Row;
  /** a `...` entry: "more files" */
  more: boolean;
  label: string;
  icon: string;
  iconTone: string | undefined;
  /** an `icon:` that is not a glyph name: drawn as text */
  iconText?: string;
  textW: number;
  badgeW: number;
  /** entries under a folder, shown as a pill after its name */
  count?: string;
  countW: number;
  /** the status a folder rolls up from the files under it */
  rollup?: Status;
  sizeW: number;
  y: number;
  x: number;
}

function entryParts(nodes: TreeEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const n of nodes) {
    counts.set(bare(n.text), (counts.get(bare(n.text)) ?? 0) + 1);
  }
  return nodes.map((n, i) =>
    /^[\w.-]+$/.test(bare(n.text)) && counts.get(bare(n.text)) === 1 && !/^n\d+$/.test(bare(n.text))
      ? bare(n.text)
      : `n${i + 1}`,
  );
}

const num = (v: string | undefined) => (v !== undefined && /^\d+(\.\d+)?$/.test(v) ? Number(v) : undefined);
const on = (v: string | undefined) => v !== undefined && v !== 'false';
const pick = <T extends string>(v: string | undefined, values: readonly T[], fallback: T): T =>
  values.includes(v as T) ? (v as T) : fallback;
const colorProp = (v: string | undefined) => (v && isSafeCss(v) ? v : undefined);
const COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** the status a folder shows for the changes under it: one kind keeps its colour, a mix reads as modified */
function rollupOf(n: TreeEntry, memo: Map<TreeEntry, Set<Status>>): Set<Status> {
  let set = memo.get(n);
  if (set) {
    return set;
  }
  set = new Set();
  for (const c of n.children) {
    if (c.status && c.status !== 'ignored') {
      set.add(c.status);
    }
    for (const s of rollupOf(c, memo)) {
      set.add(s);
    }
  }
  memo.set(n, set);
  return set;
}

const ICONS = ['color', 'mono', 'emoji', 'none'] as const;
const LINES = ['solid', 'rounded', 'dashed', 'dotted', 'none'] as const;
const SORTS = ['none', 'name', 'folders'] as const;
const COUNTS = ['collapsed', 'all', 'none'] as const;
const MARKS = ['letter', 'dot', 'none'] as const;

const geometry = perPass(function geometry(roots: TreeEntry[], ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.92;
  const icons = pick(props.icons, ICONS, ICONS[0]);
  const sort = pick(props.sort, SORTS, SORTS[0]);
  const counts = props.counts === 'true' ? 'all' : pick(props.counts, COUNTS, COUNTS[0]);
  const marks = pick(props.marks, MARKS, MARKS[0]);
  const rollup = props.rollup !== 'false' && marks !== 'none';
  const compact = on(props.compact);
  const chevrons = on(props.chevrons);
  const maxDepth = num(props.depth);
  const folderTone = colorProp(props['folder-color']) ?? 'amber';
  const rowH = fs * ({ compact: 1.45, relaxed: 2.15 }[props.spacing as string] ?? 1.8);
  const iconW = icons === 'none' ? 0 : fs * 1.1;
  const chevW = chevrons ? fs * 0.85 : 0;
  const gap = icons === 'none' ? 0 : fs * 0.45;
  // the guide line runs under the middle of the icon
  const anchor = chevW + (iconW ? iconW / 2 : fs * 0.3);
  const indent = num(props.indent) ?? anchor + fs * 0.75;
  const all = walk(roots);
  const parts = entryParts(all);
  const partOf = new Map(all.map((n, i) => [n, parts[i]]));
  const memo = new Map<TreeEntry, Set<Status>>();
  const sizes = new Map<TreeEntry, number>();
  const descendants = (n: TreeEntry): number => {
    let c = sizes.get(n);
    if (c === undefined) {
      sizes.set(n, (c = n.children.reduce((s, k) => s + 1 + descendants(k), 0)));
    }
    return c;
  };
  const smallFs = fs * 0.7;
  const pillW = (t: string) => measure(t, smallFs, 600, theme.mono) + fs * 0.8;

  const ordered = (list: TreeEntry[]) => {
    if (sort === 'none') {
      return list;
    }
    // `...` stays at the end of its folder
    const more = (n: TreeEntry) => Number(ELLIPSIS.test(n.text));
    return [...list].sort(
      (a, b) =>
        more(a) - more(b) ||
        (sort === 'folders' ? Number(isFolder(b)) - Number(isFolder(a)) : 0) ||
        COLLATOR.compare(a.text, b.text),
    );
  };
  // a folder with nothing to say of its own folds into its only child folder
  const plain = (n: TreeEntry) =>
    !n.note && !n.badge && !n.size && !n.status && !n.highlight && !n.dim && !n.icon && !n.tone && !n.collapsed;

  const rows: Row[] = [];
  const visit = (list: TreeEntry[], depth: number, parent?: Row) => {
    const sorted = ordered(list);
    sorted.forEach((top, k) => {
      let n = top;
      const closedAt = (e: TreeEntry) => e.collapsed || (maxDepth !== undefined && depth + 1 >= maxDepth);
      const chain = [bare(n.text)];
      while (compact && n.children.length === 1 && isFolder(n) && isFolder(n.children[0]) && plain(n) && !closedAt(n)) {
        n = n.children[0];
        chain.push(bare(n.text));
      }
      const folder = isFolder(n);
      const more = !folder && ELLIPSIS.test(n.text);
      const open = folder && !closedAt(n) && n.children.length > 0;
      let label = more ? '…' : chain.length > 1 ? chain.join('/') + (n.text.endsWith('/') ? '/' : '') : n.text;
      if (props.slashes === 'false') {
        label = label.replace(/\/$/, '');
      } else if (props.slashes === 'true' && folder && !label.endsWith('/')) {
        label += '/';
      }
      const [auto, autoTone] = folder
        ? [open ? 'folder-open' : 'folder', QUIET_FOLDERS.test(bare(n.text)) ? 'gray' : folderTone]
        : fileIcon(n.text);
      const iconName = n.icon ?? auto;
      const glyphName = TREE_ICONS.includes(iconName) ? iconName : undefined;
      const weight = folder ? 600 : 400;
      const shown = counts === 'all' || (counts === 'collapsed' && !open);
      const count = folder && shown && n.children.length ? String(descendants(n)) : undefined;
      const changes = folder && rollup && !n.status ? rollupOf(n, memo) : undefined;
      const r: Row = {
        node: n,
        part: partOf.get(n)!,
        depth,
        folder,
        open,
        last: k === sorted.length - 1,
        parent,
        more,
        label,
        icon: glyphName ?? 'file',
        iconTone: n.tone ?? (n.status ? STATUS_TONE[n.status] : undefined) ?? (n.icon ? undefined : autoTone),
        iconText: glyphName ? undefined : n.icon,
        textW: segsW(parseInline(label), fs, theme.mono, measure, weight),
        badgeW: n.badge ? measure(n.badge, fs * 0.72, 600, theme.mono) + fs * 0.9 : 0,
        count,
        countW: count ? pillW(count) : 0,
        rollup: changes?.size ? (changes.size === 1 ? [...changes][0] : 'modified') : undefined,
        sizeW: n.size ? measure(n.size, fs * 0.82, 400, theme.mono) : 0,
        y: rows.length * rowH,
        x: depth * indent,
      };
      rows.push(r);
      if (open) {
        visit(n.children, depth + 1, r);
      }
    });
  };
  visit(roots, 0);

  const textX = (r: Row) => (r.more ? r.x + chevW : r.x + chevW + iconW + gap);
  const badgeX = (r: Row) => textX(r) + r.textW + fs * 0.5;
  const countX = (r: Row) => (r.badgeW ? badgeX(r) + r.badgeW : textX(r) + r.textW) + fs * 0.45;
  const nameEnd = (r: Row) => (r.countW ? countX(r) + r.countW : r.badgeW ? badgeX(r) + r.badgeW : textX(r) + r.textW);
  const inline = props.notes === 'inline';
  const noteFs = fs * 0.88;
  let widest = 0;
  for (const r of rows) {
    widest = Math.max(widest, nameEnd(r));
  }
  const noteCol = widest + fs * 1.6;
  const noteX = (r: Row) => (inline ? nameEnd(r) + fs * 0.9 : noteCol);
  const noteW = (r: Row) => (r.node.note ? segsW(parseInline(r.node.note), noteFs, theme.mono, measure, 400) : 0);
  const mark = (r: Row) =>
    marks !== 'none' && ((r.node.status && STATUS_MARK[r.node.status] !== '') || r.rollup !== undefined);
  const anyMark = rows.some(mark);
  let contentW = fs * 4;
  for (const r of rows) {
    contentW = Math.max(contentW, r.node.note ? noteX(r) + noteW(r) : nameEnd(r));
  }
  const sizeW = Math.max(0, ...rows.map((r) => r.sizeW));
  const sizeRight = sizeW ? contentW + fs * 1.4 + sizeW : contentW;
  const markX = sizeRight + fs * 1.2;
  return {
    rows,
    fs,
    smallFs,
    noteFs,
    rowH,
    icons,
    marks,
    iconW,
    chevW,
    anchor,
    textX,
    badgeX,
    countX,
    noteX,
    sizeRight,
    markX,
    mark,
    w: anyMark ? markX + fs * 0.8 : sizeRight,
    h: rows.length * rowH,
  };
});

const dash = (s: string | undefined) => {
  const d = dashFor(s, 1);
  return d ? ` stroke-dasharray="${d}"${s === 'dotted' ? ' stroke-linecap="round"' : ''}` : '';
};

function renderTreeview(roots: TreeEntry[], box: Box, ctx: PanelCtx): string {
  if (!roots.length) {
    return '';
  }
  const T: Theme = ctx.theme;
  const g = geometry(roots, ctx);
  const { props } = ctx;
  const X = (v: number) => box.x + v;
  const Y = (v: number) => box.y + v;
  const bands: string[] = [];
  const guides: string[] = [];
  const out: string[] = [];
  const lines = pick(props.lines, LINES, LINES[0]);
  const ink = (c: string | undefined, fallback: string) => inkColor(c, T, fallback);
  const guide = ink(colorProp(props['line-color']), T.edge.stroke);
  const highlightTone = colorProp(props['highlight-color']);
  const badgeTone = colorProp(props['badge-color']) ?? 'blue';
  const noteInk = ink(colorProp(props['note-color']), T.node.sub);
  const strikeInk = ink(colorProp(props['strike-color']), T.node.sub);
  const strikeW = num(props['strike-width']) ?? Math.max(1.25, g.fs * 0.11);
  // hairline guides unless the panel sets edge-width
  const guideW = edgeWidthOf(props) ?? 1;
  const guideStyle = `fill="none" stroke="${guide}" stroke-width="${f(guideW)}" stroke-opacity="0.55"${dash(lines)}${lines === 'rounded' ? ' stroke-linejoin="round"' : ''}`;
  const bandR = Math.min(num(props.radius) ?? T.radius, (g.rowH - 2) / 2);
  // a panel made wider (`width`, or a long title) stretches the bands and keeps
  // the size and status columns on its right edge
  const extra = Math.max(0, box.w - g.w);
  const sizeRight = g.sizeRight + extra;
  const markX = g.markX + extra;
  const bandX = f(X(-g.fs * 0.35));
  const bandW = f(g.w + extra + g.fs * 0.7);

  g.rows.forEach((r, k) => {
    const n = r.node;
    const cy = r.y + g.rowH / 2;
    const row: string[] = [];
    if (n.highlight) {
      const tone = n.tone ?? highlightTone;
      const tc = tone ? T.tone(tone) : undefined;
      bands.push(
        `<rect x="${bandX}" y="${f(Y(r.y + 1))}" width="${bandW}" height="${f(g.rowH - 2)}" rx="${f(props.radius ? bandR : Math.min(T.radius, g.rowH / 3))}" fill="${tc?.fill ?? T.accent}"${tc ? '' : ' fill-opacity="0.14"'}/>`,
      );
    } else if (props.rows === 'striped' && k % 2 === 1) {
      bands.push(
        `<rect x="${bandX}" y="${f(Y(r.y))}" width="${bandW}" height="${f(g.rowH)}" fill="${T.node.text}" fill-opacity="0.045"/>`,
      );
    }

    // the guide: down from the parent's icon to the last child, then across to each row
    if (lines !== 'none' && r.parent) {
      const px = r.parent.x + g.anchor;
      const tick = Math.max(px, r.x - g.fs * 0.2);
      if (r.last) {
        const top = r.parent.y + g.rowH / 2 + (g.iconW ? g.iconW / 2 + g.fs * 0.1 : g.fs * 0.5);
        // rounded: the elbow turns on a quarter curve instead of a corner
        const rr = lines === 'rounded' ? Math.min(g.fs * 0.45, tick - px, cy - top) : 0;
        guides.push(
          rr > 0
            ? `<path d="M${f(X(px))},${f(Y(top))}V${f(Y(cy - rr))}Q${f(X(px))},${f(Y(cy))} ${f(X(px + rr))},${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`
            : `<path d="M${f(X(px))},${f(Y(top))}V${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`,
        );
      } else {
        guides.push(`<path d="M${f(X(px))},${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`);
      }
    }

    if (g.chevW && r.folder) {
      const cx = X(r.x + g.chevW * 0.45);
      const s = g.fs * 0.22;
      const d = r.open
        ? `M${f(cx - s)},${f(Y(cy) - s / 2)}L${f(cx)},${f(Y(cy) + s / 2)}L${f(cx + s)},${f(Y(cy) - s / 2)}`
        : `M${f(cx - s / 2)},${f(Y(cy) - s)}L${f(cx + s / 2)},${f(Y(cy))}L${f(cx - s / 2)},${f(Y(cy) + s)}`;
      row.push(
        `<path d="${d}" fill="none" stroke="${T.node.sub}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    }

    if (g.iconW && !r.more) {
      const ix = X(r.x + g.chevW);
      const iy = Y(cy - g.iconW / 2);
      if (r.iconText || g.icons === 'emoji') {
        row.push(
          `<text x="${f(ix + g.iconW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(g.fs * 0.95)}">${esc(r.iconText ?? EMOJI[r.icon] ?? '📄')}</text>`,
        );
      } else {
        const mono = g.icons === 'mono';
        const tc = !mono && r.iconTone ? T.tone(r.iconTone) : undefined;
        const stroke = mono || !r.iconTone ? T.node.sub : ink(r.iconTone, T.node.sub);
        const fill = tc?.fill ?? T.node.fill;
        row.push(
          `<g transform="translate(${f(ix)},${f(iy)}) scale(${f(g.iconW / 16)})" stroke-width="1.3" stroke-linejoin="round">${glyph(r.icon, fill, stroke)}</g>`,
        );
      }
    }

    // a drawn strike under the glyphs in the muted ink: text-decoration is as
    // heavy as the letters, takes their colour and swallows hyphens
    if (n.status === 'deleted') {
      const sx = X(g.textX(r));
      row.push(
        `<line x1="${f(sx - g.fs * 0.15)}" y1="${f(Y(cy))}" x2="${f(sx + r.textW + g.fs * 0.15)}" y2="${f(Y(cy))}" stroke="${strikeInk}" stroke-width="${f(strikeW)}" stroke-linecap="round"/>`,
      );
    }
    const statusInk = n.status ? ink(STATUS_TONE[n.status], T.node.text) : undefined;
    const text = r.more ? T.node.sub : n.tone ? ink(n.tone, T.node.text) : (statusInk ?? T.node.text);
    const attrs = [
      n.status === 'deleted' ? ' opacity="0.8"' : '',
      n.status === 'ignored' ? ' opacity="0.55"' : '',
      r.folder ? ' font-weight="600"' : '',
    ].join('');
    row.push(
      `<text x="${f(X(g.textX(r)))}" y="${f(Y(cy))}" dominant-baseline="central" font-size="${f(g.fs)}"${attrs} xml:space="preserve">${tspans(parseInline(r.label), nodeInk(T, text, text), T)}</text>`,
    );

    if (n.badge) {
      const tc = T.tone(n.tone ?? badgeTone);
      const bx = X(g.badgeX(r));
      const bh = g.fs * 1.15;
      row.push(
        `<rect x="${f(bx)}" y="${f(Y(cy) - bh / 2)}" width="${f(r.badgeW)}" height="${f(bh)}" rx="${f(bh / 2)}" fill="${tc?.fill ?? T.node.fill}" stroke="${tc?.stroke ?? T.node.stroke}"/>` +
          `<text x="${f(bx + r.badgeW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(g.fs * 0.72)}" font-weight="600" fill="${tc?.text ?? T.node.text}">${esc(n.badge)}</text>`,
      );
    }

    if (r.count) {
      const cx = X(g.countX(r));
      const ch = g.fs * 1.05;
      row.push(
        `<rect x="${f(cx)}" y="${f(Y(cy) - ch / 2)}" width="${f(r.countW)}" height="${f(ch)}" rx="${f(ch / 2)}" fill="${T.node.sub}" fill-opacity="0.12"/>` +
          `<text x="${f(cx + r.countW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(g.smallFs)}" font-weight="600" fill="${T.node.sub}">${r.count}</text>`,
      );
    }

    if (n.note) {
      row.push(
        `<text x="${f(X(g.noteX(r)))}" y="${f(Y(cy))}" dominant-baseline="central" font-size="${f(g.noteFs)}" xml:space="preserve">${tspans(parseInline(n.note), { text: noteInk, sub: noteInk, stroke: noteInk }, T, true)}</text>`,
      );
    }

    if (n.size) {
      row.push(
        `<text x="${f(X(sizeRight))}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="end" font-size="${f(g.fs * 0.82)}" fill="${T.node.sub}">${esc(n.size)}</text>`,
      );
    }

    if (g.mark(r)) {
      const status = n.status ?? r.rollup!;
      const color = ink(STATUS_TONE[status], T.node.text);
      if (g.marks === 'dot' || !n.status) {
        row.push(`<circle cx="${f(X(markX))}" cy="${f(Y(cy))}" r="${f(g.fs * 0.22)}" fill="${color}"/>`);
      } else {
        row.push(
          `<text x="${f(X(markX))}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(g.fs * 0.85)}" font-weight="700" fill="${color}">${STATUS_MARK[status]}</text>`,
        );
      }
    }
    out.push(n.dim ? `<g opacity="0.45">${row.join('')}</g>` : row.join(''));
  });
  return bands.join('') + guides.join('') + out.join('');
}

/** the fields an editor offers for an entry; `''` / `'true'` lists are on/off switches */
const ENTRY_FIELDS: Record<string, string[]> = {
  text: [],
  note: [],
  status: ['', ...STATUSES],
  icon: ['', ...TREE_ICONS],
  badge: [],
  size: [],
  collapsed: ['', 'true'],
  highlight: ['', 'true'],
  dim: ['', 'true'],
};

/** the body line index just past `n` and everything nested under it */
const blockEnd = (n: TreeEntry): number => (n.children.length ? blockEnd(n.children.at(-1)!) : n.line + 1);

/** `n`'s line written out again from its name, note and props */
function writeEntry(n: TreeEntry, text: string, note: string | undefined, props: Props): string {
  const p = serializeProps(props);
  return n.lead + text + (note ? `: ${note}` : '') + (p ? ` [${p}]` : '');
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

function editTreeview(body: string[], edit: PartEdit, roots: TreeEntry[]): PartChange | null {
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
      if (ENTRY_FIELDS[key]?.length && value && !ENTRY_FIELDS[key].includes(value) && key !== 'icon') {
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

export const treeviewKind: PanelKind<TreeEntry[]> = {
  name: 'treeview',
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
  measure(roots, ctx) {
    if (!roots.length) {
      return { w: 0, h: 0 };
    }
    const g = geometry(roots, ctx);
    return { w: g.w, h: g.h };
  },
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
};

export const treeview: YuhwaPlugin = {
  name: 'treeview',
  panels: [treeviewKind],
};
