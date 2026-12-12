import { test } from 'node:test';
import assert from 'node:assert/strict';
import { YuhwaService, SEMANTIC_LEGEND } from '../../src/lsp/service.ts';
import { pathToUri, uriToPath } from '../../src/lsp/uri.ts';

const SRC = `theme: midnight
direction: right

.svc [color: blue]

group backend "Backend" {
  api "API" .svc
  db "Database" [shape: cylinder]
}

user -> api: request
api -> db
api [colr: red]

layout {
  api at 10 20
  api -> db via 5 5
}
`;

const at = (src: string, needle: string, offset = 0) => {
  const i = src.indexOf(needle);
  assert.ok(i >= 0, `"${needle}" not in source`);
  const before = src.slice(0, i + offset).split('\n');
  return { line: before.length - 1, character: before[before.length - 1].length };
};
const labels = (items: { label: string }[]) => items.map((i) => i.label);
const svc = () => new YuhwaService();

test('diagnostics point at the quoted word and offer a fix', () => {
  const s = svc();
  const ds = s.diagnostics(SRC, '/main.yu');
  const d = ds.find((x) => String(x.message).includes('colr'));
  assert.ok(d, JSON.stringify(ds));
  assert.equal(d.severity, 2);
  assert.deepEqual(d.range.start, at(SRC, 'colr'));
  const [fix] = s.fixes(SRC, [d]);
  assert.equal(fix.title, 'Change "colr" to "color"');
  assert.equal(fix.edits[0].newText, 'color');
});

test('lint findings are hints, unused definitions fade', () => {
  const ds = svc().diagnostics('$x: 1\na -> b\na -> b\n', '/main.yu');
  const unused = ds.find((d) => String(d.message).includes('$x'));
  assert.equal(unused?.severity, 4);
  assert.deepEqual(unused?.tags, [1]);
  const dup = ds.find((d) => String(d.message).includes('already drawn'));
  assert.equal(dup?.range.start.line, 2);
  assert.equal(dup?.tags, undefined);
});

test('completes node ids at line start, settings and keywords at top level', () => {
  const src = SRC + 'a';
  const items = labels(svc().completion(src, { line: src.split('\n').length - 1, character: 1 }));
  for (const x of ['api', 'db', 'user', 'theme', 'group', 'layout']) {
    assert.ok(items.includes(x), x);
  }
});

test('completes panel ids as edge ends', () => {
  const src = 'api "API"\nchart sales "Sales" {\n  a: 1\n}\napi -> s';
  const last = src.split('\n').length - 1;
  assert.ok(labels(svc().completion(src, { line: last, character: 8 })).includes('sales'));
  const start = src + '\ns';
  assert.ok(labels(svc().completion(start, { line: last + 1, character: 1 })).includes('sales'));
});

test('completes setting values', () => {
  const src = 'theme: ';
  assert.ok(labels(svc().completion(src, { line: 0, character: 7 })).includes('midnight'));
});

test('completes prop keys and values inside brackets', () => {
  const keys = labels(svc().completion('a [', { line: 0, character: 3 }));
  assert.ok(keys.includes('shape') && keys.includes('color') && !keys.includes('tone'));
  const vals = labels(svc().completion('a [shape: ', { line: 0, character: 10 }));
  assert.ok(vals.includes('cylinder'));
  const edge = labels(svc().completion('a -> b: [', { line: 0, character: 9 }));
  assert.ok(edge.includes('head'), edge.join());
  const align = labels(svc().completion('b\na [align: ', { line: 1, character: 10 }));
  assert.ok(align.includes('left') && align.includes('b'), align.join());
  const merge = labels(svc().completion('a [merge: ', { line: 0, character: 10 }));
  assert.ok(merge.includes('in') && merge.includes('both'), merge.join());
});

test('completes classes after a dot and nodes after an arrow', () => {
  const src = SRC + 'x .';
  const line = src.split('\n').length - 1;
  assert.deepEqual(labels(svc().completion(src, { line, character: 3 })), ['svc']);
  const src2 = SRC + 'user -> ';
  assert.ok(labels(svc().completion(src2, { line, character: 8 })).includes('db'));
});

