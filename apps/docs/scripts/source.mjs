// docs:dev only (node --import): load `yuhwa` from packages/core/src instead of
// dist, so the docs render with the working tree and no package build. The
// bundled VitePress config imports yuhwa by its resolved dist file URL, so map
// each export's dist file to its `yuhwa-source` entry; Node strips the types.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const core = new URL('../../../packages/core/', import.meta.url);
const { exports } = JSON.parse(readFileSync(new URL('package.json', core), 'utf8'));

const toSource = new Map();
for (const target of Object.values(exports)) {
  if (typeof target === 'object' && target['yuhwa-source'] && target.default) {
    toSource.set(new URL(target.default, core).href, new URL(target['yuhwa-source'], core).href);
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    const source = toSource.get(resolved.url);
    return source ? { url: source, shortCircuit: true } : resolved;
  },
});
