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

function laneColor(g: Graph, lane: number, ctx: PanelCtx): string {
  const tone = g.branches[lane]?.tone;
  if (tone) {
    return inkColor(tone, ctx.theme, ctx.theme.accent);
  }
  return ramp(ctx.series(lane), ctx.theme.dark ? 400 : 500)!;
}

/** everything measured once, shared by measure, render and handles; positions relative to the box */
const geometry = perPass(computeGeometry);

function computeGeometry(g: Graph, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.86;
  const vertical = props.direction === 'down' || props.direction === 'up';
  // left and up lay out as right and down, then mirror the time axis
  const reversed = props.direction === 'left' || props.direction === 'up';
  const timeSign = reversed ? -1 : 1;
  const off = ctx.offsets;
  const parts = commitParts(g);
  // lanes, commits and bends move along one line each: their offset is one
  // number (`x`), so a nudge keeps working when the direction changes
  const nudge = (key: string) => off[key]?.x ?? 0;
  // a drag along a mirrored time axis moves the other way in the forward layout
  const timeNudge = (key: string) => timeSign * nudge(key);
  const textW = (t: string) => segsW(parseInline(t), fs, theme.mono, measure);
  const pillW = (t: string) => measure(t, fs * 0.82, 600, theme.mono) + fs * 1.1;
  const r = fs * 0.5;
  // only lanes that ever get a commit take space; `order` moves a lane
  // on a tie the lane with an explicit `order` goes first
  const key = (b: Branch) => (b.order ?? b.lane) - (b.order !== undefined ? 0.5 : 0);
  const busy = new Set(g.commits.map((c) => c.lane));
  const used = g.branches.filter((b) => busy.has(b.lane)).sort((a, b) => key(a) - key(b));
  const slot = new Map(used.map((b, i) => [b.lane, i]));
  // lane centres across the time axis; a lane offset adds room before that lane
  const laneStep = vertical ? fs * 1.7 : fs * 4;
  const lanePos: number[] = [];
  used.forEach((b, s) => {
    const e = Math.max(s ? r * 3 - laneStep : 0, nudge(b.name));
    lanePos.push((s ? lanePos[s - 1] + laneStep : 0) + e);
  });
  const lanes = lanePos[lanePos.length - 1] ?? 0;
  // commit centres along the time axis; a commit offset adds room before it
  const spans = vertical
    ? g.commits.map(() => fs * 2.1)
    : g.commits.map((c) => Math.max(fs * 2.6, textW(c.msg) + fs * 2, ...c.tags.map((t) => pillW(t) + fs * 0.6)));
  const labelW = vertical
    ? 0
    : Math.max(0, ...used.map((b) => measure(b.label ?? b.name, fs, 600, theme.mono))) + fs * 1.4;
  const at: number[] = [];
  spans.forEach((w, i) => {
    const before = i ? at[i - 1] + spans[i - 1] / 2 : labelW;
    const e = Math.max(r * 3 - (i ? spans[i - 1] / 2 : 0) - w / 2, timeNudge(parts[i]));
    at.push(before + w / 2 + e);
  });
  const end = g.commits.length ? at[at.length - 1] + spans[spans.length - 1] / 2 : 0;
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
    for (const b of used) {
      heads.set(b.head, [...(heads.get(b.head) ?? []), b]);
    }
    const rowW = g.commits.map((c, i) => {
      const pills = [...(heads.get(i) ?? []).map((b) => b.label ?? b.name), ...c.tags].reduce(
        (a, t) => a + pillW(t) + fs * 0.4,
        0,
      );
      const id = c.id ? measure(c.id, fs, 400, true) + fs * 0.6 : 0;
      return id + pills + textW(c.msg);
    });
    const pos = g.commits.map((c, i) => ({ x: laneW / 2 + lanePos[slot.get(c.lane) ?? 0], y: flip(at[i]) }));
    return { ...base, laneW, textX, heads, labelW, top: 0, pos, w: textX + Math.max(0, ...rowW), h: end };
  }
  // tags stack above their commit; the first lane needs room for them
  const tagRows = Math.max(0, ...g.commits.filter((c) => slot.get(c.lane) === 0).map((c) => c.tags.length));
  const top = fs * 0.6 + tagRows * fs * 1.5;
  const pos = g.commits.map((c, i) => ({ x: flip(at[i]), y: top + lanePos[slot.get(c.lane) ?? 0] }));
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

