/**
 * Git history as a panel:
 *
 *   git flow "Release flow" {
 *     commit "init"
 *     branch feature/login
 *     commit "login form"
 *     checkout main
 *     commit "fix typo" [tag: v1.0.1]
 *     merge feature/login [tag: v1.1]
 *   }
 *
 * Commands:
 *   commit ["message"] [tag: v1, id: a1b2c3, red, highlight | reverse]
 *   branch name [from <branch | commit id | tag>] [color, order: 2, label: "…"]
 *   checkout name / switch name          (checkout -b name / switch -c name create)
 *   merge name ["message"] [tag: …]
 *   cherry-pick <commit id | tag | branch> ["message"] [tag: …]
 *   tag v1                               (tags the current commit)
 * History starts on `main`; `[main: trunk]` on the header renames it.
 * `[direction: down]` draws it top to bottom like
 * `git log --graph`. Lanes follow the order branches were created in; `order`
 * moves one. Commits, lanes and bends can be dragged: see `commitParts`.
 */
import type { YuhwaPlugin, PanelCtx, PanelKind } from '../core/plugin.ts';
import { perPass, recolor } from '../core/plugin.ts';
import type { Box, PanelHandle } from '../core/types.ts';
import { parseProps, setTrailingProp, unquote } from '../core/parse.ts';
import { esc, f, inkColor, parseInline, segsW, tspans } from '../core/inline.ts';
import { MONO, ramp } from '../core/theme.ts';

type CommitType = 'normal' | 'highlight' | 'reverse';
const TYPES: CommitType[] = ['normal', 'highlight', 'reverse'];

interface Commit {
  lane: number;
  msg: string;
  parents: number[];
  merge: boolean;
  tags: string[];
  id?: string;
  tone?: string;
  type?: CommitType;
  /** index of the commit this one was cherry-picked from */
  pick?: number;
  /** body index of its line */
  at: number;
}

interface Branch {
  name: string;
  lane: number;
  tone?: string;
  /** shown instead of the name */
  label?: string;
  /** lane position; lanes without one keep creation order */
  order?: number;
  head: number; // last commit, -1 before the first
  /** body index of its `branch` line; main has none */
  at?: number;
}

interface Graph {
  branches: Branch[];
  commits: Commit[];
}

const PALETTE = ['blue', 'purple', 'teal', 'amber', 'pink', 'lime', 'orange', 'cyan', 'indigo', 'red', 'green'];
const NAME = String.raw`[\p{L}\p{N}_][\p{L}\p{N}_./-]*`;
const PROPS = String.raw`(?:\s*\[([^\]]*)\])?`;
const COMMIT_RE = new RegExp(String.raw`^commit(?:\s+(.*?))?${PROPS}$`, 'u');
const BRANCH_RE = new RegExp(
  String.raw`^(?:branch|checkout\s+-b|switch\s+-c)\s+(${NAME})(?:\s+from\s+(\S+))?${PROPS}$`,
  'u',
);
const CHECKOUT_RE = new RegExp(String.raw`^(?:checkout|switch)\s+(${NAME})$`, 'u');
const MERGE_RE = new RegExp(String.raw`^merge\s+(${NAME})(?:\s+(.*?))?${PROPS}$`, 'u');
const PICK_RE = new RegExp(String.raw`^cherry-pick\s+(\S+?)(?:\s+(.*?))?${PROPS}$`, 'u');
const TAG_RE = /^tag\s+(\S+)$/;

/** `tag: v1, red, highlight` → { tag: 'v1', color: 'red', type: 'highlight' }: the core prop reader plus commit types */
function readProps(s: string | undefined): Record<string, string> {
  const p = parseProps(s ?? '');
  for (const t of TYPES)
    if (p[t] === 'true') {
      p.type = t;
      delete p[t];
    }
  return p;
}

