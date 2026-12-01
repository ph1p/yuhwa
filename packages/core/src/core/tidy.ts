/**
 * Hygiene rules for `yuhwa lint`. The diagram renders fine without fixing
 * these, so `check` stays quiet about them: unused classes, variables and
 * components, and edges written twice. A file that draws nothing is a library
 * for importers, so its definitions count as used.
 */
import { lex, type Tok } from './parse.ts';
import type { Diagnostic, Diagram } from './types.ts';

/** `toks`: per-line tokens the caller already has; an empty line entry is lexed here */
export function tidy(source: string, d: Diagram, toks?: Tok[][]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const warn = (code: string, line: number, message: string) =>
    out.push({ line: line + 1, message, severity: 'warning', code });
  const library = !d.nodes.size && !d.edges.length && !d.panels.length;
  const exported = new Set(d.exports ?? []);
  const used = d.used ?? new Set<string>();

  if (!library) {
    const classes = Object.entries(d.classLines ?? {});
    // a class token first on its line defines it; any other applies it, panel bodies included
    const applied = new Set(
      classes.length
        ? source
            .split(/\r?\n/)
            .flatMap((l, li) =>
              (toks?.[li]?.length ? toks[li] : lex(l).tokens)
                .filter((t, i) => i && t.kind === 'class')
                .map((t) => t.value),
            )
        : [],
    );
    for (const [c, line] of classes) {
      if (!exported.has('.' + c) && !applied.has(c)) {
        warn('unused-class', line, `Class .${c} is never used: apply it (node .${c}) or remove it`);
      }
    }
    for (const [v, line] of Object.entries(d.varLines ?? {})) {
      if (!exported.has('$' + v) && !used.has('$' + v)) {
        warn('unused-variable', line, `Variable $${v} is never used: use it ($${v}) or remove it`);
      }
    }
    for (const [f, line] of Object.entries(d.defLines ?? {})) {
      if (!exported.has(f) && !used.has(f)) {
        warn('unused-component', line, `Component ${f}() is never called: call it or remove it`);
      }
    }
  }

  const seen = new Map<string, number>();
  for (const e of d.edges) {
    if (!e.ref || e.ref.generated) {
      continue;
    }
    const key = [e.from, e.to, e.label ?? '', e.line, e.startHead, e.endHead].join('\0');
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, e.ref.line);
    } else if (first !== e.ref.line) {
      warn('duplicate-edge', e.ref.line, `Edge ${e.from} -> ${e.to} is already drawn on line ${first + 1}: remove one`);
    }
  }
  return out;
}