test('no completion inside an edge label', () => {
  const src = 'a -> b: hello w';
  assert.deepEqual(svc().completion(src, { line: 0, character: 15 }), []);
});

test('layout completions', () => {
  const src = 'a -> b\nlayout {\n  a \n}\n';
  assert.ok(labels(svc().completion(src, { line: 2, character: 4 })).includes('at'));
  const src2 = 'a -> b\nlayout {\n  a -> b exit \n}\n';
  assert.ok(labels(svc().completion(src2, { line: 2, character: 14 })).includes('top'));
  const src3 = 'a -> b\ngroup g "G" {\n  c\n}\nlayout {\n  \n}\n';
  assert.ok(labels(svc().completion(src3, { line: 5, character: 2 })).includes('align'));
  const side = labels(svc().completion(src3.replace('  \n}', '  align \n}'), { line: 5, character: 8 }));
  assert.ok(['left', 'right', 'top'].every((x) => side.includes(x)));
  const ids = labels(svc().completion(src3.replace('  \n}', '  align left: a, \n}'), { line: 5, character: 17 }));
  assert.ok(ids.includes('g') && !ids.includes('left'));
});

test('hover describes nodes, classes and settings', () => {
  const s = svc();
  const h = s.hover(SRC, at(SRC, 'api ->'), '/main.yu');
  assert.match((h!.contents as { value: string }).value, /\*\*node\*\* `api` "API"/);
  const c = s.hover(SRC, at(SRC, '.svc [', 1), '/main.yu');
  assert.match((c!.contents as { value: string }).value, /class.*(color: )?blue/s);
  const t = s.hover(SRC, at(SRC, 'theme'), '/main.yu');
  assert.match((t!.contents as { value: string }).value, /setting/);
});

test('definition and references find every mention', () => {
  const s = svc();
  const def = s.definition(SRC, at(SRC, 'api -> db'));
  assert.deepEqual(def!.range.start, at(SRC, 'api "API"'));
  const refs = s.references(SRC, at(SRC, 'api -> db'));
  // declaration, two edges, the props line, two layout lines
  assert.equal(refs.length, 6, JSON.stringify(refs));
});

test('rename touches ids, edges and layout but not labels', () => {
  const r = svc().rename(SRC, at(SRC, 'api -> db'), 'gateway');
  assert.ok(Array.isArray(r));
  const lines = SRC.split('\n');
  for (const e of [...r].sort(
    (a, b) => b.range.start.line - a.range.start.line || b.range.start.character - a.range.start.character,
  )) {
    const l = lines[e.range.start.line];
    lines[e.range.start.line] = l.slice(0, e.range.start.character) + e.newText + l.slice(e.range.end.character);
  }
  const out = lines.join('\n');
  assert.match(out, /gateway "API"/);
  assert.match(out, /user -> gateway: request/);
  assert.match(out, /gateway -> db via/);
  assert.ok(!/\bapi\b/.test(out.replace('"API"', '')), out);
});

test('rename refuses bad names and clashes', () => {
  const s = svc();
  assert.deepEqual(s.rename(SRC, at(SRC, 'api -> db'), 'db'), { error: '"db" already exists' });
  assert.ok('error' in (s.rename(SRC, at(SRC, 'api -> db'), 'a b') as object));
  assert.ok('error' in s.prepareRename(SRC, at(SRC, 'request')));
});

test('rename a class', () => {
  const r = svc().rename(SRC, at(SRC, '.svc [', 1), 'service');
  assert.ok(Array.isArray(r) && r.length === 2 && r.every((e) => e.newText === '.service'));
});

test('symbols nest nodes in their group', () => {
  const syms = svc().symbols(SRC);
  const g = syms.find((s) => s.name === 'backend');
  assert.deepEqual(
    g?.children?.map((c) => c.name),
    ['api', 'db'],
  );
  assert.ok(syms.some((s) => s.name === 'theme'));
  assert.ok(syms.some((s) => s.name === 'layout'));
});

