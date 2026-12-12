/** Rewrites the import lines of one file so they follow a renamed file. */

const IMPORT_LINE = /^(\s*(?:\/\/\s*)?import\s+(?:\{[^}]*\}\s*from\s+)?")([^"]+)(")/gm;

const folderOf = (file: string) => file.split('/').slice(0, -1);

function resolve(folder: string[], path: string): string {
  const parts = [...folder];
  for (const segment of path.split('/')) {
    if (segment === '..') {
      parts.pop();
    } else if (segment !== '.' && segment !== '') {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

function relative(folder: string[], target: string): string {
  const to = target.split('/');
  let shared = 0;
  while (shared < folder.length && folder[shared] === to[shared]) {
    shared++;
  }
  const up = folder.slice(shared).map(() => '..');
  return (up.length ? up.join('/') + '/' : './') + to.slice(shared).join('/');
}

/**
 * `file`'s text with every import of `old` pointing at `next` instead. `writtenIn` is where the
 * text's paths were written from: the old name when `file` is the renamed file itself, whose
 * other imports then follow it into its new folder.
 */
export function rewriteImports(
  text: string,
  file: string,
  old: string,
  next: string,
  writtenIn: string = file,
): string {
  const folder = folderOf(file);
  const from = folderOf(writtenIn);
  const moved = from.join('/') !== folder.join('/');
  return text.replace(IMPORT_LINE, (match, head: string, path: string, tail: string) => {
    const target = resolve(from, path);
    if (target !== old && !moved) {
      return match;
    }
    if (!moved && folderOf(old).join('/') === folderOf(next).join('/')) {
      const lastSlash = path.lastIndexOf('/');
      return head + path.slice(0, lastSlash + 1) + next.split('/').pop() + tail;
    }
    return head + relative(folder, target === old ? next : target) + tail;
  });
}
