/**
 * Habits from other diagram tools (mostly Mermaid): lines that would be
 * misread get a message that says what to write instead.
 */
import { isColor } from './theme.ts';
import { type Tok, lex, parseProps, quote, unquote, words } from './lex.ts';
import { NODE_PROPS } from './lint.ts';
import { PANELS, STATEMENTS } from './registry.ts';

/**
 * other tools' diagram names → the panel kind to write instead and the first
 * body line it needs, if any (`pie` → `chart`, `type: pie`); filled by `use`
 * from each panel kind's `aliases`
 */
export const PANEL_ALIASES: Map<string, { kind: string; line?: string }> = new Map();

/** a `#` comment, at the start of a line or after a statement */
export const HASH_COMMENT = 'Comments start with "//", not "#"';

/** a comment, edge label, attribute or node shape from another tool on this line: the message to report, or undefined */
export function foreignHint(tokens: Tok[], raw: string): string | undefined {
  return /^\s*%%/.test(raw)
    ? 'Comments start with //'
    : /(--|==|-\.|->|=>)\|[^|]*\|/.test(raw)
      ? pipeLabel(raw)
      : tokens.some((token) => token.kind === 'word' && token.value === '#')
        ? HASH_COMMENT
        : (mermaidStatement(tokens, raw) ??
          inlineEdgeLabel(tokens, raw) ??
          graphvizAttr(tokens) ??
          mermaidShapes(tokens, raw));
}

/** Mermaid arrows → the yuhwa arrow that draws the same line: Mermaid's `-->` is solid */
const MERMAID_ARROWS: Record<string, string> = {
  '-->': '->',
  '->': '->',
  '---': '--',
  '==>': '=>',
  '===': '==',
  '-.->': '..>',
  '.->': '..>',
  '-.-': '..',
};

const edgeFix = (from: string, arrow: string, to: string, label: string) =>
  `${from.trim()} ${MERMAID_ARROWS[arrow] ?? '->'} ${to.trim()}: ${label.trim()}`;

/** one end of a Mermaid edge (`B`, `C[Ship it]`) as yuhwa, or undefined */
function endFix(end: string): string | undefined {
  if (/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(end)) {
    return end;
  }
  const { fixes } = shapeFixes(lex(end).tokens, end);
  return fixes.length === 1 && end.startsWith(fixes[0].split(' ')[0]) ? fixes[0] : undefined;
}

const PIPE_LABEL_RE = new RegExp(
  String.raw`^\s*(${words()})\s*(-->|---|==>|===|-\.->|-\.-|->)\|([^|]*)\|\s*(${words()})(?:\s*;)?\s*$`,
  'u',
);

/** `a -->|yes| b`, `B -->|no| D[Fix bugs]`: the rewrite with the label after a colon */
function pipeLabel(raw: string): string {
  const match = raw.match(PIPE_LABEL_RE);
  const [from, to] = match ? [endFix(match[1]), endFix(match[4])] : [];
  return match && from && to
    ? `Edge labels go after a colon: write ${edgeFix(from, match[2], to, match[3])}`
    : 'Edge labels go after a colon: a -> b: label';
}

/** the closing halves of a Mermaid labelled arrow, by its opening half (`a -- yes --> b`) */
const LABELLED_ARROWS: Record<string, Record<string, string>> = {
  '--': { '-->': '-->', '---': '---' },
  '==': { '==>': '==>', '===': '===' },
  '-.': { '.->': '-.->', '.-': '-.-' },
};

const NODE_ID = String.raw`[\p{L}_][\p{L}\p{N}_-]*`;
/** the label must not start like the rest of an arrow */
const INLINE_LABEL = words(String.raw`[^\s>]`, String.raw`[^-=.>\s]`);
const INLINE_LABEL_RE = new RegExp(
  String.raw`^\s*(${NODE_ID})\s+(--|==|-\.)\s+(${INLINE_LABEL})\s+(-->|---|==>|===|\.->|\.-)\s+(${NODE_ID})(?:\s*;)?\s*$`,
  'u',
);

