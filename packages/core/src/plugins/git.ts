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
import type { YuhwaPlugin, PanelCtx, PanelKind, Box, PanelHandle } from '../plugin.ts';
import { MONO, perPass, esc, f, inkColor, nodeInk, parseInline, segsW, tspans, ramp } from '../plugin.ts';
import { commitParts, parseGit, type Branch, type Graph } from './git/parse.ts';
import { editGit, gitParts } from './git/edit.ts';

function laneColor(graph: Graph, lane: number, ctx: PanelCtx): string {
  const tone = graph.branches[lane]?.tone;
  if (tone) {
    return inkColor(tone, ctx.theme, ctx.theme.accent);
  }
  return ramp(ctx.series(lane), ctx.theme.dark ? 400 : 500)!;
}

/** everything measured once, shared by measure, render and handles; positions relative to the box */
const geometry = perPass(computeGeometry);

function computeGeometry(graph: Graph, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.86;
  const vertical = props.direction === 'down' || props.direction === 'up';
  // left and up lay out as right and down, then mirror the time axis
  const reversed = props.direction === 'left' || props.direction === 'up';
  const timeSign = reversed ? -1 : 1;
  const off = ctx.offsets;
  const parts = commitParts(graph);
  // lanes, commits and bends move along one line each: their offset is one
  // number (`x`), so a nudge keeps working when the direction changes
  const nudge = (key: string) => off[key]?.x ?? 0;
  // a drag along a mirrored time axis moves the other way in the forward layout
  const timeNudge = (key: string) => timeSign * nudge(key);
  const textW = (text: string) => segsW(parseInline(text), fs, theme.mono, measure);
  const pillW = (text: string) => measure(text, fs * 0.82, 600, theme.mono) + fs * 1.1;
  const r = fs * 0.5;
  // only lanes that ever get a commit take space; `order` moves a lane
  // on a tie the lane with an explicit `order` goes first
  const laneRank = (branch: Branch) => (branch.order ?? branch.lane) - (branch.order !== undefined ? 0.5 : 0);
  const busy = new Set(graph.commits.map((commit) => commit.lane));
  const used = graph.branches.filter((branch) => busy.has(branch.lane)).sort((a, b) => laneRank(a) - laneRank(b));
  const slot = new Map(used.map((branch, i) => [branch.lane, i]));
  // lane centres across the time axis; a lane offset adds room before that lane
  const laneStep = vertical ? fs * 1.7 : fs * 4;
  const lanePos: number[] = [];
  used.forEach((branch, slotIndex) => {
    const extra = Math.max(slotIndex ? r * 3 - laneStep : 0, nudge(branch.name));
    lanePos.push((slotIndex ? lanePos[slotIndex - 1] + laneStep : 0) + extra);
  });
  const lanes = lanePos[lanePos.length - 1] ?? 0;
  // commit centres along the time axis; a commit offset adds room before it
  const spans = vertical
    ? graph.commits.map(() => fs * 2.1)
    : graph.commits.map((commit) =>
        Math.max(fs * 2.6, textW(commit.msg) + fs * 2, ...commit.tags.map((tag) => pillW(tag) + fs * 0.6)),
      );
  const labelW = vertical
    ? 0
    : Math.max(0, ...used.map((branch) => measure(branch.label ?? branch.name, fs, 600, theme.mono))) + fs * 1.4;
  const at: number[] = [];
  spans.forEach((span, i) => {
    const before = i ? at[i - 1] + spans[i - 1] / 2 : labelW;
    const extra = Math.max(r * 3 - (i ? spans[i - 1] / 2 : 0) - span / 2, timeNudge(parts[i]));
    at.push(before + span / 2 + extra);
  });
  const end = graph.commits.length ? at[at.length - 1] + spans[spans.length - 1] / 2 : 0;
  /** the free strip between two neighbouring columns (rows), where lines can bend */
  const gap = (i: number) => (at[i - 1] + spans[i - 1] / 2 + at[i] - spans[i] / 2) / 2;
  /** a position along the time axis, forward layout to drawn, and back (it is its own inverse) */
  const flip = (time: number) => (reversed ? end - time : time);
  const base = {
    fs,
    r,
    vertical,
    reversed,
    timeSign,
    flip,
    parts,
    off,
    used,
    slot,
    pillW,
    textW,
    spans,
    at,
    gap,
    lanePos,
  };
  if (vertical) {
    const laneW = laneStep;
    const textX = lanes + laneW + fs * 0.6;
    // branch names show next to the branch's last commit, like `git log --decorate`
    const heads = new Map<number, Branch[]>();
    for (const branch of used) {
      heads.set(branch.head, [...(heads.get(branch.head) ?? []), branch]);
    }
    const rowW = graph.commits.map((commit, i) => {
      const pills = [...(heads.get(i) ?? []).map((branch) => branch.label ?? branch.name), ...commit.tags].reduce(
        (sum, text) => sum + pillW(text) + fs * 0.4,
        0,
      );
      const id = commit.id ? measure(commit.id, fs, 400, true) + fs * 0.6 : 0;
      return id + pills + textW(commit.msg);
    });
    const pos = graph.commits.map((commit, i) => ({
      x: laneW / 2 + lanePos[slot.get(commit.lane) ?? 0],
      y: flip(at[i]),
    }));
    return { ...base, laneW, textX, heads, labelW, top: 0, pos, w: textX + Math.max(0, ...rowW), h: end };
  }
  // tags stack above their commit; the first lane needs room for them
  const tagRows = Math.max(
    0,
    ...graph.commits.filter((commit) => slot.get(commit.lane) === 0).map((commit) => commit.tags.length),
  );
  const top = fs * 0.6 + tagRows * fs * 1.5;
  const pos = graph.commits.map((commit, i) => ({ x: flip(at[i]), y: top + lanePos[slot.get(commit.lane) ?? 0] }));
  return {
    ...base,
    laneW: 0,
    textX: 0,
    heads: new Map<number, Branch[]>(),
    labelW,
    top,
    pos,
    w: end,
    h: top + lanes + fs * 2,
  };
}

