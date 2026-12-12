import type { PanelCtx, Box } from '../../plugin.ts';
import { MONO, esc, f, inkColor, nodeInk, parseInline, tspans } from '../../plugin.ts';
import { type Graph } from './parse.ts';
import { clamp, laneColor, type Geo, geometry } from './layout.ts';

interface Route {
  /** path in box coordinates */
  d: string;
  part: string;
  handle: { x: number; y: number };
  /** the commit the line ends at */
  commit: number;
  /** which parent it comes from; unset on a cherry-pick */
  nth?: number;
}

/** a straight line between two lanes needs no handle */
interface Lane {
  commit: number;
  nth: number;
  d: string;
}

interface Routes {
  lanes: Lane[];
  bends: Route[];
  picks: Route[];
}

/**
 * Lines between commits, in diagram coordinates. Same lane: straight. A lane
 * change bends in the free strip next to the commit it belongs to: a fork
 * just after its parent, a merge just before the merge commit, so labels and
 * tags stay clear. A drag on `<commit>^n` slides the bend along the time axis.
 */
export function routes(graph: Graph, geo: Geo, box: Box): Routes {
  const { fs, radius, parts, vertical, timeSign } = geo;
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
  const pillsW = (index: number) => Math.max(0, ...graph.commits[index].tags.map((tag) => geo.pillW(tag)));
  const lanes: { commit: number; nth: number; d: string }[] = [];
  const bends: (Route & { commit: number; nth: number })[] = [];
  graph.commits.forEach((commit, commitIndex) => {
    commit.parents.forEach((parent, nth) => {
      const from = pos[parent];
      const to = pos[commitIndex];
      if (graph.commits[parent].lane === commit.lane) {
        lanes.push({ commit: commitIndex, nth, d: `M${point(from.x, from.y)}L${point(to.x, to.y)}` });
        return;
      }
      const part = `${parts[commitIndex]}^${nth + 1}`;
      const shift = timeSign * (geo.offsets[part]?.x ?? 0);
      if (vertical) {
        const curve = Math.min(bend, Math.abs(to.y - from.y)) / 2;
        const bendY = clamp((nth ? to.y - curve : from.y + curve) + shift, from.y + curve, to.y - curve);
        bends.push({
          commit: commitIndex,
          nth,
          part,
          handle: handleAt((from.x + to.x) / 2, bendY),
          d: `M${point(from.x, from.y)}L${point(from.x, bendY - curve)}C${point(from.x, bendY)} ${point(to.x, bendY)} ${point(to.x, bendY + curve)}L${point(to.x, to.y)}`,
        });
        return;
      }
      // what the vertical part has to clear: labels hang below a commit, tags sit above it
      const down = to.y > from.y;
      const half = (index: number, below: boolean) =>
        Math.max(radius, (below ? geo.textW(graph.commits[index].msg) : pillsW(index)) / 2);
      const curve = Math.min(bend, Math.abs(to.x - from.x)) / 2;
      const baseX = nth ? to.x - half(commitIndex, !down) - fs * 0.7 : from.x + half(parent, down) + fs * 0.7;
      const bendX = clamp(baseX + shift, from.x + curve, to.x - curve);
      bends.push({
        commit: commitIndex,
        nth,
        part,
        handle: handleAt(bendX, (from.y + to.y) / 2),
        d: `M${point(from.x, from.y)}L${point(bendX - curve, from.y)}C${point(bendX, from.y)} ${point(bendX, to.y)} ${point(bendX + curve, to.y)}L${point(to.x, to.y)}`,
      });
    });
  });
  // cherry-picks: a dashed curve from the original, through the free strip
  // nearest the middle so it misses the labels; `<commit>^pick` moves it
  const picks: (Route & { commit: number })[] = [];
  graph.commits.forEach((commit, commitIndex) => {
    if (commit.pick === undefined) {
      return;
    }
    const from = pos[commit.pick];
    const to = pos[commitIndex];
    const part = `${parts[commitIndex]}^pick`;
    const offset = geo.offsets[part] ?? { x: 0, y: 0 };
    if (vertical) {
      const controlX = Math.max(from.x, to.x) + geo.laneW + offset.x;
      const controlY = (from.y + to.y) / 2 + timeSign * offset.y;
      picks.push({
        commit: commitIndex,
        part,
        handle: handleAt((from.x + 2 * controlX + to.x) / 4, (from.y + 2 * controlY + to.y) / 4),
        d: `M${point(from.x, from.y)}Q${point(controlX, controlY)} ${point(to.x, to.y)}`,
      });
      return;
    }
    const mid = (from.x + to.x) / 2;
    let controlX = mid;
    for (let column = commit.pick + 1; column <= commitIndex; column++) {
      if (Math.abs(box.x + geo.gap(column) - mid) < Math.abs(controlX - mid) || controlX === mid) {
        controlX = box.x + geo.gap(column);
      }
    }
    controlX += timeSign * offset.x;
    picks.push({
      commit: commitIndex,
      part,
      handle: handleAt((from.x + 6 * controlX + to.x) / 8, (from.y + to.y) / 2 + 0.75 * offset.y),
      d: `M${point(from.x, from.y)}C${point(controlX, from.y + offset.y)} ${point(controlX, to.y + offset.y)} ${point(to.x, to.y)}`,
    });
  });
  return { lanes, bends, picks };
}