/** `a -- yes --> b`, `a -. maybe .-> b`, `a == sure ==> b`: a Mermaid label inside the arrow */
function inlineEdgeLabel(tokens: Tok[], raw: string): string | undefined {
  if (ownSyntax(tokens[0]?.value)) {
    return undefined;
  }
  const match = raw.match(INLINE_LABEL_RE);
  const arrow = match && LABELLED_ARROWS[match[2]][match[4]];
  return match && arrow
    ? `"${match[2]} ${match[3]} ${match[4]}" is a Mermaid edge label: write ${edgeFix(match[1], arrow, match[5], match[3])}${/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(match[3]) ? ` (a chain through node ${match[3]}: one edge per line)` : ''}`
    : undefined;
}

const CLASS_LINE_RE = new RegExp(
  String.raw`^class\s+(${words(String.raw`[\p{L}\p{N}_,-]`)})\s+([\p{L}\p{N}_-]+)$`,
  'u',
);

/** Mermaid's `style`, `classDef`, `class`, `click` and `linkStyle` lines: the yuhwa to write, or undefined */
function mermaidStatement(tokens: Tok[], raw: string): string | undefined {
  const head = tokens[0]?.value;
  if (tokens[0]?.kind !== 'ident' || !tokens[1] || tokens[1].kind === 'arrow' || [':', ','].includes(tokens[1].value)) {
    return undefined;
  }
  const line = raw.replace(/;\s*$/, '').trim();
  let match: RegExpMatchArray | null;
  if (head === 'style' && (match = line.match(/^style\s+([\p{L}\p{N}_-]+)\s+(\S*:.*)$/u))) {
    return `"style" is Mermaid syntax: write ${match[1]} [${cssProps(match[2])}]`;
  }
  if (head === 'classDef' && (match = line.match(/^classDef\s+([\p{L}\p{N}_,-]+)\s+(\S*:.*)$/u))) {
    const props = cssProps(match[2]);
    return `"classDef" is Mermaid syntax: write ${match[1]
      .split(',')
      .map((name) => `.${name} [${props}]`)
      .join(' and ')}`;
  }
  if (head === 'class' && (match = line.match(CLASS_LINE_RE))) {
    const ids = match[1].split(',').map((id) => id.trim());
    return `"class" is Mermaid syntax: a class goes after the node id, write ${ids.map((id) => `${id} .${match![2]}`).join(', ')}`;
  }
  if (head === 'click' && (match = line.match(/^click\s+([\p{L}\p{N}_-]+)\s+(?:href\s+)?"([^"]*)"/u))) {
    return `"click" is Mermaid syntax: write ${match[1]} [link: ${match[2]}]`;
  }
  if (head === 'linkStyle' && /^linkStyle\s+(\d|default)/.test(line)) {
    return '"linkStyle" is Mermaid syntax: edge props go after the colon of the edge line, a -> b: [stroke: red, stroke-width: 2]';
  }
  return undefined;
}

/** CSS-ish `fill:#f9f,stroke:#333,stroke-width:4px` → `fill: #f9f, stroke: #333, stroke-width: 4` */
function cssProps(css: string): string {
  return css
    .split(/[,;]/)
    .map((pair) => pair.split(':').map((part) => part.trim()))
    .filter(([key, value]) => key && value)
    .map(([key, value]) =>
      key === 'stroke-dasharray'
        ? 'dashed'
        : `${key === 'color' ? 'text-color' : key}: ${value.replace(/(\d)px$/, '$1')}`,
    )
    .join(', ');
}

const ownSyntax = (head: string | undefined) =>
  ['def', 'export', 'import'].includes(head!) || STATEMENTS.has(head!) || PANELS.has(head!);

/** Graphviz attributes after a node or edge (`a -> b label="x"`, `a color=red`): the rewrite, or undefined */
function graphvizAttr(tokens: Tok[]): string | undefined {
  if (ownSyntax(tokens[0]?.value)) {
    return undefined;
  }
  // `label="x"` lexes as the word `label` and the word `="x"`
  const at = tokens.findIndex(
    (token, index) =>
      index > 0 &&
      token.kind === 'ident' &&
      tokens[index + 1]?.start === token.end &&
      /^=[^=]/.test(tokens[index + 1].value),
  );
  if (at < 0) {
    return undefined;
  }
  const [key, value] = [tokens[at].value, unquote(tokens[at + 1].value.slice(1))];
  const edge = tokens.some((token, index) => index < at && token.kind === 'arrow');
  const fix =
    key === 'label'
      ? edge
        ? `a -> b: ${value}`
        : `a ${quote(value)}`
      : edge
        ? `a -> b: [${key}: ${value}]`
        : `a [${key}: ${value}]`;
  return `"${key}=" is Graphviz syntax: write ${fix}`;
}