type Geo = ReturnType<typeof computeGeometry>;

const clamp = (value: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, value)));
interface Route {
  /** path in box coordinates */
  d: string;
  part: string;
  handle: { x: number; y: number };
}

/**
 * Lines between commits, in diagram coordinates. Same lane: straight. A lane
 * change bends in the free strip next to the commit it belongs to: a fork
 * just after its parent, a merge just before the merge commit, so labels and
 * tags stay clear. A drag on `<commit>^n` slides the bend along the time axis.
 */
function routes(graph: Graph, geo: Geo, box: Box) {
  const { fs, r, parts, vertical, timeSign } = geo;
  // routed in the forward layout (time running right or down), then mirrored for left and up
  const origin = vertical ? box.y : box.x;
  const drawn = (time: number) => origin + geo.flip(time - origin);
  const point = (x: number, y: number) => (vertical ? `${f(x)},${f(drawn(y))}` : `${f(drawn(x))},${f(y)}`);
  const handleAt = (x: number, y: number) => (vertical ? { x, y: drawn(y) } : { x: drawn(x), y });
  const pos = geo.pos.map((position) =>
    vertical
      ? { x: box.x + position.x, y: box.y + geo.flip(position.y) }
      : { x: box.x + geo.flip(position.x), y: box.y + position.y },
  );
  const bend = fs * 1.6;
  const pillsW = (j: number) => Math.max(0, ...graph.commits[j].tags.map((tag) => geo.pillW(tag)));
  const lanes: { i: number; k: number; d: string }[] = [];
  const bends: (Route & { i: number; k: number })[] = [];
  graph.commits.forEach((commit, i) => {
    commit.parents.forEach((parent, k) => {
      const from = pos[parent];
      const to = pos[i];
      if (graph.commits[parent].lane === commit.lane) {
        lanes.push({ i, k, d: `M${point(from.x, from.y)}L${point(to.x, to.y)}` });
        return;
      }
      const part = `${parts[i]}^${k + 1}`;
      const shift = timeSign * (geo.off[part]?.x ?? 0);
      if (vertical) {
        const curve = Math.min(bend, Math.abs(to.y - from.y)) / 2;
        const bendY = clamp((k ? to.y - curve : from.y + curve) + shift, from.y + curve, to.y - curve);
        bends.push({
          i,
          k,
          part,
          handle: handleAt((from.x + to.x) / 2, bendY),
          d: `M${point(from.x, from.y)}L${point(from.x, bendY - curve)}C${point(from.x, bendY)} ${point(to.x, bendY)} ${point(to.x, bendY + curve)}L${point(to.x, to.y)}`,
        });
        return;
      }
      // what the vertical part has to clear: labels hang below a commit, tags sit above it
      const down = to.y > from.y;
      const half = (j: number, below: boolean) =>
        Math.max(r, (below ? geo.textW(graph.commits[j].msg) : pillsW(j)) / 2);
      const curve = Math.min(bend, Math.abs(to.x - from.x)) / 2;
      const baseX = k ? to.x - half(i, !down) - fs * 0.7 : from.x + half(parent, down) + fs * 0.7;
      const bendX = clamp(baseX + shift, from.x + curve, to.x - curve);
      bends.push({
        i,
        k,
        part,
        handle: handleAt(bendX, (from.y + to.y) / 2),
        d: `M${point(from.x, from.y)}L${point(bendX - curve, from.y)}C${point(bendX, from.y)} ${point(bendX, to.y)} ${point(bendX + curve, to.y)}L${point(to.x, to.y)}`,
      });
    });
  });
  // cherry-picks: a dashed curve from the original, through the free strip
  // nearest the middle so it misses the labels; `<commit>^pick` moves it
  const picks: (Route & { i: number })[] = [];
  graph.commits.forEach((commit, i) => {
    if (commit.pick === undefined) {
      return;
    }
    const from = pos[commit.pick];
    const to = pos[i];
    const part = `${parts[i]}^pick`;
    const offset = geo.off[part] ?? { x: 0, y: 0 };
    if (vertical) {
      const controlX = Math.max(from.x, to.x) + geo.laneW + offset.x;
      const controlY = (from.y + to.y) / 2 + timeSign * offset.y;
      picks.push({
        i,
        part,
        handle: handleAt((from.x + 2 * controlX + to.x) / 4, (from.y + 2 * controlY + to.y) / 4),
        d: `M${point(from.x, from.y)}Q${point(controlX, controlY)} ${point(to.x, to.y)}`,
      });
      return;
    }
    const mid = (from.x + to.x) / 2;
    let controlX = mid;
    for (let j = commit.pick + 1; j <= i; j++) {
      if (Math.abs(box.x + geo.gap(j) - mid) < Math.abs(controlX - mid) || controlX === mid) {
        controlX = box.x + geo.gap(j);
      }
    }
    controlX += timeSign * offset.x;
    picks.push({
      i,
      part,
      handle: handleAt((from.x + 6 * controlX + to.x) / 8, (from.y + to.y) / 2 + 0.75 * offset.y),
      d: `M${point(from.x, from.y)}C${point(controlX, from.y + offset.y)} ${point(controlX, to.y + offset.y)} ${point(to.x, to.y)}`,
    });
  });
  return { lanes, bends, picks };
}

