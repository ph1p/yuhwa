// Release steps run by semantic-release (.releaserc.cjs) through @semantic-release/exec.
//
//   node scripts/release.mjs prepare <version>   set the version everywhere, build, pack the tarballs and the .vsix
//   node scripts/release.mjs publish             npm, then the VS Code Marketplace
//
// `pnpm pack` turns `workspace:*` into the real version; `npm publish <tarball>` then publishes through npm trusted
// publishing (OIDC), which needs no token. The editor extension goes out only when VSCE_PAT is set, so npm releases
// keep working before the Marketplace account exists.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'release');
const NPM_PACKAGE = 'packages/core';
const VERSIONED = [NPM_PACKAGE, 'packages/vscode'];
const VSIX = join(ROOT, 'packages/vscode/yuhwa.vsix');

const run = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });

function prepare(version) {
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version ?? '')) {
    throw new Error(`bad version "${version}"`);
  }
  for (const dir of VERSIONED) {
    const file = join(ROOT, dir, 'package.json');
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    pkg.version = version;
    writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
  }
  run('pnpm', ['build']);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT);
  run('pnpm', ['pack', '--pack-destination', OUT], join(ROOT, NPM_PACKAGE));
  run('pnpm', ['--filter', './packages/vscode', 'package']);
}

function publish() {
  const { name, version } = JSON.parse(readFileSync(join(ROOT, NPM_PACKAGE, 'package.json'), 'utf8'));
  const tgz = join(OUT, `${name}-${version}.tgz`);
  if (!existsSync(tgz)) {
    throw new Error(`missing ${tgz}`);
  }
  run('npm', ['publish', tgz, '--access', 'public']);
  if (process.env.VSCE_PAT) {
    run('pnpm', ['dlx', '@vscode/vsce@3', 'publish', '--packagePath', VSIX]);
  } else {
    console.warn('VSCE_PAT not set: skipping the VS Code Marketplace');
  }
}

const [step, version] = process.argv.slice(2);
if (step === 'prepare') {
  prepare(version);
} else if (step === 'publish') {
  publish();
} else {
  throw new Error('usage: node scripts/release.mjs prepare <version> | publish');
}
