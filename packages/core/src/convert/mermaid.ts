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
import { packet } from './mermaid/panels/packet.ts';
import { treemap } from './mermaid/panels/treemap.ts';
import { sankey } from './mermaid/panels/sankey.ts';
import { venn } from './mermaid/panels/venn.ts';
import { ishikawa } from './mermaid/panels/ishikawa.ts';
import { railroad } from './mermaid/panels/railroad.ts';
import { wardley } from './mermaid/panels/wardley.ts';
import { cynefin } from './mermaid/panels/cynefin.ts';
import { radar } from './mermaid/panels/radar.ts';
import { treeView } from './mermaid/panels/treeview.ts';
import { swimlane } from './mermaid/swimlane.ts';
import { eventmodeling } from './mermaid/eventmodeling.ts';
import { architecture } from './mermaid/architecture.ts';
import { block } from './mermaid/block.ts';
import { c4, c4Dynamic } from './mermaid/c4.ts';
import { requirement } from './mermaid/requirement.ts';
import { usecase } from './mermaid/usecase.ts';
import { agentflow } from './mermaid/agentflow.ts';
import type { Converter } from './mermaid/util.ts';
import { table } from '../core/guard.ts';
import { bodyLines, frontMatterLines, frontMatterTitle, HEADER_RE, stripComment } from './mermaid/lines.ts';
import { fromFlowchart } from './mermaid/flowchart/write.ts';

export interface ConvertResult {
  source: string;
  warnings: { line: number; message: string }[];
}

/**
 * Mermaid diagram keywords yuhwa converts, besides flowcharts. A `-beta`
 * suffix is dropped before the lookup, so `packet` and `packet-beta` are one key.
 */
const CONVERTERS: Record<string, Converter> = table({
  sequenceDiagram: sequence,
  timeline,
  gitGraph: git,
  pie,
  xychart,
  journey,
  mindmap,
  gantt,
  quadrantChart: quadrant,
  kanban,
  stateDiagram: state,
  classDiagram,
  erDiagram,
  packet,
  treemap,
  sankey,
  venn,
  ishikawa,
  railroad,
  wardley,
  cynefin,
  radar,
  treeView,
  swimlane,
  eventmodeling,
  architecture,
  block,
  C4Context: c4,
  C4Container: c4,
  C4Component: c4,
  C4Dynamic: c4Dynamic,
  C4Deployment: c4,
  requirementDiagram: requirement,
  usecase,
  agentflow,
});

/** other spellings of a keyword (after `-beta` is dropped); the converter still sees the keyword as written */
const ALIASES: Record<string, string> = table({
  'stateDiagram-v2': 'stateDiagram',
  'classDiagram-v2': 'classDiagram',
  'railroad-ebnf': 'railroad',
  'railroad-abnf': 'railroad',
  'railroad-peg': 'railroad',
});

/** the CONVERTERS key for a diagram keyword */
function converterKey(keyword: string): string {
  const base = keyword.replace(/-beta$/, '');
  return ALIASES[base] ?? base;
}

/** Mermaid diagram keywords with no yuhwa equivalent */
const UNSUPPORTED = /^(zenuml)$/;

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
function mermaidHeader(source: string): { type: string; keyword: string; rest: string; index: number } | undefined {
  const lines = source.split('\n');
  const index = firstStatementIndex(lines);
  if (index < 0) {
    return undefined;
  }
  const m = lines[index].trim().match(/^([A-Za-z][\w-]*)(.*)$/);
  if (!m) {
    return undefined;
  }
  const [, keyword, rest] = m;
  const type = converterKey(keyword);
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
  return { type, keyword, rest, index };
}

/** true when the source is Mermaid that yuhwa converts (a flowchart or one of the types above) */
export function isMermaid(source: string): boolean {
  const lines = source.split('\n');
  const i = firstStatementIndex(lines);
  if (i >= 0 && HEADER_RE.test(lines[i])) {
    return true;
  }
  const h = mermaidHeader(source);
  return !!h && h.type in CONVERTERS;
}

/** The Mermaid diagram type when the source starts with one yuhwa does not convert. */
export function isOtherMermaid(source: string): string | undefined {
  const h = mermaidHeader(source);
  return h && !(h.type in CONVERTERS) ? h.keyword : undefined;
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
    type: header.keyword,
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
