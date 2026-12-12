/**
 * Node-only: finds and registers third-party plugins for the CLI and the
 * language server. A project names them in `yuhwa.config.js` (or `.mjs`),
 * whose default export may also hold plugin objects, in `yuhwa.config.json`
 * (`{ "plugins": ["yuhwa-plugin-x", "./my-plugin.ts"] }`) or under
 * `"yuhwa": { "plugins": [...] }` in `package.json`; the nearest of these,
 * walking up from the start folder, wins. `--plugin` adds more.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve as resolvePath, sep } from 'node:path';
import { findUp } from '../core/path.ts';
import { use, type YuhwaPlugin } from '../core/plugin.ts';

const isPlugin = (value: unknown): value is YuhwaPlugin =>
  typeof value === 'object' && value !== null && typeof (value as YuhwaPlugin).name === 'string';

/** a module name, a path to a module, or (from a JS config) the plugin itself */
export type PluginSpec = string | YuhwaPlugin;

const JS_CONFIGS = ['yuhwa.config.js', 'yuhwa.config.mjs'];

/** the plugin specs a folder's config names, or undefined when it has none */
function configIn(dir: string): PluginSpec[] | undefined {
  for (const name of JS_CONFIGS) {
    const config = join(dir, name);
    if (existsSync(config)) {
      return specsOf(readModule(config), config);
    }
  }
  const config = join(dir, 'yuhwa.config.json');
  if (existsSync(config)) {
    return specsOf(readJson(config), config);
  }
  const pkg = join(dir, 'package.json');
  if (existsSync(pkg)) {
    const yuhwa = (readJson(pkg) as { yuhwa?: unknown } | null)?.yuhwa;
    return yuhwa === undefined ? undefined : specsOf(yuhwa, `${pkg} "yuhwa"`);
  }
  return undefined;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (thrown) {
    throw new Error(`${path}: ${(thrown as Error).message}`);
  }
}

function readModule(path: string): unknown {
  const require = createRequire(path);
  // a changed CommonJS config loads afresh; Node keeps an ES module until restart
  delete require.cache[path];
  try {
    const module = require(path) as { default?: unknown };
    return module.default ?? module;
  } catch (thrown) {
    throw new Error(`${path}: ${(thrown as Error).message.split('\n')[0]}`);
  }
}

function specsOf(config: unknown, where: string): PluginSpec[] {
  const plugins = (config as { plugins?: unknown } | null)?.plugins ?? [];
  if (!Array.isArray(plugins) || !plugins.every((spec) => typeof spec === 'string' || isPlugin(spec))) {
    throw new Error(`${where}: "plugins" must be a list of module names, paths or plugins`);
  }
  return plugins;
}

/** the nearest config's folder and plugin specs, walking up from `start` */
export function findPluginConfig(start: string): { dir: string; specs: PluginSpec[] } | undefined {
  // the walk uses `/`, which Node's file functions take on every platform
  const from = resolvePath(start).split(sep).join('/').replace(/\/?$/, '/');
  return findUp(
    from,
    (dir) => {
      const specs = configIn(dir);
      return specs && { dir: resolvePath(dir), specs };
    },
    (dir) => existsSync(dir + '.git'),
  );
}

/** the plugins a module exports: its default export or `plugin`, each a plugin or a list of them */
function pluginsOf(module: Record<string, unknown>, spec: string): YuhwaPlugin[] {
  const exported = module.default ?? module.plugin ?? module;
  const plugins = Array.isArray(exported) ? exported : [exported];
  if (!plugins.length || !plugins.every(isPlugin)) {
    throw new Error(`plugin "${spec}" exports no yuhwa plugin (a default export with a "name")`);
  }
  return plugins;
}

/**
 * Loads and registers the plugins of the nearest config above `start` and the
 * `extra` specs (resolved against `start`). A spec is a package name or a
 * path to a module (`.js`, `.mjs`, or `.ts` on Node with type stripping).
 * Returns the registered plugins; throws when one cannot be loaded.
 */
export function loadPlugins(start: string, extra: string[] = []): YuhwaPlugin[] {
  const config = findPluginConfig(start);
  const specs = [
    ...(config?.specs ?? []).map((spec) => ({ spec, from: config!.dir })),
    ...extra.map((spec) => ({ spec, from: resolvePath(start) })),
  ];
  const loaded: YuhwaPlugin[] = [];
  const requires = new Map<string, NodeJS.Require>();
  for (const { spec, from } of specs) {
    if (typeof spec !== 'string') {
      loaded.push(spec);
      continue;
    }
    // require() loads ES modules too (Node 22.12+), so loading stays synchronous
    const require = requires.get(from) ?? createRequire(join(from, 'noop.js'));
    requires.set(from, require);
    let module: Record<string, unknown>;
    try {
      module = require(spec.startsWith('.') ? resolvePath(from, spec) : spec);
    } catch (thrown) {
      throw new Error(`cannot load plugin "${spec}": ${(thrown as Error).message.split('\n')[0]}`);
    }
    loaded.push(...pluginsOf(module, spec));
  }
  use(...loaded);
  return loaded;
}

/** the config plugins found from each folder, so a docs build walks up once per folder */
const nearFolders = new Map<string, YuhwaPlugin[]>();

/**
 * `loadPlugins` for the docs integrations, which render many blocks: the
 * plugins of the config nearest to `file`'s folder, looked up once per folder.
 */
export function usePluginsNear(file: string | undefined): void {
  const dir = file ? dirname(resolvePath(file)) : process.cwd();
  const known = nearFolders.get(dir);
  if (known) {
    // registered again in case `unuse` dropped them; a no-op otherwise
    return use(...known);
  }
  nearFolders.set(dir, loadPlugins(dir));
}