function parseGit(body: string[], props: Record<string, string>, warn: (i: number, msg: string) => void): Graph {
  const branches: Branch[] = [{ name: props.main || 'main', lane: 0, head: -1 }];
  const commits: Commit[] = [];
  let cur = branches[0];
  const find = (name: string) => branches.find((b) => b.name === name);
  /** a branch name (its last commit), a commit id or a tag → commit index */
  const ref = (name: string): number | undefined => {
    const b = find(name);
    if (b) return b.head >= 0 ? b.head : undefined;
    const i = commits.findIndex((c) => c.id === name || c.tags.includes(name));
    return i >= 0 ? i : undefined;
  };
  const add = (c: Omit<Commit, 'lane' | 'tags' | 'at'>, p: Record<string, string>, i: number) => {
    let type = p.type as CommitType | undefined;
    if (type && !TYPES.includes(type)) {
      warn(i, `git: unknown commit type "${type}" (use ${TYPES.join(', ')})`);
      type = undefined;
    }
    if (p.id && commits.some((x) => x.id === p.id)) warn(i, `git: commit id "${p.id}" is used twice`);
    commits.push({ ...c, lane: cur.lane, tags: p.tag ? [p.tag] : [], id: p.id, tone: p.color, type, at: i });
    cur.head = commits.length - 1;
  };
  body.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    let m: RegExpMatchArray | null;
    if ((m = line.match(BRANCH_RE))) {
      if (find(m[1])) return warn(i, `git: branch "${m[1]}" already exists (use "checkout ${m[1]}")`);
      let head = cur.head;
      if (m[2]) {
        const at = find(m[2])?.head ?? ref(m[2]);
        if (at === undefined) return warn(i, `git: unknown branch, commit or tag "${m[2]}"`);
        head = at;
      }
      const p = readProps(m[3]);
      const order = p.order !== undefined ? Number(p.order) : undefined;
      if (order !== undefined && !Number.isFinite(order)) warn(i, `git: order must be a number, got "${p.order}"`);
      const b: Branch = {
        name: m[1],
        lane: branches.length,
        head,
        tone: p.color,
        label: p.label,
        order: Number.isFinite(order) ? order : undefined,
        at: i,
      };
      branches.push(b);
      cur = b;
    } else if ((m = line.match(CHECKOUT_RE))) {
      const b = find(m[1]);
      if (b) cur = b;
      else warn(i, `git: unknown branch "${m[1]}" (create it with "branch ${m[1]}")`);
    } else if ((m = line.match(MERGE_RE))) {
      const b = find(m[1]);
      if (!b) return warn(i, `git: unknown branch "${m[1]}"`);
      if (b === cur) return warn(i, `git: cannot merge "${m[1]}" into itself`);
      if (b.head < 0) return warn(i, `git: "${m[1]}" has no commits to merge`);
      const parents = [cur.head, b.head].filter((x) => x >= 0);
      add({ msg: unquote(m[2] ?? '') || `Merge ${b.name}`, parents, merge: true }, readProps(m[3]), i);
    } else if ((m = line.match(PICK_RE))) {
      const src = ref(m[1]);
      if (src === undefined)
        return warn(
          i,
          `git: cherry-pick: unknown commit, tag or branch "${m[1]}" (give the commit an id: commit "msg" [id: abc])`,
        );
      if (commits[src].lane === cur.lane) return warn(i, `git: cherry-pick: "${m[1]}" is already on ${cur.name}`);
      add(
        {
          msg: unquote(m[2] ?? '') || commits[src].msg,
          parents: cur.head >= 0 ? [cur.head] : [],
          merge: false,
          pick: src,
        },
        readProps(m[3]),
        i,
      );
    } else if ((m = line.match(TAG_RE))) {
      if (cur.head < 0) warn(i, 'git: nothing to tag yet');
      else commits[cur.head].tags.push(m[1]);
    } else if ((m = line.match(COMMIT_RE))) {
      add({ msg: unquote(m[1] ?? ''), parents: cur.head >= 0 ? [cur.head] : [], merge: false }, readProps(m[2]), i);
    } else warn(i, `git: cannot read "${line}" (expected commit, branch, checkout, merge, cherry-pick or tag)`);
  });
  return { branches, commits };
}

function laneColor(g: Graph, lane: number, ctx: PanelCtx): string {
  const tone = g.branches[lane]?.tone;
  if (tone) return inkColor(tone, ctx.theme, ctx.theme.accent);
  return ramp(PALETTE[lane % PALETTE.length], ctx.theme.dark ? 400 : 500)!;
}

/**
 * Names for the draggable parts, used in `layout { release:v0.2.0 24 }`:
 * a lane is its branch name; a commit is its id, else its first tag, else
 * c1, c2, … (a branch name wins over both); a lane change is `<commit>^1` (first parent) or `^2`
 * (merged parent), like git's parent notation; a cherry-pick line `<commit>^pick`.
 */
