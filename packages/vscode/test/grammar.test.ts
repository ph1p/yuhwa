/** The TextMate grammars, run through the same engine VS Code uses. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vsctm from 'vscode-textmate';
import oniguruma from 'vscode-oniguruma';
import { KNOWN_SETTINGS, PANELS } from 'yuhwa';

const require = createRequire(import.meta.url);
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
const onig = oniguruma
  .loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer)
  .then(() => ({
    createOnigScanner: (s: string[]) => new oniguruma.OnigScanner(s),
    createOnigString: (s: string) => new oniguruma.OnigString(s),
  }));

const registry = new vsctm.Registry({
  onigLib: onig,
  loadGrammar: async (scope) =>
    scope === 'source.yuhwa' ? vsctm.parseRawGrammar(read('syntaxes/yuhwa.tmLanguage.json'), 'yuhwa.json') : null,
});

/** `[text, innermost scope]` for each token of each line */
async function tokens(src: string): Promise<[string, string][][]> {
  const g = (await registry.loadGrammar('source.yuhwa'))!;
  let state = vsctm.INITIAL;
  return src.split('\n').map((line) => {
    const r = g.tokenizeLine(line, state);
    state = r.ruleStack;
    return r.tokens.map(
      (t) => [line.slice(t.startIndex, t.endIndex), t.scopes[t.scopes.length - 1]] as [string, string],
    );
  });
}
const scopeOf = (toks: [string, string][][], line: number, text: string) =>
  toks[line].find(([t]) => t.trim() === text)?.[1];

test('every regex in both grammars compiles', async () => {
  await onig;
  for (const file of ['syntaxes/yuhwa.tmLanguage.json', 'syntaxes/yuhwa-markdown.tmLanguage.json']) {
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) {
        return v.forEach(walk);
      }
      if (!v || typeof v !== 'object') {
        return;
      }
      for (const [k, x] of Object.entries(v)) {
        if (['match', 'begin', 'end', 'while'].includes(k) && typeof x === 'string') {
          assert.doesNotThrow(() => new oniguruma.OnigScanner([x]), `${file}: ${x}`);
        } else {
          walk(x);
        }
      }
    };
    walk(JSON.parse(read(file)));
  }
});

test('statements, props, comments and edges', async () => {
  const t = await tokens(
    [
      'title: Orders',
      '// a comment',
      'import .svc, $brand from "./shared.yu"',
      '$brand: violet',
      '.svc [color: #7c3aed, rounded]',
      'group backend "Backend" {',
      '  api "Orders API" .svc [color: blue] // the API',
      '    sub: Kotlin',
      '  api -> db: SQL',
      '}',
      'export def service(id, lang: Go) {',
      '  $id "$id" .svc',
      '}',
    ].join('\n'),
  );
  assert.match(scopeOf(t, 0, 'title')!, /setting/);
  assert.match(scopeOf(t, 1, '// a comment')!, /^comment/);
  assert.match(scopeOf(t, 2, 'import')!, /keyword.control.import/);
  assert.match(scopeOf(t, 2, 'from')!, /keyword.control.import/);
  assert.match(scopeOf(t, 3, '$brand')!, /variable.other.constant.declaration/);
  assert.match(scopeOf(t, 4, '.svc')!, /entity.name.type.class/);
  assert.match(scopeOf(t, 4, 'color')!, /property-name/);
  assert.match(scopeOf(t, 4, '#7c3aed')!, /constant.other.color/);
  assert.match(scopeOf(t, 5, 'group')!, /keyword.control.group/);
  assert.match(scopeOf(t, 5, 'backend')!, /entity.name.namespace/);
  assert.match(scopeOf(t, 6, '"Orders API"') ?? scopeOf(t, 6, 'Orders API')!, /string.quoted.double/);
  assert.match(scopeOf(t, 6, '// the API')!, /comment.line.double-slash/);
  assert.match(scopeOf(t, 6, 'blue')!, /constant.language/);
  assert.match(scopeOf(t, 7, 'sub')!, /property-name/);
  assert.match(scopeOf(t, 8, '->')!, /keyword.operator.arrow/);
  assert.match(scopeOf(t, 8, 'SQL')!, /string.unquoted.label/);
  assert.match(scopeOf(t, 10, 'def')!, /keyword.control.def/);
  assert.match(scopeOf(t, 10, 'service')!, /entity.name.function/);
  assert.match(scopeOf(t, 10, 'lang')!, /variable.parameter/);
  // the def body is normal code, and the file goes on after it
  assert.match(scopeOf(t, 11, '$id')!, /variable.other/);
  assert.match(scopeOf(t, 3, 'violet')!, /string.unquoted.value/);
});

test('settings, links and card dividers', async () => {
  const t = await tokens(
    [
      'legend: top-right',
      'footer: v1',
      'a [link: https://example.com/x?y=1]',
      '  link: https://example.com/orders',
      'api [card] {',
      '  ---',
      '  a -> b',
      '}',
    ].join('\n'),
  );
  assert.match(scopeOf(t, 0, 'legend')!, /setting/);
  assert.match(scopeOf(t, 1, 'footer')!, /setting/);
  assert.match(scopeOf(t, 2, 'https://example.com/x?y=1')!, /markup.underline.link/);
  assert.match(scopeOf(t, 3, 'https://example.com/orders')!, /markup.underline.link/);
  assert.match(scopeOf(t, 5, '---')!, /meta.separator/);
});

