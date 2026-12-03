import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import {
  render,
  use,
  unuse,
  registry,
  perPass,
  parse,
  THEMES,
  THEME_NAMES,
  PLAIN_THEMES,
  type YuhwaPlugin,
} from '../src/index.ts';
import { PANELS, STATEMENTS, KNOWN_SETTINGS } from '../src/core/parse.ts';
import { SHAPE_KINDS } from '../src/core/extend.ts';
import { NODE_PROPS } from '../src/core/lint.ts';
import { chart } from '../src/plugins/chart.ts';
import { serve } from '../src/cli/server.ts';

const errors = (r: ReturnType<typeof render>) => r.diagnostics.filter((d) => d.severity === 'error');
const boom = () => {
  throw new Error('boom');
};

// every test plugin is named `t-…` and removed again
afterEach(() => {
  for (const p of registry.plugins.filter((p) => p.name.startsWith('t-'))) {
    unuse(p.name);
  }
});

describe('unclosed panels', () => {
  for (const kind of ['sequence', 'timeline', 'chart', 'git', 'mindmap', 'gantt', 'quadrant', 'kanban', 'treeview']) {
    test(`${kind} at the end of the file is parsed, not dropped`, () => {
      const r = render(`${kind} p "P" {\n  a`);
      assert.ok(r.svg.startsWith('<svg'));
      assert.ok(r.diagnostics.some((d) => /never closed|missing|unclosed|\}/i.test(d.message)));
      assert.ok(r.diagram.panels.some((p) => p.id === 'p'));
    });
  }
});