test('folding covers blocks', () => {
  const f = svc().folding(SRC);
  assert.ok(f.some((r) => r.startLine === 5));
  assert.ok(f.some((r) => r.startLine === 14));
});

test('imports: diagnostics, definition and path completion', () => {
  const files: Record<string, string> = { '/lib/shared.yu': 'cache "Cache"\n' };
  const s = new YuhwaService({ resolve: (p) => files[p], files: () => Object.keys(files) });
  const src = 'import "./lib/shared.yu"\napi -> cache\n';
  assert.deepEqual(s.diagnostics(src, '/main.yu'), []);
  const def = s.definition(src, { line: 0, character: 10 }, '/main.yu');
  assert.equal(def?.file, '/lib/shared.yu');
  assert.ok('error' in s.prepareRename(src, { line: 1, character: 8 }, '/main.yu'));
  const items = s.completion('import "', { line: 0, character: 8 }, '/main.yu');
  assert.deepEqual(labels(items), ['./lib/shared.yu']);
  const missing = s.diagnostics('import "./nope.yu"\n', '/main.yu');
  assert.equal(missing.length, 1);
});

const tokens = (src: string) => {
  const { data } = new YuhwaService().semanticTokens(src);
  const lines = src.split('\n');
  const got: string[] = [];
  for (let i = 0, l = 0, c = 0; i < data.length; i += 5) {
    l += data[i];
    c = data[i] ? data[i + 1] : c + data[i + 1];
    got.push(
      `${lines[l].slice(c, c + data[i + 2])}:${SEMANTIC_LEGEND.tokenTypes[data[i + 3]]}${data[i + 4] ? '*' : ''}`,
    );
  }
  return got;
};

test('semantic tokens: names, keys, values, labels and comments', () => {
  const got = tokens(
    'theme: paper // t\n.svc [fill: #fff, link: https://x.y]\ngroup g {\n  a .svc\n}\na -> b: two words\n',
  );
  assert.deepEqual(got, [
    'theme:property',
    'paper:enumMember',
    '// t:comment',
    '.svc:class*',
    'fill:property',
    '#fff:number',
    'link:property',
    'https://x.y:enumMember',
    'group:keyword',
    'g:namespace*',
    'a:variable*',
    '.svc:class',
    'a:variable',
    '->:operator',
    'b:variable',
    'two:string',
    'words:string',
  ]);
});

test('semantic tokens: a setting whose value holds an arrow is still a key', () => {
  const got = tokens('.svc [blue]\nlegend: .svc Service | --> async\n');
  assert.ok(got.includes('legend:property'), got.join(' '));
  assert.ok(got.includes('-->:operator'), got.join(' '));
});

test('semantic tokens: extends, themes, variables, dates and layout sides', () => {
  const got = tokens(
    'theme brand extends midnight\n.svc [blue]\n.hot extends .svc\n$db: postgres\ntoday: 2025-01-20\nlink: https://x.y\nnode-fill: #fff\na -> b\nlayout {\n  a -> b exit top enter left\n}\n',
  );
  for (const t of [
    'theme:keyword',
    'brand:type*',
    'extends:keyword',
    'midnight:type',
    '.hot:class*',
    '.svc:class',
    '$db:variable*',
    'postgres:enumMember',
    '2025-01-20:number',
    'https://x.y:enumMember',
    '#fff:number',
    'exit:keyword',
    'top:enumMember',
    'enter:keyword',
    'left:enumMember',
  ]) {
    assert.ok(got.includes(t), `missing ${t} in ${got.join(' ')}`);
  }
});

