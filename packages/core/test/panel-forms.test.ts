import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFit, render, renderText } from '../src/index.ts';
import { registry } from '../src/core/plugin.ts';
import { guideFor } from '../src/core/guide.ts';

const kinds = [...registry.panels.values()];

for (const kind of kinds) {
  test(`${kind.name}: the guide example renders clean, fits and draws as text`, () => {
    assert.ok(kind.example, `${kind.name} has no example`);
    const example = kind.example;
    assert.match(example, new RegExp(`^${kind.name}\\b`, 'm'), 'the example declares this kind');
    const result = render(example);
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(checkFit(result.svg, result.diagram), [], 'the example fits its boxes');
    const text = renderText(example).text;
    assert.ok(!text.includes('no text form'), `${kind.name} has no text form:\n${text}`);
    const ascii = renderText(example, { ascii: true }).text;
    assert.ok(/^[\x20-\x7e\n]*$/.test(ascii), `${kind.name} --ascii is not plain ASCII:\n${ascii}`);
    assert.ok(guideFor(kind.name)?.includes(example.trimEnd()), 'yuhwa guide <kind> prints the example');
  });
}

test('guide: an unknown kind has no page', () => {
  assert.equal(guideFor('nope'), undefined);
});
