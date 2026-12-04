import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, setPartTone } from '../src/index.ts';
import { chartKind } from '../src/plugins/chart.ts';
import { charts } from '../src/plugins/charts.ts';
import { approxMeasure, FALLBACK_SLACK, startMeasure } from '../src/core/measure.ts';
import { parseInline, segsW } from '../src/core/inline.ts';
import { getTheme } from '../src/core/theme.ts';
import type { PanelCtx, RowPaint } from '../src/core/plugin.ts';

const noNaN = (svg: string) => assert.ok(!/NaN|Infinity/.test(svg), 'svg has NaN or Infinity');

const ctxOf = (offsets: PanelCtx['offsets'] = {}): PanelCtx => ({
  theme: getTheme('paper'),
  measure: approxMeasure,
  fs: 14,
  props: {},
  offsets,
});

test('timeline recolour skips a line that only looks like an event before props come off', () => {
  const src = 'timeline t {\n  a: [red]\n  b: Launch\n  c: Ship\n}\n';
  const out = setPartTone(src, 't', 'b', 'green');
  assert.match(out, /\n  a: \[red\]\n/);
  assert.match(out, /\n  b \[green\]: Launch\n/);
  assert.match(out, /\n  c: Ship\n/);
});

test('footer places items by their widths so they do not overlap', () => {
  const items = ['a very long footer item number one here', 'b', 'c'];
  const r = render(`a -> b\nfooter: ${items.join(' | ')}\n`);
  noNaN(r.svg);
  const g = r.svg.match(/<g class="footer">(.*?)<\/g>/)![1];
  const xs = [...g.matchAll(/<text x="([\d.-]+)"/g)].map((m) => Number(m[1]));
  assert.equal(xs.length, 3);
  const theme = getTheme(undefined);
  const fs = theme.fontSize * 0.82;
  for (let i = 1; i < xs.length; i++) {
    const w = segsW(parseInline(items[i - 1]), fs, theme.mono, approxMeasure);
    assert.ok(xs[i] >= xs[i - 1] + w, `item ${i} starts inside item ${i - 1}`);
  }
});

test('chart warns about values too large to draw instead of drawing NaN', () => {
  const big = '9'.repeat(320);
  for (const type of ['bar', 'column', 'line', 'pie', 'donut']) {
    const r = render(`chart c [type: ${type}] {\n  a: ${big}\n  b: 3\n}\n`);
    noNaN(r.svg);
    assert.ok(
      r.diagnostics.some((d) => d.severity === 'warning' && /too large/.test(d.message)),
      type,
    );
  }
});

test('spark survives values whose range overflows and draws a single value', () => {
  let r = render('c "C" {\n  spark: -1e308 1e308 0\n}\n');
  noNaN(r.svg);
  assert.match(r.svg, /fill="none" stroke=/);
  r = render('c "C" {\n  spark: 5\n}\n');
  noNaN(r.svg);
  assert.match(r.svg, /<path d="M[\d.,]+L[\d.,]+" fill="none"/);
});

test('chart and card rows take 200k values without overflowing the stack', () => {
  const n = 200_000;
  const values = Array.from({ length: n }, (_, i) => i % 97);
  const data = { type: 'column' as const, items: values.map((value, i) => ({ label: `i${i}`, value, line: i })) };
  const ctx = ctxOf();
  const m = chartKind.measure(data, ctx);
  assert.ok(Number.isFinite(m.w) && Number.isFinite(m.h));
  assert.ok(chartKind.render(data, { x: 0, y: 0, ...m }, ctx).length > 0);
  const paint = { fs: 14, theme: getTheme('paper') } as unknown as RowPaint;
  for (const kind of charts.rows!.filter((k) => k.kind === 'bars' || k.kind === 'spark')) {
    const row = kind.parse(`${kind.kind}: ${values.join(' ')}`, undefined)!;
    assert.ok(kind.render(row, { x: 0, y: 0, w: 400, h: 40 }, paint).length > 0);
  }
});

test('bar chart measure covers the last bar when dragged to its tightest pitch', () => {
  const data = chartKind.parse(['a: 1', 'b: 2', 'c: 3', 'd: 4'], {}, () => {});
  for (const y of [-1000, 0, 120]) {
    const ctx = ctxOf({ size: { x: 0, y } });
    const m = chartKind.measure(data, ctx);
    const svg = chartKind.render(data, { x: 0, y: 0, ...m }, ctx);
    const bottoms = [...svg.matchAll(/<rect x="[\d.-]+" y="([\d.-]+)" width="[\d.-]+" height="([\d.-]+)"/g)].map(
      (r) => Number(r[1]) + Number(r[2]),
    );
    assert.ok(Math.max(...bottoms) <= m.h + 0.01, `y ${y}: bars end at ${Math.max(...bottoms)} past ${m.h}`);
  }
});

test('browser frame pill falls back to the node fill when the background is none', () => {
  const r = render('theme brand {\n  background: none\n}\ntheme: brand\napp "A" [frame: browser x.com]\n');
  assert.deepEqual(r.diagnostics, []);
  const pill = r.svg.match(/<g class="frame">.*?<rect [^>]*>/)![0];
  assert.doesNotMatch(pill, /<rect [^>]*fill="none"/);
});

test('startMeasure reserves fallback-font room only for the approximation', () => {
  const w = approxMeasure('Annotation text', 14, 400, false);
  assert.equal(startMeasure(approxMeasure)('Annotation text', 14, 400, false), w * FALLBACK_SLACK);
  const real = () => 42;
  assert.equal(startMeasure(real), real);
  // a title frame sized with the approximation holds the wider fallback font
  const title = 'A fairly long diagram title that sets the frame width';
  const svg = render(`title: ${title}\na -> b`).svg;
  const width = Number(svg.match(/viewBox="[^ ]+ [^ ]+ ([\d.]+)/)![1]);
  const size = getTheme('default').fontSize * 1.3;
  assert.ok(width >= 48 + segsW(parseInline(title), size, false, approxMeasure, 650) * FALLBACK_SLACK);
});
