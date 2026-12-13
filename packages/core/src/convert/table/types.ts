export interface Table {
  columns: string[];
  rows: string[][];
}

export const TABLE_KINDS: readonly string[] = [
  'chart',
  'gantt',
  'kanban',
  'orgchart',
  'calendar',
  'timeline',
  'treemap',
  'sankey',
  'quadrant',
];
export type TableKind =
  | 'chart'
  | 'gantt'
  | 'kanban'
  | 'orgchart'
  | 'calendar'
  | 'timeline'
  | 'treemap'
  | 'sankey'
  | 'quadrant';

/** what a column means to a panel */
export type Role =
  | 'id'
  | 'label'
  | 'value'
  | 'start'
  | 'end'
  | 'duration'
  | 'status'
  | 'section'
  | 'owner'
  | 'priority'
  | 'progress'
  | 'manager'
  | 'role'
  | 'date'
  | 'text'
  | 'source'
  | 'target'
  | 'x'
  | 'y'
  | 'color';

export const TABLE_ROLES: readonly Role[] = [
  'id',
  'label',
  'value',
  'start',
  'end',
  'duration',
  'status',
  'section',
  'owner',
  'priority',
  'progress',
  'manager',
  'role',
  'date',
  'text',
  'source',
  'target',
  'x',
  'y',
  'color',
];

export interface TableOptions {
  /** the panel to draw; guessed from the columns when left out */
  as?: TableKind;
  title?: string;
  /** chart type (bar, column, line, area, pie, donut, funnel, …) */
  type?: string;
  /** role → column header, for columns the names do not give away; `value` may list several, comma-separated */
  columns?: Partial<Record<Role, string>>;
}