test('semantic tokens color panel bodies', () => {
  const got = tokens(
    'git g {\n  commit "init" [tag: v1]\n  branch feature/login  // b\n}\nsequence s {\n  a -> b: hi\n  --- part ---\n}\ntimeline t {\n  Jan [blue]: Design\n}\n',
  );
  for (const t of [
    'commit:keyword',
    '"init":string',
    'tag:property',
    'branch:keyword',
    'feature/login:variable',
    '// b:comment',
    'a:variable',
    '->:operator',
    'hi:string',
    'part:string',
    'Jan:property',
    'blue:enumMember',
    'Design:string',
  ]) {
    assert.ok(got.includes(t), `missing ${t} in ${got.join(' ')}`);
  }
});

test('semantic tokens: a panel with listed keywords keeps free text as text', () => {
  const got = tokens(
    'kanban b {\n  Doing\n    API v2 [ticket: MER-12]\n      needs the new auth flow\n}\nstorymap m {\n  release MVP\n  activity Sign up\n}\n',
  );
  for (const word of ['needs', 'Doing', 'API']) {
    assert.ok(!got.includes(`${word}:keyword`), `${word} is a keyword in ${got.join(' ')}`);
  }
  assert.ok(got.includes('ticket:property'), got.join(' '));
  assert.ok(got.includes('release:keyword'), got.join(' '));
  assert.ok(got.includes('activity:keyword'), got.join(' '));
});

test('class definitions: extends and the classes to build on', () => {
  const src = '.svc [bold]\n.store [red]\n.primary extends ';
  const bases = labels(svc().completion(src, { line: 2, character: 17 }));
  assert.deepEqual(bases.sort(), ['.store', '.svc']);
  assert.deepEqual(labels(svc().completion('.svc [bold]\n.primary ', { line: 1, character: 9 })), ['extends']);
});

test('theme definitions: keys, values and custom names', () => {
  const block = 'theme brand\n  \n';
  const keys = labels(svc().completion(block, { line: 1, character: 2 }));
  assert.ok(keys.includes('node-fill') && !keys.includes('base'), keys.join());
  const base = labels(svc().completion('theme brand extends ', { line: 0, character: 20 }));
  assert.ok(base.includes('midnight') && !base.includes('brand'), base.join());
  const word = labels(svc().completion('export theme brand ', { line: 0, character: 19 }));
  assert.deepEqual(word, ['extends']);
  const nested = labels(svc().completion('theme brand\ngroup g {\n  \n}\n', { line: 3, character: 2 }));
  assert.ok(!nested.includes('node-fill'), nested.join());
  // indented under a theme written without braces
  const indented = labels(svc().completion('theme brand extends paper\n  ', { line: 1, character: 2 }));
  assert.ok(indented.includes('node-fill') && !indented.includes('shape'), indented.join());
  // `export theme: x` is the setting, not a theme definition
  const setting = labels(svc().completion('export theme: sepia\n  ', { line: 1, character: 2 }));
  assert.ok(!setting.includes('node-fill'), setting.join());
  const value = labels(svc().completion('export theme brand\n  mode: ', { line: 1, character: 8 }));
  assert.deepEqual(value.sort(), ['dark', 'light']);
  const inline = labels(svc().completion('theme brand [', { line: 0, character: 13 }));
  assert.ok(inline.includes('accent'), inline.join());
  const src = 'theme brand [accent: red]\ntheme: ';
  assert.ok(labels(svc().completion(src, { line: 1, character: 7 })).includes('brand'));
  const panel = 'theme brand [accent: red]\nchart c {\n  theme: \n  a: 1\n}\n';
  assert.ok(labels(svc().completion(panel, { line: 2, character: 9 })).includes('brand'));
});

test('typed panel options complete by type', () => {
  const done = (src: string) => labels(svc().completion(`${src}] {\n}`, { line: 0, character: src.length })).sort();
  assert.ok(done('files t [folder-color: ').includes('teal'));
  assert.deepEqual(done('files t [chevrons: '), ['false', 'true']);
  assert.deepEqual(done('files t [depth: '), []);
});

