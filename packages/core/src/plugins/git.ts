/**
 * Git history as a panel:
 *
 *   git flow "Release flow" {
 *     commit init
 *     branch feature/login
 *     commit login form
 *     checkout main
 *     commit fix typo [tag: v1.0.1]
 *     merge feature/login [tag: v1.1]
 *   }
 *
 * Commands:
 *   commit message [tag: v1, id: a1b2c3, red, highlight | reverse]
 *   branch name [from <branch | commit id | tag>] [color, order: 2, label: "…"]
 *   checkout name / switch name          (checkout -b name / switch -c name create)
 *   merge name message [tag: …]
 *   cherry-pick <commit id | tag | branch> message [tag: …]
 *   tag v1                               (tags the current commit)
 * A message is plain text and optional; quote it only when it starts with a
 * quote or holds `[`, `]` or ` //`.
 * History starts on `main`; `[main: trunk]` on the header renames it.
 * `[direction: down]` draws it top to bottom; `left` and `up` run the other
 * way, newest first, and `up` reads like `git log --graph`. Lanes follow the order branches were created in; `order`
 * moves one. Commits, lanes and bends can be dragged: see `commitParts`.
 */
import type { YuhwaPlugin, PanelEditing, PanelKind } from '../plugin.ts';
import { editGit, gitParts } from './git/edit.ts';
import { geometry } from './git/layout.ts';
import { parseGit, type Branch, type Graph } from './git/parse.ts';
import { renderGit, routes } from './git/render.ts';
import { gitText } from './git/text.ts';

const GIT_EXAMPLE = `git flow "Release flow" {
  commit init [tag: v0.1.0]
  branch feature/login
  commit login form
  commit oauth
  checkout main
  commit fix typo
  branch fix/cache [amber]
  commit cache headers
  checkout main
  merge fix/cache [tag: v0.1.1]
  merge feature/login [tag: v0.2.0]
}`;
export const gitKind: PanelKind<Graph> = {
  name: 'git',
  title: 'Git graph',
  description: 'Commits, branches and merges on a branch graph.',
  aliases: { gitGraph: '' },
  guide:
    '`commit msg [tag: v1, id: a1b2, color, highlight|reverse]` (msg is plain text and optional), `branch name [from <branch|commit id|tag>] [color, order: 2, label: "…"]` (creates and checks out), `checkout name` / `switch name`, `merge name msg [tag: v2]`, `cherry-pick <id|tag|branch>`, `tag v1`. Starts on `main` (`[main: trunk]` renames it); `order` moves a lane.',
  layoutParts:
    'a branch name (its lane), a commit (id, first tag or `c<n>`; a branch name wins), `<commit>^1` / `^2` (the bend from its first / second parent), `<commit>^pick`',
  syntax:
    'git id "Title" { direction: right|down|left|up / commit msg [tag: v1, id: a1, highlight] / branch name [from v1, order: 0, label: "…"] / checkout main / merge name / cherry-pick a1 }',
  example: GIT_EXAMPLE,
  text: gitText,
  parse: parseGit,
  options: { direction: ['right', 'down', 'left', 'up'], main: 'text' },
  help: {
    main: 'name of the first branch (default main)',
    direction:
      'run left to right (default) or top to bottom, or the other way with left and up: newest first, up like git log --graph',
  },
  measure(graph, ctx) {
    if (!graph.commits.length) {
      return { w: 0, h: 0 };
    }
    const geo = geometry(graph, ctx);
    return { w: geo.w, h: geo.h };
  },
  render: renderGit,
};

/** The editor's half of {@link gitKind}: drag handles and part edits. */
export const gitEditing: PanelEditing<Graph> = {
  parts: gitParts,
  editPart: editGit,
  adds: 'commit',
  handles(graph, box, ctx) {
    if (!graph.commits.length) {
      return [];
    }
    const geo = geometry(graph, ctx);
    const time = geo.vertical ? 'y' : 'x';
    const across = geo.vertical ? 'x' : 'y';
    const routed = routes(graph, geo, box);
    const lane = (branch: Branch) => geo.lanePos[geo.slot.get(branch.lane)!];
    return [
      ...geo.used.map((branch) => ({
        part: branch.name,
        ...(geo.vertical
          ? { x: box.x + geo.laneW / 2 + lane(branch), y: box.y + geo.flip(geo.h) }
          : { x: box.x + geo.flip(geo.labelW - geo.fs * 0.6), y: box.y + geo.top + lane(branch) }),
        axis: across,
        title: `move lane ${branch.name}`,
      })),
      ...geo.pos.map((position, index) => ({
        part: geo.parts[index],
        x: box.x + position.x,
        y: box.y + position.y,
        axis: time,
        title: `move commit ${geo.parts[index]}`,
      })),
      ...routed.bends.map((route) => ({ part: route.part, ...route.handle, axis: time, title: 'move bend' })),
      ...routed.picks.map((route) => ({ part: route.part, ...route.handle, title: 'move cherry-pick line' })),
    ];
  },
};

export const git: YuhwaPlugin = {
  name: 'git',
  description: 'Adds the git graph panel.',
  panels: [gitKind],
};
