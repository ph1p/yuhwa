/**
 * Mermaid swimlane-beta to yuhwa. A swimlane diagram is a flowchart whose
 * top-level subgraphs are lanes, so the flowchart writer does the work (it
 * keeps each node in its first lane) and `lanes: true` turns its top-level
 * groups into lanes.
 */
import { DIRECTIONS, type Converter } from './util.ts';
import { fromFlowchart } from './flowchart/write.ts';

export const swimlane: Converter = (lines, ctx) => {
  const dir = ctx.header.split(/\s+/)[0]?.toUpperCase() || 'TB';
  if (!DIRECTIONS[dir]) {
    ctx.warn(lines[0]?.line ?? 1, `unknown direction "${ctx.header}": the lanes run down`);
  }
  // the flowchart writer reads a whole source: keep every body line on its own line number
  const last = Math.max(1, ...lines.map((l) => l.line));
  const source: string[] = Array.from({ length: last }, () => '');
  source[0] = `flowchart ${DIRECTIONS[dir] ? dir : 'TB'}`;
  for (const l of lines) {
    source[l.line - 1] = l.text;
  }
  const flow = fromFlowchart(source.join('\n'), { lanes: true });
  for (const w of flow.warnings) {
    ctx.warn(w.line, w.message);
  }
  const head = ['lanes: true'];
  if (ctx.title !== undefined) {
    head.unshift(`title: ${ctx.title}`);
  }
  return [...head, ...flow.source.replace(/\n+$/, '').split('\n')];
};
