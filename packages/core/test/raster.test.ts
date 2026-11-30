import assert from 'node:assert/strict';
import test from 'node:test';
import { embedFonts, loadFonts, inUnicodeRange, parseFontFaces, svgFamilies } from '../src/raster.ts';
import { render } from '../src/index.ts';

test('svgFamilies reads font-family attributes and styles, unquoted and lower-cased', () => {
  const svg = `<svg><text font-family="Inter, &quot;Fira Code&quot;, sans-serif">a</text><style>.x{font-family: 'JetBrains Mono', monospace}</style></svg>`;
  assert.deepEqual([...svgFamilies(svg)].sort(), ['fira code', 'inter', 'jetbrains mono', 'monospace', 'sans-serif']);
});

test('inUnicodeRange handles spans, single points and ? wildcards', () => {
  const latin = new Set([0x41]);
  assert.ok(inUnicodeRange(undefined, latin));
  assert.ok(inUnicodeRange('U+0000-00FF, U+0131', latin));
  assert.ok(!inUnicodeRange('U+0400-045F', latin));
  assert.ok(inUnicodeRange('U+00??', latin));
  assert.ok(inUnicodeRange('U+0131', new Set([0x131])));
});

test('parseFontFaces resolves the first url() against the stylesheet', () => {
  const css = `@font-face { font-family: 'Inter'; font-weight: 100 900; src: local("Inter"), url(./inter.woff2) format('woff2'); unicode-range: U+0000-00FF; }
  @font-face { font-family: NoUrl; src: local(NoUrl); }`;
  assert.deepEqual(parseFontFaces(css, 'https://cdn.test/css/fonts.css'), [
    {
      family: 'Inter',
      url: 'https://cdn.test/css/inter.woff2',
      weight: '100 900',
      style: undefined,
      unicodeRange: 'U+0000-00FF',
    },
  ]);
});

test('embedFonts inlines the fonts the diagram names, skips the rest and failed fetches', async (t) => {
  const svg = render('font: Inter\na -> b').svg;
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    url.includes('missing') ? new Response('', { status: 404 }) : new Response(new Uint8Array([1, 2, 3])),
  );
  const out = await embedFonts(svg, [
    { family: 'Inter', url: 'https://cdn.test/inter.woff2', weight: '400' },
    { family: 'Inter', url: 'https://cdn.test/missing.woff2', weight: '700' },
    { family: 'Lobster', url: 'https://cdn.test/lobster.woff2' },
    { family: 'Inter', url: 'https://cdn.test/inter-cyrillic.woff2', unicodeRange: 'U+0400-045F' },
  ]);
  const style = out.match(/<style>(@font-face.*?)<\/style>/)?.[1] ?? '';
  assert.equal(style.match(/@font-face/g)?.length, 1);
  assert.match(style, /font-family:"Inter";src:url\(data:[^)]*;base64,AQID\);font-weight:400;/);
  assert.match(out, /^<svg\b[^>]*><style>@font-face/);
  assert.equal(await embedFonts(svg, []), svg);
});

test('embedFonts reads text after nested tspans when matching unicode-range', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array([1])));
  const svg = '<svg><text font-family="Inter">a<tspan>b</tspan>Ж</text></svg>';
  const out = await embedFonts(svg, [
    { family: 'Inter', url: 'https://cdn.test/cyr.woff2', unicodeRange: 'U+0400-045F' },
  ]);
  assert.match(out, /unicode-range:U\+0400-045F/);
});

test('embedFonts embeds only the weights and styles the diagram uses, matched like CSS', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array([1])));
  const face = (weight: string, style?: string) => ({
    family: 'Inter',
    url: `https://cdn.test/${weight.replace(' ', '-')}${style ?? ''}.woff2`,
    weight,
    style,
  });
  const faces = [face('300'), face('400'), face('700'), face('900'), face('400', 'italic')];
  const urls = async (svg: string, list = faces) =>
    [...(await embedFonts(svg, list)).matchAll(/font-weight:([^;]+);(?:font-style:(\w+))?/g)].map(
      (m) => m[1] + (m[2] ? ' ' + m[2] : ''),
    );
  const text = (attrs: string) => `<svg><text font-family="Inter" ${attrs}>a</text></svg>`;
  // 400 always; 650 rounds up to 700
  assert.deepEqual(await urls(text('font-weight="650"')), ['400', '700']);
  // 450 looks up to 500 first, then down: 400
  assert.deepEqual(await urls(text('font-weight="450"')), ['400']);
  // 200 looks down first, finds none, then up: 300
  assert.deepEqual(await urls(text('font-weight="200"')), ['300', '400']);
  assert.deepEqual(await urls(text('font-style="italic"')), ['400', '400 italic']);
  // a variable font covers every weight in its range
  assert.deepEqual(await urls(text('font-weight="650"'), [face('100 900')]), ['100 900']);
});

test('loadFonts loads the missing faces the SVG uses and reports whether one arrived', async (t) => {
  const loaded = new Set(['normal 400 16px "inter"']);
  const asked: string[] = [];
  const fonts = {
    check: (spec: string) => loaded.has(spec) || !spec.includes('inter'),
    load: async (spec: string) => (asked.push(spec), loaded.add(spec), [{}]),
  };
  const g = globalThis as any;
  const saved = g.document;
  g.document = { fonts };
  t.after(() => (g.document = saved));
  const svg = '<svg><text font-family="Inter, sans-serif" font-weight="650">a</text></svg>';
  assert.equal(await loadFonts(svg), true);
  assert.deepEqual(asked, ['normal 650 16px "inter"']);
  assert.equal(await loadFonts(svg), false);
});

test('embedFonts declares a file shared by several weights once, over their range', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array([1])));
  const url = 'https://cdn.test/roboto-variable.woff2';
  const svg = '<svg><text font-family="Roboto" font-weight="750">a</text></svg>';
  const out = await embedFonts(svg, [
    { family: 'Roboto', url, weight: '400' },
    { family: 'Roboto', url, weight: '500' },
    { family: 'Roboto', url, weight: '900' },
  ]);
  assert.equal(out.match(/@font-face/g)?.length, 1);
  assert.match(out, /font-weight:400 900;/);
});

test('svgDataUri and svgFromDataUri round-trip; other URIs give undefined', async () => {
  const { svgDataUri, svgFromDataUri } = await import('../src/svg-uri.ts');
  const svg = '<svg><text>a & "b" #1 %</text></svg>';
  assert.equal(svgFromDataUri(svgDataUri(svg)), svg);
  assert.equal(svgFromDataUri('data:image/png;base64,AA'), undefined);
});
