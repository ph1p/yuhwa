/** Where the open files live: the host, the project config it reported, and the kit the files share. */
import { KIT_FILE, nearestKit } from 'yuhwa';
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

/** the kit the open file shares: the nearest `yuhwa.kit.yu` tab, none for the kit itself */
export function kitFile(): string | undefined {
  if (project.kit && project.kit in S.files) {
    return project.kit === S.current ? undefined : project.kit;
  }
  return nearestKit(S.current, (path) => path in S.files);
}

/** relative import path from the current file to `target` */
export function importPath(target: string): string {
  const from = S.current.split('/').slice(0, -1);
  const to = target.split('/');
  let shared = 0;
  while (shared < from.length && from[shared] === to[shared]) {
    shared++;
  }
  const up = from.slice(shared).map(() => '..');
  return (up.length ? up.join('/') + '/' : './') + to.slice(shared).join('/');
}

/** store the open source in its file and tell the host */
export function persist(): void {
  const before = S.files[S.current];
  S.files[S.current] = S.source;
  host.changed(before);
}
