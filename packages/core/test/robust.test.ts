import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromJSON, render } from '../src/index.ts';

/** render() must neither throw nor stall on hostile input */
const quick = (src: string, ms = 2000) => {
  const t = performance.now();
  const r = render(src);
  assert.ok(performance.now() - t < ms, `took ${Math.round(performance.now() - t)}ms`);
  return r;
};
const errors = (src: string) =>
  quick(src)
    .diagnostics.filter((d) => d.severity === 'error')
    .map((d) => d.message);

test('a component that calls itself fans out to a capped expansion, reported once', () => {
  const e = errors('def a() {\n  a()\n  a()\n  a()\n  a()\n}\na()');
  assert.equal(e.length, 2);
  assert.ok(e.some((m) => /nest too deep/.test(m)));
  assert.ok(e.some((m) => /expand to more than/.test(m)));
});

test('variables that double on every line stop at the line limit', () => {
  const src = ['$v0: xx', ...Array.from({ length: 32 }, (_, i) => `$v${i + 1}: $v${i}$v${i}`), 'a "$v32"'].join('\n');
  assert.ok(errors(src).some((m) => /longer than/.test(m)));
});

test('names of Object.prototype keys are plain names', () => {
  for (const k of ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
    for (const src of [
      `theme: ${k}\na -> b`,
      `a [color: ${k}]`,
      `a "$${k}"`,
      `${k}\na -> b`,
      `${k}()`,
      `theme ${k} { accent: red }\ntheme: ${k}\na`,
      `direction: ${k}\na -> b`,
      `timeline [color: ${k}] {\n  2020: x\n}`,
    ]) {
      const r = quick(src);
      assert.doesNotMatch(r.svg, /native code|undefined|NaN/, src);
    }
  }
});

test('long blank runs and unclosed brackets stay linear', () => {
  const sp = ' '.repeat(30000);
  const cases = {
    'trailing props': `a [x]${sp}y`,
    'unclosed props': `a [${sp}`,
    variable: `$v: x${sp}y\na "$v"`,
    'mermaid link': `graph TD\nA-- ${' '.repeat(30000)}x`,
    'mermaid link text': `graph TD\nA-- ${'x '.repeat(15000)}`,
    'unclosed spans': `a "${'**x'.repeat(10000)}${'[['.repeat(10000)}${'{x|'.repeat(10000)}"`,
    timeline: `timeline {\n  2020: x [a]${sp}y\n}`,
    treeview: `treeview {\n  a [x]${sp}y\n  b${' ['.repeat(10000)}\n}`,
    sequence: `sequence {\n  a ->${sp}b: x\n}`,
    'nested groups': `${'g {\n'.repeat(2000)}a${'\n}'.repeat(2000)}`,
  };
  for (const [name, src] of Object.entries(cases)) {
    const t = performance.now();
    render(src);
    const ms = performance.now() - t;
    assert.ok(ms < 1500, `${name} took ${Math.round(ms)}ms`);
  }
});

test('many parallel edges between two nodes route quickly', () => {
  quick(Array.from({ length: 1600 }, (_, i) => `a -> b: e${i}`).join('\n'), 1500);
});

test('orthogonal edges between many nodes route about as fast as smooth ones', () => {
  const body = Array.from({ length: 4000 }, (_, i) => `n${i % 40} -> m${i}`).join('\n');
  const time = (curve: string) => {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      render(`curve: ${curve}\n${body}`);
      best = Math.min(best, performance.now() - t);
    }
    return best;
  };
  // a ratio of best runs holds under load; checking every node for every edge made it about 15x
  const ratio = time('orthogonal') / time('smooth');
  assert.ok(ratio < 8, `orthogonal took ${ratio.toFixed(1)}x smooth`);
});

test('fromJSON reports bad shapes instead of throwing', () => {
  for (const j of [
    '{"nodes":5}',
    '{"nodes":[null]}',
    '{"edges":{}}',
    '{"classes":{"a":null}}',
    '{"settings":"abc"}',
    '{"groups":[1]}',
    '{"classes":[1]}',
  ]) {
    const r = fromJSON(j);
    assert.ok(r.errors.length, j);
    quick(j);
  }
});

test('negative sizes and runaway font sizes fall back to defaults', () => {
  const r = quick(
    'padding: -1000\ngap: -50\na "{size: Infinity | x} {size: 1e300 | y}" [stroke-width: -3, width: -40, radius: -9, font-size: -5] -> b [width: -1]',
  );
  const bad = r.svg.match(/="[^"]*(?:NaN|Infinity)|\s(?:width|height|rx|stroke-width|font-size)="-[^"]*"/g);
  assert.equal(bad, null);
  const vb = r.svg
    .match(/viewBox="([^"]+)"/)![1]
    .split(' ')
    .map(Number);
  assert.ok(vb[2] > 0 && vb[3] > 0);
  assert.ok(r.diagnostics.some((d) => /width expects a number of 0 or more/.test(d.message)));
});
