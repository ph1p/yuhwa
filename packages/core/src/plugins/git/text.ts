import { plainText } from '../../plugin.ts';
import { type Graph } from './parse.ts';

/** the history oldest first, one lane per used branch, joined like `git log --graph` */
export function gitText(graph: Graph, opts: { ascii: boolean }): string[] {
  const glyph = opts.ascii
    ? {
        commit: '*',
        down: '|',
        across: '-',
        teeRight: '+',
        teeLeft: '+',
        joinRight: '/',
        joinLeft: '\\',
        forkRight: '\\',
        forkLeft: '/',
      }
    : {
        commit: '●',
        down: '│',
        across: '─',
        teeRight: '├',
        teeLeft: '┤',
        joinRight: '╯',
        joinLeft: '╰',
        forkRight: '╮',
        forkLeft: '╭',
      };
  const usedLanes = [...new Set(graph.commits.map((commit) => commit.lane))].sort(
    (first, second) =>
      (graph.branches[first].order ?? first) - (graph.branches[second].order ?? second) || first - second,
  );
  const columnOf = (lane: number) => usedLanes.indexOf(lane);
  const rows: { fork?: { from: number; to: number }; commit: number; row: number }[] = [];
  const started = new Set<number>();
  const firstRow = new Map<number, number>();
  const lastRow = new Map<number, number>();
  const forkRowOf = new Map<number, number>();
  const sources: { row: number; target: number; source: number }[] = [];
  graph.commits.forEach((commit, index) => {
    if (!started.has(commit.lane)) {
      started.add(commit.lane);
      const parent = commit.parents[0] === undefined ? undefined : graph.commits[commit.parents[0]];
      if (parent && parent.lane !== commit.lane) {
        forkRowOf.set(commit.lane, rows.length);
        firstRow.set(commit.lane, rows.length);
        rows.push({ fork: { from: parent.lane, to: commit.lane }, commit: index, row: rows.length });
      } else {
        firstRow.set(commit.lane, rows.length);
      }
    }
    lastRow.set(commit.lane, rows.length);
    if (commit.merge && commit.parents[1] !== undefined) {
      const source = graph.commits[commit.parents[1]].lane;
      sources.push({ row: rows.length, target: commit.lane, source });
      lastRow.set(source, Math.max(lastRow.get(source) ?? 0, rows.length));
    }
    rows.push({ commit: index, row: rows.length });
  });
  const output: string[] = [];
  for (const entry of rows) {
    const cells = Array<string>(usedLanes.length * 2).fill(' ');
    const draw = (from: number, to: number) => {
      for (let at = Math.min(from, to) * 2 + 1; at < Math.max(from, to) * 2; at++) {
        cells[at] = glyph.across;
      }
    };
    for (const lane of usedLanes) {
      if (entry.row > firstRow.get(lane)! && entry.row <= lastRow.get(lane)!) {
        cells[columnOf(lane) * 2] = glyph.down;
      }
    }
    const commit = graph.commits[entry.commit];
    const branch = graph.branches[commit.lane];
    let label = '';
    if (entry.fork) {
      const from = columnOf(entry.fork.from);
      const to = columnOf(entry.fork.to);
      draw(from, to);
      cells[from * 2] = to > from ? glyph.teeRight : glyph.teeLeft;
      cells[to * 2] = to > from ? glyph.forkRight : glyph.forkLeft;
      label = `branch ${branch.label ?? branch.name}`;
    } else {
      cells[columnOf(commit.lane) * 2] = glyph.commit;
      const merged = sources.find((join) => join.row === entry.row);
      if (merged) {
        const target = columnOf(merged.target);
        const source = columnOf(merged.source);
        draw(target, source);
        const ends = entry.row >= lastRow.get(merged.source)!;
        const right = source > target;
        cells[source * 2] = ends ? (right ? glyph.joinRight : glyph.joinLeft) : right ? glyph.teeLeft : glyph.teeRight;
      }
      const extras = [
        commit.tags.length > 0 && `(tag: ${commit.tags.join(', ')})`,
        commit.pick !== undefined && `(cherry-pick of ${plainText(graph.commits[commit.pick].msg) || commit.pick})`,
        commit.type && commit.type !== 'normal' && `[${commit.type}]`,
        !forkRowOf.has(commit.lane) &&
          commit.lane !== 0 &&
          firstRow.get(commit.lane) === entry.row &&
          `[${branch.label ?? branch.name}]`,
      ].filter(Boolean);
      label = [plainText(commit.msg), ...extras].filter(Boolean).join(' ');
    }
    output.push(`${cells.join('')}${cells.join('').trim() ? ' ' : ''}${label}`.trimEnd());
  }
  return output;
}
