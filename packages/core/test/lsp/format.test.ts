import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { parse } from '../../src/index.ts';
import { format, diffEdits, applyChange, offsetAt, positionAt } from '../../src/lsp/format.ts';
import { YuhwaService } from '../../src/lsp/service.ts';

const root = new URL('../../../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');

/** every yuhwa source in the repo: fixtures, docs blocks, editor templates */
async function corpus(): Promise<[string, string][]> {
  const out: [string, string][] = [];
  for (const p of [
    'packages/core/test/fixtures/checkout.yuhwa',
    'apps/docs/guide/shared/services.yuhwa',
    'apps/docs/.vitepress/theme/overview.yuhwa',
  ])
    if (existsSync(new URL(p, root))) out.push([p, read(p)]);
  for (const f of readdirSync(new URL('examples/', root)).filter((x) => x.endsWith('.yuhwa')))
    out.push([`examples/${f}`, read(`examples/${f}`)]);
  const guide = new URL('apps/docs/guide/', root);
  for (const f of readdirSync(guide).filter((x) => x.endsWith('.md'))) {
    const md = read(`apps/docs/guide/${f}`);
    let k = 0;
    for (const m of md.matchAll(/^```yuhwa[^\n]*\n([\s\S]*?)^```/gm)) out.push([`${f}#${++k}`, m[1]]);
  }
  const tpl = new URL('apps/editor/src/templates.ts', root);
  if (existsSync(tpl)) {
    const { TEMPLATES } = (await import(tpl.href)) as {
      TEMPLATES: { name: string; source: string; files?: Record<string, string> }[];
    };
    for (const t of TEMPLATES) {
      out.push([t.name, t.source]);
      for (const [n, s] of Object.entries(t.files ?? {})) out.push([`${t.name}/${n}`, s]);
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
  for (const [name, src] of await corpus()) assert.equal(format(src), src, name);
});

test('braces in a label or value do not open a block', () => {
  const src = 'footer: yuhwa | {teal: v1.0} | 2026\na -> b: {x}\nc\n';
  assert.equal(format(src), src);
  assert.equal(format('graph TD\n    A --> B\n'), 'graph TD\n    A --> B\n', 'Mermaid stays as written');
});

test('format re-indents blocks and props, cleans whitespace', () => {
  const src = 'theme: midnight   \n\n\n\ngroup g {\n      a "A"\n          tone: blue\n    b\n}\n   x\n\n';
  assert.equal(format(src), 'theme: midnight\n\ngroup g {\n  a "A"\n    tone: blue\n  b\n}\nx\n');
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