const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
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
function routes(g: Graph, G: Geo, box: Box) {
  const { fs, r, parts, vertical, timeSign } = G;
  // routed in the forward layout (time running right or down), then mirrored for left and up
  const origin = vertical ? box.y : box.x;
  const drawn = (time: number) => origin + G.flip(time - origin);
  const point = (x: number, y: number) => (vertical ? `${f(x)},${f(drawn(y))}` : `${f(drawn(x))},${f(y)}`);
  const handleAt = (x: number, y: number) => (vertical ? { x, y: drawn(y) } : { x: drawn(x), y });
  const pos = G.pos.map((p) =>
    vertical ? { x: box.x + p.x, y: box.y + G.flip(p.y) } : { x: box.x + G.flip(p.x), y: box.y + p.y },
  );
  const bend = fs * 1.6;
  const pillsW = (j: number) => Math.max(0, ...g.commits[j].tags.map((t) => G.pillW(t)));
  const lanes: { i: number; k: number; d: string }[] = [];
  const bends: (Route & { i: number; k: number })[] = [];
  g.commits.forEach((c, i) => {
    c.parents.forEach((p, k) => {
      const a = pos[p];
      const b = pos[i];
      if (g.commits[p].lane === c.lane) {
        lanes.push({ i, k, d: `M${point(a.x, a.y)}L${point(b.x, b.y)}` });
        return;
      }
      const part = `${parts[i]}^${k + 1}`;
      const o = timeSign * (G.off[part]?.x ?? 0);
      if (vertical) {
        const h = Math.min(bend, Math.abs(b.y - a.y)) / 2;
        const cy = clamp((k ? b.y - h : a.y + h) + o, a.y + h, b.y - h);
        bends.push({
          i,
          k,
          part,
          handle: handleAt((a.x + b.x) / 2, cy),
          d: `M${point(a.x, a.y)}L${point(a.x, cy - h)}C${point(a.x, cy)} ${point(b.x, cy)} ${point(b.x, cy + h)}L${point(b.x, b.y)}`,
        });
        return;
      }
      // what the vertical part has to clear: labels hang below a commit, tags sit above it
      const down = b.y > a.y;
      const half = (j: number, below: boolean) => Math.max(r, (below ? G.textW(g.commits[j].msg) : pillsW(j)) / 2);
      const h = Math.min(bend, Math.abs(b.x - a.x)) / 2;
      const cx0 = k ? b.x - half(i, !down) - fs * 0.7 : a.x + half(p, down) + fs * 0.7;
      const cx = clamp(cx0 + o, a.x + h, b.x - h);
      bends.push({
        i,
        k,
        part,
        handle: handleAt(cx, (a.y + b.y) / 2),
        d: `M${point(a.x, a.y)}L${point(cx - h, a.y)}C${point(cx, a.y)} ${point(cx, b.y)} ${point(cx + h, b.y)}L${point(b.x, b.y)}`,
      });
    });
  });
  // cherry-picks: a dashed curve from the original, through the free strip
  // nearest the middle so it misses the labels; `<commit>^pick` moves it
  const picks: (Route & { i: number })[] = [];
  g.commits.forEach((c, i) => {
    if (c.pick === undefined) {
      return;
    }
    const a = pos[c.pick];
    const b = pos[i];
    const part = `${parts[i]}^pick`;
    const offset = G.off[part] ?? { x: 0, y: 0 };
    if (vertical) {
      const cx = Math.max(a.x, b.x) + G.laneW + offset.x;
      const cy = (a.y + b.y) / 2 + timeSign * offset.y;
      picks.push({
        i,
        part,
        handle: handleAt((a.x + 2 * cx + b.x) / 4, (a.y + 2 * cy + b.y) / 4),
        d: `M${point(a.x, a.y)}Q${point(cx, cy)} ${point(b.x, b.y)}`,
      });
      return;
    }
    const mid = (a.x + b.x) / 2;
    let cx = mid;
    for (let j = c.pick + 1; j <= i; j++) {
      if (Math.abs(box.x + G.gap(j) - mid) < Math.abs(cx - mid) || cx === mid) {
        cx = box.x + G.gap(j);
      }
    }
    cx += timeSign * offset.x;
    picks.push({
      i,
      part,
      handle: handleAt((a.x + 6 * cx + b.x) / 8, (a.y + b.y) / 2 + 0.75 * offset.y),
      d: `M${point(a.x, a.y)}C${point(cx, a.y + offset.y)} ${point(cx, b.y + offset.y)} ${point(b.x, b.y)}`,
    });
  });
  return { lanes, bends, picks };
}

