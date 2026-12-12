import type { PanelCtx } from '../../plugin.ts';
import { perPass, inkColor, parseInline, segsW, ramp } from '../../plugin.ts';
import { type Branch, commitParts, type Graph } from './parse.ts';

export function laneColor(graph: Graph, lane: number, ctx: PanelCtx): string {
  const tone = graph.branches[lane]?.tone;
  if (tone) {
    return inkColor(tone, ctx.theme, ctx.theme.accent);
  }
  return ramp(ctx.series(lane), ctx.theme.dark ? 400 : 500)!;
}

/** everything measured once, shared by measure, render and handles; positions relative to the box */
export const geometry: (graph: Graph, ctx: PanelCtx) => Geo = perPass(computeGeometry);

/** the measured graph; see `computeGeometry` for what each field means */
export interface Geo {
  fs: number;
  radius: number;
  vertical: boolean;
  reversed: boolean;
  timeSign: number;
  flip: (time: number) => number;
  parts: string[];
  offsets: PanelCtx['offsets'];
  used: Branch[];
  slot: Map<number, number>;
  pillW: (text: string) => number;
  textW: (text: string) => number;
  spans: number[];
  at: number[];
  gap: (index: number) => number;
  lanePos: number[];
  laneW: number;
  textX: number;
  heads: Map<number, Branch[]>;
  labelW: number;
  top: number;
  pos: { x: number; y: number }[];
  w: number;
  h: number;
}

function computeGeometry(graph: Graph, ctx: PanelCtx): Geo {
  const { theme, measure, props } = ctx;
  const fs = ctx.fs * 0.86;
  const vertical = props.direction === 'down' || props.direction === 'up';
  // left and up lay out as right and down, then mirror the time axis
  const reversed = props.direction === 'left' || props.direction === 'up';
  const timeSign = reversed ? -1 : 1;
  const offsets = ctx.offsets;
  const parts = commitParts(graph);
  // lanes, commits and bends move along one line each: their offset is one
  // number (`x`), so a nudge keeps working when the direction changes
  const nudge = (key: string) => offsets[key]?.x ?? 0;
  // a drag along a mirrored time axis moves the other way in the forward layout
  const timeNudge = (key: string) => timeSign * nudge(key);
  const textW = (text: string) => segsW(parseInline(text), fs, theme.mono, measure);
  const pillW = (text: string) => measure(text, fs * 0.82, 600, theme.mono) + fs * 1.1;
  const radius = fs * 0.5;
  // only lanes that ever get a commit take space; `order` moves a lane
  // on a tie the lane with an explicit `order` goes first
  const laneRank = (branch: Branch) => (branch.order ?? branch.lane) - (branch.order !== undefined ? 0.5 : 0);
  const busy = new Set(graph.commits.map((commit) => commit.lane));
  const used = graph.branches.filter((branch) => busy.has(branch.lane)).sort((a, b) => laneRank(a) - laneRank(b));
  const slot = new Map(used.map((branch, index) => [branch.lane, index]));
  // lane centres across the time axis; a lane offset adds room before that lane
  const laneStep = vertical ? fs * 1.7 : fs * 4;
  const lanePos: number[] = [];
  used.forEach((branch, slotIndex) => {
    const extra = Math.max(slotIndex ? radius * 3 - laneStep : 0, nudge(branch.name));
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
  spans.forEach((span, index) => {
    const before = index ? at[index - 1] + spans[index - 1] / 2 : labelW;
    const extra = Math.max(radius * 3 - (index ? spans[index - 1] / 2 : 0) - span / 2, timeNudge(parts[index]));
    at.push(before + span / 2 + extra);
  });
  const end = graph.commits.length ? at[at.length - 1] + spans[spans.length - 1] / 2 : 0;
  /** the free strip between two neighbouring columns (rows), where lines can bend */
  const gap = (index: number) => (at[index - 1] + spans[index - 1] / 2 + at[index] - spans[index] / 2) / 2;
  /** a position along the time axis, forward layout to drawn, and back (it is its own inverse) */
  const flip = (time: number) => (reversed ? end - time : time);
  const base = {
    fs,
    radius,
    vertical,
    reversed,
    timeSign,
    flip,
    parts,
    offsets,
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
    const rowW = graph.commits.map((commit, index) => {
      const pills = [...(heads.get(index) ?? []).map((branch) => branch.label ?? branch.name), ...commit.tags].reduce(
        (sum, text) => sum + pillW(text) + fs * 0.4,
        0,
      );
      const id = commit.id ? measure(commit.id, fs, 400, true) + fs * 0.6 : 0;
      return id + pills + textW(commit.msg);
    });
    const pos = graph.commits.map((commit, index) => ({
      x: laneW / 2 + lanePos[slot.get(commit.lane) ?? 0],
      y: flip(at[index]),
    }));
    return { ...base, laneW, textX, heads, labelW, top: 0, pos, w: textX + Math.max(0, ...rowW), h: end };
  }
  // tags stack above their commit; the first lane needs room for them
  const tagRows = Math.max(
    0,
    ...graph.commits.filter((commit) => slot.get(commit.lane) === 0).map((commit) => commit.tags.length),
  );
  const top = fs * 0.6 + tagRows * fs * 1.5;
  const pos = graph.commits.map((commit, index) => ({
    x: flip(at[index]),
    y: top + lanePos[slot.get(commit.lane) ?? 0],
  }));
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

export const clamp = (value: number, lo: number, hi: number): number =>
  lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, value));
