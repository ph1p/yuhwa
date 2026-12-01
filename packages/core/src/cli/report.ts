import type { Diagram } from '../core/types.ts';

export interface Stats {
  nodes: number;
  edges: number;
  groups: number;
  panels: number;
}

/** what a check report counts, shared by `yuhwa check` and `POST /check` */
export const stats = (d: Diagram): Stats => ({
  nodes: d.nodes.size,
  edges: d.edges.length,
  groups: d.groups.size,
  panels: d.panels.length,
});

/** no errors; with `strict` no warnings either */
export const passes = (ds: readonly { severity: string }[], strict = false): boolean =>
  !ds.some((d) => d.severity === 'error' || (strict && d.severity === 'warning'));
