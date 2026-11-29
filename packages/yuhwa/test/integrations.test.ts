import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import MarkdownIt from 'markdown-it';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import { compile } from '@mdx-js/mdx';
import yuhwaMarkdownIt from '../src/integrations/markdown-it.ts';
import remarkYuhwa from '../src/integrations/remark.ts';
import yuhwaVite from '../src/integrations/vite.ts';
import { renderFigure } from '../src/integrations/figure.ts';

const doc = '# Hi\n\n```yuhwa\na -> b\n```\n\n```yuhwa no-render\nbroken ->\n```\n';

test('markdown-it: renders fences, keeps no-render as code', () => {
  const html = new MarkdownIt().use(yuhwaMarkdownIt).render(doc);
  assert.match(html, /<figure class="yuhwa" data-yuhwa>/);
  assert.match(html, /<img src="data:image\/svg\+xml,[^"]+" alt="diagram" class="yuhwa-svg yuhwa-light"/);
  assert.match(html, /yuhwa-dark/);
  assert.match(html, /<code class="language-yuhwa">broken -&gt;/);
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
  writeFileSync(join(dir, 'shared.yuhwa'), '.svc [tone: blue]\ndb "Shared DB"\n');
  const html = new MarkdownIt()
    .use(yuhwaMarkdownIt)
    .render('```yuhwa\nimport "./shared.yuhwa"\napi .svc -> db\n```', { path: join(dir, 'page.md') });
  assert.match(decodeURIComponent(html), /Shared DB/);
});

test('remark: html pipeline', async () => {
  const out = String(
    await unified().use(remarkParse).use(remarkYuhwa).use(remarkRehype).use(rehypeStringify).process(doc),
  );
  assert.match(out, /<figure class="yuhwa" data-yuhwa=""><img src="data:image\/svg\+xml,/);
  assert.match(out, /<code class="language-yuhwa">broken -/);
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

test('vite: .yuhwa modules export svg strings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yuhwa-'));
  const file = join(dir, 'a.yuhwa');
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