function commitParts(g: Graph): string[] {
  const seen = new Set(g.branches.map((b) => b.name));
  // ids and tags first, so a `c<n>` fallback never takes one a commit names
  const out = g.commits.map((c) => {
    const k = c.id ?? c.tags[0];
    if (!k || seen.has(k) || /\s/.test(k)) return '';
    seen.add(k);
    return k;
  });
  return out.map((k, i) => {
    if (k) return k;
    k = `c${i + 1}`;
    for (let n = 2; seen.has(k); n++) k = `c${i + 1}-${n}`;
    seen.add(k);
    return k;
  });
}

/** measure, handles and render ask for the same geometry within one layout; keep the last one */
const memo = new WeakMap<Graph, { key: string; theme: PanelCtx['theme']; measure: PanelCtx['measure']; G: Geo }>();

const geometry = perPass(function geometry(g: Graph, ctx: PanelCtx): Geo {
  const key = JSON.stringify([ctx.fs, ctx.props, ctx.offsets]);
  const hit = memo.get(g);
  if (hit && hit.key === key && hit.theme === ctx.theme && hit.measure === ctx.measure) return hit.G;
  const G = computeGeometry(g, ctx);
  memo.set(g, { key, theme: ctx.theme, measure: ctx.measure, G });
  return G;
});

/** everything measured once, shared by measure, render and handles; positions relative to the box */
function computeGeometry(g: Graph, ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.86;
  const vertical = props.direction === 'down';
  const off = ctx.offsets;
  const parts = commitParts(g);
  // lanes, commits and bends move along one line each: their offset is one
  // number (`x`), so a nudge keeps working when the direction changes
  const nudge = (k: string) => off[k]?.x ?? 0;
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
    const e = Math.max(r * 3 - (i ? spans[i - 1] / 2 : 0) - w / 2, nudge(parts[i]));
    at.push(before + w / 2 + e);
  });
  const end = g.commits.length ? at[at.length - 1] + spans[spans.length - 1] / 2 : 0;
  /** the free strip between two neighbouring columns (rows), where lines can bend */
  const gap = (i: number) => (at[i - 1] + spans[i - 1] / 2 + at[i] - spans[i] / 2) / 2;
  const base = { fs, r, vertical, parts, off, used, slot, pillW, textW, spans, at, gap, lanePos };
  if (vertical) {
    const laneW = laneStep;
    const textX = lanes + laneW + fs * 0.6;
    // branch names show next to the branch's last commit, like `git log --decorate`
    const heads = new Map<number, Branch[]>();
    for (const b of used) heads.set(b.head, [...(heads.get(b.head) ?? []), b]);
    const rowW = g.commits.map((c, i) => {
      const pills = [...(heads.get(i) ?? []).map((b) => b.label ?? b.name), ...c.tags].reduce(
        (a, t) => a + pillW(t) + fs * 0.4,
        0,
      );
      const id = c.id ? measure(c.id, fs, 400, true) + fs * 0.6 : 0;
      return id + pills + textW(c.msg);
    });
    const pos = g.commits.map((c, i) => ({ x: laneW / 2 + lanePos[slot.get(c.lane) ?? 0], y: at[i] }));
    return { ...base, laneW, textX, heads, labelW, top: 0, pos, w: textX + Math.max(0, ...rowW), h: end };
  }
  // tags stack above their commit; the first lane needs room for them
  const tagRows = Math.max(0, ...g.commits.filter((c) => slot.get(c.lane) === 0).map((c) => c.tags.length));
  const top = fs * 0.6 + tagRows * fs * 1.5;
  const pos = g.commits.map((c, i) => ({ x: at[i], y: top + lanePos[slot.get(c.lane) ?? 0] }));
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
  const { fs, r, parts, vertical } = G;
  const pos = G.pos.map((p) => ({ x: box.x + p.x, y: box.y + p.y }));
  const bend = fs * 1.6;
  const pillsW = (j: number) => Math.max(0, ...g.commits[j].tags.map((t) => G.pillW(t)));
  const lanes: { i: number; k: number; d: string }[] = [];
  const bends: (Route & { i: number; k: number })[] = [];
  g.commits.forEach((c, i) => {
    c.parents.forEach((p, k) => {
      const a = pos[p];
      const b = pos[i];
      if (g.commits[p].lane === c.lane) {
        lanes.push({ i, k, d: `M${f(a.x)},${f(a.y)}L${f(b.x)},${f(b.y)}` });
        return;
      }
      const part = `${parts[i]}^${k + 1}`;
      const o = G.off[part]?.x ?? 0;
      if (vertical) {
        const h = Math.min(bend, Math.abs(b.y - a.y)) / 2;
        const cy = clamp((k ? b.y - h : a.y + h) + o, a.y + h, b.y - h);
        bends.push({
          i,
          k,
          part,
          handle: { x: (a.x + b.x) / 2, y: cy },
          d: `M${f(a.x)},${f(a.y)}V${f(cy - h)}C${f(a.x)},${f(cy)} ${f(b.x)},${f(cy)} ${f(b.x)},${f(cy + h)}V${f(b.y)}`,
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
        handle: { x: cx, y: (a.y + b.y) / 2 },
        d: `M${f(a.x)},${f(a.y)}H${f(cx - h)}C${f(cx)},${f(a.y)} ${f(cx)},${f(b.y)} ${f(cx + h)},${f(b.y)}H${f(b.x)}`,
      });
    });
  });
  // cherry-picks: a dashed curve from the original, through the free strip
  // nearest the middle so it misses the labels; `<commit>^pick` moves it
  const picks: (Route & { i: number })[] = [];
  g.commits.forEach((c, i) => {
    if (c.pick === undefined) return;
    const a = pos[c.pick];
    const b = pos[i];
    const part = `${parts[i]}^pick`;
    const o = G.off[part] ?? { x: 0, y: 0 };
    if (vertical) {
      const cx = Math.max(a.x, b.x) + G.laneW + o.x;
      const cy = (a.y + b.y) / 2 + o.y;
      picks.push({
        i,
        part,
        handle: { x: (a.x + 2 * cx + b.x) / 4, y: (a.y + 2 * cy + b.y) / 4 },
        d: `M${f(a.x)},${f(a.y)}Q${f(cx)},${f(cy)} ${f(b.x)},${f(b.y)}`,
      });
      return;
    }
    const mid = (a.x + b.x) / 2;
    let cx = mid;
    for (let j = c.pick + 1; j <= i; j++)
      if (Math.abs(box.x + G.gap(j) - mid) < Math.abs(cx - mid) || cx === mid) cx = box.x + G.gap(j);
    cx += o.x;
    picks.push({
      i,
      part,
      handle: { x: (a.x + 6 * cx + b.x) / 8, y: (a.y + b.y) / 2 + 0.75 * o.y },
      d: `M${f(a.x)},${f(a.y)}C${f(cx)},${f(a.y + o.y)} ${f(cx)},${f(b.y + o.y)} ${f(b.x)},${f(b.y)}`,
    });
  });
  return { lanes, bends, picks };
}

