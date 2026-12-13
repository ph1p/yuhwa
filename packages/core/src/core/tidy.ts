/**
 * Hygiene rules for `yuhwa lint`. The diagram renders fine without fixing
 * these, so `check` stays quiet about them: unused classes, variables and
 * components, and edges written twice. A file that draws nothing is a library
 * for importers, so its definitions count as used.
 */
import { lex, type Tok } from './lex.ts';
import type { Diagnostic, Diagram } from './types.ts';

/** `lineTokens`: per-line tokens the caller already has; an empty line entry is lexed here */
export function tidy(source: string, diagram: Diagram, lineTokens?: Tok[][]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const warn = (code: string, line: number, message: string) =>
    out.push({ line: line + 1, message, severity: 'warning', code });
  const library = !diagram.nodes.size && !diagram.edges.length && !diagram.panels.length;
  const exported = new Set(diagram.exports ?? []);
  const used = diagram.used ?? new Set<string>();

  if (!library) {
    const classes = Object.entries(diagram.classLines ?? {});
    // a class token first on its line defines it; any other applies it, panel bodies included
    const applied = new Set(
      classes.length
        ? source
            .split(/\r?\n/)
            .flatMap((lineText, lineIndex) =>
              (lineTokens?.[lineIndex]?.length ? lineTokens[lineIndex] : lex(lineText).tokens)
                .filter((token, index) => index && token.kind === 'class')
                .map((token) => token.value),
            )
        : [],
    );
    for (const [className, line] of classes) {
      if (!exported.has('.' + className) && !applied.has(className)) {
        warn('unused-class', line, `Class .${className} is never used: apply it (node .${className}) or remove it`);
      }
    }
    for (const [variable, line] of Object.entries(diagram.varLines ?? {})) {
      if (!exported.has('$' + variable) && !used.has('$' + variable)) {
        warn('unused-variable', line, `Variable $${variable} is never used: use it ($${variable}) or remove it`);
      }
    }
    for (const [component, line] of Object.entries(diagram.defLines ?? {})) {
      if (!exported.has(component) && !used.has(component)) {
        warn('unused-component', line, `Component ${component}() is never called: call it or remove it`);
      }
    }
  }

  const seen = new Map<string, number>();
  for (const edge of diagram.edges) {
    if (!edge.ref || edge.ref.generated) {
      continue;
    }
    const key = [edge.from, edge.to, edge.label ?? '', edge.line, edge.startHead, edge.endHead].join('\0');
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, edge.ref.line);
    } else if (first !== edge.ref.line) {
      warn(
        'duplicate-edge',
        edge.ref.line,
        `Edge ${edge.from} -> ${edge.to} is already drawn on line ${first + 1}: remove one`,
      );
    }
  }
  return out;
}
