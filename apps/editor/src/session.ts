/** Where the open files live: the host, the project config it reported, and the kit the files share. */
import { KIT_FILE, nearestKit, parse, type Diagram } from 'yuhwa';
import { status } from './dom.ts';
import { createHost, type Host, type Project } from './host.ts';
import { app, S } from './state.ts';

/** what the host reported at start-up and in later `imports` messages */
export const project: {
  /** the kit the host found on disk, relative to the main file; the browser editor looks among its tabs */
  kit?: string;
  /** what the project config gives every diagram */
  shared?: Project['shared'];
} = {};

export const host: Host = createHost({
  files: () => S.files,
  current: () => S.current,
  status,
  receive: (message) => app.receive(message),
});

/** true when the path names a kit file */
export function isKitFile(path: string): boolean {
  return path.split('/').pop() === KIT_FILE;
}

/** the kit a file (the open one by default) shares: the nearest `yuhwa.kit.yu` tab, none for the kit itself */
export function kitFile(file: string = S.current): string | undefined {
  if (project.kit && project.kit in S.files) {
    return project.kit === file ? undefined : project.kit;
  }
  return nearestKit(file, (path) => path in S.files);
}

/** relative import path from `file` (the open one by default) to `target` */
export function importPath(target: string, file: string = S.current): string {
  const from = file.split('/').slice(0, -1);
  const to = target.split('/');
  let shared = 0;
  while (shared < from.length && from[shared] === to[shared]) {
    shared++;
  }
  const up = from.slice(shared).map(() => '..');
  return (up.length ? up.join('/') + '/' : './') + to.slice(shared).join('/');
}

/** parse one file of the project the way it is drawn when open, reading imports from the tabs */
export function parseFile(file: string, source: string): Diagram {
  const kit = kitFile(file);
  return parse(source, {
    ...project.shared,
    file,
    resolve: (path) => (path === S.current ? S.source : S.files[path]),
    kit: kit && importPath(kit, file),
  });
}

/** store a tab's text (the open file's by default) and tell the host */
export function persist(file: string = S.current, text: string = S.source): void {
  const before = S.files[file];
  S.files[file] = text;
  host.changed(before, file === S.current ? undefined : file);
}
