import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/index.ts';

const legendSvg = (value: string) => {
  const { svg } = render(`legend: ${value}\na\n`);
  return svg.slice(svg.indexOf('class="legend"'));
};

test('a two-headed arrow in the legend keeps its line style', () => {
  const plain = legendSvg('<-> both');
  assert.doesNotMatch(plain, /stroke-dasharray/);
  assert.match(legendSvg('<--> both'), /stroke-dasharray/);
  assert.match(legendSvg('<..> both'), /stroke-dasharray/);
  const strokeWidth = (svg: string) => Number(/stroke-width="([\d.]+)"/.exec(svg)![1]);
  assert.ok(strokeWidth(legendSvg('<=> both')) > strokeWidth(plain));
});
