/** The onEnterRules bullet regexes must agree with the language server's newlinePrefix. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newlinePrefix } from 'yuhwa/lsp';

const config = JSON.parse(readFileSync(new URL('../language-configuration.json', import.meta.url), 'utf8'));
const rules: { beforeText: string; action: { appendText?: string } }[] = config.onEnterRules;

/** the bullet VS Code appends when Enter is pressed at the end of `line` */
const vscodeBullet = (line: string) => rules.find((r) => new RegExp(r.beforeText).test(line))?.action.appendText ?? '';

/** the bullet the language server continues with, inside a mind map */
const lspBullet = (line: string) => {
  const text = `mindmap m {\n${line}`;
  return newlinePrefix(text, text.length).match(/[-*] +$/)?.[0] ?? '';
};

test('onEnterRules continue the same bullets as newlinePrefix', () => {
  const lines = [
    '  - item',
    '  * item',
    '  -   spaced',
    '  - two words',
    '  - opens {',
    '  - {',
    '  - a { b }',
    '  - "x {"',
    '  - a }',
    '\t- tab',
    '  - ',
    '  -',
    '  -item',
    '  plain',
    '    - deeper',
  ];
  // appendText cannot copy the spaces after the marker, so compare the marker alone
  for (const line of lines) {
    assert.equal(vscodeBullet(line).trim(), lspBullet(line).trim(), JSON.stringify(line));
  }
});