function renderGit(graph: Graph, box: Box, ctx: PanelCtx): string {
  if (!graph.commits.length) {
    return '';
  }
  const theme = ctx.theme;
  const geo = geometry(graph, ctx);
  const { fs, r } = geo;
  // the panel's own fill, so dots and text halos blend in
  const bg =
    (ctx.props.color && theme.groupTone(ctx.props.color)?.fill) ||
    [theme.group.fill, theme.background, theme.node.fill].find((color) => color && color !== 'none')!;
  const ink = nodeInk(theme);
  const out: string[] = [];
  const pos = geo.pos.map((position) => ({ x: box.x + position.x, y: box.y + position.y }));

  const pill = (x: number, y: number, text: string, color: string, filled: boolean, anchor: 'start' | 'middle') => {
    const width = geo.pillW(text);
    const left = anchor === 'middle' ? x - width / 2 : x;
    const height = fs * 1.3;
    return (
      `<rect x="${f(left)}" y="${f(y - height / 2)}" width="${f(width)}" height="${f(height)}" rx="${f(height / 2)}" fill="${filled ? color : bg}" stroke="${color}" stroke-width="1.2"/>` +
      `<text x="${f(left + width / 2)}" y="${f(y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.82)}" font-weight="600" fill="${filled ? bg : color}">${esc(text)}</text>`
    );
  };

  // lane labels (horizontal only), where time starts: on the left, or on the right for `left`
  if (!geo.vertical) {
    const labelX = geo.reversed ? box.x + geo.w : box.x;
    const anchor = geo.reversed ? ' text-anchor="end"' : '';
    for (const branch of geo.used) {
      const y = box.y + geo.top + geo.lanePos[geo.slot.get(branch.lane)!];
      out.push(
        `<text x="${f(labelX)}" y="${f(y)}" dominant-baseline="central"${anchor} font-size="${f(fs)}" font-weight="600" fill="${laneColor(graph, branch.lane, ctx)}">${esc(branch.label ?? branch.name)}</text>`,
      );
    }
  }

  // lane changes and cherry-picks first, so the straight lane lines cover where they overlap
  const strokeWidth = Math.max(2, theme.edgeWidth * 1.4);
  const routed = routes(graph, geo, box);
  const stroke = (i: number, k: number) =>
    laneColor(graph, k ? graph.commits[graph.commits[i].parents[k]].lane : graph.commits[i].lane, ctx);
  for (const pick of routed.picks) {
    out.push(
      `<path d="${pick.d}" fill="none" stroke="${laneColor(graph, graph.commits[pick.i].lane, ctx)}" stroke-width="${f(strokeWidth * 0.7)}" stroke-dasharray="${f(strokeWidth * 1.6)} ${f(strokeWidth * 1.6)}" opacity="0.8"/>`,
    );
  }
  for (const route of [...routed.bends, ...routed.lanes]) {
    out.push(
      `<path d="${route.d}" fill="none" stroke="${stroke(route.i, route.k)}" stroke-width="${f(strokeWidth)}" stroke-linecap="round"${route.k ? ' opacity="0.85"' : ''}/>`,
    );
  }

  graph.commits.forEach((commit, i) => {
    const { x, y } = pos[i];
    const color = inkColor(commit.tone, theme, laneColor(graph, commit.lane, ctx));
    if (commit.type === 'highlight') {
      const size = r * 1.1;
      out.push(
        `<rect x="${f(x - size)}" y="${f(y - size)}" width="${f(size * 2)}" height="${f(size * 2)}" rx="${f(size * 0.25)}" fill="${color}" stroke="${color}" stroke-width="${f(strokeWidth)}"/>`,
      );
    } else if (commit.type === 'reverse') {
      const arm = r * 0.55;
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${bg}" stroke="${color}" stroke-width="${f(strokeWidth)}"/>` +
          `<path d="M${f(x - arm)},${f(y - arm)}L${f(x + arm)},${f(y + arm)}M${f(x + arm)},${f(y - arm)}L${f(x - arm)},${f(y + arm)}" stroke="${color}" stroke-width="${f(strokeWidth * 0.8)}" stroke-linecap="round"/>`,
      );
    } else if (commit.merge) {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 1.05)}" fill="${color}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.4)}" fill="${bg}"/>`,
      );
    } else if (commit.pick !== undefined) {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${bg}" stroke="${color}" stroke-width="${f(strokeWidth)}" stroke-dasharray="${f(strokeWidth * 1.2)} ${f(strokeWidth)}"/>`,
      );
    } else {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${bg}" stroke="${color}" stroke-width="${f(strokeWidth)}"/>`,
      );
    }

    if (geo.vertical) {
      let cursorX = box.x + geo.textX;
      if (commit.id) {
        out.push(
          `<text x="${f(cursorX)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" font-family="${esc(MONO)}" fill="${theme.node.sub}">${esc(commit.id)}</text>`,
        );
        cursorX += ctx.measure(commit.id, fs, 400, true) + fs * 0.6;
      }
      for (const branch of geo.heads.get(i) ?? []) {
        const name = branch.label ?? branch.name;
        out.push(pill(cursorX, y, name, laneColor(graph, branch.lane, ctx), false, 'start'));
        cursorX += geo.pillW(name) + fs * 0.4;
      }
      for (const tag of commit.tags) {
        out.push(pill(cursorX, y, tag, color, true, 'start'));
        cursorX += geo.pillW(tag) + fs * 0.4;
      }
      if (commit.msg) {
        out.push(
          `<text x="${f(cursorX)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(commit.msg), ink, theme, commit.merge)}</text>`,
        );
      }
    } else {
      commit.tags.forEach((tag, k) => out.push(pill(x, y - fs * 1.45 - k * fs * 1.5, tag, color, true, 'middle')));
      if (commit.msg) {
        out.push(
          `<text x="${f(x)}" y="${f(y + fs * 1.45)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" stroke="${bg}" stroke-width="7" stroke-linejoin="round" paint-order="stroke" xml:space="preserve">${tspans(parseInline(commit.msg), ink, theme, commit.merge)}</text>`,
        );
      }
    }
  });
  return out.join('');
}

