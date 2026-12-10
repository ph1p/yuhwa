import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/index.ts';
import { tidy } from '../src/core/tidy.ts';

const findings = (src: string) =>
  tidy(src, parse(src))
    .sort((a, b) => a.line - b.line)
    .map((d) => `${d.line}: ${d.message}`);

test('tidy: unused classes, variables and components', () => {
  const src = [
    '$used: blue',
    '$unused: red // $unused in a comment',
    '.svc [$used]',
    '.base [bold]',
    '.primary extends .base [green]',
    '.dead [red]',
    'def box(n) {',
    '  $n "Box"',
    '}',
    'def ghost(x) {',
    '  $x',
    '}',
    'box(one)',
    'a .primary -> b .svc',
  ].join('\n');
  assert.deepEqual(findings(src), [
    '2: Variable $unused is never used: use it ($unused) or remove it',
    '6: Class .dead is never used: apply it (node .dead) or remove it',
    '10: Component ghost() is never called: call it or remove it',
  ]);
});

test('tidy: a file that draws nothing is a library, exports count as used', () => {
  assert.deepEqual(findings('.svc [blue]\n$x: 1\n'), []);
  assert.deepEqual(findings('export .svc\n.svc [blue]\na -> b\n'), []);
});

test('tidy: uses inside component bodies and panels count', () => {
  const src = '$c: blue\n$t: Q1\ndef box(n) {\n  $n [color: $c]\n}\nbox(a)\nchart s {\n  ${t}: 3\n}\na -> s\n';
  assert.deepEqual(findings(src), []);
});

test('tidy: an edge drawn twice', () => {
  assert.deepEqual(findings('a -> b\na -> b: other\na --> b\na -> b\n'), [
    '4: Edge a -> b is already drawn on line 1: remove one',
  ]);
});
