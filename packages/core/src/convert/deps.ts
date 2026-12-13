/**
 * Package dependencies as a graph: reads package.json files and draws which
 * package depends on which.
 *
 * - **A workspace** (several package.json files): one node per package and an
 *   edge for each dependency on another package of the workspace. Outside
 *   dependencies are left out unless `external` is set.
 * - **One package:** the package and every dependency it lists.
 *
 * Runtime dependencies are solid edges, dev dependencies dashed and peer
 * dependencies dotted. Pure: give it the files, it does no I/O.
 */
import type { ConvertResult } from './mermaid.ts';
import { quote, settingValue, toId } from './mermaid/util.ts';

export interface PackageFile {
  /** where the file is, such as packages/core/package.json; shown on warnings */
  path: string;
  text: string;
}

export interface DepsOptions {
  title?: string;
  /** draw dependencies from outside the workspace too (always on for one package) */
  external?: boolean;
  /** leave dev dependencies out */
  production?: boolean;
  direction?: 'down' | 'right';
}

interface PackageInfo {
  name: string;
  version?: string;
  /** [dependency name, kind, version range] */
  deps: [string, Kind, string][];
}

type Kind = 'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies';

const ARROWS: Record<Kind, string> = {
  dependencies: '->',
  optionalDependencies: '->',
  devDependencies: '-->',
  peerDependencies: '..>',
};

/** builds yuhwa source from package.json files */
export function fromPackages(files: PackageFile[], opts: DepsOptions = {}): ConvertResult {
  const warnings: ConvertResult['warnings'] = [];
  const packages: PackageInfo[] = [];
  for (const file of files) {
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(file.text);
    } catch (error) {
      warnings.push({ line: 0, message: `deps: ${file.path} is not valid JSON (${(error as Error).message})` });
      continue;
    }
    const name = typeof json.name === 'string' ? json.name : file.path.replace(/\/?package\.json$/, '') || 'root';
    const deps: PackageInfo['deps'] = [];
    for (const kind of Object.keys(ARROWS) as Kind[]) {
      if (opts.production && kind === 'devDependencies') {
        continue;
      }
      const list = json[kind];
      if (list && typeof list === 'object') {
        for (const [dependency, range] of Object.entries(list as Record<string, unknown>)) {
          if (!deps.some(([listed]) => listed === dependency)) {
            deps.push([dependency, kind, String(range)]);
          }
        }
      }
    }
    packages.push({ name, version: typeof json.version === 'string' ? json.version : undefined, deps });
  }
  if (!packages.length) {
    throw new Error('deps: no package.json to read');
  }

  // a workspace root without its own dependencies only adds noise
  const drawn =
    packages.length > 1
      ? packages.filter(
          (pkg, index) =>
            index > 0 || pkg.deps.some(([dependency]) => packages.some((other) => other.name === dependency)),
        )
      : packages;
  const local = new Set(drawn.map((pkg) => pkg.name));
  const external = opts.external || drawn.length === 1;

  const ids = new Map<string, string>();
  const taken = new Set<string>();
  const idOf = (name: string) => {
    let nodeId = ids.get(name);
    if (!nodeId) {
      const base = toId(name.replace(/^@/, ''));
      nodeId = base;
      for (let suffix = 2; taken.has(nodeId); suffix++) {
        nodeId = `${base}_${suffix}`;
      }
      taken.add(nodeId);
      ids.set(name, nodeId);
    }
    return nodeId;
  };

  const nodes: string[] = [];
  const outside: string[] = [];
  const edges: string[] = [];
  for (const pkg of drawn) {
    nodes.push(`${idOf(pkg.name)} ${quote(pkg.name)}${pkg.version ? ` [sub: ${quote(pkg.version)}]` : ''}`);
  }
  for (const pkg of drawn) {
    for (const [dependency, kind, range] of pkg.deps) {
      const inside = local.has(dependency);
      if (!inside && !external) {
        continue;
      }
      if (!inside && !ids.has(dependency)) {
        outside.push(`  ${idOf(dependency)} ${quote(dependency)}`);
      }
      // workspace:* says nothing a reader needs
      const label = inside || range.startsWith('workspace:') ? '' : `: ${quote(range)}`;
      edges.push(`${idOf(pkg.name)} ${ARROWS[kind]} ${idOf(dependency)}${label}`);
    }
  }

  const head = [
    opts.title ? `title: ${settingValue(opts.title)}` : '',
    `direction: ${opts.direction ?? (drawn.length === 1 ? 'right' : 'down')}`,
  ].filter(Boolean);
  const lines = [...head, '', ...nodes];
  if (outside.length) {
    lines.push('', 'external "external" [dashed] {', ...outside, '}');
  }
  if (edges.length) {
    lines.push('', ...edges);
  } else if (drawn.length > 1) {
    warnings.push({ line: 0, message: 'deps: no package depends on another; --external draws outside dependencies' });
  }
  return { source: lines.join('\n') + '\n', warnings };
}
