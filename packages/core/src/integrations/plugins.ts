/**
 * Node-only: reads the project config for the CLI, the language server and
 * the docs integrations. A project writes it as `yuhwa.config.js` (or
 * `.mjs`), whose default export may also hold plugin objects, as
 * `yuhwa.config.json` (`{ "plugins": ["yuhwa-plugin-x", "./my-plugin.ts"],
 * "settings": { "theme": "midnight" } }`) or under `"yuhwa"` in
 * `package.json`; the nearest of these, walking up from the start folder,
 * wins. Besides `plugins` it may set `settings`, `vars`, `classes` and
 * `themes`, which every diagram starts with. `--plugin` adds more plugins.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve as resolvePath, sep } from 'node:path';
import { findUp } from '../core/path.ts';
import { use, type YuhwaPlugin } from '../core/plugin.ts';
import type { ParseOptions } from '../core/state.ts';

const isPlugin = (value: unknown): value is YuhwaPlugin =>
  typeof value === 'object' && value !== null && typeof (value as YuhwaPlugin).name === 'string';

/** a module name, a path to a module, or (from a JS config) the plugin itself */
export type PluginSpec = string | YuhwaPlugin;

/** what a project config gives every diagram; the diagram's own settings and definitions win */
export type ProjectDefaults = Pick<ParseOptions, 'settings' | 'vars' | 'classes' | 'themes'>;

const DEFAULT_KEYS = ['settings', 'vars', 'classes', 'themes'] as const;

export interface ProjectConfig {
  /** the folder of the config file, which plugin paths are relative to */
  dir: string;
  specs: PluginSpec[];
  defaults: ProjectDefaults;
}

const JS_CONFIGS = ['yuhwa.config.js', 'yuhwa.config.mjs'];

/** a folder's config, or undefined when it has none */
function configIn(dir: string): Omit<ProjectConfig, 'dir'> | undefined {
  for (const name of JS_CONFIGS) {
    const config = join(dir, name);
    if (existsSync(config)) {
      return readConfig(readModule(config), config);
    }
  }
  const config = join(dir, 'yuhwa.config.json');
  if (existsSync(config)) {
    return readConfig(readJson(config), config);
  }
  const pkg = join(dir, 'package.json');
  if (existsSync(pkg)) {
    const yuhwa = (readJson(pkg) as { yuhwa?: unknown } | null)?.yuhwa;
    return yuhwa === undefined ? undefined : readConfig(yuhwa, `${pkg} "yuhwa"`);
  }
  return undefined;
}

function readConfig(config: unknown, where: string): Omit<ProjectConfig, 'dir'> {
  const fields = (config ?? {}) as Record<string, unknown>;
  const defaults: ProjectDefaults = {};
  for (const key of DEFAULT_KEYS) {
    const value = fields[key];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error(`${where}: "${key}" must be an object`);
    }
    defaults[key] = value as never;
  }
  return { specs: specsOf(fields.plugins ?? [], where), defaults };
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

/** the nearest config, walking up from `start` */
export function findProjectConfig(start: string): ProjectConfig | undefined {
  // the walk uses `/`, which Node's file functions take on every platform
  const from = resolvePath(start).split(sep).join('/').replace(/\/?$/, '/');
  return findUp(
    from,
    (dir) => {
      const config = configIn(dir);
      return config && { dir: resolvePath(dir), ...config };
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

const folderOf = (file: string | undefined) => (file ? dirname(resolvePath(file)) : process.cwd());

/** the defaults of the config nearest each folder, so a file's are looked up once */
const defaultsNear = new Map<string, ProjectDefaults>();

/** the `settings`, `vars`, `classes` and `themes` of the config nearest `file` (or the current folder) */
export function projectDefaults(file: string | undefined): ProjectDefaults {
  const dir = folderOf(file);
  let defaults = defaultsNear.get(dir);
  if (!defaults) {
    defaultsNear.set(dir, (defaults = findProjectConfig(dir)?.defaults ?? {}));
  }
  return defaults;
}

/** the config plugins and defaults found from each folder, so a docs build walks up once per folder */
const nearFolders = new Map<string, { plugins: YuhwaPlugin[]; defaults: ProjectDefaults }>();

/**
 * For the docs integrations, which render many blocks: registers the plugins
 * of the config nearest `file` and returns its defaults, looked up once per folder.
 */
export function useProjectNear(file: string | undefined): ProjectDefaults {
  const dir = folderOf(file);
  const known = nearFolders.get(dir);
  if (known) {
    // registered again in case `unuse` dropped them; a no-op otherwise
    use(...known.plugins);
    return known.defaults;
  }
  const config = findProjectConfig(dir);
  const defaults = config?.defaults ?? {};
  nearFolders.set(dir, { plugins: loadSpecs(config, dir), defaults });
  return defaults;
}

/** drops what was looked up, for a config that changed */
export function forgetProjectConfigs(): void {
  defaultsNear.clear();
  nearFolders.clear();
}

/** `opts` with a config's defaults under it: per key, what `opts` sets wins */
export function withDefaults<T extends ProjectDefaults>(opts: T, defaults: ProjectDefaults): T {
  const merged: ProjectDefaults = { ...opts };
  for (const key of DEFAULT_KEYS) {
    if (defaults[key]) {
      merged[key] = { ...defaults[key], ...opts[key] } as never;
    }
  }
  return merged as T;
}
