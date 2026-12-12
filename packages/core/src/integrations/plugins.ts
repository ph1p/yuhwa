/**
 * Node-only: reads the project config for the CLI, the language server and
 * the docs integrations. A project writes it as `yuhwa.config.ts` (or `.mts`,
 * `.js`, `.mjs`), whose default export may also hold plugin objects, as
 * `yuhwa.config.json` (`{ "plugins": ["yuhwa-plugin-x", "./my-plugin.ts"],
 * "settings": { "theme": "midnight" } }`) or under `"yuhwa"` in
 * `package.json`; the nearest of these, walking up from the start folder,
 * wins. Besides `plugins` it may set `kit`, `settings`, `vars`, `classes` and
 * `themes`, which every diagram shares. `--plugin` adds more plugins.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { use, type YuhwaPlugin } from '../core/plugin.ts';
import type { SharedOptions } from '../core/state.ts';

const isPlugin = (value: unknown): value is YuhwaPlugin =>
  typeof value === 'object' && value !== null && typeof (value as YuhwaPlugin).name === 'string';

/** a module name, a path to a module, or (from a JS config) the plugin itself */
export type PluginSpec = string | YuhwaPlugin;

export interface ProjectConfig {
  /** the folder of the config file, which plugin and kit paths are relative to */
  dir: string;
  specs: PluginSpec[];
  /** what every diagram below it shares, kit paths made absolute; the diagram's own settings win */
  shared: SharedOptions;
}

/** modules come first; `.ts` and `.mts` need Node with type stripping (22.18+) */
const CONFIG_MODULES = ['yuhwa.config.ts', 'yuhwa.config.mts', 'yuhwa.config.js', 'yuhwa.config.mjs'];

const TABLE_KEYS = ['settings', 'vars', 'classes', 'themes'] as const;

/** a folder's own config, or undefined when it has none */
function configIn(dir: string): ProjectConfig | undefined {
  for (const name of CONFIG_MODULES) {
    const config = join(dir, name);
    if (existsSync(config)) {
      return readConfig(readModule(config), config, dir);
    }
  }
  const config = join(dir, 'yuhwa.config.json');
  if (existsSync(config)) {
    return readConfig(readJson(config), config, dir);
  }
  const pkg = join(dir, 'package.json');
  if (existsSync(pkg)) {
    const yuhwa = (readJson(pkg) as { yuhwa?: unknown } | null)?.yuhwa;
    return yuhwa === undefined ? undefined : readConfig(yuhwa, `${pkg} "yuhwa"`, dir);
  }
  return undefined;
}

function readConfig(config: unknown, where: string, dir: string): ProjectConfig {
  const fields = (config ?? {}) as Record<string, unknown>;
  const shared: SharedOptions = {};
  for (const key of TABLE_KEYS) {
    const value = fields[key];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error(`${where}: "${key}" must be an object`);
    }
    shared[key] = value as never;
  }
  const { kit } = fields;
  if (kit !== undefined) {
    const kits = typeof kit === 'string' ? [kit] : kit;
    if (kits !== false && !(Array.isArray(kits) && kits.every((path) => typeof path === 'string'))) {
      throw new Error(`${where}: "kit" must be a path, a list of paths or false`);
    }
    shared.kit = kits && kits.map((path) => resolvePath(dir, path));
  }
  return { dir, specs: specsOf(fields.plugins ?? [], where), shared };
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

function specsOf(plugins: unknown, where: string): PluginSpec[] {
  if (!Array.isArray(plugins) || !plugins.every((spec) => typeof spec === 'string' || isPlugin(spec))) {
    throw new Error(`${where}: "plugins" must be a list of module names, paths or plugins`);
  }
  return plugins;
}

/** the config nearest each folder looked at (null: none), until `forgetProjectConfigs` */
const nearest = new Map<string, ProjectConfig | null>();

/** the nearest config, walking up from `start` to the repository root (the folder with `.git`) */
export function findProjectConfig(start: string): ProjectConfig | undefined {
  const dir = resolvePath(start);
  let found = nearest.get(dir);
  if (found === undefined) {
    const parent = dirname(dir);
    const top = parent === dir || existsSync(join(dir, '.git'));
    found = configIn(dir) ?? (top ? null : (findProjectConfig(parent) ?? null));
    nearest.set(dir, found);
  }
  return found ?? undefined;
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
  return loadSpecs(findProjectConfig(start), start, extra);
}

function loadSpecs(config: ProjectConfig | undefined, start: string, extra: string[] = []): YuhwaPlugin[] {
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

/** the folder a file is in, or the current folder */
const folderOf = (file: string | undefined) => (file ? dirname(resolvePath(file)) : process.cwd());

/** the nearest config to `file` (or to the current folder) */
export const projectConfigFor = (file: string | undefined): ProjectConfig | undefined =>
  findProjectConfig(folderOf(file));

/** each config's plugins, loaded once */
const pluginsOfConfig = new Map<string, YuhwaPlugin[]>();

/** For the docs integrations, which render many blocks: registers the plugins of the config nearest `file`. */
export function usePluginsNear(file: string | undefined): void {
  const config = projectConfigFor(file);
  if (!config) {
    return;
  }
  const known = pluginsOfConfig.get(config.dir);
  if (known) {
    // registered again in case `unuse` dropped them; a no-op otherwise
    use(...known);
  } else {
    pluginsOfConfig.set(config.dir, loadSpecs(config, config.dir));
  }
}

/** drops what was read, for a config that changed */
export function forgetProjectConfigs(): void {
  nearest.clear();
  pluginsOfConfig.clear();
}

/** `opts` over a config's shared options: per table key, and for the kit, what `opts` sets wins */
export function withShared<T extends SharedOptions>(opts: T, shared: SharedOptions): T {
  const merged: SharedOptions = { ...opts, kit: opts.kit ?? shared.kit };
  for (const key of TABLE_KEYS) {
    if (shared[key]) {
      merged[key] = { ...shared[key], ...opts[key] } as never;
    }
  }
  return merged as T;
}