test('a panel body ends at a lone brace and keeps its own look', async () => {
  const t = await tokens(
    [
      'timeline roadmap "Roadmap" {',
      '  2025 Q1 [green]: Private beta',
      '    - 40 partners',
      '  12:30: deploy {not a block}',
      '}',
      'a -> b',
    ].join('\n'),
  );
  assert.match(scopeOf(t, 0, 'timeline')!, /keyword.control.panel/);
  assert.match(scopeOf(t, 1, '2025 Q1')!, /entity.name.tag/);
  assert.match(scopeOf(t, 2, '-')!, /punctuation.definition.list/);
  assert.match(scopeOf(t, 4, '}')!, /punctuation.section.block.end/);
  // back to normal after the body
  assert.match(scopeOf(t, 5, '->')!, /keyword.operator.arrow/);
  assert.ok(!t[5].some(([, s]) => s.includes('meta.embedded')));
});

test('a node body: card { … }', async () => {
  const t = await tokens(['api "API" [card] {', '  **Orders**', '}', 'api -> db'].join('\n'));
  assert.match(scopeOf(t, 1, '**Orders**')!, /markup.bold/);
  assert.match(scopeOf(t, 3, '->')!, /keyword.operator.arrow/);
});

test('every example in the repo tokenizes without leaking a block', async () => {
  const docs = new URL('../../../apps/docs/guide/', import.meta.url);
  const { readdirSync } = await import('node:fs');
  let n = 0;
  for (const f of readdirSync(docs).filter((x) => x.endsWith('.md'))) {
    const md = readFileSync(new URL(f, docs), 'utf8');
    for (const m of md.matchAll(/```yuhwa[^\n]*\n([\s\S]*?)```/g)) {
      const src = m[1] + '\nzz_end -> zz_end2';
      const t = await tokens(src);
      const last = t[t.length - 1];
      // the line after the example is plain code again: no open body or string leaks
      assert.ok(
        last.some(([x, s]) => x === '->' && /keyword.operator.arrow/.test(s)),
        `${f}: block leaks:\n${m[1]}`,
      );
      n++;
    }
  }
  assert.ok(n > 20, `only ${n} examples`);
});

test('setting values, inline marks, panel rows and layout blocks', async () => {
  const t = await tokens(
    [
      'title: Shop **v2.4** {green | live}',
      'legend: .svc Service | --> async',
      'service(orders, "Orders", lang: Kotlin)',
      'c [meta: 42s, today: 2025-01-20, frame: browser shop.example.com]',
      'git g {',
      '  commit "init" [tag: v0.1.0]',
      '  ✓ tests || {chip, green | 128}',
      '  q3: Fill-ins ~~old~~',
      '}',
      'layout {',
      '  b -> c via 340 224 exit bottom enter right',
      '}',
    ].join('\n'),
  );
  assert.match(scopeOf(t, 0, '**v2.4**')!, /markup.bold/);
  assert.match(scopeOf(t, 0, 'green')!, /support.constant.color/);
  assert.match(scopeOf(t, 0, 'live')!, /markup.other.span/);
  assert.match(scopeOf(t, 1, '.svc')!, /attribute-name.class/);
  assert.match(scopeOf(t, 1, '|')!, /punctuation.separator/);
  assert.match(scopeOf(t, 2, 'service')!, /entity.name.function.call/);
  assert.match(scopeOf(t, 2, 'lang')!, /variable.parameter/);
  assert.match(scopeOf(t, 3, '42s')!, /constant.numeric/);
  assert.match(scopeOf(t, 3, '2025-01-20')!, /constant.numeric.date/);
  assert.match(scopeOf(t, 3, 'shop.example.com')!, /constant.language/);
  assert.match(scopeOf(t, 5, 'commit')!, /keyword.other.row/);
  assert.match(scopeOf(t, 6, '||')!, /punctuation.separator.column/);
  assert.match(scopeOf(t, 6, '128')!, /markup.other.span/);
  assert.match(scopeOf(t, 6, 'chip')!, /property-name/);
  assert.equal(scopeOf(t, 7, '-'), undefined, 'a hyphen inside a word is not an arrow');
  assert.match(scopeOf(t, 7, '~~old~~')!, /strikethrough/);
  assert.match(scopeOf(t, 10, 'via')!, /keyword.other.layout/);
  assert.match(scopeOf(t, 10, '->')!, /keyword.operator.arrow/);
  assert.match(scopeOf(t, 11, '}')!, /punctuation.section.block.end/);
});

test('every setting is colored as one', async () => {
  const keys = [...KNOWN_SETTINGS];
  const t = await tokens(keys.map((k) => `${k}: x`).join('\n'));
  keys.forEach((k, i) => assert.match(scopeOf(t, i, k) ?? '', /setting/, k));
});