test('completes style span keys and values inside label text', () => {
  const end = (src: string) => ({ line: 0, character: src.length });
  const keys = 'a "{font-s';
  assert.ok(labels(svc().completion(keys, end(keys))).includes('font-size'));
  assert.ok(labels(svc().completion(keys, end(keys))).includes('italic'));
  const val = 'a "x {font-size: 18, text-color: ';
  assert.ok(labels(svc().completion(val, end(val))).includes('red'));
  const weight = 'a "{font-weight: ';
  assert.ok(labels(svc().completion(weight, end(weight))).includes('700'));
  const body = 'chart c {\n  "{bo';
  assert.ok(labels(svc().completion(body, { line: 1, character: 6 })).includes('bold'));
  const node = 'group g {';
  assert.ok(!labels(svc().completion(node, end(node))).includes('size'));
});

test('hover explains a style span', () => {
  const src = 'a "{font-size: 18, red | big}"';
  const h = svc().hover(src, at(src, 'size'));
  assert.match(JSON.stringify(h?.contents), /style span.*font-size: 18, red/);
  assert.equal(svc().hover('a "{nope | x}"', { line: 0, character: 5 }), null);
});

test('windows file URIs become slash paths that imports resolve against', () => {
  const main = uriToPath('file:///C:/w/main.yu', true);
  const lib = uriToPath('file:///c%3A/w/lib.yu', true);
  assert.equal(main, 'C:/w/main.yu');
  // VS Code sends the drive lower-cased with an escaped colon
  assert.equal(lib, 'c:/w/lib.yu');
  assert.equal(pathToUri(main, true), 'file:///C:/w/main.yu');
  assert.equal(uriToPath('file:///a/b.yu', false), '/a/b.yu');
  const libPath = 'C:/w/lib.yu';
  const s = new YuhwaService({ resolve: (p) => (p === libPath ? 'a\n' : undefined), files: () => [main, libPath] });
  assert.deepEqual(s.diagnostics('import "./lib.yu"\na\n', main), []);
  assert.equal(s.definition('import "./lib.yu"\n', { line: 0, character: 9 }, main)?.file, libPath);
  assert.ok(s.completion('import ""\n', { line: 0, character: 8 }, main).some((c) => c.label === './lib.yu'));
});

test('hover on an indented key line under a declaration describes a prop', () => {
  const s = new YuhwaService();
  const first = (text: string, line: number, character: number) =>
    (s.hover(text, { line, character })?.contents as { value: string } | undefined)?.value.split('\n')[0];
  assert.match(first('a\n  shape: cylinder\n', 1, 4)!, /^\*\*prop\*\* `shape`/);
  assert.match(first('a\n  color: red\n', 1, 4)!, /^\*\*prop\*\* `color`/);
  assert.match(first('a -> b\n  head: open\n', 1, 4)!, /^\*\*prop\*\* `head`/);
  // nothing above to continue, or a closed block in between: still a setting
  assert.equal(first('  theme: dark\na\n', 0, 4), '**setting** `theme` · whole diagram');
  assert.equal(first('g {\n  a\n}\n  theme: dark\n', 3, 4), '**setting** `theme` · whole diagram');
});

test('hover on a panel prop describes it for the panel, not for a node', () => {
  const s = new YuhwaService();
  const at = (text: string, key: string) => {
    const before = text.slice(0, text.indexOf(key) + 1).split('\n');
    const position = { line: before.length - 1, character: before.at(-1)!.length };
    return (s.hover(text, position)?.contents as { value: string } | undefined)?.value;
  };
  const src = 'timeline {\n  edge-color: red\n  frame: false\n  direction: down\n  theme: dark\n}\n';
  assert.match(at(src, 'edge-color')!, /^\*\*prop\*\* `edge-color`: a color name/);
  assert.match(at(src, 'frame')!, /^\*\*prop\*\* `frame`: `true` draws the box/);
  assert.equal(
    at(src, 'direction'),
    '**prop** `direction`: run left to right (default) or top to bottom; one of: right, down',
  );
  assert.equal(at(src, 'theme'), '**prop** `theme`: a theme name');
  // the panel's options are not node props
  assert.equal(at('a [direction: down]\n', 'direction'), undefined);
});

