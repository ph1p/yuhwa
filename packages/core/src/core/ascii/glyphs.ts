import type { Side } from '../types.ts';
import { E, N, S, W } from './grid.ts';

/** the characters text output draws with; panels with a `text` form reuse them */
export interface Glyphs {
  /** junctions by connection bits */
  join: Record<number, string>;
  /** straight dashed and thick lines */
  dashH: string;
  dashV: string;
  thickH: string;
  thickV: string;
  /** arrow heads by the side of the node they point into */
  head: Record<Side, string>;
  /** box corners: top-left, top-right, bottom-left, bottom-right */
  square: string;
  round: string;
  diamond: string;
  h: string;
  v: string;
}

export const UNICODE: Glyphs = {
  join: {
    [N]: '│',
    [S]: '│',
    [N | S]: '│',
    [E]: '─',
    [W]: '─',
    [E | W]: '─',
    [E | S]: '╭',
    [W | S]: '╮',
    [N | E]: '╰',
    [N | W]: '╯',
    [N | E | S]: '├',
    [N | S | W]: '┤',
    [E | S | W]: '┬',
    [N | E | W]: '┴',
    [N | E | S | W]: '┼',
  },
  dashH: '╌',
  dashV: '╎',
  thickH: '━',
  thickV: '┃',
  head: { top: '▼', bottom: '▲', left: '▶', right: '◀' },
  square: '┌┐└┘',
  round: '╭╮╰╯',
  diamond: '╱╲╲╱',
  h: '─',
  v: '│',
};

export const ASCII: Glyphs = {
  join: {
    [N]: '|',
    [S]: '|',
    [N | S]: '|',
    [E]: '-',
    [W]: '-',
    [E | W]: '-',
  },
  dashH: '.',
  dashV: ':',
  thickH: '=',
  thickV: '#',
  head: { top: 'v', bottom: '^', left: '>', right: '<' },
  square: '++++',
  round: '++++',
  diamond: '/\\\\/',
  h: '-',
  v: '|',
};