function renderGit(g: Graph, box: Box, ctx: PanelCtx): string {
  if (!g.commits.length) return '';
  const T = ctx.theme;
  const G = geometry(g, ctx);
  const { fs, r } = G;
  // the panel's own fill, so dots and text halos blend in
  const bg =
    (ctx.props.color && T.groupTone(ctx.props.color)?.fill) ||
    [T.group.fill, T.background, T.node.fill].find((c) => c && c !== 'none')!;
  const ink = { text: T.node.text, sub: T.node.sub, stroke: T.node.stroke };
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

  // lane labels (horizontal only)
  if (!G.vertical)
    for (const b of G.used) {
      const y = box.y + G.top + G.lanePos[G.slot.get(b.lane)!];
      out.push(
        `<text x="${f(box.x)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" font-weight="600" fill="${laneColor(g, b.lane, ctx)}">${esc(b.label ?? b.name)}</text>`,
      );
    }

  // lane changes and cherry-picks first, so the straight lane lines cover where they overlap
  const sw = Math.max(2, T.edgeWidth * 1.4);
  const R = routes(g, G, box);
  const stroke = (i: number, k: number) =>
    laneColor(g, k ? g.commits[g.commits[i].parents[k]].lane : g.commits[i].lane, ctx);
  for (const p of R.picks)
    out.push(
      `<path d="${p.d}" fill="none" stroke="${laneColor(g, g.commits[p.i].lane, ctx)}" stroke-width="${f(sw * 0.7)}" stroke-dasharray="${f(sw * 1.6)} ${f(sw * 1.6)}" opacity="0.8"/>`,
    );
  for (const e of [...R.bends, ...R.lanes])
    out.push(
      `<path d="${e.d}" fill="none" stroke="${stroke(e.i, e.k)}" stroke-width="${f(sw)}" stroke-linecap="round"${e.k ? ' opacity="0.85"' : ''}/>`,
    );

  // commits
  g.commits.forEach((c, i) => {
    const { x, y } = pos[i];
    const color = c.tone ? inkColor(c.tone, T, laneColor(g, c.lane, ctx)) : laneColor(g, c.lane, ctx);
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
    } else if (c.merge)
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 1.05)}" fill="${color}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.4)}" fill="${bg}"/>`,
      );
    else if (c.pick !== undefined)
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${bg}" stroke="${color}" stroke-width="${f(sw)}" stroke-dasharray="${f(sw * 1.2)} ${f(sw)}"/>`,
      );
    else
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${bg}" stroke="${color}" stroke-width="${f(sw)}"/>`,
      );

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
      if (c.msg)
        out.push(
          `<text x="${f(tx)}" y="${f(y)}" dominant-baseline="central" font-size="${f(fs)}" xml:space="preserve">${tspans(parseInline(c.msg), ink, T, c.merge)}</text>`,
        );
    } else {
      c.tags.forEach((t, k) => out.push(pill(x, y - fs * 1.45 - k * fs * 1.5, t, color, true, 'middle')));
      if (c.msg)
        out.push(
          `<text x="${f(x)}" y="${f(y + fs * 1.45)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" stroke="${bg}" stroke-width="7" stroke-linejoin="round" paint-order="stroke" xml:space="preserve">${tspans(parseInline(c.msg), ink, T, c.merge)}</text>`,
        );
    }
  });
  return out.join('');
}

