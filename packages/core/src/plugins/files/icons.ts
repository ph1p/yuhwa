/** File and folder icons: which one a name gets, and how each is drawn. */
import { table } from '../../plugin.ts';
import { bare } from './parse.ts';

const ext = (base: string) => {
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1) : '';
};

const BY_EXT: Record<string, [string, string]> = {};
const byExt = (tone: string, icon: string, exts: string) => {
  for (const extension of exts.split(' ')) {
    BY_EXT[extension] = [icon, tone];
  }
};
byExt('blue', 'code', 'ts tsx mts cts py c cpp');
byExt('amber', 'code', 'js jsx mjs cjs zig');
byExt('green', 'code', 'vue');
byExt('orange', 'code', 'svelte rs swift html');
byExt('purple', 'code', 'astro kt h cs css');
byExt('cyan', 'code', 'go');
byExt('red', 'code', 'java rb');
byExt('indigo', 'code', 'php lua');
byExt('pink', 'code', 'scss');
byExt('green', 'terminal', 'sh bash zsh fish ps1');
byExt('blue', 'doc', 'md');
byExt('amber', 'doc', 'mdx');
byExt('gray', 'doc', 'txt rst');
byExt('red', 'doc', 'pdf');
byExt('green', 'doc', 'csv');
byExt('purple', 'image', 'png jpg jpeg gif webp avif ico');
byExt('amber', 'image', 'svg');
byExt('red', 'font', 'woff woff2 ttf otf');
byExt('pink', 'media', 'mp3 wav ogg flac mp4 mov webm mkv');
byExt('amber', 'config', 'json');
byExt('purple', 'config', 'yaml yml');
byExt('gray', 'config', 'toml ini');
byExt('orange', 'config', 'xml');
byExt('slate', 'config', 'env');
byExt('cyan', 'database', 'sql db sqlite');
byExt('amber', 'package', 'zip tar gz');
byExt('pink', 'yuhwa', 'yu yuhwa');

/** folders that hold generated or vendored files get a grey icon */
export const QUIET_FOLDERS: RegExp =
  /^(node_modules|dist|build|out|target|coverage|vendor|\.git|\.next|\.nuxt|\.cache|__pycache__)$/;

/** icon and tone for a file by its name */
export function fileIcon(name: string): [string, string | undefined] {
  const base = bare(name).toLowerCase();
  if (/(^|\.)lock$|-lock\.(json|yaml)$|^lockfile$/.test(base)) {
    return ['lock', 'gray'];
  }
  if (/^\.git(ignore|attributes|modules|keep)?$/.test(base)) {
    return ['git', 'orange'];
  }
  if (
    /^(package\.json|cargo\.toml|go\.mod|pyproject\.toml|gemfile|composer\.json|pom\.xml|build\.gradle)$/.test(base)
  ) {
    return ['package', 'red'];
  }
  if (/^(dockerfile|makefile|\.env.*|\.editorconfig|\.npmrc|\.prettierrc.*|tsconfig.*\.json)$/.test(base)) {
    return ['config', 'slate'];
  }
  if (/^(readme|license|licence|changelog|contributing)(\..*)?$/.test(base)) {
    return ['doc', 'blue'];
  }
  if (/\.(test|spec)\.[a-z]+$|^test_.*\.py$|_test\.go$/.test(base)) {
    return ['test', 'green'];
  }
  return BY_EXT[ext(base)] ?? ['file', undefined];
}