function renderGit(g: Graph, box: Box, ctx: PanelCtx): string {
  if (!g.commits.length) {
    return '';
  }
  const T = ctx.theme;
  const G = geometry(g, ctx);
  const { fs, r } = G;
  // the panel's own fill, so dots and text halos blend in
  const bg =
    (ctx.props.color && T.groupTone(ctx.props.color)?.fill) ||
    [T.group.fill, T.background, T.node.fill].find((c) => c && c !== 'none')!;
  const ink = nodeInk(T);
  const out: string[] = [];
  const pos = G.pos.map((p) => ({ x: box.x + p.x, y: box.y + p.y }));

  const pill = (x: number, y: number, t: string, color: string, filled: boolean, anchor: 'start' | 'middle') => {
    const w = G.pillW(t);
    const x0 = anchor === 'middle' ? x - w / 2 : x;
    const h = fs * 1.3;
    return (
      `<rect x="${f(x0)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" rx="${f(h / 2)}" fill="${filled ? color : bg}" stroke="${color}" stroke-width="1.2"/>` +
      `<text x="${f(x0 + w / 2)}" y="${f(y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.82)}" font-weight="600" fill="${filled ? bg : color}">${esc(t)}</text>`
    );
  };

  // lane labels (horizontal only), where time starts: on the left, or on the right for `left`
  if (!G.vertical) {
    const labelX = G.reversed ? box.x + G.w : box.x;
    const anchor = G.reversed ? ' text-anchor="end"' : '';
    for (const b of G.used) {
      const y = box.y + G.top + G.lanePos[G.slot.get(b.lane)!];
      out.push(
        `<text x="${f(labelX)}" y="${f(y)}" dominant-baseline="central"${anchor} font-size="${f(fs)}" font-weight="600" fill="${laneColor(g, b.lane, ctx)}">${esc(b.label ?? b.name)}</text>`,
      );
    }
  }

  // lane changes and cherry-picks first, so the straight lane lines cover where they overlap
  const sw = Math.max(2, T.edgeWidth * 1.4);
  const R = routes(g, G, box);
  const stroke = (i: number, k: number) =>
    laneColor(g, k ? g.commits[g.commits[i].parents[k]].lane : g.commits[i].lane, ctx);
  for (const p of R.picks) {
    out.push(
      `<path d="${p.d}" fill="none" stroke="${laneColor(g, g.commits[p.i].lane, ctx)}" stroke-width="${f(sw * 0.7)}" stroke-dasharray="${f(sw * 1.6)} ${f(sw * 1.6)}" opacity="0.8"/>`,
    );
  }
  for (const e of [...R.bends, ...R.lanes]) {
    out.push(
      `<path d="${e.d}" fill="none" stroke="${stroke(e.i, e.k)}" stroke-width="${f(sw)}" stroke-linecap="round"${e.k ? ' opacity="0.85"' : ''}/>`,
    );
  }

  g.commits.forEach((c, i) => {
    const { x, y } = pos[i];
    const color = inkColor(c.tone, T, laneColor(g, c.lane, ctx));
    if (c.type === 'highlight') {
      const s = r * 1.1;
      out.push(
        `<rect x="${f(x - s)}" y="${f(y - s)}" width="${f(s * 2)}" height="${f(s * 2)}" rx="${f(s * 0.25)}" fill="${color}" stroke="${color}" stroke-width="${f(sw)}"/>`,
      );
    } else if (c.type === 'reverse') {
      const k = r * 0.55;
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${bg}" stroke="${color}" stroke-width="${f(sw)}"/>` +
          `<path d="M${f(x - k)},${f(y - k)}L${f(x + k)},${f(y + k)}M${f(x + k)},${f(y - k)}L${f(x - k)},${f(y + k)}" stroke="${color}" stroke-width="${f(sw * 0.8)}" stroke-linecap="round"/>`,
      );
    } else if (c.merge) {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 1.05)}" fill="${color}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.4)}" fill="${bg}"/>`,
      );
    } else if (c.pick !== undefined) {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${bg}" stroke="${color}" stroke-width="${f(sw)}" stroke-dasharray="${f(sw * 1.2)} ${f(sw)}"/>`,
      );
    } else {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${bg}" stroke="${color}" stroke-width="${f(sw)}"/>`,
      );
    }

    if (G.vertical) {
      let tx = box.x + G.textX;
      if (c.id) {
        out.push(
          `<text x="${f(tx)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" font-family="${esc(MONO)}" fill="${T.node.sub}">${esc(c.id)}</text>`,
        );
        tx += ctx.measure(c.id, fs, 400, true) + fs * 0.6;
      }
      for (const b of G.heads.get(i) ?? []) {
        const name = b.label ?? b.name;
        out.push(pill(tx, y, name, laneColor(g, b.lane, ctx), false, 'start'));
        tx += G.pillW(name) + fs * 0.4;
      }
      for (const t of c.tags) {
        out.push(pill(tx, y, t, color, true, 'start'));
        tx += G.pillW(t) + fs * 0.4;
      }
      if (c.msg) {
        out.push(
          `<text x="${f(tx)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(c.msg), ink, T, c.merge)}</text>`,
        );
      }
    } else {
      c.tags.forEach((t, k) => out.push(pill(x, y - fs * 1.45 - k * fs * 1.5, t, color, true, 'middle')));
      if (c.msg) {
        out.push(
          `<text x="${f(x)}" y="${f(y + fs * 1.45)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" stroke="${bg}" stroke-width="7" stroke-linejoin="round" paint-order="stroke" xml:space="preserve">${tspans(parseInline(c.msg), ink, T, c.merge)}</text>`,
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
  measure(g, ctx) {
    if (!g.commits.length) {
      return { w: 0, h: 0 };
    }
    const G = geometry(g, ctx);
    return { w: G.w, h: G.h };
  },
  render: renderGit,
  handles(g, box, ctx) {
    if (!g.commits.length) {
      return [];
    }
    const G = geometry(g, ctx);
    const time = G.vertical ? 'y' : 'x';
    const across = G.vertical ? 'x' : 'y';
    const R = routes(g, G, box);
    const lane = (b: Branch) => G.lanePos[G.slot.get(b.lane)!];
    const out: PanelHandle[] = [
      ...G.used.map((b) => ({
        part: b.name,
        ...(G.vertical
          ? { x: box.x + G.laneW / 2 + lane(b), y: box.y + G.flip(G.h) }
          : { x: box.x + G.flip(G.labelW - G.fs * 0.6), y: box.y + G.top + lane(b) }),
        axis: across,
        title: `move lane ${b.name}`,
      })),
      ...G.pos.map((p, i) => ({
        part: G.parts[i],
        x: box.x + p.x,
        y: box.y + p.y,
        axis: time,
        title: `move commit ${G.parts[i]}`,
      })),
      ...R.bends.map((e) => ({ part: e.part, ...e.handle, axis: time, title: 'move bend' })),
      ...R.picks.map((e) => ({ part: e.part, ...e.handle, title: 'move cherry-pick line' })),
    ];
    return out;
  },
};

export const git: YuhwaPlugin = {
  name: 'git',
  panels: [gitKind],
};
