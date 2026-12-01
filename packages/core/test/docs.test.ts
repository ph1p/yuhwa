import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, THEME_KEYS } from '../src/index.ts';

const resolve = (p: string) => {
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return undefined;
  }
};
const DOCS = join(import.meta.dirname, '../../../apps/docs');

function markdownFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name.startsWith('.')
      ? []
      : e.isDirectory()
        ? markdownFiles(join(dir, e.name))
        : e.name.endsWith('.md')
          ? [join(dir, e.name)]
          : [],
  );
}

// the docs build fails on these too; this gives the same signal in `pnpm test`
test('every rendered yuhwa block in the docs is free of errors', () => {
  let count = 0;
  for (const file of markdownFiles(DOCS)) {
    for (const m of readFileSync(file, 'utf8').matchAll(/^```yuhwa([^\n]*)\n([\s\S]*?)^```/gm)) {
      if (m[1].includes('no-render')) {
        continue;
      }
      count++;
      const errors = render(m[2], { file, resolve }).diagnostics.filter((d) => d.severity === 'error');
      assert.deepEqual(errors, [], `${file}\n${m[2]}`);
    }
  }
  assert.ok(count > 20, `only ${count} blocks found`);
});

test('the themes guide lists every theme key', () => {
  const md = readFileSync(join(DOCS, 'guide/themes.md'), 'utf8');
  for (const k of Object.keys(THEME_KEYS)) {
    assert.ok(md.includes(`\`${k}\``), k);
  }
});