test('a brace in a label or a one-line layout opens no block', async () => {
  const t = await tokens(['a -> b: open {', 'c -> d', 'layout {}', 'e -> f'].join('\n'));
  assert.match(scopeOf(t, 0, 'open {')!, /string.unquoted.label/);
  assert.match(scopeOf(t, 2, 'layout')!, /keyword.control.layout/);
  for (const line of [1, 3]) {
    assert.match(scopeOf(t, line, '->')!, /keyword.operator.arrow/);
    assert.ok(!t[line].some(([, s]) => s.includes('meta.')), `line ${line} leaks a block`);
  }
});

test('labels end before trailing classes and props; quoted // is text; glued arrows', async () => {
  const t = await tokens(
    ['a -> b: label .hot [dashed]', 'title: "Shop // Admin" // note', 'a->b', 'Fill-ins'].join('\n'),
  );
  assert.match(scopeOf(t, 0, 'label')!, /string.unquoted.label/);
  assert.match(scopeOf(t, 0, '.hot')!, /attribute-name.class/);
  assert.match(scopeOf(t, 0, 'dashed')!, /constant.language/);
  assert.match(scopeOf(t, 1, 'Shop // Admin')!, /string.quoted.double/);
  assert.match(scopeOf(t, 1, '// note')!, /comment/);
  assert.match(scopeOf(t, 2, '->')!, /keyword.operator.arrow/);
  assert.equal(scopeOf(t, 3, '-'), undefined);
});

test('the grammars name exactly the registered panels', () => {
  const panels = [...PANELS.keys()].sort();
  const tm = read('syntaxes/yuhwa.tmLanguage.json').match(/\^\\\\s\*\((sequence\|[^)]*)\)/)![1];
  assert.deepEqual(tm.split('|').sort(), panels);
  const scm = readFileSync(new URL('../../zed/languages/yuhwa/highlights.scm', import.meta.url), 'utf8');
  const words = scm
    .match(/"group" "def"[^)]*/)![0]
    .match(/"[\w-]+"/g)!
    .map((w) => w.slice(1, -1));
  assert.deepEqual(
    words.filter((w) => !['group', 'def', 'theme', 'import', 'export', 'layout'].includes(w)).sort(),
    panels,
  );
});

test('variables are named as the parser reads them', async () => {
  const t = await tokens(['$x: 5', 'a: costs $$ and $brand-color'].join('\n'));
  assert.match(scopeOf(t, 0, '$x')!, /variable.other.constant.declaration/);
  assert.match(scopeOf(t, 1, '$$')!, /constant.character.escape/);
  // the parser stops a name at `-`: `$brand-color` is `$brand` then text
  assert.match(scopeOf(t, 1, '$brand')!, /variable.other.constant/);
  assert.ok(!t[1].some(([text]) => text.includes('$brand-')), 'the name runs past the hyphen');
});

test('export group, a bare panel and sequence messages are scoped', async () => {
  const t = await tokens(['export group g {', '}', 'sequence {', '  a -> b: hi', '}'].join('\n'));
  assert.match(scopeOf(t, 0, 'export')!, /keyword.control.export/);
  assert.match(scopeOf(t, 0, 'group')!, /keyword.control.group/);
  assert.match(scopeOf(t, 0, 'g')!, /entity.name.namespace/);
  assert.match(scopeOf(t, 2, 'sequence')!, /keyword.control.panel/);
  assert.match(scopeOf(t, 3, '->')!, /keyword.operator.arrow/);
  assert.match(scopeOf(t, 3, 'b')!, /entity.name/);
});

test('panel settings, message labels, layout sides and a commented theme line', async () => {
  const t = await tokens(
    [
      'export theme brand extends paper // the brand',
      'kanban {',
      '  counts: hide',
      '}',
      'sequence {',
      '  a -> b: hello there',
      '  note over a: hi',
      '}',
      'layout {',
      '  a -> b exit top enter left',
      '}',
    ].join('\n'),
  );
  assert.match(scopeOf(t, 0, 'extends')!, /keyword.control.extends/);
  assert.match(scopeOf(t, 0, 'brand')!, /entity.name.type/);
  assert.match(scopeOf(t, 2, 'counts')!, /support.type.property-name/);
  assert.match(scopeOf(t, 2, 'hide')!, /constant.language/);
  assert.match(scopeOf(t, 5, 'hello there')!, /string.unquoted.label/);
  assert.match(scopeOf(t, 6, 'hi')!, /string.unquoted.label/);
  assert.match(scopeOf(t, 9, 'top')!, /constant.language.side/);
  assert.match(scopeOf(t, 9, 'left')!, /constant.language.side/);
});

test('a theme names a color of its own: color NAME: VALUE', async () => {
  const toks = await tokens('theme brand extends paper\n  color brand: #f97316\n  accent: brand\n');
  assert.equal(scopeOf(toks, 1, 'color'), 'keyword.other.color.yuhwa');
  assert.equal(scopeOf(toks, 1, 'brand'), 'entity.name.type.color.yuhwa');
  assert.equal(scopeOf(toks, 1, '#f97316'), 'constant.other.color.rgb-value.yuhwa');
});
