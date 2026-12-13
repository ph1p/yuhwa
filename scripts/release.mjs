// Release steps run by semantic-release (.releaserc.cjs) through @semantic-release/exec.
//
//   node scripts/release.mjs prepare <version>   set the version everywhere, build, pack the tarballs and the .vsix
//   node scripts/release.mjs publish             npm, then the VS Code Marketplace
//
// `pnpm pack` turns `workspace:*` into the real version; `npm publish <tarball>` then publishes through npm trusted
// publishing (OIDC), which needs no token. The editor extension goes out only when VSCE_PAT is set, so npm releases
// keep working before the Marketplace account exists.
//
// A prerelease (1.15.0-beta.1, from the beta or alpha branch) goes to npm under its dist-tag (`beta`, `alpha`), so
// `latest` stays on the last stable version. The Marketplace refuses semver prereleases, so it is skipped.
//
// `publish` can run again after a failure: a version already on npm is skipped, and the Marketplace upload is
// retried, so a flaky vsce never leaves npm and the extension on different versions.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'release');
const NPM_PACKAGE = 'packages/core';
const VERSIONED = [NPM_PACKAGE, 'packages/vscode'];
const VSIX = join(ROOT, 'packages/vscode/yuhwa.vsix');
// pinned: the same vsce that packaged the .vsix (packages/vscode `package` script) publishes it
const VSCE = '@vscode/vsce@3.9.2';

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
  if (onNpm(name, version)) {
    console.warn(`${name}@${version} is already on npm: skipping npm publish`);
  } else {
    run('npm', ['publish', tgz, '--access', 'public', '--tag', distTag(version)]);
  }
  if (distTag(version) !== 'latest') {
    console.warn(`${version} is a prerelease: skipping the VS Code Marketplace (the .vsix is on the GitHub release)`);
    return;
  }
  if (!process.env.VSCE_PAT) {
    console.warn('VSCE_PAT not set: skipping the VS Code Marketplace');
    return;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      run('pnpm', ['dlx', VSCE, 'publish', '--skip-duplicate', '--packagePath', VSIX]);
      return;
    } catch (e) {
      if (attempt === 3) {
        console.error(
          `\nnpm has ${name}@${version}, but the VS Code Marketplace upload failed 3 times.\n` +
            `Re-run the release job (npm is skipped), or publish by hand:\n` +
            `  VSCE_PAT=… pnpm dlx ${VSCE} publish --skip-duplicate --packagePath ${VSIX}\n`,
        );
        throw e;
      }
      console.warn(`vsce publish failed (attempt ${attempt} of 3), retrying in ${attempt * 10}s`);
      execFileSync('sleep', [String(attempt * 10)]);
    }
  }
}

/** the npm dist-tag for a version: `latest`, or the prerelease id (`1.15.0-beta.1` → `beta`) */
function distTag(version) {
  return /^\d+\.\d+\.\d+-([a-z]+)/i.exec(version)?.[1] ?? 'latest';
}

/** whether `name@version` is already published */
function onNpm(name, version) {
  try {
    return execFileSync('npm', ['view', `${name}@${version}`, 'version'], { encoding: 'utf8' }).trim() === version;
  } catch {
    return false;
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
