import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import MarkdownIt from 'markdown-it';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import { compile } from '@mdx-js/mdx';
import yuhwaMarkdownIt from '../src/integrations/markdown-it.ts';
import remarkYuhwa from '../src/integrations/remark.ts';
import remarkYuhwaVocs, { codeLangs } from '../src/integrations/vocs.ts';
import yuhwaVite from '../src/integrations/vite.ts';
import { use, unuse } from '../src/index.ts';
import { renderFigure } from '../src/integrations/figure.ts';

const doc = '# Hi\n\n```yuhwa\na -> b\n```\n\n```yuhwa no-render\nbroken ->\n```\n';

test('markdown-it: renders fences, keeps no-render as code', () => {
  const html = new MarkdownIt().use(yuhwaMarkdownIt).render(doc);
  assert.match(html, /<figure class="yuhwa" data-yuhwa>/);
  assert.match(html, /<img src="data:image\/svg\+xml,[^"]+" alt="diagram" class="yuhwa-svg yuhwa-light"/);
  assert.match(html, /yuhwa-dark/);
  assert.match(html, /<code class="language-text">broken -&gt;/);
});

test('markdown-it: preserves async fallback renderers without making diagrams async', async () => {
  const pending = Promise.resolve('<pre>fallback</pre>');
  const md: Parameters<typeof yuhwaMarkdownIt>[0] = {
    renderer: { rules: { fence: () => pending } },
  };
  yuhwaMarkdownIt(md);
  const fence = md.renderer.rules.fence!;
  const renderFence = (info: string) => fence([{ info, content: 'a -> b', map: null }], 0, {}, {}, {});

  assert.equal(renderFence('js'), pending);
  assert.equal(renderFence('yuhwa no-render'), pending);
  assert.match(String(renderFence('yuhwa')), /<figure class="yuhwa"/);
  assert.equal(await pending, '<pre>fallback</pre>');
});

test('markdown-it and remark: ```yu renders too; no-render goes out as sourceLang', () => {
  const md = '```yu\na -> b\n```\n\n```yu no-render\nbroken ->\n```\n';
  const html = new MarkdownIt().use(yuhwaMarkdownIt).render(md);
  assert.match(html, /<figure class="yuhwa" data-yuhwa>/);
  assert.match(html, /<code class="language-text">broken -&gt;/);
  const own = new MarkdownIt().use(yuhwaMarkdownIt, { sourceLang: 'yuhwa' }).render(md);
  assert.match(own, /<code class="language-yuhwa">broken -&gt;/);
  const out = String(
    unified()
      .use(remarkParse)
      .use(remarkYuhwa)
      .use(remarkRehype)
      .use(rehypeStringify)
      .processSync('```yu\na -> b\n```\n'),
  );
  assert.match(out, /<figure class="yuhwa"/);
});

test('markdown-it: inline svg, single theme, media mode', () => {
  const md = new MarkdownIt().use(yuhwaMarkdownIt, { output: 'svg', darkTheme: false });
  const html = md.render('```yuhwa\na -> b\n```');
  assert.match(html, /<div class="yuhwa-svg"><svg /);
  assert.doesNotMatch(html, /yuhwa-dark/);
  const pic = new MarkdownIt().use(yuhwaMarkdownIt, { darkMode: 'media' }).render('```yuhwa\na -> b\n```');
  assert.match(pic, /<picture><source media="\(prefers-color-scheme: dark\)" srcset="data:/);
});

test('markdown-it: errors fail the build, or show with strict: false', () => {
  assert.throws(
    () => new MarkdownIt().use(yuhwaMarkdownIt).render('x\n\n```yuhwa\na -> \n```'),
    /yuhwa block at markdown:3/,
  );
  const html = new MarkdownIt().use(yuhwaMarkdownIt, { strict: false }).render('```yuhwa\na -> \n```');
  assert.match(html, /<pre class="yuhwa-error">/);
});

test('markdown-it: imports resolve against env.path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-'));
  writeFileSync(join(dir, 'shared.yu'), '.svc [color: blue]\ndb "Shared DB"\n');
  const html = new MarkdownIt()
    .use(yuhwaMarkdownIt)
    .render('```yuhwa\nimport "./shared.yu"\napi .svc -> db\n```', { path: join(dir, 'page.md') });
  assert.match(decodeURIComponent(html), /Shared DB/);
});

test('remark: html pipeline', async () => {
  const out = String(
    await unified().use(remarkParse).use(remarkYuhwa).use(remarkRehype).use(rehypeStringify).process(doc),
  );
  assert.match(out, /<figure class="yuhwa" data-yuhwa=""><img src="data:image\/svg\+xml,/);
  assert.match(out, /<code class="language-text">broken -/);
});

test('remark: MDX compiles without raw HTML', async () => {
  const js = String(await compile(doc, { remarkPlugins: [[remarkYuhwa, { darkTheme: false }]] }));
  assert.match(js, /_components\.figure|"figure"/);
  assert.match(js, /data:image\/svg\+xml/);
});

test('remark: title becomes alt, own theme renders one image', () => {
  const { html } = renderFigure('title: Shop\ntheme: midnight\na -> b');
  assert.match(html, /alt="Shop"/);
  assert.equal(html.match(/<img/g)?.length, 1);
});

test('vite: .yu modules export svg strings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-'));
  const file = join(dir, 'a.yu');
  writeFileSync(file, 'title: A\na -> b\n');
  const watched: string[] = [];
  const ctx = {
    addWatchFile: (f: string) => watched.push(f),
    error: (m: string): never => {
      throw new Error(m);
    },
  };
  const code = yuhwaVite().load.call(ctx, file)!;
  assert.match(code, /^export default "<svg/);
  assert.match(code, /export const title = "A"/);
  assert.equal(yuhwaVite().load.call(ctx, join(dir, 'a.ts')), null);
  writeFileSync(file, 'a -> \n');
  assert.throws(() => yuhwaVite().load.call(ctx, file), /yuhwa block at/);
});

