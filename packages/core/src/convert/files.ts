/**
 * A list of file paths → a yuhwa `treeview` panel.
 *
 * The paths are what `git ls-files` or a folder walk prints. `git status
 * --porcelain` output marks changed files, sizes add a column, and `depth`
 * closes deep folders, with the number of files they hold as a badge.
 */
import type { ConvertResult } from './mermaid.ts';
import { q } from './mermaid/util.ts';

export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'ignored';

export interface FilesOptions {
  /** panel title, default "files" */
  title?: string;
  /** git status by path, as `parseGitStatus` reads it */
  status?: Record<string, FileStatus>;
  /** file sizes in bytes by path: adds the size column */
  sizes?: Record<string, number>;
  /** folders deeper than this are drawn closed, with their file count */
  depth?: number;
}

interface Entry {
  name: string;
  path: string;
  children: Map<string, Entry>;
  folder: boolean;
}

const clean = (p: string) =>
  p
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/\/+$/, '');

/** `git status --porcelain` (v1) → status by path; untracked files count as added */
export function parseGitStatus(porcelain: string): Record<string, FileStatus> {
  const out: Record<string, FileStatus> = {};
  for (const line of porcelain.split('\n')) {
    if (line.length < 4) {
      continue;
    }
    const xy = line.slice(0, 2);
    let path = line.slice(3).replace(/^"(.*)"$/, '$1');
    if (xy.includes('R')) {
      path = path.slice(path.indexOf(' -> ') + 4);
      out[clean(path)] = 'renamed';
    } else if (xy === '??' || xy.includes('A')) {
      out[clean(path)] = 'added';
    } else if (xy.includes('D')) {
      out[clean(path)] = 'deleted';
    } else if (xy === '!!') {
      out[clean(path)] = 'ignored';
    } else if (xy.includes('M') || xy.includes('U')) {
      out[clean(path)] = 'modified';
    }
  }
  return out;
}

/** `1536` → `1.5 KB` */
export function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u++;
  }
  return `${u && n < 10 ? n.toFixed(1) : Math.round(n)} ${units[u]}`;
}

const count = (e: Entry): number => [...e.children.values()].reduce((n, c) => n + (c.folder ? count(c) : 1), 0);

/** a name the treeview reads back as written: no note, prop list or bullet in it */
const safeName = (name: string) =>
  /(?::\s|\s#|\s\[.*\]$|^[-*]\s|^[│├└|`])/.test(name) ? name.replace(/\s+/g, '_') : name;

export function fromFiles(paths: string[], opts: FilesOptions = {}): ConvertResult {
  const root: Entry = { name: '', path: '', children: new Map(), folder: true };
  const status = opts.status ?? {};
  const add = (raw: string) => {
    const path = clean(raw);
    if (!path) {
      return;
    }
    let at = root;
    const parts = path.split('/');
    parts.forEach((name, i) => {
      let next = at.children.get(name);
      if (!next) {
        next = { name, path: parts.slice(0, i + 1).join('/'), children: new Map(), folder: i < parts.length - 1 };
        at.children.set(name, next);
      } else if (i < parts.length - 1) {
        next.folder = true;
      }
      at = next;
    });
  };
  paths.forEach(add);
  // deleted files are gone from the work tree, so they come from the status
  Object.keys(status).forEach(add);

  const body: string[] = [];
  const walk = (e: Entry, level: number) => {
    const entries = [...e.children.values()].sort(
      (a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name),
    );
    for (const c of entries) {
      const pad = '  '.repeat(level + 1);
      const props: string[] = [];
      if (c.folder) {
        const closed = opts.depth !== undefined && level + 1 >= opts.depth && c.children.size > 0;
        if (closed) {
          const n = count(c);
          props.push('collapsed', `badge: ${q(`${n} file${n === 1 ? '' : 's'}`)}`);
        }
        body.push(`${pad}${safeName(c.name)}/${props.length ? ` [${props.join(', ')}]` : ''}`);
        if (!closed) {
          walk(c, level + 1);
        }
        continue;
      }
      const s = status[c.path];
      if (s) {
        props.push(s);
      }
      const size = opts.sizes?.[c.path];
      if (size !== undefined) {
        props.push(`size: ${q(formatSize(size))}`);
      }
      body.push(`${pad}${safeName(c.name)}${props.length ? ` [${props.join(', ')}]` : ''}`);
    }
  };
  walk(root, 0);
  const source = [`treeview files ${q(opts.title ?? 'files')} {`, '  sort: folders', '', ...body, '}', ''].join('\n');
  const warnings = root.children.size ? [] : [{ line: 1, message: 'no files to draw' }];
  return { source, warnings };
}