/**
 * Mermaid node shapes glued to an id (`A[Start]`, `B{Ok?}`, `C((Hub))`,
 * `D[(DB)]`): one message that rewrites them all, or undefined
 */
function mermaidShapes(tokens: Tok[], raw: string): string | undefined {
  if (ownSyntax(tokens[0]?.value)) {
    return undefined;
  }
  const { fixes, shaped } = shapeFixes(tokens, raw);
  // Mermaid's `-->` is solid, so the edge on this line means `->`
  const arrow = tokens.some((token) => token.kind === 'arrow' && token.value === '-->')
    ? "; and Mermaid's solid --> is -> here (--> draws dashed)"
    : '';
  return shaped ? `Mermaid node shapes: write ${fixes.join(', ')}${arrow}` : undefined;
}

/** each id with a Mermaid shape glued to it, as yuhwa; shaped: one of them can only be Mermaid */
function shapeFixes(tokens: Tok[], raw: string): { fixes: string[]; shaped: boolean } {
  const fixes: string[] = [];
  let shaped = false;
  for (let index = 0; index < tokens.length - 1; index++) {
    const [ident, next] = [tokens[index], tokens[index + 1]];
    if (ident.kind !== 'ident' || next.start !== ident.end) {
      continue;
    }
    let label: string | undefined;
    let shape = '';
    if (
      next.kind === 'props' &&
      !/[:=,]/.test(next.value) &&
      /[A-Z\s?!/\\[(]/.test(next.value) &&
      !isColor(next.value)
    ) {
      const inner = next.value.match(/^\((.*)\)$|^[/\\](.*)[/\\]$|^\[(.*)$/s);
      label = inner ? (inner[1] ?? inner[2] ?? inner[3]) : next.value;
      shape =
        inner?.[1] !== undefined
          ? ' [cylinder]'
          : inner?.[2] !== undefined
            ? ' [parallelogram]'
            : inner
              ? ' [box]'
              : '';
      // `A[Label]`, `A[Web Server]`: no node prop, so Mermaid's label, not yuhwa props
      shaped ||= Object.keys(parseProps(next.value)).some((key) => !NODE_PROPS.includes(key));
    } else if (next.kind === 'punct' && next.value === '{' && raw.includes('}', next.end)) {
      label = raw.slice(next.end, raw.indexOf('}', next.end));
      shape = label.startsWith('{') ? ' [hexagon]' : ' [diamond]';
      label = label.replace(/^\{/, '');
    } else if (next.kind === 'word' && /^>.*\]$/.test(next.value)) {
      // `A>Flag]`: Mermaid's asymmetric shape
      label = next.value.slice(1, -1);
    } else if (next.kind === 'word' && next.value.startsWith('(')) {
      // from the source, so a label with spaces (`C((Fix bugs))`) stays whole
      const match = raw.slice(next.start).match(/^(\(\(|\(\[|\()(.*?)(\)\)|\]\)|\))(?![^\s;])/);
      // not `rgba(60, 50, 30, 0.1)`
      if (match && !isColor(ident.value + match[0])) {
        label = match[2];
        shape = match[1] === '((' ? ' [circle]' : match[1] === '([' ? ' [pill]' : '';
      }
    }
    if (label !== undefined) {
      shaped ||= shape !== '' || next.kind !== 'props';
      fixes.push(`${ident.value} ${quote(label.trim())}${shape}`);
    }
  }
  return { fixes, shaped };
}

/** `gantt g {`: looks like a panel of a kind nobody registered */
export function unknownPanelHint(tokens: Tok[]): string {
  const alias = PANEL_ALIASES.get(tokens[0].value);
  if (alias) {
    // `treeview t {`: another name for a panel kind
    return `"${tokens[0].value}" is not a panel kind: write "${alias.kind} ${tokens[1].value} {"${alias.line ? ` with "${alias.line}" as its first line` : ''}`;
  }
  return `"${tokens[0].value} ${tokens[1].value} {" reads as two nodes; "${tokens[0].value}" is not a panel kind${PANELS.size ? ` (${[...PANELS.keys()].join(', ')})` : ': none is registered'}`;
}
