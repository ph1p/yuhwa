/**
 * What the import dialog and a dropped file turn into yuhwa source. Besides
 * Mermaid, JSON, SQL and git logs (all through `toSource`), it reads the data
 * the CLI's `yuhwa from` reads: tables (CSV, TSV, JSON arrays, Markdown),
 * package.json files and TypeScript files. Pure, so it is tested without a DOM.
 */
import { fromPackages, fromTable, fromTypeScript, toSource, type TableKind } from 'yuhwa';

export interface ImportFile {
  name: string;
  text: string;
}

export interface Imported {
  source: string;
  /** what was read, for the status line: "Mermaid", "a table", … */
  what: string;
  errors: string[];
  warnings: number;
}

const TYPESCRIPT_FILE = /\.(?:ts|tsx|mts|cts)$/i;
const DECLARATION_FILE = /\.d\.[mc]?ts$/i;
const TABLE_FILE = /\.(?:csv|tsv)$/i;
const PACKAGE_FILE = /(?:^|\/)package\.json$/i;
const PACKAGE_KEYS = ['dependencies', 'devDependencies', 'peerDependencies', 'workspaces'];

const FORMAT_NAMES: Record<string, string> = {
  yuhwa: 'yuhwa',
  json: 'JSON',
  mermaid: 'Mermaid',
  git: 'a git log',
  sql: 'a SQL schema',
};

const isTypeScript = (name: string) => TYPESCRIPT_FILE.test(name) && !DECLARATION_FILE.test(name);

/** runs a converter that throws on input it cannot read */
function attempt(what: string, convert: () => { source: string; warnings: unknown[] }): Imported {
  try {
    const result = convert();
    return { source: result.source, what, errors: [], warnings: result.warnings.length };
  } catch (error) {
    return { source: '', what, errors: [(error as Error).message], warnings: 0 };
  }
}

/** several files at once: TypeScript files become one class diagram, package.json files one graph */
export function importFiles(files: ImportFile[], as?: TableKind): Imported {
  if (files.length > 1 && files.every((file) => isTypeScript(file.name))) {
    return attempt('TypeScript classes', () =>
      fromTypeScript(files.map((file) => ({ path: file.name, text: file.text }))),
    );
  }
  if (files.length > 1 && files.every((file) => PACKAGE_FILE.test(file.name))) {
    return attempt('packages', () => fromPackages(files.map((file) => ({ path: file.name, text: file.text }))));
  }
  if (files.length === 1) {
    return importText(files[0].text, files[0].name, as);
  }
  return {
    source: '',
    what: 'files',
    errors: ['several files import together only when all are .ts files or all are package.json files'],
    warnings: 0,
  };
}

/** a package.json: an object that lists dependencies or workspaces */
function isPackageJson(text: string): boolean {
  try {
    const json = JSON.parse(text);
    return !!json && typeof json === 'object' && !Array.isArray(json) && PACKAGE_KEYS.some((key) => key in json);
  } catch {
    return false;
  }
}

/** a Markdown table: a `|` row, then a `|---|` row */
const isMarkdownTable = (lines: string[]) =>
  lines.length > 1 && lines[0].startsWith('|') && /^\|?\s*:?-{3,}/.test(lines[1]);

/**
 * CSV, TSV or semicolons: every line of the first few has the same number of
 * cells, and nothing in them reads like diagram syntax.
 */
function isDelimited(lines: string[]): boolean {
  const sample = lines.slice(0, 6);
  if (sample.length < 2 || sample.some((line) => /->|--|=>|[{}]/.test(line))) {
    return false;
  }
  return ['\t', ';', ','].some((separator) => {
    const counts = sample.map((line) => line.split(separator).length - 1);
    return counts[0] > 0 && counts.every((count) => count === counts[0]);
  });
}

/** one text, pasted or from a file; `name` helps when it says what the text is */
export function importText(text: string, name = '', as?: TableKind): Imported {
  const trimmed = text.trim();
  if (!trimmed) {
    return { source: '', what: 'nothing', errors: ['nothing to import'], warnings: 0 };
  }
  if (isTypeScript(name)) {
    return attempt('TypeScript classes', () => fromTypeScript([{ path: name, text }]));
  }
  if (PACKAGE_FILE.test(name) || (trimmed.startsWith('{') && isPackageJson(trimmed))) {
    return attempt('packages', () => fromPackages([{ path: name || 'package.json', text }]));
  }
  const table = () => attempt('a table', () => fromTable(text, { as }));
  if (as || TABLE_FILE.test(name) || trimmed.startsWith('[')) {
    return table();
  }
  const converted = toSource(text);
  if (converted.format === 'git' || converted.format === 'sql' || converted.format === 'json') {
    return fromConverted(converted);
  }
  const lines = trimmed.split(/\r?\n/).filter((line) => line.trim());
  if (isMarkdownTable(lines) || isDelimited(lines)) {
    return table();
  }
  return fromConverted(converted);
}

function fromConverted(converted: ReturnType<typeof toSource>): Imported {
  const errors = converted.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
  return {
    source: converted.source,
    what: FORMAT_NAMES[converted.format] ?? converted.format,
    errors:
      errors.length || converted.source.trim() ? errors.map((diagnostic) => diagnostic.message) : ['nothing to import'],
    warnings: converted.diagnostics.length - errors.length,
  };
}