/** the glyphs, drawn in a 16 × 16 box */
const PAGE = 'M3.5 1.5h6l3.5 3.5v9.5h-9.5z';
const FOLD = 'M9.5 1.5v3.5h3.5';
export function glyph(name: string, fill: string, ink: string): string {
  const line = (path: string) => `<path d="${path}" fill="none" stroke="${ink}"/>`;
  const page = `<path d="${PAGE}" fill="${fill}" stroke="${ink}"/>${line(FOLD)}`;
  switch (name) {
    case 'folder':
      return `<path d="M1.5 4.5a1 1 0 0 1 1-1h3.6l1.6 1.8h5.8a1 1 0 0 1 1 1v6.7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill="${fill}" stroke="${ink}"/>`;
    case 'folder-open':
      return (
        `<path d="M1.5 12.5v-8a1 1 0 0 1 1-1h3.6l1.6 1.8h5a1 1 0 0 1 1 1v1.2" fill="none" stroke="${ink}"/>` +
        `<path d="M3.4 7.5h11.3l-1.9 6H1.5z" fill="${fill}" stroke="${ink}" stroke-linejoin="round"/>`
      );
    case 'code':
      return page + line('M6.6 8.2l-1.6 1.9 1.6 1.9M9.4 8.2l1.6 1.9-1.6 1.9');
    case 'doc':
      return page + line('M5.8 8h4.4M5.8 10.2h4.4M5.8 12.4h2.8');
    case 'image':
      return (
        page +
        `<path d="M5 13l2.1-2.8 1.5 1.6 1.4-1.8L11.8 13z" fill="${ink}"/><circle cx="6.4" cy="7.8" r="1" fill="${ink}"/>`
      );
    case 'config':
      return (
        page +
        line('M5.5 8.6h5M5.5 11.6h5') +
        `<circle cx="7" cy="8.6" r="1.1" fill="${fill}" stroke="${ink}"/><circle cx="9" cy="11.6" r="1.1" fill="${fill}" stroke="${ink}"/>`
      );
    case 'lock':
      return `<rect x="3.5" y="7" width="9" height="7.5" rx="1.3" fill="${fill}" stroke="${ink}"/>${line('M5.5 7V5a2.5 2.5 0 0 1 5 0v2')}<circle cx="8" cy="10.7" r="1" fill="${ink}"/>`;
    case 'package':
      return `<path d="M8 1.8l5.6 3.1v6.2L8 14.2l-5.6-3.1V4.9z" fill="${fill}" stroke="${ink}" stroke-linejoin="round"/>${line('M2.4 4.9L8 8l5.6-3.1M8 8v6.2')}`;
    case 'git':
      return (
        line('M5 5.6v4.8M11 7.6c0 2.4-6 1.6-6 2.8') +
        [
          [5, 4],
          [5, 12],
          [11, 6],
        ]
          .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="${fill}" stroke="${ink}"/>`)
          .join('')
      );
    case 'database':
      return (
        `<path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4" fill="${fill}" stroke="${ink}"/>` +
        `<ellipse cx="8" cy="4" rx="5" ry="2" fill="${fill}" stroke="${ink}"/>` +
        line('M3 8c0 1.1 2.2 2 5 2s5-.9 5-2')
      );
    case 'test':
      return (
        `<path d="M6.4 2v4.3L2.9 12.4a1.2 1.2 0 0 0 1 1.8h8.2a1.2 1.2 0 0 0 1-1.8L9.6 6.3V2" fill="${fill}" stroke="${ink}"/>` +
        line('M5.4 2h5.2M4.6 9.8h6.8')
      );
    case 'font':
      return page + line('M5.5 13l2.5-6 2.5 6M6.4 11h3.2');
    case 'media':
      return page + `<path d="M6.6 7.8l4 2.4-4 2.4z" fill="${ink}"/>`;
    case 'terminal':
      return (
        `<rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="${fill}" stroke="${ink}"/>` +
        line('M4.5 6.3l2.2 1.9-2.2 1.9M8.3 10.6h3.2')
      );
    case 'yuhwa':
      return (
        page +
        `<circle cx="6.2" cy="9" r="1.2" fill="${ink}"/><circle cx="9.8" cy="11.6" r="1.2" fill="${ink}"/>${line('M7.1 9.7l1.8 1.3')}`
      );
    default:
      return page;
  }
}

export const EMOJI: Record<string, string> = table({
  folder: '📁',
  'folder-open': '📂',
  image: '🖼️',
  lock: '🔒',
  package: '📦',
  database: '🗄️',
  config: '⚙️',
  git: '🔀',
  test: '🧪',
  font: '🔤',
  media: '🎬',
  terminal: '💻',
});
