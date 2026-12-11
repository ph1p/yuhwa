import type { Diagram } from '../core/types.ts';

export interface Stats {
  nodes: number;
  edges: number;
  groups: number;
  panels: number;
}

/** what a check report counts, shared by `yuhwa check` and `POST /check` */
export const stats = (diagram: Diagram): Stats => ({
  nodes: diagram.nodes.size,
  edges: diagram.edges.length,
  groups: diagram.groups.size,
  panels: diagram.panels.length,
});

/** no errors; with `strict` no warnings either */
export const passes = (diagnostics: readonly { severity: string }[], strict = false): boolean =>
  !diagnostics.some((diagnostic) => diagnostic.severity === 'error' || (strict && diagnostic.severity === 'warning'));
