import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromGitActivity, fromPackages, render } from '../src/index.ts';

test('deps: one package draws every dependency, dev dashed and peer dotted', () => {
  const result = fromPackages([
    {
      path: 'package.json',
      text: JSON.stringify({
        name: 'app',
        version: '2.0.0',
        dependencies: { react: '^19' },
        devDependencies: { vite: '^7' },
        peerDependencies: { '@types/react': '*' },
      }),
    },
  ]);
  assert.deepEqual(render(result.source).diagnostics, []);
  assert.equal(
    result.source,
    [
      'direction: right',
      '',
      'app "app" [sub: "2.0.0"]',
      '',
      'external "external" [dashed] {',
      '  react "react"',
      '  vite "vite"',
      '  types_react "@types/react"',
      '}',
      '',
      'app -> react: "^19"',
      'app --> vite: "^7"',
      'app ..> types_react: "*"',
      '',
    ].join('\n'),
  );
});

test('deps: broken JSON warns, nothing to read throws', () => {
  const result = fromPackages([
    { path: 'package.json', text: '{"name":"a"}' },
    { path: 'b/package.json', text: '{' },
  ]);
  assert.match(result.warnings[0].message, /b\/package.json is not valid JSON/);
  assert.throws(() => fromPackages([]), /no package.json/);
});

test('git activity: counts dates per day and skips other lines', () => {
  const result = fromGitActivity('2026-01-02\n\nnot a date\n2026-01-02\n2026-01-01\n', { to: '2026-01-31' });
  assert.equal(
    result.source,
    'calendar commits "commits" {\n  type: heatmap\n  unit: commits\n  from: 2026-01-01\n  to: 2026-01-31\n\n  2026-01-01: 1\n  2026-01-02: 2\n}\n',
  );
  assert.deepEqual(render(result.source).diagnostics, []);
  assert.match(fromGitActivity('').warnings[0].message, /no commits/);
});
