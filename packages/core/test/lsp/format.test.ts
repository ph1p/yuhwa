import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { parse } from '../../src/index.ts';
import {
  format,
  diffEdits,
  applyChange,
  offsetAt,
  positionAt,
  newlineIndent,
  newlinePrefix,
  closeIndent,
  enterEdit,
  shiftLines,
  formatPage,
} from '../../src/lsp/format.ts';
import { YuhwaService } from '../../src/lsp/service.ts';

const root = new URL('../../../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');

/** every yuhwa source in the repo: fixtures, docs blocks, editor templates */
async function corpus(): Promise<[string, string][]> {
  const out: [string, string][] = [];
  for (const p of [
    'packages/core/test/fixtures/checkout.yu',
    'apps/docs/guide/shared/services.yu',
    'apps/docs/.vitepress/theme/overview.yu',
  ]) {
    if (existsSync(new URL(p, root))) {
      out.push([p, read(p)]);
    }
  }
  const guide = new URL('apps/docs/guide/', root);
  for (const f of readdirSync(guide).filter((x) => x.endsWith('.md'))) {
    const md = read(`apps/docs/guide/${f}`);
    let k = 0;
    // `file=` blocks are empty on purpose
    for (const m of md.matchAll(/^```yuhwa[^\n]*\n([\s\S]*?)^```/gm)) {
      if (m[1].trim()) {
        out.push([`${f}#${++k}`, m[1]]);
      }
    }
  }
  const tpl = new URL('apps/editor/src/templates.ts', root);
  if (existsSync(tpl)) {
    const { TEMPLATES } = (await import(tpl.href)) as {
      TEMPLATES: { name: string; source: string; files?: Record<string, string> }[];
    };
    for (const t of TEMPLATES) {
      out.push([t.name, t.source]);
      for (const [n, s] of Object.entries(t.files ?? {})) {
        out.push([`${t.name}/${n}`, s]);
      }
    }
  }
  return out;
}

/** what a source means, without line numbers */
function meaning(src: string) {
  const d = parse(src);
  const trim = (ls?: string[]) => ls?.map((l) => l.trimEnd()).join('\n');
  return JSON.stringify({
    settings: d.settings,
    classes: d.classes,
    nodes: [...d.nodes.values()].map((n) => [n.id, n.label, n.props, n.classes, n.group, trim(n.body)]),
    edges: d.edges.map((e) => [e.from, e.to, e.label, e.props]),
    groups: [...d.groups.values()].map((g) => [g.id, g.label, g.props, g.parent]),
    panels: d.panels.map((p) => [p.kind, p.id, p.props, trim(p.body), JSON.stringify(p.data)]),
    layout: d.layout,
    vars: d.vars,
    diagnostics: d.diagnostics.map((x) => x.message),
  });
}

test('format keeps the meaning of every example and is idempotent', async () => {
  const all = await corpus();
  assert.ok(all.length > 30, `only ${all.length} sources`);
  for (const [name, src] of all) {
    const once = format(src);
    assert.equal(meaning(once), meaning(src), name);
    assert.equal(format(once), once, `${name}: not idempotent`);
  }
});

test('the docs, examples and templates are formatted', async () => {
  for (const [name, src] of await corpus()) {
    assert.equal(format(src), src, name);
  }
});

test('braces in a label or value do not open a block', () => {
  const src = 'footer: yuhwa | {teal | v1.0} | 2026\na -> b: {x}\nc\n';
  assert.equal(format(src), src);
  assert.equal(format('graph TD\n    A --> B\n'), 'graph TD\n    A --> B\n', 'Mermaid stays as written');
});

test('format re-indents blocks and props, cleans whitespace', () => {
  const src = 'theme: midnight   \n\n\n\ngroup g {\n      a "A"\n          color: blue\n    b\n}\n   x\n\n';
  assert.equal(format(src), 'theme: midnight\n\ngroup g {\n  a "A"\n    color: blue\n  b\n}\nx\n');
  // an indented prop line stays a prop
  const props = 'a "A"\n      sub: one\nb "B"\n';
  assert.equal(format(props), 'a "A"\n  sub: one\nb "B"\n');
  assert.equal(meaning(format(props)), meaning(props));
});

test('format moves panel bodies whole and keeps their inner indentation', () => {
  const src = 'group g {\n      timeline t {\n         2025: a\n           - d\n         2026: b\n      }\n}\n';
  assert.equal(format(src), 'group g {\n  timeline t {\n    2025: a\n      - d\n    2026: b\n  }\n}\n');
  // blank lines inside a body stay
  const body = 'n "N" {\n    | a |\n\n\n    | b |\n}\n';
  assert.equal(format(body), 'n "N" {\n  | a |\n\n\n  | b |\n}\n');
});

test('format keeps CRLF and empty files', () => {
  assert.equal(format('a\r\n\r\n\r\nb'), 'a\r\n\r\nb\r\n');
  assert.equal(format('\n\n'), '');
});