describe('a throwing plugin becomes an error diagnostic', () => {
  const failsWith = (src: string, what: RegExp) => {
    const r = render(src);
    assert.ok(r.svg.startsWith('<svg'), 'still renders');
    assert.ok(
      errors(r).some((d) => /plugin "t-/.test(d.message) && what.test(d.message)),
      JSON.stringify(r.diagnostics),
    );
  };

  test('statement', () => {
    use({ name: 't-stmt', statements: [{ keyword: 'explode', parse: boom }] });
    failsWith('explode now\na -> b', /boom/);
  });

  test('panel parse, measure and render', () => {
    for (const stage of ['parse', 'measure', 'render'] as const) {
      const kind = {
        name: `boom${stage}`,
        parse: () => ({}),
        measure: () => ({ w: 10, h: 10 }),
        render: () => '',
        [stage]: boom,
      };
      use({ name: `t-panel-${stage}`, panels: [kind] });
      failsWith(`boom${stage} p {\n  x\n}`, new RegExp(stage));
    }
  });

  test('a panel whose parse threw is marked failed and not asked again', () => {
    let calls = 0;
    const count = () => (calls++, { w: 10, h: 10 });
    use({ name: 't-failed', panels: [{ name: 'flop', parse: boom, measure: count, render: () => (calls++, '') }] });
    const r = render('a -> b\nflop p {\n  x\n}');
    assert.equal(r.diagram.panels[0].failed, true);
    assert.equal(calls, 0);
    const e = errors(r).find((d) => /flop panel failed to parse/.test(d.message));
    assert.equal(e?.line, 2, 'on the panel header');
    assert.match(e!.message, /^plugin "t-failed": /);
  });

  test('a statement error lands on its line', () => {
    use({ name: 't-stmt-line', statements: [{ keyword: 'explode', parse: boom }] });
    const e = errors(render('a -> b\nexplode now')).find((d) => /explode failed: boom/.test(d.message));
    assert.equal(e?.line, 2);
  });

  test('row', () => {
    use({
      name: 't-row',
      rows: [
        { kind: 'zap', parse: (l) => (l.startsWith('zap') ? { kind: 'zap' } : null), measure: boom, render: boom },
      ],
    });
    failsWith('a "A" {\n  zap\n}', /boom/);
  });

  test('transform, afterLayout and postRender', () => {
    use({ name: 't-tx', transform: boom });
    failsWith('a -> b', /transform/);
    unuse('t-tx');
    use({ name: 't-after', afterLayout: boom });
    failsWith('a -> b', /afterLayout/);
    unuse('t-after');
    use({ name: 't-post', postRender: boom });
    const r = render('a -> b');
    assert.ok(r.svg.includes('</svg>'), 'keeps the svg it was given');
    assert.ok(errors(r).some((d) => /postRender/.test(d.message)));
  });

  test('decoration, frame, shape and marker', () => {
    use({
      name: 't-deco',
      settings: ['zap'],
      decorations: [{ name: 'zap', setting: 'zap', measure: boom, render: boom }],
    });
    failsWith('zap: yes\na -> b', /boom/);
    use({ name: 't-frame', frames: [{ name: 'zapframe', inset: boom, render: boom }] });
    failsWith('a [frame: zapframe]', /boom/);
    use({ name: 't-shape', shapes: [{ name: 'zapshape', path: boom }] });
    failsWith('a [shape: zapshape]', /boom/);
    use({ name: 't-marker', markers: [{ name: 'zapmark', render: boom }] });
    failsWith('a -> b: [head: zapmark]', /boom/);
  });

  test('the same failure is reported once', () => {
    use({ name: 't-shape', shapes: [{ name: 'zapshape', path: boom }] });
    const r = render('a [shape: zapshape]\nb [shape: zapshape]\nc [shape: zapshape]');
    assert.equal(errors(r).filter((d) => /zapshape|boom/.test(d.message)).length, 1);
  });
});

describe('unuse', () => {
  test('a plugin theme goes before the light/dark pairs, and unuse takes it back', () => {
    const names = [...THEME_NAMES];
    const plain = [...PLAIN_THEMES];
    use({ name: 't-theme', themes: [{ ...THEMES.paper, name: 'tpaper' }] });
    assert.deepEqual(PLAIN_THEMES, [...plain, 'tpaper']);
    assert.deepEqual(THEME_NAMES, [...plain, 'tpaper', 'auto']);
    assert.equal(unuse('t-theme'), true);
    assert.deepEqual(THEME_NAMES, names);
    assert.deepEqual(PLAIN_THEMES, plain);
  });

  test('restores every table the plugin extended', () => {
    const before = {
      panels: PANELS.size,
      statements: STATEMENTS.size,
      shapes: SHAPE_KINDS.size,
      settings: KNOWN_SETTINGS.size,
      props: NODE_PROPS.length,
      plugins: registry.plugins.length,
    };
    use({
      name: 't-all',
      panels: [{ name: 'tpanel', parse: () => ({}), measure: () => ({ w: 1, h: 1 }), render: () => '' }],
      statements: [{ keyword: 'tstmt', parse: () => {} }],
      shapes: [{ name: 'tshape', path: () => 'M0 0' }],
      settings: ['tsetting'],
      props: { node: ['tprop'] },
    });
    assert.equal(PANELS.size, before.panels + 1);
    assert.equal(unuse('t-all'), true);
    assert.deepEqual(
      {
        panels: PANELS.size,
        statements: STATEMENTS.size,
        shapes: SHAPE_KINDS.size,
        settings: KNOWN_SETTINGS.size,
        props: NODE_PROPS.length,
        plugins: registry.plugins.length,
      },
      before,
    );
    assert.equal(unuse('t-all'), false);
    // the built-ins still work
    assert.deepEqual(errors(render('chart c {\n  a: 1\n}')), []);
  });

  test('a replaced built-in comes back', () => {
    const chart = PANELS.get('chart');
    const warn = console.warn;
    console.warn = () => {};
    try {
      use({
        name: 't-chart',
        panels: [{ name: 'chart', parse: () => ({}), measure: () => ({ w: 1, h: 1 }), render: () => '' }],
      });
    } finally {
      console.warn = warn;
    }
    assert.notEqual(PANELS.get('chart')?.render, chart?.render);
    unuse('t-chart');
    assert.equal(PANELS.get('chart')?.name, 'chart');
    assert.ok(render('chart c {\n  a: 1\n}').svg.includes('a'));
  });
});

test('replacing another plugin’s panel warns', () => {
  const seen: string[] = [];
  const warn = console.warn;
  console.warn = (m: string) => seen.push(m);
  try {
    use({
      name: 't-seq',
      panels: [{ name: 'sequence', parse: () => ({}), measure: () => ({ w: 1, h: 1 }), render: () => '' }],
    });
  } finally {
    console.warn = warn;
  }
  assert.ok(
    seen.some((m) => /sequence/.test(m) && /t-seq/.test(m)),
    seen.join('\n'),
  );
});

test('replacing another plugin’s decoration warns', () => {
  const seen: string[] = [];
  const warn = console.warn;
  console.warn = (m: string) => seen.push(m);
  try {
    use({
      name: 't-foot',
      decorations: [{ name: 'footer', setting: 'footer', measure: () => null, render: () => '' }],
    });
  } finally {
    console.warn = warn;
  }
  assert.ok(
    seen.some((m) => /decoration "footer"/.test(m) && /t-foot/.test(m)),
    seen.join('\n'),
  );
});

test('a row with a known kind replaces it instead of adding a second', () => {
  const row = { kind: 'tdup', parse: () => null, measure: () => ({ w: 0, h: 0 }), render: () => '' };
  use({ name: 't-row1', rows: [row] });
  const warn = console.warn;
  console.warn = () => {};
  try {
    use({ name: 't-row2', rows: [{ ...row }] });
  } finally {
    console.warn = warn;
  }
  assert.equal(registry.rows.filter((r) => r.kind === 'tdup').length, 1);
});

test('transforms run once, also with imports', () => {
  let runs = 0;
  use({ name: 't-count', transform: () => void runs++ });
  parse('import "lib.yu"\na -> b', { resolve: () => 'x -> y' });
  assert.equal(runs, 1);
});

test('a decoration gets the diagram padding, also 0', () => {
  let pad = -1;
  use({
    name: 't-pad',
    settings: ['tdeco'],
    decorations: [
      {
        name: 'tdeco',
        setting: 'tdeco',
        measure: () => ({ top: 10 }),
        render: (_v, _a, _t, ctx) => {
          pad = ctx.pad;
          return '';
        },
      },
    ],
  });
  render('padding: 0\ntdeco: on\na');
  assert.equal(pad, 0);
});

test('perPass keeps undefined data apart from a missing entry', () => {
  let calls = 0;
  const get = perPass((_d: undefined) => ++calls);
  const ctx = {} as Parameters<typeof get>[1];
  get(undefined, ctx);
  get(undefined, ctx);
  assert.equal(calls, 1);
});

test('the render service answers a POST whose render throws, and keeps running', async () => {
  use({
    name: 't-crash',
    postRender: () => {
      throw new Error('boom');
    },
  });
  const server = serve(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const { port } = server.address() as { port: number };
  const post = (body: string) =>
    new Promise<number>((ok, fail) => {
      const req = request({ port, host: '127.0.0.1', method: 'POST', path: '/svg' }, (res) => {
        res.resume();
        res.on('end', () => ok(res.statusCode ?? 0));
      });
      req.on('error', fail);
      req.end(body);
    });
  const stderr = process.stderr.write;
  process.stderr.write = () => true;
  try {
    assert.equal(await post('a -> b'), 200);
    assert.equal(await post('a -> b'), 200);
  } finally {
    process.stderr.write = stderr;
    server.close();
  }
});

const _typecheck: YuhwaPlugin = { name: 't-type' };
void _typecheck;

test('panel aliases come from the registered kinds', () => {
  const msg = (src: string) =>
    parse(src)
      .diagnostics.map((d) => d.message)
      .join('\n');
  assert.match(msg('pie p {\n  a: 1\n}\n'), /write "chart p \[type: pie\] \{"/);
  assert.match(msg('fishbone f {\n}\n'), /write "ishikawa f \{"/);
  use({
    name: 't-alias',
    panels: [
      { name: 't-box', aliases: { boxy: '[big]' }, parse: () => 0, measure: () => ({ w: 1, h: 1 }), render: () => '' },
    ],
  });
  assert.match(msg('boxy b {\n}\n'), /write "t-box b \[big\] \{"/);
  unuse('t-alias');
  assert.doesNotMatch(msg('boxy b {\n}\n'), /write "t-box/);
  // an alias of a kind nobody registered suggests nothing
  unuse('chart');
  try {
    assert.doesNotMatch(msg('pie p {\n  a: 1\n}\n'), /write "chart/);
  } finally {
    use(chart);
  }
});
