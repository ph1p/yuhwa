/** Lines too long to read are reported and skipped; see core/limits.ts. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render } from '../src/index.ts';

const LONG = 'x'.repeat(20_001);
const findings = (source: string): [number, string, boolean][] =>
  render(source).diagnostics.map(({ line, severity, message }) => [
    line,
    severity,
    /at most 20000 are read/.test(message),
  ]);

test('a line over the limit is an error, and the lines around it still draw', () => {
  const source = `first\nlong "${LONG}"\nlast`;
  assert.deepEqual(findings(source), [[2, 'error', true]]);
  const { svg } = render(source);
  assert.match(svg, /first/);
  assert.match(svg, /last/);
});

test('a line at the limit is read', () => {
  assert.deepEqual(findings(`a "${'x'.repeat(20_000 - 4)}"`), []);
});

test('a line that variables make too long is an error', () => {
  assert.deepEqual(findings(`$part: ${'x'.repeat(15_000)}\na "$part $part"`), [[2, 'error', true]]);
});

test('an inlined image does not count', () => {
  const image = `data:image/png;base64,${'A'.repeat(120_000)}`;
  assert.deepEqual(findings(`$tone: blue\na [icon: "${image}", color: $tone]`), []);
});

test('a Mermaid line over the limit is a warning, and later lines keep their numbers', () => {
  assert.deepEqual(findings(`flowchart LR\n  a --> b\n  c["${LONG}"]\n  b --> d`), [[3, 'warning', true]]);
  const [long, unread] = findings(`sequenceDiagram\n  A->>B: ${LONG}\n  what is this`);
  assert.deepEqual(long, [2, 'warning', true]);
  assert.equal(unread[0], 3);
});

test('a long line in SQL or a git log is reported at its own line', () => {
  assert.deepEqual(findings(`CREATE TABLE a (\n  id int,\n  note text -- ${LONG}\n);`), [[3, 'warning', true]]);
  const [first] = findings(`abc1234\t\t\tfirst\nabc1235\tabc1234\t\t${LONG}`);
  assert.deepEqual(first, [2, 'warning', true]);
});

test('the format is found only after long lines are out', () => {
  const start = performance.now();
  render(`flowchart${' '.repeat(100_000)}!\na -> b`);
  assert.ok(performance.now() - start < 2000);
});
