/**
 * Habits from other diagram tools (mostly Mermaid): lines that would be
 * misread get a message that says what to write instead.
 */
import { isColor } from './theme.ts';
import { type Tok, quote, unquote } from './lex.ts';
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
      ? 'Edge labels go after a colon: a -> b: label'
      : tokens.some((token) => token.kind === 'word' && token.value === '#')
        ? HASH_COMMENT
        : (graphvizAttr(tokens) ?? mermaidShapes(tokens, raw));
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
  const fixes: string[] = [];
  // plain `A[Web Server]` alone stays a warning from nodeProps
  let shaped = false;
  for (let index = 0; index < tokens.length - 1; index++) {
    const [ident, next] = [tokens[index], tokens[index + 1]];
    if (ident.kind !== 'ident' || next.start !== ident.end) {
      continue;
    }
    let label: string | undefined;
    let shape = '';
    if (next.kind === 'props' && !/[:=,]/.test(next.value) && /[A-Z\s?!]/.test(next.value) && !isColor(next.value)) {
      const cylinder = next.value.match(/^\((.*)\)$/s);
      label = cylinder ? cylinder[1] : next.value;
      shape = cylinder ? ' [cylinder]' : '';
    } else if (next.kind === 'punct' && next.value === '{' && raw.includes('}', next.end)) {
      label = raw.slice(next.end, raw.indexOf('}', next.end));
      shape = ' [diamond]';
    } else if (next.kind === 'word' && next.value.startsWith('(')) {
      const match = next.value.match(/^(\(\(|\(\[|\()(.*?)(\)\)|\]\)|\))$/);
      if (match) {
        label = match[2];
        shape = match[1] === '((' ? ' [circle]' : match[1] === '([' ? ' [pill]' : '';
      }
    }
    if (label !== undefined) {
      shaped ||= shape !== '' || next.kind !== 'props';
      fixes.push(`${ident.value} ${quote(label.trim())}${shape}`);
    }
  }
  return shaped ? `Mermaid node shapes: write ${fixes.join(', ')}` : undefined;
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