test('diagnostics point at the quoted word itself, not a longer word or the node id', () => {
  const s = new YuhwaService();
  const word = (src: string) => {
    const d = s.diagnostics(src)[0];
    return [d.range.start.character, src.slice(d.range.start.character, d.range.end.character)];
  };
  assert.deepEqual(word('red [shape: red]\n'), [12, 'red']);
  assert.deepEqual(word('shape [shap: box]\n'), [7, 'shap']);
  // the quick fix edits the prop, not the `shap` inside the id `shape`
  const src = 'shape [shap: box]\n';
  const [fix] = s.fixes(src, s.diagnostics(src));
  assert.equal(fix.edits[0].range.start.character, 7);
});

test('rename and references include placement props', () => {
  const s = new YuhwaService();
  const src = 'a\nb [below: a]\nc\n  right-of: a\nd [color: red, left-of: a]\ne [sub: "x, below: a"]\n';
  const edits = s.rename(src, { line: 0, character: 0 }, 'zz');
  assert.ok(Array.isArray(edits));
  assert.deepEqual(
    edits.map((e) => [e.range.start.line, e.range.start.character]),
    [
      [0, 0],
      [1, 10],
      [3, 12],
      [4, 24],
    ],
  );
  assert.equal(s.references(src, { line: 0, character: 0 })?.length, 4);
});

test('completion on an indented line under a declaration offers its props', () => {
  const s = new YuhwaService();
  const labels = (text: string, line: number, character: number) =>
    s.completion(text, { line, character }).map((c) => c.label);
  const node = labels('a\n  \n', 1, 2);
  assert.ok(node.includes('shape') && !node.includes('theme'));
  const edge = labels('a -> b\n  \n', 1, 2);
  assert.ok(edge.includes('head') && !edge.includes('shape'));
  // with nothing above to continue, an indented line is still a setting
  assert.ok(labels('  theme: \n', 0, 9).includes('midnight'));
  assert.ok(labels('a\n  shape: \n', 1, 9).includes('cylinder'));
});

test('export-prefixed statements complete props like their plain form', () => {
  const s = new YuhwaService();
  const labels = (text: string) => {
    const line = text.split('\n')[0];
    return s.completion(text, { line: 0, character: line.indexOf('[') + 1 }).map((c) => c.label);
  };
  for (const src of ['group g []\n', '.c []\n', 'theme t []\n', 'timeline t {\n}\n']) {
    assert.deepEqual(labels(`export ${src}`), labels(src), src);
  }
  assert.ok(labels('export theme t []\n').includes('accent'));
});

test('rename refuses statement keywords and panel names', () => {
  const s = new YuhwaService();
  for (const name of ['group', 'export', 'theme', 'timeline']) {
    assert.deepEqual(s.rename('a [color: red]\na -> b\n', { line: 0, character: 0 }, name), {
      error: `"${name}" is a keyword`,
    });
  }
  assert.ok(Array.isArray(s.rename('a\n', { line: 0, character: 0 }, 'groups')));
});

test('analysis grows linearly with the number of nodes', () => {
  const text = (n: number) => Array.from({ length: n }, (_, i) => `n${i}`).join('\n') + '\n';
  const [small, large] = [text(2000), text(16000)];
  const time = (src: string) => {
    const t = performance.now();
    new YuhwaService().hover(src, { line: 0, character: 0 });
    return performance.now() - t;
  };
  time(small); // warm up
  // 8x the nodes: about 8x the time when linear, about 64x when quadratic.
  // Best of interleaved rounds, so a busy machine (parallel test files)
  // slowing one round does not decide it.
  let ratio = Infinity;
  for (let k = 0; k < 5 && ratio >= 30; k++) {
    ratio = Math.min(ratio, time(large) / time(small));
  }
  assert.ok(ratio < 30, `8x the nodes took ${ratio.toFixed(1)}x as long`);
});