test('ironmark: renders fences before parsing, skips no-render and nested fences', async () => {
  const { renderFences, default: yuhwaIronmark } = await import('../src/integrations/ironmark.ts');
  const md = renderFences(doc + '\n````md\n```yuhwa\nx\n```\n````\n');
  assert.equal(md.match(/<figure class="yuhwa"/g)?.length, 1);
  assert.match(md, /\n\n<figure[^\n]*<\/figure>\n\n/);
  assert.match(md, /<img [^>]*\/>/);
  assert.match(md, /```yuhwa no-render\nbroken ->/);
  assert.match(md, /````md\n```yuhwa\nx\n```\n````/);
  const plugin = yuhwaIronmark();
  assert.equal(
    plugin.transform.call(
      {
        error: (m: string) => {
          throw new Error(m);
        },
      },
      doc,
      '/x.js',
    ),
    null,
  );
  assert.throws(
    () =>
      plugin.transform.call(
        {
          error: (m: string) => {
            throw new Error(m);
          },
        },
        '```yuhwa\nWeb Server -> db\n```\n',
        '/p.mdx?v=1',
      ),
    /p\.mdx:1/,
  );
});

test('ironmark: .mdx gets JSX attribute names', async () => {
  const { renderFences } = await import('../src/integrations/ironmark.ts');
  const mdx = renderFences('```yuhwa\na -> b\n```\n', { darkMode: 'media' }, 'p.mdx');
  assert.match(mdx, /<figure className="yuhwa"/);
  assert.match(mdx, /srcSet="data:/);
  assert.doesNotMatch(mdx, / class="| srcset="/);
});

/** a docs tree: pages/page.md next to diagrams/ with an import inside it */
function site() {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-'));
  mkdirSync(join(dir, 'pages'));
  mkdirSync(join(dir, 'diagrams'));
  writeFileSync(join(dir, 'diagrams/shared.yu'), 'db "Shared DB"\n');
  writeFileSync(join(dir, 'diagrams/arch.yu'), 'title: Arch\nimport "./shared.yu"\napi -> db\n');
  writeFileSync(join(dir, 'diagrams/old.yuhwa'), 'old "Old Ext"\n');
  writeFileSync(join(dir, 'diagrams/notes.txt'), 'secret\n');
  return { dir, page: join(dir, 'pages/page.md') };
}
const text = (html: string) => decodeURIComponent(html);

test('file=: markdown-it renders the file, imports resolve against it', () => {
  const { page } = site();
  const md = new MarkdownIt().use(yuhwaMarkdownIt);
  const html = md.render('```yuhwa file="../diagrams/arch.yu"\n```\n', { path: page });
  assert.match(html, /alt="Arch"/);
  assert.match(text(html), /Shared DB/);
  assert.match(text(md.render("```yuhwa file='../diagrams/old.yuhwa'\n```\n", { path: page })), /Old Ext/);
});

test('file=: remark and ironmark resolve against the markdown file', async () => {
  const { page } = site();
  const out = String(
    await unified()
      .use(remarkParse)
      .use(remarkYuhwa)
      .use(remarkRehype)
      .use(rehypeStringify)
      .process({ path: page, value: '```yuhwa file=../diagrams/arch.yu\n```\n' }),
  );
  assert.match(text(out), /Shared DB/);
  const { renderFences } = await import('../src/integrations/ironmark.ts');
  assert.match(text(renderFences('```yuhwa file="../diagrams/arch.yu"\n```\n', {}, page)), /Shared DB/);
});

/** what Vocs does before the user's remark plugins: a fence in a language without a grammar becomes plaintext */
const vocsCodeTitle = () => (tree: unknown) => {
  const walk = (node: { type?: string; lang?: string | null; meta?: string | null; children?: unknown[] }) => {
    if (node.type === 'code' && node.lang && !['js', 'plaintext'].includes(node.lang)) {
      node.meta = node.lang;
      node.lang = 'plaintext';
    }
    node.children?.forEach((child) => walk(child as typeof node));
  };
  walk(tree as Parameters<typeof walk>[0]);
};

test('vocs: renders the renamed fences and reads their fence line back', async () => {
  const { page } = site();
  const value =
    '```yuhwa file="../diagrams/arch.yu" zoom\n```\n\n```yu\na -> b\n```\n\n```yuhwa no-render\nbroken ->\n```\n\n```js\nx\n```\n';
  const out = String(
    await unified()
      .use(remarkParse)
      .use(vocsCodeTitle)
      .use(remarkYuhwaVocs)
      .use(remarkRehype)
      .use(rehypeStringify)
      .process({ path: page, value }),
  );
  assert.equal(out.match(/<figure class="yuhwa"/g)?.length, 2);
  assert.match(text(out), /Shared DB/);
  assert.match(out, /data-zoom/);
  assert.match(out, /<code class="language-plaintext">broken ->/);
  assert.match(out, /<code class="language-js">x/);
});

test('vocs: the Markdown copies keep their fences', () => {
  const processor = unified().use(remarkParse).use(remarkYuhwaVocs);
  const tree = processor.runSync(processor.parse('```yuhwa\na -> b\n```\n'), { value: '```yuhwa\na -> b\n```\n' });
  assert.deepEqual(
    (tree as unknown as { children: { type: string; lang?: string }[] }).children.map(({ type, lang }) => ({
      type,
      lang,
    })),
    [{ type: 'code', lang: 'yuhwa' }],
  );
});

test('vocs: codeLangs lists the page languages without yuhwa', () => {
  const { dir } = site();
  mkdirSync(join(dir, 'pages/guide'));
  writeFileSync(join(dir, 'pages/guide/a.mdx'), '```yuhwa\na\n```\n\n```Python\nx\n```\n```yu\nb\n```\n');
  const langs = codeLangs({ pagesDir: join(dir, 'pages') });
  assert.ok(langs.includes('python'));
  assert.ok(langs.includes('plaintext'));
  assert.ok(!langs.includes('yuhwa') && !langs.includes('yu'));
  assert.ok(codeLangs({ pagesDir: join(dir, 'missing') }).includes('ts'));
});

test('watch: every integration reports the diagram files a page read', async () => {
  const { dir, page } = site();
  const arch = join(dir, 'diagrams/arch.yu');
  const shared = join(dir, 'diagrams/shared.yu');
  const missing = join(dir, 'diagrams/later.yu');
  const block = '```yuhwa file=../diagrams/arch.yu\n```\n\n```yuhwa\nimport "../diagrams/later.yu"\na\n```\n';
  const md = new MarkdownIt().use(yuhwaMarkdownIt, { strict: false });
  // VitePress watches env.includes
  const vitepress = { path: page, includes: [] as string[] };
  md.render(block, vitepress);
  assert.deepEqual([...new Set(vitepress.includes)].sort(), [arch, missing, shared].sort());
  // VuePress turns env.importedFiles into page dependencies
  const vuepress: { filePath: string; importedFiles?: string[] } = { filePath: page };
  md.render(block, vuepress);
  assert.deepEqual([...new Set(vuepress.importedFiles)].sort(), [arch, missing, shared].sort());
  // other hosts get nothing added
  const eleventy: Record<string, unknown> = { page: { inputPath: page } };
  md.render(block, eleventy);
  assert.deepEqual(Object.keys(eleventy), ['page']);

  // remark records the page for the Astro dev watcher
  const { pagesUsing, onTrack } = await import('../src/integrations/node.ts');
  const tracked: string[][] = [];
  const stop = onTrack((files) => tracked.push(files));
  await unified()
    .use(remarkParse)
    .use(remarkYuhwa, { strict: false })
    .use(remarkRehype)
    .use(rehypeStringify)
    .process({ path: page, value: block });
  stop();
  assert.deepEqual(pagesUsing(shared), [page]);
  assert.deepEqual(tracked.at(-1)?.sort(), [arch, missing, shared].sort());
  // a re-render without the blocks drops the page
  await unified()
    .use(remarkParse)
    .use(remarkYuhwa)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process({ path: page, value: 'x' });
  assert.deepEqual(pagesUsing(shared), []);

  // the Astro dev server reports the pages of a changed diagram file as changed
  const { default: astro } = await import('../src/integrations/astro.ts');
  type Plugin = { configureServer: (s: unknown) => void };
  let vite: Plugin[] = [];
  astro().hooks['astro:config:setup']({
    command: 'dev',
    updateConfig: (c) => c.vite && (vite = c.vite.plugins as Plugin[]),
    injectScript: () => {},
  });
  const on: Record<string, (f: string) => void> = {};
  const emitted: string[] = [];
  const watched: string[] = [];
  vite[0].configureServer({
    watcher: {
      on: (e: string, fn: (f: string) => void) => (on[e] = fn),
      add: (files: string[]) => watched.push(...files),
      emit: (_: string, f: string) => emitted.push(f),
    },
  });
  await unified()
    .use(remarkParse)
    .use(remarkYuhwa)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process({ path: page, value: block.split('\n\n')[0] });
  assert.ok(watched.includes(shared));
  on.change(shared);
  on.change(join(dir, 'diagrams/old.yuhwa'));
  assert.deepEqual(emitted, [page]);

  // ironmark asks Vite to watch them
  const { default: yuhwaIronmark } = await import('../src/integrations/ironmark.ts');
  const added: string[] = [];
  yuhwaIronmark().transform.call(
    {
      addWatchFile: (f: string) => added.push(f),
      error: (m: string) => {
        throw new Error(m);
      },
    },
    block.split('\n\n')[0],
    page,
  );
  assert.deepEqual(added.sort(), [arch, shared].sort());
});

test('file=: a missing or non-diagram file fails like a broken diagram', () => {
  const { page } = site();
  const md = new MarkdownIt().use(yuhwaMarkdownIt);
  assert.throws(
    () => md.render('x\n\n```yuhwa file="../diagrams/nope.yu"\n```\n', { path: page }),
    /yuhwa block at .*page\.md:3:\n {2}file="..\/diagrams\/nope.yu" not found \(.*diagrams\/nope.yu\)/,
  );
  assert.throws(
    () => md.render('```yuhwa file="../diagrams/notes.txt"\n```\n', { path: page }),
    /must be a .yu or .yuhwa file/,
  );
  const soft = new MarkdownIt().use(yuhwaMarkdownIt, { strict: false });
  assert.match(
    soft.render('```yuhwa file="nope.yu"\n```\n', { path: page }),
    /<pre class="yuhwa-error">[^<]*not found/,
  );
  // errors inside the file name the file
  writeFileSync(join(dirname(page), 'bad.yu'), 'a -> \n');
  assert.throws(
    () => md.render('```yuhwa file="bad.yu"\n```\n', { path: page }),
    /page\.md:1 \(.*bad\.yu\):\n {2}line 1/,
  );
});

test('file=: a body next to file= is ignored with a warning', (t) => {
  const { page } = site();
  const warn = t.mock.method(console, 'warn', () => {});
  const html = new MarkdownIt()
    .use(yuhwaMarkdownIt)
    .render('```yuhwa file="../diagrams/arch.yu"\nx -> y\n```\n', { path: page });
  assert.match(html, /alt="Arch"/);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /the block's own text is ignored/);
});

test('file=: root confines files and imports, and anchors /paths', () => {
  const { dir, page } = site();
  const md = (root: string) => new MarkdownIt().use(yuhwaMarkdownIt, { root });
  // /path resolves against the root, also without a markdown path
  assert.match(text(md(dir).render('```yuhwa file="/diagrams/arch.yu"\n```\n')), /Shared DB/);
  assert.throws(
    () => md(join(dir, 'pages')).render('```yuhwa file="../diagrams/arch.yu"\n```\n', { path: page }),
    /is outside the root folder/,
  );
  // the file is inside, its import is not
  writeFileSync(join(dir, 'pages/up.yu'), 'import "../diagrams/shared.yu"\na -> db\n');
  assert.throws(
    () => md(join(dir, 'pages')).render('```yuhwa file="up.yu"\n```\n', { path: page }),
    /outside the root folder \(.*pages\): .*shared\.yu/,
  );
  assert.match(text(md(dir).render('```yuhwa file="up.yu"\n```\n', { path: page })), /Shared DB/);
});

test('zoom: true wraps the images in a view, adds no script', () => {
  const md = new MarkdownIt().use(yuhwaMarkdownIt, { zoom: true });
  const html = md.render('```yuhwa\na -> b\n```\n');
  assert.match(html, /<figure class="yuhwa" data-yuhwa data-zoom><div class="yuhwa-view"><img/);
  assert.doesNotMatch(html, /<script|tabindex/);
  assert.doesNotMatch(new MarkdownIt().use(yuhwaMarkdownIt).render('```yuhwa\na -> b\n```\n'), /data-zoom|yuhwa-view/);
  // errors stay outside the view, so they are not panned away
  const broken = new MarkdownIt()
    .use(yuhwaMarkdownIt, { zoom: true, strict: false })
    .render('```yuhwa\nbroken ->\n```\n');
  assert.match(broken, /<\/div><pre/);
});

test('zoom: fence flags and a zoom height set the viewer height', () => {
  const block = (info: string, opts = {}) =>
    new MarkdownIt().use(yuhwaMarkdownIt, opts).render(`\`\`\`yuhwa ${info}\na -> b\n\`\`\`\n`);
  assert.match(block('zoom'), /data-zoom>/);
  assert.match(block('zoom=480'), /data-zoom="480px"/);
  assert.match(block('zoom="60vh"'), /data-zoom="60vh"/);
  assert.match(block('', { zoom: 320 }), /data-zoom="320px"/);
  assert.match(block('zoom=200', { zoom: 320 }), /data-zoom="200px"/);
  assert.doesNotMatch(block('no-zoom', { zoom: true }), /data-zoom|yuhwa-view/);
});

