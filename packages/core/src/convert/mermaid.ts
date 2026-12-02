/**
 * Mermaid → yuhwa source.
 *
 * Language models write Mermaid by habit, and many docs already contain it.
 * Flowcharts convert to nodes and edges (shapes, all link kinds, link text,
 * chains, `&` fan-out, subgraphs, classDef/class/:::, style). State, class and
 * ER diagrams convert to nodes, cards and groups; sequence, timeline, gitGraph,
 * pie, xychart, journey, mindmap, gantt, quadrantChart and kanban convert to
 * the matching yuhwa panel (see `mermaid/`). Everything that does not carry
 * over is reported, never silently dropped.
 */
import { classDiagram, erDiagram } from './mermaid/class.ts';
import { gantt, git, journey, kanban, mindmap, pie, quadrant, sequence, timeline, xychart } from './mermaid/panels.ts';
import { state } from './mermaid/state.ts';
import type { Converter } from './mermaid/util.ts';
import { table } from '../core/guard.ts';
import { bodyLines, frontMatterLines, frontMatterTitle, HEADER_RE, stripComment } from './mermaid/lines.ts';
import { fromFlowchart } from './mermaid/flowchart/write.ts';

export interface ConvertResult {
  source: string;
  warnings: { line: number; message: string }[];
}

/** Mermaid diagram keywords yuhwa converts, besides flowcharts */
const CONVERTERS: Record<string, Converter> = table({
  sequenceDiagram: sequence,
  timeline,
  gitGraph: git,
  pie,
  'xychart-beta': xychart,
  xychart,
  journey,
  mindmap,
  gantt,
  quadrantChart: quadrant,
  kanban,
  stateDiagram: state,
  'stateDiagram-v2': state,
  classDiagram,
  'classDiagram-v2': classDiagram,
  erDiagram,
});

/** Mermaid diagram keywords with no yuhwa equivalent */
const UNSUPPORTED =
  /^(requirementDiagram|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|sankey(?:-beta)?|block(?:-beta)?|architecture(?:-beta)?|packet(?:-beta)?|radar(?:-beta)?|treemap(?:-beta)?|zenuml)$/;

/** index of the first line that is not blank, a `%%` comment or front matter */
function firstStatementIndex(lines: string[]): number {
  for (let i = frontMatterLines(lines); i < lines.length; i++) {
    const t = lines[i].trim();
    if (t && !t.startsWith('%%')) {
      return i;
    }
  }
  return -1;
}

/**
 * The diagram keyword and the rest of its header line. The keyword must stand
 * alone (plus Mermaid's own header words), so a yuhwa `timeline plan "Roadmap" {`
 * panel or a `pie -> chart` edge is not mistaken for Mermaid.
 */
function mermaidHeader(source: string): { type: string; rest: string; index: number } | undefined {
  const lines = source.split('\n');
  const index = firstStatementIndex(lines);
  if (index < 0) {
    return undefined;
  }
  const m = lines[index].trim().match(/^([A-Za-z][\w-]*)(.*)$/);
  if (!m) {
    return undefined;
  }
  const [, type, rest] = m;
  if (!(type in CONVERTERS) && !UNSUPPORTED.test(type)) {
    return undefined;
  }
  if (/^[\w-]/.test(rest)) {
    return undefined;
  }
  const quoted = type === 'pie' && /^\s*(showData\b|title\b)/.test(rest);
  if ((!quoted && /"/.test(rest)) || /[{]|->|=>|\.\.>|^\s*[,:.[]/.test(rest)) {
    return undefined;
  }
  return { type, rest, index };
}

/** true when the source is Mermaid that yuhwa converts (a flowchart or one of the types above) */
export function isMermaid(source: string): boolean {
  const lines = source.split('\n');
  const i = firstStatementIndex(lines);
  // `graph TD; A-->B`: statements may follow the header on its line
  if (i >= 0 && HEADER_RE.test(lines[i].split(';')[0])) {
    return true;
  }
  const h = mermaidHeader(source);
  return !!h && h.type in CONVERTERS;
}

/** The Mermaid diagram type when the source starts with one yuhwa does not convert. */
export function isOtherMermaid(source: string): string | undefined {
  const h = mermaidHeader(source);
  return h && !(h.type in CONVERTERS) ? h.type : undefined;
}

/** Converts Mermaid source to yuhwa: flowcharts here, every other type through `CONVERTERS`. */
export function fromMermaid(source: string): ConvertResult {
  const header = mermaidHeader(source);
  const convert = header && CONVERTERS[header.type];
  if (!header || !convert) {
    return fromFlowchart(source);
  }

  const raw = source.split('\n');
  const warnings: ConvertResult['warnings'] = [];
  const warnedKeys = new Set<string>();
  const out = convert(bodyLines(raw, header.index + 1), {
    header: stripComment(header.rest).trim(),
    title: frontMatterTitle(raw),
    warn: (line, message) => warnings.push({ line, message }),
    warnOnce(key, line, message) {
      if (warnedKeys.has(key)) {
        return;
      }
      warnedKeys.add(key);
      warnings.push({ line, message });
    },
  });
  return { source: out.join('\n').replace(/^\n+/, '') + '\n', warnings };
}
