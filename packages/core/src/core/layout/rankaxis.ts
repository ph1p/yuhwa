import type { Diagram } from '../types.ts';
import type { Theme } from '../theme.ts';
import type { Measure } from '../measure.ts';
import { edgeFont, effectiveProps, groupGap } from '../style.ts';
import { lineHeight as linesHeight, richW } from '../inline.ts';
import { commonDepth } from '../metrics.ts';
import type { VNode } from '../order.ts';

/** the summed inset of the groups, by the inset on the side the caller cares about */
export const sumInsets = (groupIds: string[], insetOf: (group: string) => number): number =>
  groupIds.reduce((total, group) => total + insetOf(group), 0);

/** the centre of each rank along the rank axis, leaving room for edge labels and group frames between ranks */
export function rankCentres(
  diagram: Diagram,
  theme: Theme,
  measure: Measure,
  horiz: boolean,
  layers: VNode[][],
  vnodes: Map<string, VNode>,
  rank: Map<string, number>,
  spans: (group: string | undefined) => boolean,
  inset: { start: (group: string) => number; end: (group: string) => number },
  baseRankGap: number,
): number[] {
  const sum = sumInsets;
  // a loop, not Math.max(...): a layer of 100k+ nodes overflows the stack with a spread
  const layerDepth = layers.map((layer) => {
    let deepest = 0;
    for (const vnode of layer) {
      if (vnode.real) {
        deepest = Math.max(deepest, vnode.rExt);
      }
    }
    return deepest;
  });
  const labelRoom = new Array(layers.length).fill(0);
  diagram.edges.forEach((edge) => {
    if (!edge.label || !rank.has(edge.from) || !rank.has(edge.to)) {
      return;
    }
    const labelRank = Math.min(rank.get(edge.from)!, rank.get(edge.to)!);
    if (Math.abs(rank.get(edge.from)! - rank.get(edge.to)!) !== 1) {
      return;
    }
    const font = edgeFont(effectiveProps(diagram, edge), theme);
    const lines = edge.label.split('\n');
    const room = horiz
      ? Math.max(...lines.map((line) => richW(line, font.size, font.weight, font.mono, measure))) + 16
      : lines.length * linesHeight(lines, font.size) + 10;
    labelRoom[labelRank] = Math.max(labelRoom[labelRank], room);
  });
  // frames that close after rank r and open before it, so a padded group still fits between ranks
  const rankSpan = new Map<string, [number, number]>();
  for (const vnode of vnodes.values()) {
    for (const group of vnode.path) {
      const spanned = rankSpan.get(group);
      rankSpan.set(
        group,
        spanned ? [Math.min(spanned[0], vnode.rank), Math.max(spanned[1], vnode.rank)] : [vnode.rank, vnode.rank],
      );
    }
  }
  const closing = new Array(layers.length).fill(0);
  const opening = new Array(layers.length).fill(0);
  for (const vnode of vnodes.values()) {
    // bands over every rank never close or open between two
    const ends = sum(
      vnode.path.filter((group) => !spans(group) && rankSpan.get(group)![1] === vnode.rank),
      inset.end,
    );
    const starts = sum(
      vnode.path.filter((group) => !spans(group) && rankSpan.get(group)![0] === vnode.rank),
      inset.start,
    );
    closing[vnode.rank] = Math.max(closing[vnode.rank], ends);
    opening[vnode.rank] = Math.max(opening[vnode.rank], starts);
  }
  // the space after rank r: a group's `gap` sets it where only that group's
  // own edges cross (an arrow keeps 20px); any other edge keeps the rank gap
  const crossingGap: number[] = new Array(layers.length).fill(-1);
  const outerEdge: boolean[] = new Array(layers.length).fill(false);
  const ownGap = new Map([...diagram.groups.keys()].map((group) => [group, groupGap(diagram, group, NaN)]));
  for (const edge of diagram.edges) {
    const [fromRank, toRank] = [rank.get(edge.from), rank.get(edge.to)];
    if (fromRank === undefined || toRank === undefined || fromRank === toRank) {
      continue;
    }
    const fromPath = vnodes.get(edge.from)!.path;
    const depth = commonDepth(fromPath, vnodes.get(edge.to)!.path);
    const groupOwnGap = depth ? ownGap.get(fromPath[depth - 1])! : NaN;
    const want = Number.isNaN(groupOwnGap) ? baseRankGap : Math.max(groupOwnGap, 20);
    for (let r = Math.min(fromRank, toRank); r < Math.max(fromRank, toRank); r++) {
      crossingGap[r] = Math.max(crossingGap[r], want);
      outerEdge[r] ||= Number.isNaN(groupOwnGap);
    }
  }
  const rankPos: number[] = [];
  let rankStart = 0;
  for (let r = 0; r < layers.length; r++) {
    rankPos.push(rankStart + layerDepth[r] / 2);
    const walls = r + 1 < layers.length ? closing[r] + opening[r + 1] : 0;
    const frames = walls ? walls + 24 : 0;
    const ownOnly = crossingGap[r] >= 0 && !outerEdge[r];
    const base = crossingGap[r] < 0 ? baseRankGap : crossingGap[r];
    rankStart += layerDepth[r] + Math.max(base, labelRoom[r] + (ownOnly ? 20 : 44), frames);
  }
  return rankPos;
}