test('the service returns one minimal edit', () => {
  const s = new YuhwaService();
  assert.deepEqual(s.format('a\n'), []);
  const src = 'group g {\n      a\n}\n';
  const [e] = s.format(src);
  assert.deepEqual(e.range, { start: { line: 1, character: 2 }, end: { line: 1, character: 6 } });
  assert.equal(e.newText, '');
});

test('diffEdits applied gives the target', () => {
  const pairs = [
    ['abc', 'abXc'],
    ['a\nb\nc', 'a\nc'],
    ['x', 'x\n'],
    ['', 'new'],
    ['old', ''],
    ['😀 a', '😀 b'],
  ];
  for (const [a, b] of pairs) {
    const edits = diffEdits(a, b);
    const out = edits.reduce((t, e) => applyChange(t, { range: e.range, text: e.newText }), a);
    assert.equal(out, b, JSON.stringify([a, b]));
  }
});

test('incremental changes apply in UTF-16 units', () => {
  let t = 'a 😀 b\nsecond';
  // 😀 is two code units: "b" starts at character 5
  assert.equal(offsetAt(t, { line: 0, character: 5 }), 5);
  t = applyChange(t, { range: { start: { line: 0, character: 5 }, end: { line: 0, character: 6 } }, text: 'c' });
  assert.equal(t, 'a 😀 c\nsecond');
  t = applyChange(t, { range: { start: { line: 1, character: 0 }, end: { line: 1, character: 6 } }, text: 'x\ny' });
  assert.equal(t, 'a 😀 c\nx\ny');
  // past the end of a line clamps to it
  assert.equal(offsetAt(t, { line: 0, character: 99 }), 6);
  assert.deepEqual(positionAt(t, t.length), { line: 2, character: 1 });
  // no range: the whole text
  assert.equal(applyChange(t, { text: 'new' }), 'new');
});

test('newlineIndent keeps the depth and steps in after an opening brace', () => {
  const src = 'mindmap m {\n  Root\n    Child [pink]\n}\n';
  const at = (s: string) => src.indexOf(s) + s.length;
  assert.equal(newlineIndent(src, at('mindmap m {')), '  ');
  assert.equal(newlineIndent(src, at('Root')), '  ');
  assert.equal(newlineIndent(src, at('Child [pink]')), '    ');
  assert.equal(newlineIndent('a { b }', 7), '');
  assert.equal(newlineIndent('a "{" // {', 10), '');
  assert.equal(newlineIndent('  group g { // x', 16), '    ');
});

test('closeIndent lines a closing brace up with its opener', () => {
  const src = '  group g {\n    a\n    b { x }\n    ';
  assert.equal(closeIndent(src, src.length), '  ');
  assert.equal(closeIndent('a\n  ', 4), '');
  // CRLF lines, the opener on the first line, and a brace nested one level
  const crlf = '\tg {\r\n  h { x }\r\n  ';
  assert.equal(closeIndent(crlf, crlf.length), '\t');
  const deep = 'g {\n  h {\n    x\n  }\n  ';
  assert.equal(closeIndent(deep, deep.length), '');
});

test('enterEdit keeps the depth, goes on with a bullet and ends an empty one', () => {
  // apply the edit, marking the caret with |
  const enter = (src: string) => {
    const at = src.indexOf('|');
    const text = src.replace('|', '');
    const e = enterEdit(text, at, at);
    const out = text.slice(0, e.start) + e.insert + text.slice(e.end);
    const caret = e.caret ?? e.start + e.insert.length;
    return out.slice(0, caret) + '|' + out.slice(caret);
  };
  assert.equal(enter('  a|'), '  a\n  |');
  assert.equal(enter('g {|'), 'g {\n  |');
  assert.equal(enter('mindmap m {\n  - a|'), 'mindmap m {\n  - a\n  - |');
  // Enter on an empty bullet drops it and keeps its indent
  assert.equal(enter('mindmap m {\n  - a\n  - |'), 'mindmap m {\n  - a\n  |');
  assert.equal(enter('  * |'), '  |');
  // `{|}` opens onto its own line, the caret on the indented line between
  assert.equal(enter('  g {|}'), '  g {\n    |\n  }');
  assert.equal(enter('g {|  }'), 'g {\n  |\n  }');
  // a selection is replaced
  const e = enterEdit('a bc', 1, 3);
  assert.deepEqual(e, { start: 1, end: 3, insert: '\n' });
});

test('onType re-indents after a newline and a closing brace', () => {
  const svc = new YuhwaService();
  const nl = 'mindmap m {\n  Root\n    Kid\n';
  assert.deepEqual(svc.onType(nl, { line: 3, character: 0 }, '\n'), [
    { range: { start: { line: 3, character: 0 }, end: { line: 3, character: 0 } }, newText: '    ' },
  ]);
  const close = 'group g {\n  a\n  }';
  assert.deepEqual(svc.onType(close, { line: 2, character: 3 }, '}'), [
    { range: { start: { line: 2, character: 0 }, end: { line: 2, character: 2 } }, newText: '' },
  ]);
  assert.deepEqual(svc.onType('group g {\n  a\n  b }', { line: 2, character: 5 }, '}'), []);
});

