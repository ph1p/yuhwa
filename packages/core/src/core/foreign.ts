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
export function foreignHint(t: Tok[], raw: string): string | undefined {
  return /^\s*%%/.test(raw)
    ? 'Comments start with //'
    : /(--|==|-\.|->|=>)\|[^|]*\|/.test(raw)
      ? 'Edge labels go after a colon: a -> b: label'
      : t.some((x) => x.kind === 'word' && x.value === '#')
        ? HASH_COMMENT
        : (graphvizAttr(t) ?? mermaidShapes(t, raw));
}

const ownSyntax = (head: string | undefined): boolean =>
  ['def', 'export', 'import'].includes(head!) || STATEMENTS.has(head!) || PANELS.has(head!);

/** Graphviz attributes after a node or edge (`a -> b label="x"`, `a color=red`): the rewrite, or undefined */
function graphvizAttr(t: Tok[]): string | undefined {
  if (ownSyntax(t[0]?.value)) {
    return undefined;
  }
  // `label="x"` lexes as the word `label` and the word `="x"`
  const at = t.findIndex(
    (x, i) => i > 0 && x.kind === 'ident' && t[i + 1]?.start === x.end && /^=[^=]/.test(t[i + 1].value),
  );
  if (at < 0) {
    return undefined;
  }
  const [key, val] = [t[at].value, unquote(t[at + 1].value.slice(1))];
  const edge = t.some((x, i) => i < at && x.kind === 'arrow');
  const fix =
    key === 'label'
      ? edge
        ? `a -> b: ${val}`
        : `a ${quote(val)}`
      : edge
        ? `a -> b: [${key}: ${val}]`
        : `a [${key}: ${val}]`;
  return `"${key}=" is Graphviz syntax: write ${fix}`;
}

/**
 * Mermaid node shapes glued to an id (`A[Start]`, `B{Ok?}`, `C((Hub))`,
 * `D[(DB)]`): one message that rewrites them all, or undefined
 */
function mermaidShapes(t: Tok[], raw: string): string | undefined {
  if (ownSyntax(t[0]?.value)) {
    return undefined;
  }
  const fixes: string[] = [];
  // plain `A[Web Server]` alone stays a warning from nodeProps
  let shaped = false;
  for (let i = 0; i < t.length - 1; i++) {
    const [a, b] = [t[i], t[i + 1]];
    if (a.kind !== 'ident' || b.start !== a.end) {
      continue;
    }
    let label: string | undefined;
    let shape = '';
    if (b.kind === 'props' && !/[:=,]/.test(b.value) && /[A-Z\s?!]/.test(b.value) && !isColor(b.value)) {
      const db = b.value.match(/^\((.*)\)$/s);
      label = db ? db[1] : b.value;
      shape = db ? ' [cylinder]' : '';
    } else if (b.kind === 'punct' && b.value === '{' && raw.includes('}', b.end)) {
      label = raw.slice(b.end, raw.indexOf('}', b.end));
      shape = ' [diamond]';
    } else if (b.kind === 'word' && b.value.startsWith('(')) {
      const m = b.value.match(/^(\(\(|\(\[|\()(.*?)(\)\)|\]\)|\))$/);
      if (m) {
        label = m[2];
        shape = m[1] === '((' ? ' [circle]' : m[1] === '([' ? ' [pill]' : '';
      }
    }
    if (label !== undefined) {
      shaped ||= shape !== '' || b.kind !== 'props';
      fixes.push(`${a.value} ${quote(label.trim())}${shape}`);
    }
  }
  return shaped ? `Mermaid node shapes: write ${fixes.join(', ')}` : undefined;
}

/** `gantt g {`: looks like a panel of a kind nobody registered */
export function unknownPanelHint(t: Tok[]): string {
  const alias = PANEL_ALIASES.get(t[0].value);
  if (alias) {
    // `treeview t {`: another name for a panel kind
    return `"${t[0].value}" is not a panel kind: write "${alias.kind} ${t[1].value} {"${alias.line ? ` with "${alias.line}" as its first line` : ''}`;
  }
  return `"${t[0].value} ${t[1].value} {" reads as two nodes; "${t[0].value}" is not a panel kind${PANELS.size ? ` (${[...PANELS.keys()].join(', ')})` : ': none is registered'}`;
}
