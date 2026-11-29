// semantic-release: every push to main that holds a feat, fix, perf, refactor or revert commit releases a new version.
// All three packages share it: yuhwa and yuhwa-lsp go to npm, the VS Code extension to the VS Code
// Marketplace. scripts/release.mjs does the work. See .github/workflows/release.yml.
module.exports = {
  branches: ['main'],
  tagFormat: 'v${version}',
  plugins: [
    [
      '@semantic-release/commit-analyzer',
      {
        preset: 'conventionalcommits',
        releaseRules: [
          { type: 'feat', release: 'minor' },
          { type: 'fix', release: 'patch' },
          { type: 'perf', release: 'patch' },
          { type: 'refactor', release: 'patch' },
          { type: 'revert', release: 'patch' },
          { breaking: true, release: 'major' },
        ],
      },
    ],
    [
      '@semantic-release/release-notes-generator',
      {
        preset: 'conventionalcommits',
        presetConfig: {
          types: [
            { type: 'feat', section: 'Features' },
            { type: 'fix', section: 'Bug Fixes' },
            { type: 'perf', section: 'Performance' },
            { type: 'revert', section: 'Reverts' },
            { type: 'refactor', section: 'Refactoring', hidden: true },
            { type: 'docs', hidden: true },
            { type: 'chore', hidden: true },
            { type: 'style', hidden: true },
            { type: 'test', hidden: true },
            { type: 'ci', hidden: true },
          ],
        },
      },
    ],
    // npm trusted publishing (OIDC): no token. It adds provenance by itself when the repository is public.
    // `pnpm pack` in the script rewrites `workspace:*`, which a plain `npm publish` would ship as is.
    [
      '@semantic-release/exec',
      {
        prepareCmd: 'node scripts/release.mjs prepare ${nextRelease.version}',
        publishCmd: 'node scripts/release.mjs publish',
        successCmd:
          'echo "published=true" >> "$GITHUB_OUTPUT" && echo "version=${nextRelease.version}" >> "$GITHUB_OUTPUT"',
      },
    ],
    [
      '@semantic-release/git',
      {
        assets: ['packages/core/package.json', 'packages/lsp/package.json', 'packages/vscode/package.json'],
        message: 'chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}',
      },
    ],
    [
      '@semantic-release/github',
      {
        assets: [
          {
            path: 'packages/vscode/yuhwa.vsix',
            name: 'yuhwa-${nextRelease.version}.vsix',
            label: 'VS Code extension (.vsix)',
          },
        ],
      },
    ],
  ],
};
