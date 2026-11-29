// Copies the root README and LICENSE into a package before it is packed (`prepack`).
// npm and the VS Code Marketplace show the README outside the repo, so repo-relative
// links and images are rewritten to absolute GitHub URLs.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const REPO = 'https://github.com/ph1p/yuhwa';
const BLOB = `${REPO}/blob/main/`;
const RAW = 'https://raw.githubusercontent.com/ph1p/yuhwa/main/';

const relative = (url) => !/^([a-z]+:|#|\/)/i.test(url);
const md = readFileSync(join(ROOT, 'README.md'), 'utf8')
  .replace(/\b(src|srcset)="([^"]+)"/g, (m, attr, url) => (relative(url) ? `${attr}="${RAW}${url}"` : m))
  .replace(/\]\(([^)\s]+)\)/g, (m, url) => (relative(url) ? `](${BLOB}${url})` : m));

const dest = process.argv[2] ?? process.cwd();
writeFileSync(join(dest, 'README.md'), md);
copyFileSync(join(ROOT, 'LICENSE'), join(dest, 'LICENSE'));