export function renderGit(graph: Graph, box: Box, ctx: PanelCtx): string {
  if (!graph.commits.length) {
    return '';
  }
  const theme = ctx.theme;
  const geo = geometry(graph, ctx);
  const { fs, radius } = geo;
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
  const stroke = (commitIndex: number, nth: number) => {
    const commit = graph.commits[commitIndex];
    return laneColor(graph, nth ? graph.commits[commit.parents[nth]].lane : commit.lane, ctx);
  };
  for (const pick of routed.picks) {
    out.push(
      `<path d="${pick.d}" fill="none" stroke="${laneColor(graph, graph.commits[pick.commit].lane, ctx)}" stroke-width="${f(strokeWidth * 0.7)}" stroke-dasharray="${f(strokeWidth * 1.6)} ${f(strokeWidth * 1.6)}" opacity="0.8"/>`,
    );
  }
  for (const route of [...routed.bends, ...routed.lanes]) {
    out.push(
      `<path d="${route.d}" fill="none" stroke="${stroke(route.commit, route.nth ?? 0)}" stroke-width="${f(strokeWidth)}" stroke-linecap="round"${route.nth ? ' opacity="0.85"' : ''}/>`,
    );
  }

  graph.commits.forEach((commit, commitIndex) => {
    const { x, y } = pos[commitIndex];
    const color = inkColor(commit.tone, theme, laneColor(graph, commit.lane, ctx));
    if (commit.type === 'highlight') {
      const size = radius * 1.1;
      out.push(
        `<rect x="${f(x - size)}" y="${f(y - size)}" width="${f(size * 2)}" height="${f(size * 2)}" rx="${f(size * 0.25)}" fill="${color}" stroke="${color}" stroke-width="${f(strokeWidth)}"/>`,
      );
    } else if (commit.type === 'reverse') {
      const arm = radius * 0.55;
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(radius)}" fill="${bg}" stroke="${color}" stroke-width="${f(strokeWidth)}"/>` +
          `<path d="M${f(x - arm)},${f(y - arm)}L${f(x + arm)},${f(y + arm)}M${f(x + arm)},${f(y - arm)}L${f(x - arm)},${f(y + arm)}" stroke="${color}" stroke-width="${f(strokeWidth * 0.8)}" stroke-linecap="round"/>`,
      );
    } else if (commit.merge) {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(radius * 1.05)}" fill="${color}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(radius * 0.4)}" fill="${bg}"/>`,
      );
    } else if (commit.pick !== undefined) {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(radius)}" fill="${bg}" stroke="${color}" stroke-width="${f(strokeWidth)}" stroke-dasharray="${f(strokeWidth * 1.2)} ${f(strokeWidth)}"/>`,
      );
    } else {
      out.push(
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(radius)}" fill="${bg}" stroke="${color}" stroke-width="${f(strokeWidth)}"/>`,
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
      for (const branch of geo.heads.get(commitIndex) ?? []) {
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
      commit.tags.forEach((tag, row) => out.push(pill(x, y - fs * 1.45 - row * fs * 1.5, tag, color, true, 'middle')));
      if (commit.msg) {
        out.push(
          `<text x="${f(x)}" y="${f(y + fs * 1.45)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs)}" stroke="${bg}" stroke-width="7" stroke-linejoin="round" paint-order="stroke" xml:space="preserve">${tspans(parseInline(commit.msg), ink, theme, commit.merge)}</text>`,
        );
      }
    }
  });
  return out.join('');
}
