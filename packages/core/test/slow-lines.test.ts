/**
 * Looks for expressions that backtrack: takes lines from the docs, the panel
 * examples and the converter tests, stretches one spot in each to thousands of
 * characters, and renders them under a time limit. A new pattern such as
 * `(.+?)\s*:` takes seconds here; see `words` in core/lex.ts for what to write
 * instead.
 */
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { RenderPool } from '../src/cli/render-pool.ts';
import { registry } from '../src/core/plugin.ts';
import '../src/index.ts';

/** these take up to 400 ms, a quadratic expression more than two seconds */
const LIMIT_MS = 1500;
/** below the longest line that is read, or nothing would be tested */
const LENGTH = 15_000;
/** spots tried per line */
const MAX_SPOTS = 10;
/** slow lines looked at again and reported: a broken build has hundreds */
const MAX_REPORTED = 20;

const ROOT = join(import.meta.dirname, '../../..');
const read = (pattern: string): string[] =>
  globSync(pattern, { cwd: ROOT, exclude: (name) => String(name).includes('node_modules') }).map((file) =>
    readFileSync(join(ROOT, file), 'utf8'),
  );

function sources(): Set<string> {
  const found = new Set<string>();
  for (const markdown of read('apps/docs/**/*.md')) {
    for (const [, block] of markdown.matchAll(/^```(?:yuhwa|mermaid)[^\n]*\n([\s\S]*?)^```/gm)) {
      found.add(block);
    }
  }
  // the converters' tests hold the widest set of the syntax they read
  for (const code of read('packages/core/test/convert*.test.ts')) {
    for (const [, literal] of code.matchAll(/`([^`$]{10,1500})`/g)) {
      found.add(literal.replaceAll('\\n', '\n').replaceAll('\\t', '\t'));
    }
  }
  for (const kind of registry.panels.values()) {
    found.add(kind.example ?? '');
  }
  return found;
}

/** `line` with one spot stretched, in several ways, each also with an end that cannot be read */
function* stretched(line: string): Generator<string> {
  const spots = [...line.trimEnd().matchAll(/(?<=\S)\s+(?=\S)|(?<=[\p{L}\p{N}"\])])(?=[^\p{L}\p{N}\s_.])/gu)];
  for (const spot of spots.slice(0, MAX_SPOTS)) {
    const before = line.slice(0, spot.index);
    const after = line.slice(spot.index + spot[0].length);
    yield `${before}${' '.repeat(LENGTH)}${after}`;
    yield `${before}${' '.repeat(LENGTH)}!`;
  }
  const [part] = line.match(/\S+\s*$|\S+\s+/) ?? [];
  if (part) {
    yield `${line}${` ${part}`.repeat(LENGTH / (part.length + 1))} [ !`;
  }
}

const firstWord = (line = ''): string => line.trim().split(/\s/)[0];

/** each kind of line once per kind of diagram: the words themselves do not matter */
function cases(): Map<string, string> {
  const found = new Map<string, string>();
  const seen = new Set<string>();
  for (const source of sources()) {
    const lines = source.split('\n');
    const header = firstWord(lines.find((line) => line.trim()));
    lines.forEach((line, index) => {
      const opened = lines.slice(0, index).filter((above) => above.includes('{'));
      const block = firstWord(opened.at(-1));
      const first = firstWord(line);
      const shape = `${header}|${block}|${/^\p{L}+$/u.test(first) ? first : ''}|${line.replace(/[\p{L}\p{N}_.]+/gu, 'a')}`;
      if (!line.trim() || seen.has(shape)) {
        return;
      }
      seen.add(shape);
      const variants = [...stretched(line)];
      // several in one render, unless each opens a block that the next would end up in
      const groups = /[{[(]\s*$/.test(line) ? variants.map((variant) => [variant]) : [variants];
      for (const group of groups.filter((some) => some.length)) {
        found.set(
          [...lines.slice(0, index), ...group, ...lines.slice(index + 1)].join('\n'),
          `${header}: ${line.trim()}`,
        );
      }
    });
  }
  return found;
}

test('no line takes long to read, however it is stretched', async () => {
  const all = cases();
  assert.ok(all.size > 1000, `only ${all.size} cases`);
  /** the names of the sources that took too long, by source */
  const slow = async (tried: Iterable<string>, size?: number): Promise<Map<string, string>> => {
    const pool = new RenderPool({ timeout: LIMIT_MS, size, maxWaiting: Infinity });
    const late = new Map<string, string>();
    await Promise.all(
      [...tried].map((source) =>
        pool.render({ source }).catch((error: Error) => late.set(source, `${all.get(source)} (${error.message})`)),
      ),
    );
    pool.close();
    return late;
  };
  // again one at a time: a busy machine is slow too
  const suspects = [...(await slow(all.keys())).keys()].slice(0, MAX_REPORTED);
  assert.deepEqual([...(await slow(suspects, 1)).values()], []);
});
