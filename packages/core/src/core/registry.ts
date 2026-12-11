/** What plugins add to the parser: filled by `use` (see plugin.ts), read by `parse`. */
import type { PanelKind, StatementKind } from './plugin.ts';
import type { Diagram } from './types.ts';

/** panel kinds by keyword */
export const PANELS: Map<string, PanelKind> = new Map();
/** plugin statements by keyword */
export const STATEMENTS: Map<string, StatementKind> = new Map();
/** diagram transforms, run in order at the end of `parse` */
export const TRANSFORMS: ((diagram: Diagram) => void)[] = [];
