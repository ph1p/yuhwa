import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFit, parse, render } from '../src/index.ts';

const fitOf = (source: string) => {
  const result = render(source);
  return checkFit(result.svg, result.diagram);
};

const svgFit = (body: string) =>
  checkFit(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200">${body}</svg>`, parse(''));

test('fit: a plain diagram has nothing to report', () => {
  assert.deepEqual(fitOf('user "Customer" -> api: request\napi -> db'), []);
});

test('fit: a label wider than its fixed node width overflows its box, on the node line', () => {
  const found = fitOf('a -> b\nb "A very very long label that is long" [width: 40]');
  assert.equal(found.length, 1);
  assert.equal(found[0].code, 'overflow');
  assert.equal(found[0].severity, 'warning');
  assert.equal(found[0].line, 2);
  assert.match(found[0].message, /^node b: text "A very very long label that is…" runs \d+px past its box: shorten /);
});

test('fit: two texts drawn on top of each other overlap', () => {
  const found = svgFit(
    '<text x="20" y="50" font-size="14">Overlapping</text><text x="24" y="52" font-size="14">Another one</text>',
  );
  assert.deepEqual(
    found.map((issue) => [issue.code, issue.message]),
    [['overlap', 'the diagram: text "Overlapping" covers "Another one"']],
  );
});

test('fit: positions on tspans place each line, and a title tooltip draws nothing', () => {
  const lines =
    '<rect x="10" y="10" width="120" height="60" rx="4" fill="#fff"/>' +
    '<text text-anchor="middle" font-size="12"><tspan x="70" y="30">first line</tspan><tspan x="70" y="50">second line</tspan>' +
    '<title>a tooltip far longer than the box it belongs to</title></text>';
  assert.deepEqual(svgFit(lines), []);
});

test('fit: text that starts at a chip edge is not taken as inside the chip', () => {
  const chip =
    '<rect x="10" y="10" width="40" height="18" rx="4" fill="none" stroke="#000"/>' +
    '<text x="14" y="23" font-size="11">chip</text><text x="50" y="23" font-size="11"> and a longer note after it</text>';
  assert.deepEqual(svgFit(chip), []);
});

test('fit: text inside a rounded path box is measured against that box', () => {
  const box =
    '<path d="M16,10H94A6,6 0 0 1 100,16V44A6,6 0 0 1 94,50H16A6,6 0 0 1 10,44V16A6,6 0 0 1 16,10Z" fill="#fff" stroke="#000"/>' +
    '<text x="55" y="34" text-anchor="middle" font-size="14">a label far too wide for it</text>';
  const found = svgFit(box);
  assert.equal(found.length, 1);
  assert.match(found[0].message, /^the diagram: text "a label far too wide for it" runs \d+px past its box: shorten /);
});

test('fit: a label may cross a tall plain backdrop, such as a quadrant', () => {
  const quadrant =
    '<rect x="10" y="10" width="100" height="100" fill="#eef"/><text x="90" y="60" font-size="12">a label</text>';
  assert.deepEqual(svgFit(quadrant), []);
});
