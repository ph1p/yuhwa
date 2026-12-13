import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const workspace = resolve(import.meta.dirname, '..');
const extension = resolve(workspace, 'packages/vscode');
const options = { stdio: 'inherit' };

// On Windows the VS Code CLI is a .cmd file. Expand the paths inside quotes so
// workspaces with spaces also reach the CLI as single arguments.
const result =
  process.platform === 'win32'
    ? spawnSync('code --new-window --wait --extensionDevelopmentPath="%YUHWA_DEV_EXTENSION%" "%YUHWA_DEV_WORKSPACE%"', {
        ...options,
        shell: true,
        env: { ...process.env, YUHWA_DEV_EXTENSION: extension, YUHWA_DEV_WORKSPACE: workspace },
      })
    : spawnSync('code', ['--new-window', '--wait', `--extensionDevelopmentPath=${extension}`, workspace], options);

if (result.error) {
  console.error(`Could not launch VS Code. Make sure the code command is on your PATH. (${result.error.message})`);
}
process.exitCode = result.status ?? 1;
