/**
 * Habits from other diagram tools (mostly Mermaid): lines that would be
 * misread get a message that says what to write instead.
 */
import { isColor } from './theme.ts';
import { type Tok, quote } from './lex.ts';
import { PANELS, STATEMENTS } from './registry.ts';

/**
 * other tools' diagram names → the yuhwa panel header to write instead (`ID`
 * is the panel id); filled by `use` from each panel kind's `aliases`
 */
export const PANEL_ALIASES: Map<string, string> = new Map();

/** a Mermaid comment, edge label or node shape on this line: the message to report, or undefined */
export function foreignHint(t: Tok[], raw: string): string | undefined {
  return /^\s*%%/.test(raw)
    ? 'Comments start with //'
    : /(--|==|-\.|->|=>)\|[^|]*\|/.test(raw)
      ? 'Edge labels go after a colon: a -> b: label'
      : mermaidShapes(t, raw);
}

/**
 * Mermaid node shapes glued to an id (`A[Start]`, `B{Ok?}`, `C((Hub))`,
 * `D[(DB)]`): one message that rewrites them all, or undefined
 */
function mermaidShapes(t: Tok[], raw: string): string | undefined {
  const head = t[0]?.value;
  if (['def', 'export', 'import'].includes(head) || STATEMENTS.has(head) || PANELS.has(head)) {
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
  return (
    `"${t[0].value} ${t[1].value} {" reads as two nodes; "${t[0].value}" is not a panel kind${PANELS.size ? ` (${[...PANELS.keys()].join(', ')})` : ': none is registered'}` +
    (alias ? `: write "${alias.replace('ID', t[1].value)} {"` : '')
  );
}
