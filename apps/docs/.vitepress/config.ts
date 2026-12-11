import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { defineConfig, type UserConfig } from 'vitepress';
import { createRequire } from 'node:module';
import { GUIDE } from 'yuhwa';
import { yuhwaFence, yuhwaFigure, yuhwaGrammar } from './yuhwa.ts';

// llms-full.txt: the language pages as plain markdown, for tools that want more than llms.txt
const FULL = [
  'guide/syntax',
  'guide/panels',
  'diagrams/flowchart',
  'diagrams/swimlane',
  'diagrams/sequence',
  'diagrams/timeline',
  'diagrams/chart',
  'diagrams/git',
  'diagrams/mindmap',
  'diagrams/files',
  'diagrams/gantt',
  'diagrams/quadrant',
  'diagrams/kanban',
  'diagrams/storymap',
  'diagrams/packet',
  'diagrams/treemap',
  'diagrams/sankey',
  'diagrams/venn',
  'diagrams/ishikawa',
  'diagrams/railroad',
  'diagrams/wardley',
  'diagrams/cynefin',
  'diagrams/timing',
  'diagrams/journey',
  'diagrams/tree',
  'diagrams/calendar',
  'diagrams/canvas',
  'guide/themes',
  'guide/fonts',
  'guide/examples',
  'guide/mermaid',
  'guide/real-data',
  'guide/cli',
  'guide/plugins',
  'api',
];
const llmsFull = () =>
  FULL.map((page) =>
    readFileSync(join(import.meta.dirname, '..', page + '.md'), 'utf8')
      .replace(/^---\n[\s\S]*?\n---\n/, '')
      .replace(/^(```yu(?:hwa)?)[^\n]*/gm, '$1')
      .replace(/^::: \w+ ?(.*)$/gm, (_, title) => (title ? `**${title}**` : ''))
      .replace(/^:::$/gm, '')
      .replace(/\{target="\w+"[^}]*\}/g, '')
      .replace(/\[([^\]]+)\]\((?!https?:)[^)]*\)/g, '$1')
      .trim(),
  ).join('\n\n') + '\n';

// GitHub Pages serves the site from /<repo>/
const base = process.env.DOCS_BASE ?? '/yuhwa/';
const description =
  'Beautiful diagrams from just a few lines of text. Written by you or your AI agent, beautiful by default and yours to restyle.';
const socialImageAlt = 'yuhwa. Text in. Diagrams out. A line of source becomes a diagram connecting Web, API and DB.';
// the GitHub repo: the nav icon, "Edit this page" and the release notes link (DOCS_REPO overrides it)
const repo = process.env.DOCS_REPO ?? 'https://github.com/ph1p/yuhwa';
const nodeRequire = createRequire(import.meta.url);
// the editor build ships inside the package (`yuhwa edit` serves it)
const pkgDist = join(dirname(nodeRequire.resolve('yuhwa/package.json')), 'dist');
const editorDist = join(pkgDist, 'editor');
// the hosted pan and zoom viewer (`yuhwa url --view`): a static page plus the script-tag build
const viewer: Record<string, () => string | Buffer> = {
  '/': () => readFileSync(resolve(import.meta.dirname, 'view.html'), 'utf8'),
  '/yuhwa.js': () => readFileSync(join(pkgDist, 'yuhwa.iife.js')),
};
// the latest released version, read at build time: the package.json version that the release commits back,
// or the newest v* tag when that is ahead (a checkout that has the tag but not yet the release commit)
const semver = (tag: string) => tag.split(/[.-]/).slice(0, 3).map(Number);
const newer = (a: string, b: string) => {
  const [first, second] = [semver(a), semver(b)];
  const index = first.findIndex((part, position) => part !== second[position]);
  return index >= 0 && first[index] > second[index];
};
const latestVersion = () => {
  const pkg: string = nodeRequire('yuhwa/package.json').version;
  try {
    const tag = execFileSync('git', ['tag', '--list', 'v*', '--sort=-v:refname'], { encoding: 'utf8' })
      .split('\n')
      .find((name) => /^v\d+\.\d+\.\d+$/.test(name))
      ?.slice(1);
    return tag && newer(tag, pkg) ? tag : pkg;
  } catch {
    return pkg;
  }
};
const version = latestVersion();
const overview = resolve(import.meta.dirname, 'theme/overview.yu');
const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};

export default defineConfig({
  title: 'yuhwa',
  description,
  base,
  cleanUrls: true,
  // the editor, the viewer and the llms files are copied in by buildEnd, not VitePress pages
  ignoreDeadLinks: [(url: string) => /(^|\/)((editor|view)\/|llms(-full)?\.txt$)/.test(url)],
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', href: `${base}logo.svg`, type: 'image/svg+xml' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'yuhwa' }],
    ['meta', { property: 'og:description', content: description }],
    ['meta', { property: 'og:image', content: `https://ph1p.github.io${base}og.png` }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    ['meta', { property: 'og:image:alt', content: socialImageAlt }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:image', content: `https://ph1p.github.io${base}og.png` }],
    ['meta', { name: 'twitter:image:alt', content: socialImageAlt }],
  ],
  vite: {
    define: { __YUHWA_VERSION__: JSON.stringify(version) },
    // docs:dev (scripts/dev.mjs) runs yuhwa from packages/core/src, in the browser too
    resolve: { conditions: process.env.YUHWA_SOURCE ? ['yuhwa-source'] : [] },
    plugins: [
      // the home page hero diagram, rendered at build time like a ```yuhwa block
      {
        name: 'yuhwa-overview',
        resolveId: (id) => (id === 'virtual:yuhwa-overview' ? '\0virtual:yuhwa-overview' : undefined),
        load(id) {
          if (id !== '\0virtual:yuhwa-overview') {
            return;
          }
          this.addWatchFile(overview);
          return `export default ${JSON.stringify(yuhwaFigure(readFileSync(overview, 'utf8'), base, { file: overview, where: 'theme/overview.yu', zoom: '' }))};`;
        },
      },
      // `vitepress dev` only knows markdown pages; serve the llms files, the viewer and the built
      // editor so "Open in editor" links work in dev as well (pnpm docs:dev builds it first)
      {
        name: 'yuhwa-editor-dev',
        configureServer(server) {
          for (const [file, text] of [
            ['llms.txt', () => GUIDE],
            ['llms-full.txt', llmsFull],
          ] as const) {
            server.middlewares.use(`${base}${file}`, (_req, res) => {
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
              res.end(text());
            });
          }
          server.middlewares.use(`${base}view`, (req, res, next) => {
            const path = (req.url ?? '/').split(/[?#]/)[0];
            const file = viewer[path === '/index.html' ? '/' : path];
            if (!file) {
              return next();
            }
            res.setHeader('Content-Type', MIME[path === '/yuhwa.js' ? '.js' : '.html']);
            res.end(file());
          });
          server.middlewares.use(`${base}editor`, (req, res, next) => {
            const path = (req.url ?? '/').split(/[?#]/)[0];
            const file = join(editorDist, path.endsWith('/') ? path + 'index.html' : path);
            if (!file.startsWith(editorDist) || !existsSync(file) || !statSync(file).isFile()) {
              return next();
            }
            res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
            res.end(readFileSync(file));
          });
        },
      },
    ],
  },
  markdown: {
    languages: [yuhwaGrammar as never],
    config: (md) => {
      yuhwaFence(md, base);
      // links with a target bypass the router, so they need the base themselves
      const open =
        md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
      md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
        const href = tokens[idx].attrGet('href');
        if (tokens[idx].attrGet('target') && href?.startsWith('/') && !href.startsWith(base)) {
          tokens[idx].attrSet('href', base + href.slice(1));
        }
        return open(tokens, idx, options, env, self);
      };
    },
  },
  themeConfig: {
    logo: '/logo.svg',
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '/guide/' },
      { text: 'Syntax', link: '/guide/syntax' },
      { text: 'Diagrams', link: '/diagrams/', activeMatch: '/diagrams/' },
      { text: 'Examples', link: '/guide/examples' },
      { text: 'API', link: '/api' },
      { text: 'Editor', link: '/editor/', target: '_blank' },
      {
        text: `v${version}`,
        items: [
          { text: 'npm package', link: 'https://www.npmjs.com/package/yuhwa' },
          { text: 'Release notes', link: `${repo}/releases/tag/v${version}` },
          { text: 'All versions', link: 'https://www.npmjs.com/package/yuhwa?activeTab=versions' },
        ],
      },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'Getting started', link: '/guide/getting-started' },
          { text: 'Syntax', link: '/guide/syntax' },
          { text: 'Migrating from 1.x', link: '/guide/migrate' },
          { text: 'Cheatsheet', link: '/guide/cheatsheet' },
          { text: 'Combining diagrams', link: '/guide/panels' },
          { text: 'Themes and styling', link: '/guide/themes' },
          { text: 'Fonts', link: '/guide/fonts' },
          { text: 'Plugins', link: '/guide/plugins' },
          { text: 'Examples', link: '/guide/examples' },
          { text: 'Visual editor', link: '/guide/editor' },
        ],
      },
      {
        text: 'Use it',
        items: [
          { text: 'Docs sites and frameworks', link: '/guide/integrations' },
          { text: 'Markdown and GitHub', link: '/guide/markdown' },
          { text: 'Embedding', link: '/guide/embedding' },
          { text: 'CLI', link: '/guide/cli' },
          { text: 'Editor setup (LSP)', link: '/guide/lsp' },
          { text: 'AI agents', link: '/guide/ai' },
          { text: 'From Mermaid or JSON', link: '/guide/mermaid' },
          { text: 'From real data', link: '/guide/real-data' },
        ],
      },
      {
        text: 'Diagram types',
        items: [
          { text: 'Overview', link: '/diagrams/' },
          { text: 'Flowchart', link: '/diagrams/flowchart' },
          { text: 'Swimlane', link: '/diagrams/swimlane' },
          { text: 'Sequence', link: '/diagrams/sequence' },
          { text: 'Timeline', link: '/diagrams/timeline' },
          { text: 'Chart', link: '/diagrams/chart' },
          { text: 'Git', link: '/diagrams/git' },
          { text: 'Mind map', link: '/diagrams/mindmap' },
          { text: 'Files', link: '/diagrams/files' },
          { text: 'Gantt', link: '/diagrams/gantt' },
          { text: 'Quadrant', link: '/diagrams/quadrant' },
          { text: 'Kanban', link: '/diagrams/kanban' },
          { text: 'Story map', link: '/diagrams/storymap' },
          { text: 'Packet', link: '/diagrams/packet' },
          { text: 'Treemap', link: '/diagrams/treemap' },
          { text: 'Sankey', link: '/diagrams/sankey' },
          { text: 'Venn', link: '/diagrams/venn' },
          { text: 'Ishikawa', link: '/diagrams/ishikawa' },
          { text: 'Railroad', link: '/diagrams/railroad' },
          { text: 'Wardley map', link: '/diagrams/wardley' },
          { text: 'Cynefin', link: '/diagrams/cynefin' },
          { text: 'Timing', link: '/diagrams/timing' },
          { text: 'User journey', link: '/diagrams/journey' },
          { text: 'Tree and org chart', link: '/diagrams/tree' },
          { text: 'Calendar', link: '/diagrams/calendar' },
          { text: 'Canvas', link: '/diagrams/canvas' },
        ],
      },
      { text: 'Reference', items: [{ text: 'JavaScript API', link: '/api' }] },
    ],
    socialLinks: [{ icon: 'github', link: repo }],
    search: { provider: 'local' },
    editLink: { pattern: `${repo}/edit/main/apps/docs/:path` },
    outline: [2, 3],
    footer: { message: 'Released under the MIT License.' },
  },
  // the editor is a separate Vite app (pnpm build); ship it, the viewer and the llms files with the site
  buildEnd({ outDir }) {
    writeFileSync(join(outDir, 'llms.txt'), GUIDE);
    writeFileSync(join(outDir, 'llms-full.txt'), llmsFull());
    if (!existsSync(editorDist)) {
      throw new Error('packages/core/dist/editor missing: run `pnpm build` before building the docs');
    }
    cpSync(editorDist, join(outDir, 'editor'), { recursive: true });
    mkdirSync(join(outDir, 'view'), { recursive: true });
    writeFileSync(join(outDir, 'view/index.html'), viewer['/']());
    writeFileSync(join(outDir, 'view/yuhwa.js'), viewer['/yuhwa.js']());
  },
}) as UserConfig;