export const gitKind: PanelKind<Graph> = {
  name: 'git',
  guide:
    '`commit ["msg"] [tag: v1, id: a1b2, color, highlight|reverse]`, `branch name [from <branch|commit id|tag>] [color, order: 2, label: "…"]` (creates and checks out), `checkout name` / `switch name`, `merge name ["msg"] [tag: v2]`, `cherry-pick <id|tag|branch>`, `tag v1`. Starts on `main` (`[main: trunk]` renames it); `order` moves a lane.',
  layoutParts:
    'a branch name (its lane), a commit (id, first tag or `c<n>`; a branch name wins), `<commit>^1` / `^2` (the bend from its first / second parent), `<commit>^pick`',
  syntax:
    'git id "Title" [direction: down] { commit "msg" [tag: v1, id: a1, highlight] / branch name [from v1, order: 0, label: "…"] / checkout main / merge name / cherry-pick a1 }',
  parse: parseGit,
  options: { direction: ['right', 'down'] },
  parts: (g) => [
    ...g.branches
      .filter((b) => b.at !== undefined)
      .map((b) => ({ id: b.name, label: b.label ?? b.name, kind: 'branch', tone: b.tone })),
    ...commitParts(g).map((id, i) => ({
      id,
      label: g.commits[i].msg || id,
      kind: 'commit',
      tone: g.commits[i].tone,
    })),
  ],
  editPart: recolor((body, id, tone, g) => {
    const at = g.branches.find((b) => b.name === id)?.at ?? g.commits[commitParts(g).indexOf(id)]?.at;
    if (at === undefined) return null;
    const out = [...body];
    out[at] = setTrailingProp(body[at], 'color', tone);
    return out;
  }),
  measure(g, ctx) {
    if (!g.commits.length) return { w: 0, h: 0 };
    const G = geometry(g, ctx);
    return { w: G.w, h: G.h };
  },
  render: renderGit,
  handles(g, box, ctx) {
    if (!g.commits.length) return [];
    const G = geometry(g, ctx);
    const time = G.vertical ? 'y' : 'x';
    const across = G.vertical ? 'x' : 'y';
    const R = routes(g, G, box);
    const lane = (b: Branch) => G.lanePos[G.slot.get(b.lane)!];
    const out: PanelHandle[] = [
      ...G.used.map((b) => ({
        part: b.name,
        ...(G.vertical
          ? { x: box.x + G.laneW / 2 + lane(b), y: box.y + G.h }
          : { x: box.x + G.labelW - G.fs * 0.6, y: box.y + G.top + lane(b) }),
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
