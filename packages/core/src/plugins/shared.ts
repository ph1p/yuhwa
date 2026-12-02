/** Small helpers several panel plugins share. */

/** the colours chart series and git branches take in turn */
export const SERIES_PALETTE: string[] = [
  'blue',
  'purple',
  'teal',
  'amber',
  'pink',
  'lime',
  'orange',
  'cyan',
  'indigo',
  'red',
  'green',
];

/** an id for a part name: lowercase, markup dropped, runs of anything else become `-` */
export const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[*~`{}[\]]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** the largest value, or `init` when none is larger; a loop, since a spread overflows the stack on long lists */
export function maxOf(values: Iterable<number>, init: number): number {
  let m = init;
  for (const v of values) {
    if (v > m) {
      m = v;
    }
  }
  return m;
}
