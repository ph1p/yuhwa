/**
 * The thread `yuhwa serve` renders in (see render-pool.ts). It answers each
 * request in turn; a render that never ends is stopped from outside.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { render } from '../index.ts';
import { loadPlugins } from '../integrations/plugins.ts';
import type { PoolPlugins, Rendered, RenderReply, RenderRequest } from './render-pool.ts';
import { stats } from './report.ts';

function answer({ source, theme }: RenderRequest): Rendered {
  const { svg, format, diagram, layout, diagnostics } = render(source, { theme });
  return {
    svg,
    format,
    diagnostics,
    stats: stats(diagram),
    title: diagram.settings.title,
    background: layout.theme.background,
  };
}

const reply = (message: RenderReply) => parentPort!.postMessage(message);

const { cwd, plugins } = workerData as PoolPlugins;
// plugins live in a registry per thread, so the main thread's do not reach this one
loadPlugins(cwd, plugins);

parentPort!.on('message', (request: RenderRequest) => {
  try {
    reply({ kind: 'rendered', rendered: answer(request) });
  } catch (error) {
    reply({ kind: 'failed', message: (error as Error).message });
  }
});
reply({ kind: 'ready' });