test('zoom: inlineScript adds the script once per page', async () => {
  const two = '```yuhwa\na -> b\n```\n\n```yuhwa\nc -> d\n```\n';
  const md = new MarkdownIt().use(yuhwaMarkdownIt, { zoom: true, inlineScript: true });
  assert.equal(md.render(two).match(/<script>\(function installZoom/g)?.length, 1);
  assert.equal(md.render(two).match(/<script>/g)?.length, 1, 'again on the next page');
  assert.doesNotMatch(md.render('no diagrams'), /<script/);

  const out = String(
    await unified()
      .use(remarkParse)
      .use(remarkYuhwa, { zoom: true, inlineScript: true })
      .use(remarkRehype)
      .use(rehypeStringify)
      .process(two),
  );
  assert.equal(out.match(/<script>\(function installZoom/g)?.length, 1);
  assert.match(out, /<figure class="yuhwa" data-yuhwa="" data-zoom="">/);

  const { renderFences } = await import('../src/integrations/ironmark.ts');
  const page = renderFences(two, { zoom: true, inlineScript: true }, 'p.md');
  assert.equal(page.match(/<script>/g)?.length, 1);
  assert.doesNotMatch(page, /\n\s*\n<\/script>|<script>[^]*\n\n[^]*<\/script>/);
  // MDX cannot take the script: figures get JSX names, the site imports yuhwa/zoom
  const mdx = renderFences(two, { zoom: true, inlineScript: true }, 'p.mdx');
  assert.doesNotMatch(mdx, /<script|tabIndex/);
  assert.match(mdx, /<figure className="yuhwa" data-yuhwa data-zoom><div className="yuhwa-view">/);
});

test('zoom: MDX compiles a zoomable figure', async () => {
  const js = String(await compile(doc, { remarkPlugins: [[remarkYuhwa, { zoom: true }]] }));
  assert.match(js, /"data-zoom": ""/);
  assert.match(js, /className: "yuhwa-view"/);
});

test('zoom: the client script is valid, dependency-free JS', async () => {
  const { zoomScript, installZoom } = await import('../src/integrations/zoom.ts');
  assert.doesNotThrow(() => new Function(zoomScript));
  assert.doesNotMatch(zoomScript, /\n\s*\n|<\/script|import /);
  assert.equal(typeof installZoom, 'function');
  // the viewer travels as an argument, not as a bundler-renamed name
  assert.match(zoomScript, /^\(function installZoom\(make[^]*\)\(function zoomable\(/);
  // and so does the figure watcher
  assert.match(zoomScript, /,\s*function watchFigures\(flag/);
});

test('zoom: Astro and VuePress load the client script', async () => {
  const { default: astro } = await import('../src/integrations/astro.ts');
  const scripts: string[] = [];
  let plugins: unknown[] = [];
  astro({ zoom: true, inlineScript: true }).hooks['astro:config:setup']({
    updateConfig: (c) => (plugins = c.markdown!.remarkPlugins),
    injectScript: (stage, s) => scripts.push(`${stage}: ${s}`),
  });
  assert.deepEqual(scripts, [
    "page-ssr: import 'yuhwa/style.css';",
    "page: import 'yuhwa/zoom';",
    "page: import 'yuhwa/canvas';",
  ]);
  assert.equal((plugins[0] as [unknown, { zoom: unknown }])[1].zoom, true);

  const { yuhwaPlugin } = await import('../src/integrations/vuepress.ts');
  const writeTemp = async (_: string, s: string) => s;
  assert.match(await yuhwaPlugin({ zoom: true }).clientConfigFile({ writeTemp }), /import 'yuhwa\/zoom';/);
  assert.doesNotMatch(await yuhwaPlugin().clientConfigFile({ writeTemp }), /zoom/);
});

test('vite: takes the docs options: nearest kit, root, strict', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-'));
  mkdirSync(join(dir, '.git'));
  mkdirSync(join(dir, 'app'));
  const kit = join(dir, 'yuhwa.kit.yu');
  writeFileSync(kit, '.service [#ef4444]\n');
  const file = join(dir, 'app', 'a.yu');
  writeFileSync(file, 'theme: paper\na .service\na -> b\n');
  const watched: string[] = [];
  const ctx = {
    addWatchFile: (watchedFile: string) => watched.push(watchedFile),
    error: (message: string): never => {
      throw new Error(message);
    },
  };
  // the kit's class is known, and the kit is watched
  const code = yuhwaVite().load.call(ctx, file)!;
  assert.ok(watched.includes(kit));
  assert.notEqual(code, yuhwaVite({ kit: false }).load.call(ctx, file));

  // an import outside root reads as missing; strict: false warns instead of failing
  writeFileSync(join(dir, 'shared.yu'), 'export x\n');
  writeFileSync(file, 'import "../shared.yu"\na -> b\n');
  assert.throws(() => yuhwaVite({ root: join(dir, 'app') }).load.call(ctx, file), /outside the root folder/);
  const warn = t.mock.method(console, 'warn', () => {});
  assert.match(yuhwaVite({ root: join(dir, 'app'), strict: false }).load.call(ctx, file)!, /^export default "<svg/);
  assert.ok(warn.mock.callCount() >= 1);
});

test('vite: a diagram with its own theme exports the same dark svg', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-'));
  const file = join(dir, 'a.yu');
  const ctx = {
    addWatchFile: () => {},
    error: (m: string): never => {
      throw new Error(m);
    },
  };
  const load = (src: string) => {
    writeFileSync(file, src);
    const code = yuhwaVite().load.call(ctx, file)!;
    const get = (name: string) => JSON.parse(code.match(new RegExp(`${name} = (".*");`))![1]);
    return { light: JSON.parse(code.match(/^export default (".*");/)![1]), dark: get('darkSvg') };
  };
  const own = load('theme: blueprint\na -> b\n');
  assert.equal(own.dark, own.light);
  const plain = load('a -> b\n');
  assert.notEqual(plain.dark, plain.light);
});

test('vite: an error that only the dark render hits fails the build', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-'));
  const file = join(dir, 'a.yu');
  writeFileSync(file, 'a -> b\n');
  const ctx = {
    addWatchFile: () => {},
    error: (m: string): never => {
      throw new Error(m);
    },
  };
  // a plugin that fails for the dark theme only
  const name = 't-dark-only';
  use({
    name,
    postRender: (svg, _d, L) => {
      if (L.theme.name === 'midnight') {
        throw new Error('dark broke');
      }
      return svg;
    },
  });
  t.after(() => unuse(name));
  assert.throws(() => yuhwaVite().load.call(ctx, file), /\(dark\)[\s\S]*dark broke/);
});

test('ironmark: .mdx always gets images and escapes braces', async () => {
  const { renderFences } = await import('../src/integrations/ironmark.ts');
  const mdx = renderFences('```yuhwa\ntitle: Set {x}\na -> b\n```\n', { output: 'svg' }, 'p.mdx');
  assert.doesNotMatch(mdx, /<svg/);
  assert.match(mdx, /<img /);
  assert.doesNotMatch(mdx.replace(/src="[^"]*"/g, ''), /[{}]/);
  assert.match(mdx, /&#123;/);
});

test('file=: root follows symlinks, so a link cannot point out of it', () => {
  const { dir, page } = site();
  const outside = mkdtempSync(join(tmpdir(), 'yuhwa-out-'));
  writeFileSync(join(outside, 'secret.yu'), 'secret "Secret"\n');
  symlinkSync(join(outside, 'secret.yu'), join(dir, 'pages/link.yu'));
  const md = new MarkdownIt().use(yuhwaMarkdownIt, { root: dir });
  assert.throws(() => md.render('```yuhwa file="link.yu"\n```\n', { path: page }), /is outside the root folder/);
  // a root reached through a symlink still contains its own files
  const alias = join(outside, 'site');
  symlinkSync(dir, alias);
  const viaAlias = new MarkdownIt().use(yuhwaMarkdownIt, { root: alias });
  assert.match(text(viaAlias.render('```yuhwa file="/diagrams/arch.yu"\n```\n')), /Shared DB/);
});

test('output: png draws PNGs at build time, at the diagram size, light and dark', () => {
  const md = new MarkdownIt().use(yuhwaMarkdownIt, { output: 'png', png: { scale: 1 } });
  const html = md.render('```yuhwa\na -> b\n```');
  const imgs = [...html.matchAll(/<img src="data:image\/png;base64,([^"]+)" alt="diagram" width="(\d+)"/g)];
  assert.equal(imgs.length, 2);
  const png = Buffer.from(imgs[0]![1]!, 'base64');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), Number(imgs[0]![2]));
  const pic = new MarkdownIt().use(yuhwaMarkdownIt, { output: 'png', darkMode: 'media' }).render('```yuhwa\na\n```');
  assert.match(pic, /<source media="\(prefers-color-scheme: dark\)" srcset="data:image\/png;base64,/);
});

test('output: canvas marks the figure and keeps the SVG image as the fallback', async () => {
  const html = new MarkdownIt().use(yuhwaMarkdownIt, { output: 'canvas' }).render('```yuhwa\na -> b\n```');
  assert.match(html, /<figure class="yuhwa" data-yuhwa data-output="canvas">/);
  assert.match(html, /<img src="data:image\/svg\+xml,/);
  const js = String(await compile(doc, { remarkPlugins: [[remarkYuhwa, { output: 'canvas' }]] }));
  assert.match(js, /"data-output": "canvas"/);
});

test('output: a fence flag picks img, png or canvas, but not svg', () => {
  const md = new MarkdownIt().use(yuhwaMarkdownIt, { darkTheme: false });
  assert.match(md.render('```yuhwa output=png\na\n```'), /data:image\/png;base64,/);
  assert.match(md.render('```yuhwa output=canvas\na\n```'), /data-output="canvas"/);
  const inline = new MarkdownIt().use(yuhwaMarkdownIt, { output: 'svg' });
  assert.match(inline.render('```yuhwa output=img\na\n```'), /<img src="data:image\/svg/);
  assert.match(md.render('```yuhwa output=svg\na\n```'), /<img src="data:image\/svg/);
});

test('output: Astro and VuePress always load the canvas script', async () => {
  const { default: astro } = await import('../src/integrations/astro.ts');
  const scripts: string[] = [];
  astro().hooks['astro:config:setup']({
    updateConfig: () => {},
    injectScript: (stage, s) => scripts.push(`${stage}: ${s}`),
  });
  assert.ok(scripts.includes("page: import 'yuhwa/canvas';"));
  const { yuhwaPlugin } = await import('../src/integrations/vuepress.ts');
  const writeTemp = async (_: string, s: string) => s;
  // a fence can ask for canvas output on its own, so the script always loads
  assert.match(await yuhwaPlugin().clientConfigFile({ writeTemp }), /import 'yuhwa\/canvas';/);
});

test('astro: Sätteri, the Astro 7 default, gets a native plugin instead of remark', async () => {
  const { default: astro } = await import('../src/integrations/astro.ts');
  const processor = { name: 'satteri', options: { mdastPlugins: [] as unknown[] } };
  let updated: unknown;
  astro({ output: 'svg' }).hooks['astro:config:setup']({
    config: { markdown: { processor } },
    updateConfig: (c) => (updated = c.markdown),
    injectScript: () => {},
  });
  assert.equal(updated, undefined, 'no legacy remarkPlugins, which Astro warns about');
  assert.equal(processor.options.mdastPlugins.length, 1);

  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-satteri-'));
  writeFileSync(join(dir, 'a.yu'), 'a -> b');
  const page = join(dir, 'page.md');
  const factory = processor.options.mdastPlugins[0] as (ctx: { fileURL?: URL }) => {
    code: (node: object, ctx: object) => void;
    after: (root: object, ctx: object) => void;
  };
  const plugin = factory({ fileURL: pathToFileURL(page) });
  const replaced: unknown[] = [];
  const ctx = { replaceNode: (_: unknown, n: unknown) => replaced.push(n), appendChild: () => {} };
  plugin.code({ type: 'code', lang: 'js', value: 'x' }, ctx);
  plugin.code({ type: 'code', lang: 'yuhwa', meta: 'file="a.yu"', value: '' }, ctx);
  plugin.after({ type: 'root' }, ctx);
  assert.equal(replaced.length, 1, 'other languages stay code blocks');
  const { raw, mdxExpressions } = replaced[0] as { raw: string; mdxExpressions: boolean };
  assert.match(raw, /^<figure class="yuhwa"[^]*<div class="yuhwa-svg yuhwa-light"><svg /);
  assert.equal(mdxExpressions, false);
  const { pagesUsing } = await import('../src/integrations/node.ts');
  assert.deepEqual(pagesUsing(join(dir, 'a.yu')), [page]);
});

test('slidev: renders yuhwa fences, leaves other blocks to Slidev', async () => {
  const { yuhwaCodeblock, default: setup } = await import('../src/integrations/slidev.ts');
  const transform = yuhwaCodeblock();
  assert.match(transform({ info: 'yuhwa', code: 'a -> b' })!, /<figure class="yuhwa" data-yuhwa>/);
  assert.match(transform({ info: 'yu {1}', code: 'a -> b' })!, /yuhwa-light/);
  assert.equal(transform({ info: 'yuhwa no-render', code: 'broken ->' }), undefined);
  assert.equal(transform({ info: 'ts', code: 'const a = 1' }), undefined);
  assert.equal(setup().codeblocks.length, 1);
});

test('slidev: themes, vars and settings from the options', async () => {
  const { yuhwaCodeblock } = await import('../src/integrations/slidev.ts');
  const transform = yuhwaCodeblock({
    theme: 'deck',
    themes: {
      deck: {
        base: 'paper',
        'node-fill': '#fde68a',
      },
    },
    vars: {
      name: 'Gateway',
    },
    settings: {
      title: 'Deck',
    },
  });
  const html = text(
    transform({
      info: 'yuhwa',
      code: 'gw "$name"',
    })!,
  );
  assert.match(html, /#fde68a/);
  assert.match(html, /Gateway/);
  assert.match(html, /alt="Deck"/);
});

test('slidev: file= and imports resolve against the slide file and join its watch list', async () => {
  const { yuhwaCodeblock } = await import('../src/integrations/slidev.ts');
  const { dir, page } = site();
  const watchFiles: Record<string, Set<number>> = {};
  const transform = yuhwaCodeblock();
  const html = transform({
    info: 'yuhwa file="../diagrams/arch.yu"',
    code: '',
    slide: { index: 3, source: { filepath: page } },
    options: { data: { watchFiles } },
  })!;
  assert.match(html, /alt="Arch"/);
  assert.match(text(html), /Shared DB/);
  transform({
    info: 'yuhwa',
    code: 'import "../diagrams/shared.yu"',
    slide: { index: 5, source: { filepath: page } },
    options: { data: { watchFiles } },
  });
  assert.deepEqual([...watchFiles[join(dir, 'diagrams/arch.yu')]], [3]);
  assert.deepEqual([...watchFiles[join(dir, 'diagrams/shared.yu')]].sort(), [3, 5]);
});

test('sourceFence: a no-render block keeps its other flags, under sourceLang', async () => {
  const { sourceFence, fenceInfo } = await import('../src/integrations/figure.ts');
  assert.deepEqual(sourceFence('yuhwa', 'no-render {1,3} title="x"'), { lang: 'text', meta: '{1,3} title="x"' });
  assert.deepEqual(sourceFence('yu', 'no-render', { sourceLang: 'yuhwa' }), { lang: 'yuhwa', meta: null });
  assert.equal(sourceFence('js', 'no-render'), undefined, 'not a yuhwa block');
  // VitePress puts :line-numbers on the language word
  assert.deepEqual(fenceInfo('yuhwa:line-numbers=3 no-render'), {
    lang: 'yuhwa',
    meta: 'no-render',
    suffix: ':line-numbers=3',
  });
  const html = new MarkdownIt().use(yuhwaMarkdownIt).render('```yuhwa:no-line-numbers no-render {2}\na\n```\n');
  assert.match(html, /class="language-text:no-line-numbers"/);
});

test('remark and Sätteri: no-render blocks reach the highlighter as text', async () => {
  const tree = unified().use(remarkParse).parse('```yuhwa no-render {1}\nbroken ->\n```\n\n```js\nx\n```\n');
  remarkYuhwa()(tree);
  const [code, js] = (tree as unknown as { children: { lang: string; meta: string | null }[] }).children;
  assert.deepEqual([code.lang, code.meta], ['text', '{1}']);
  assert.deepEqual([js.lang, js.meta], ['js', null]);

  const { default: satteriYuhwa } = await import('../src/integrations/satteri.ts');
  const set: unknown[][] = [];
  const ctx = {
    replaceNode: () => {},
    appendChild: () => {},
    setProperty: (...args: unknown[]) => set.push(args.slice(1)),
  };
  const plugin = satteriYuhwa({ sourceLang: 'yuhwa' })({});
  plugin.code({ type: 'code', lang: 'yu', meta: 'no-render', value: 'x' }, ctx);
  plugin.code({ type: 'code', lang: 'js', meta: 'no-render', value: 'x' }, ctx);
  assert.deepEqual(set, [
    ['lang', 'yuhwa'],
    ['meta', null],
  ]);
});

test('slidev: a no-render block goes on to Slidev as text, svg output falls back to img', async (t) => {
  const { yuhwaCodeblock } = await import('../src/integrations/slidev.ts');
  const ctx = { info: 'yuhwa no-render {1}', code: 'broken ->' };
  assert.equal(yuhwaCodeblock()(ctx), undefined);
  assert.equal(ctx.info, 'text {1}');
  t.mock.method(console, 'warn', () => {});
  const html = yuhwaCodeblock({ output: 'svg' })({ info: 'yuhwa', code: 'a -> b' })!;
  assert.match(html, /<img src="data:image\/svg/);
});

test('Vue sites: VitePress and VuePress get img for output svg, others keep svg', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const md = new MarkdownIt().use(yuhwaMarkdownIt, { output: 'svg' });
  assert.match(md.render('```yuhwa\na\n```', { includes: [] }), /<img src="data:image\/svg/);
  assert.match(md.render('```yuhwa\na\n```', {}), /<svg /);
  const { yuhwaPlugin } = await import('../src/integrations/vuepress.ts');
  const vp = new MarkdownIt();
  yuhwaPlugin({ output: 'svg' }).extendsMarkdown(vp as never);
  assert.match(vp.render('```yuhwa\na\n```', { filePath: '/x.md' }), /<img src="data:image\/svg/);
});

test('eleventy: a no-render block is escaped by yuhwa, braces too', () => {
  const md = new MarkdownIt().use(yuhwaMarkdownIt);
  const html = md.render('```yuhwa no-render\na [color: {x}] <b>\n```\n', { page: { inputPath: './a.md' } });
  assert.equal(
    html,
    '<pre class="language-text"><code class="language-text">a [color: &#123;x&#125;] &lt;b&gt;\n</code></pre>\n',
  );
});

test('astro: the unified processor gets the remark plugin, Astro 6 the legacy option', async (t) => {
  const { default: astro } = await import('../src/integrations/astro.ts');
  const unifiedProcessor = { name: 'unified', options: { remarkPlugins: [] as unknown[] } };
  let updated: unknown;
  astro().hooks['astro:config:setup']({
    config: { markdown: { processor: unifiedProcessor } },
    updateConfig: (c) => (updated = c.markdown),
    injectScript: () => {},
  });
  assert.equal(updated, undefined);
  assert.equal(unifiedProcessor.options.remarkPlugins.length, 1);
  astro().hooks['astro:config:setup']({
    config: { markdown: {} },
    updateConfig: (c) => (updated = c.markdown),
    injectScript: () => {},
  });
  assert.equal((updated as unknown as { remarkPlugins: unknown[] }).remarkPlugins.length, 1);
  const warn = t.mock.method(console, 'warn', () => {});
  astro().hooks['astro:config:setup']({
    config: { markdown: { processor: { name: 'other', options: {} } } },
    updateConfig: () => {},
    injectScript: () => {},
  });
  assert.match(String(warn.mock.calls[0].arguments[0]), /'other' is not supported/);
});

test('file=: no warning when the host already put the file in the block (Rspress)', (t) => {
  const { dir, page } = site();
  const warn = t.mock.method(console, 'warn', () => {});
  const body = readFileSync(join(dir, 'diagrams/arch.yu'), 'utf8');
  new MarkdownIt()
    .use(yuhwaMarkdownIt)
    .render('```yuhwa file="../diagrams/arch.yu"\n' + body + '```\n', { path: page });
  assert.equal(warn.mock.callCount(), 0);
});

test('grammar: the TextMate grammar, known as yuhwa and yu', async () => {
  const { default: grammar } = await import('../src/integrations/grammar.ts');
  assert.equal(grammar.name, 'yuhwa');
  assert.equal(grammar.scopeName, 'source.yuhwa');
  assert.deepEqual(grammar.aliases, ['yu']);
  assert.ok(grammar.patterns.length > 0);
});