export const gitKind: PanelKind<Graph> = {
  name: 'git',
  aliases: { gitGraph: '' },
  guide:
    '`commit msg [tag: v1, id: a1b2, color, highlight|reverse]` (msg is plain text and optional), `branch name [from <branch|commit id|tag>] [color, order: 2, label: "…"]` (creates and checks out), `checkout name` / `switch name`, `merge name msg [tag: v2]`, `cherry-pick <id|tag|branch>`, `tag v1`. Starts on `main` (`[main: trunk]` renames it); `order` moves a lane.',
  layoutParts:
    'a branch name (its lane), a commit (id, first tag or `c<n>`; a branch name wins), `<commit>^1` / `^2` (the bend from its first / second parent), `<commit>^pick`',
  syntax:
    'git id "Title" { direction: right|down|left|up / commit msg [tag: v1, id: a1, highlight] / branch name [from v1, order: 0, label: "…"] / checkout main / merge name / cherry-pick a1 }',
  parse: parseGit,
  options: { direction: ['right', 'down', 'left', 'up'], main: 'text' },
  help: {
    main: 'name of the first branch (default main)',
    direction:
      'run left to right (default) or top to bottom, or the other way with left and up: newest first, up like git log --graph',
  },
  parts: gitParts,
  editPart: editGit,
  adds: 'commit',
  measure(graph, ctx) {
    if (!graph.commits.length) {
      return { w: 0, h: 0 };
    }
    const geo = geometry(graph, ctx);
    return { w: geo.w, h: geo.h };
  },
  render: renderGit,
  handles(graph, box, ctx) {
    if (!graph.commits.length) {
      return [];
    }
    const geo = geometry(graph, ctx);
    const time = geo.vertical ? 'y' : 'x';
    const across = geo.vertical ? 'x' : 'y';
    const routed = routes(graph, geo, box);
    const lane = (branch: Branch) => geo.lanePos[geo.slot.get(branch.lane)!];
    const out: PanelHandle[] = [
      ...geo.used.map((branch) => ({
        part: branch.name,
        ...(geo.vertical
          ? { x: box.x + geo.laneW / 2 + lane(branch), y: box.y + geo.flip(geo.h) }
          : { x: box.x + geo.flip(geo.labelW - geo.fs * 0.6), y: box.y + geo.top + lane(branch) }),
        axis: across,
        title: `move lane ${branch.name}`,
      })),
      ...geo.pos.map((position, i) => ({
        part: geo.parts[i],
        x: box.x + position.x,
        y: box.y + position.y,
        axis: time,
        title: `move commit ${geo.parts[i]}`,
      })),
      ...routed.bends.map((route) => ({ part: route.part, ...route.handle, axis: time, title: 'move bend' })),
      ...routed.picks.map((route) => ({ part: route.part, ...route.handle, title: 'move cherry-pick line' })),
    ];
    return out;
  },
};

export const git: YuhwaPlugin = {
  name: 'git',
  panels: [gitKind],
};