test('CRLF line endings give the same ranges as LF', () => {
  const s = new YuhwaService();
  const lf = 'import "./li\ntitle: x // c\ntimeline t {\n  2020: x // y\n}\n';
  const crlf = lf.replace(/\n/g, '\r\n');
  assert.deepEqual(s.diagnostics(crlf), s.diagnostics(lf));
  assert.deepEqual(s.semanticTokens(crlf), s.semanticTokens(lf));
});

test('hover explains panel options and the frame size', () => {
  const s = new YuhwaService();
  const at = (text: string, key: string) => {
    const before = text.slice(0, text.indexOf(key) + 1).split('\n');
    const position = { line: before.length - 1, character: before.at(-1)!.length };
    return (s.hover(text, position)?.contents as { value: string } | undefined)?.value;
  };
  const src = 'files t {\n  marks: dot\n  width: 400\n  a\n}\n';
  assert.match(at(src, 'marks')!, /git status column/);
  assert.match(at(src, 'marks')!, /letter/);
  assert.match(at(src, 'width')!, /smallest width of the panel's frame/);
});

test('groups complete gap and padding, and hover explains padding', () => {
  const src = 'group g "G" [';
  const keys = labels(svc().completion(src, { line: 0, character: src.length }));
  assert.ok(keys.includes('gap') && keys.includes('padding'), keys.join());
  const pad = 'group g "G" [padding: 8 16] {\n  a\n}\n';
  const h = svc().hover(pad, at(pad, 'padding'));
  assert.match(JSON.stringify(h?.contents), /1 to 4 numbers like CSS/);
});

test('hover on a spacing setting says what it spaces and what a group overrides', () => {
  const v = (svc().hover('rank-gap: 64\na\n', { line: 0, character: 2 })!.contents as { value: string }).value;
  assert.match(v, /whole diagram/);
  assert.match(v, /between columns/);
  assert.match(v, /group's `gap`/);
});

test('completes the lanes setting and the lane group prop', () => {
  const s = svc();
  assert.ok(labels(s.completion('lan', { line: 0, character: 3 })).includes('lanes'));
  assert.deepEqual(labels(s.completion('lanes: ', { line: 0, character: 7 })).sort(), ['false', 'true']);
  const group = labels(s.completion('group a "A" [', { line: 0, character: 13 }));
  assert.ok(group.includes('lane'), group.join());
});

test('theme colors: the color line, its values, hover and the names in use', () => {
  const block = 'theme brand extends paper\n  color brand: #f97316\n  \n';
  assert.ok(labels(svc().completion(block, { line: 2, character: 2 })).includes('color'));
  const copy = labels(svc().completion('theme brand\n  color ink: ', { line: 1, character: 13 }));
  assert.ok(copy.includes('slate'), copy.join());
  const src = `${block}a [color: `;
  const named = labels(svc().completion(src, { line: 3, character: 10 }));
  assert.ok(named.includes('brand') && named.includes('red'), named.join());
  const accent = labels(svc().completion(`${block}  accent: `, { line: 3, character: 10 }));
  assert.ok(accent.includes('brand'), accent.join());
  const text = (src: string, needle: string) =>
    (svc().hover(src, at(src, needle), '/main.yu')!.contents as { value: string }).value;
  assert.match(text(block, 'brand:'), /theme color/);
  assert.match(text('theme t\n  accent: red\n', 'accent'), /theme key/);
  assert.deepEqual(tokens('theme t\n  color brand: #f97316\n').slice(2), [
    'color:keyword',
    'brand:type*',
    '#f97316:number',
  ]);
});

test('defaults: a project config’s themes, classes and vars are known in every file', () => {
  const src = 'theme: brand\na "$who" .svc\n';
  assert.ok(svc().diagnostics(src, '/p/a.yu').length > 0);
  const service = new YuhwaService({
    defaults: () => ({
      vars: { who: 'Ada' },
      classes: { svc: { fill: 'blue' } },
      themes: { brand: { base: 'midnight' } },
    }),
  });
  assert.deepEqual(service.diagnostics(src, '/p/a.yu'), []);
});