test('shiftLines indents the whole line wherever the caret is', () => {
  const src = 'mindmap m {\n  - Sprint\n  - Went well\n}';
  const mid = src.indexOf('Went') + 2;
  const r = shiftLines(src, mid, mid);
  assert.equal(r.text, 'mindmap m {\n  - Sprint\n    - Went well\n}');
  assert.equal(r.text.slice(r.from), 'nt well\n}');
  // Shift+Tab lifts it back, caret stays on the same character
  const back = shiftLines(r.text, r.from, r.to, true);
  assert.equal(back.text, src);
  assert.equal(back.from, mid);
  // an empty line gets an indent, a caret inside the indent clamps on outdent
  assert.deepEqual(shiftLines('a\n', 2, 2), { text: 'a\n  ', from: 4, to: 4 });
  assert.deepEqual(shiftLines('    x', 1, 1, true), { text: '  x', from: 0, to: 0 });
  assert.equal(shiftLines('x', 0, 0, true).text, 'x');
});

test('shiftLines shifts every selected line and keeps the selection on them', () => {
  const src = 'a\n\nb\nc\n';
  // a, blank, b selected; the selection ends at the start of c, which stays put
  const r = shiftLines(src, 0, src.indexOf('c'));
  assert.equal(r.text, '  a\n\n  b\nc\n');
  assert.equal(r.text.slice(r.from, r.to), '  a\n\n  b\n');
  const back = shiftLines(r.text, r.from, r.to, true);
  assert.equal(back.text, src);
  assert.equal(back.text.slice(back.from, back.to), 'a\n\nb\n');
});

test('newlinePrefix continues an outline bullet', () => {
  const src = 'mindmap m {\n  - Sprint\n    * went well [green]\n    -\n}\n';
  const at = (s: string) => src.indexOf(s) + s.length;
  assert.equal(newlinePrefix(src, at('- Sprint')), '  - ');
  assert.equal(newlinePrefix(src, at('went well [green]')), '    * ');
  assert.equal(newlinePrefix(src, at('    -')), '    ');
  assert.equal(newlinePrefix('- a {', 5), '  ');
  assert.equal(newlinePrefix('a -> b', 6), '');
  assert.equal(newlinePrefix('**bold**', 8), '');
});

test('onType continues a bullet once', () => {
  const svc = new YuhwaService();
  const edit = (line: number, end: number, newText: string) => [
    { range: { start: { line, character: 0 }, end: { line, character: end } }, newText },
  ];
  assert.deepEqual(svc.onType('m {\n  - a\n', { line: 2, character: 0 }, '\n'), edit(2, 0, '  - '));
  assert.deepEqual(svc.onType('m {\n  - a\n  - ', { line: 2, character: 4 }, '\n'), []);
  assert.deepEqual(svc.onType('m {\n  - a\n- ', { line: 2, character: 2 }, '\n'), edit(2, 2, '  - '));
});

test('formatPage formats yuhwa blocks and leaves the rest of the page alone', () => {
  const md = [
    '# Title',
    '',
    '```yuhwa',
    'group g {',
    'a -> b',
    '}',
    '```',
    '',
    '- item',
    '  ```yu',
    '  group h {',
    '  c',
    '  }',
    '  ```',
    '',
    '<!--yuhwa',
    '   x -> y',
    '-->',
    '',
    '```yuhwa no-render',
    'group g {',
    'a',
    '}',
    '```',
    '',
    '```yuhwa',
    '{ "nodes": [] }',
    '```',
    '',
    '```js',
    'let  a',
    '```',
  ].join('\n');
  const out = formatPage(md).text;
  assert.match(out, /```yuhwa\ngroup g \{\n  a -> b\n\}\n```/);
  assert.match(out, /  ```yu\n  group h \{\n    c\n  \}\n  ```/);
  assert.match(out, /<!--yuhwa\nx -> y\n-->/);
  // no-render, JSON and other languages stay as written
  assert.match(out, /no-render\ngroup g \{\na\n\}/);
  assert.match(out, /\{ "nodes": \[\] \}/);
  assert.match(out, /let  a/);
  assert.equal(formatPage(out).text, out);
  // CRLF is kept
  const crlf = '```yuhwa\r\n  a -> b\r\n```\r\n';
  assert.equal(formatPage(crlf).text, '```yuhwa\r\na -> b\r\n```\r\n');
  // reports the blocks it changed
  const two = '```yuhwa\na\n```\n\n```yuhwa\n c\n```\n';
  assert.deepEqual(
    formatPage(two).changed.map((b) => b.index),
    [1],
  );
  const svc = new YuhwaService();
  assert.equal(svc.formatPage(out).length, 0);
  assert.ok(svc.formatPage(md).length > 0);
});
