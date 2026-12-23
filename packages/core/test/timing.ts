import assert from 'node:assert/strict';
import { render } from '../src/index.ts';

/** renders `source`, failing when that takes `limitMs` or longer */
export function quick(source: string, limitMs = 2000, label = 'render'): ReturnType<typeof render> {
  const start = performance.now();
  const result = render(source);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < limitMs, `${label} took ${Math.round(elapsed)} ms`);
  return result;
}
