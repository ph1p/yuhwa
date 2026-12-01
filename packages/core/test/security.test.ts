import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EDGE_PROPS,
  GROUP_PROPS,
  KNOWN_SETTINGS,
  NODE_PROPS,
  PANEL_PROPS,
  PANELS,
  THEME_KEYS,
  isSafeLink,
  render,
} from '../src/index.ts';

// An SVG is often inlined into a page (`<yuhwa-diagram>`, the markdown
// integrations, the docs). Nothing a diagram says may add markup or script.
const PAYLOADS = ['red" zz9="1', 'x</style><zz9>', 'javascript:zz9()', ' JaVa\tScRiPt:zz9()'];

function leak(svg: string): string | undefined {
  if (/<zz9/.test(svg)) {
    return 'element';
  }
  // oxlint-disable-next-line no-control-regex -- control characters are the attack
  if (/href="[\s\u0000-\u001f]*j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:/i.test(svg)) {
    return 'javascript: link';
  }
  // with every double-quoted value blanked, a tag must not carry the marker
  for (const tag of svg.match(/<[a-zA-Z][^>]*>/g) ?? []) {
    if (/\szz9=/.test(tag.replace(/"[^"]*"/g, '""'))) {
      return tag;
    }
  }
  return undefined;
}

function check(src: string) {
  const r = render(src);
  const found = leak(r.svg);
  assert.equal(found, undefined, `${src}\n=> ${found}`);
}

const quoted = (p: string) => JSON.stringify(p);

test('no prop, setting or theme key can inject markup', () => {
  for (const p of PAYLOADS) {
    for (const k of NODE_PROPS) {
      check(`a [${k}: ${quoted(p)}]\na -> b`);
    }
    for (const k of EDGE_PROPS) {
      check(`a -> b: x [${k}: ${quoted(p)}]`);
    }
    for (const k of GROUP_PROPS) {
      check(`group g "G" [${k}: ${quoted(p)}] {\n  a\n}`);
    }
    for (const k of KNOWN_SETTINGS) {
      check(`${k}: ${p}\na -> b`);
    }
    for (const k of Object.keys(THEME_KEYS)) {
      check(`theme t {\n  ${k}: ${p}\n}\ntheme: t\na -> b`);
    }
    for (const kind of PANELS.keys()) {
      for (const k of PANEL_PROPS) {
        check(`${kind} x "X" [${k}: ${quoted(p)}] {\n}`);
      }
    }
    check(`a "{${p}: hi}"`);
  }
});

function markdownFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name.startsWith('.') || e.name === 'node_modules'
      ? []
      : e.isDirectory()
        ? markdownFiles(join(dir, e.name))
        : e.name.endsWith('.md')
          ? [join(dir, e.name)]
          : [],
  );
}

// panel bodies have their own syntax: mutate every value in the docs examples
test('no value in any docs example can inject markup', () => {
  const docs = join(import.meta.dirname, '../../../apps/docs');
  let n = 0;
  for (const file of markdownFiles(docs)) {
    for (const m of readFileSync(file, 'utf8').matchAll(/^```yuhwa[^\n]*\n([\s\S]*?)^```/gm)) {
      const lines = m[1].split('\n');
      lines.forEach((line, i) => {
        const sites: [number, number][] = [];
        for (const s of line.matchAll(/[\w-]+\s*:\s*([^,\]\n{}]+)/dg)) {
          sites.push(s.indices![1]!);
        }
        for (const s of line.matchAll(/\[([^\]:,]+)\]/dg)) {
          sites.push(s.indices![1]!);
        }
        for (const [a, z] of sites) {
          for (const p of [PAYLOADS[0], PAYLOADS[1], PAYLOADS[2]]) {
            n++;
            lines[i] = line.slice(0, a) + p + line.slice(z);
            check(lines.join('\n'));
          }
        }
        lines[i] = line;
      });
    }
  }
  assert.ok(n > 500, `only ${n} mutations`);
});

test('isSafeLink allows web, mail, anchors and relative paths only', () => {
  for (const ok of [
    'https://x.dev',
    'http://x',
    'mailto:a@b.c',
    '#top',
    '/docs',
    './a.svg',
    'page.html',
    'a:b/c'.slice(2),
  ]) {
    assert.ok(isSafeLink(ok), ok);
  }
  for (const bad of ['javascript:alert(1)', ' JavaScript:x', 'java\tscript:x', 'data:text/html,x', 'vbscript:x']) {
    assert.ok(!isSafeLink(bad), bad);
  }
});

test('an unsafe link is dropped with a warning, a safe one is kept', () => {
  const bad = render('a [link: "javascript:alert(1)"]');
  assert.doesNotMatch(bad.svg, /<a /);
  assert.ok(bad.diagnostics.some((d) => /link .* is not rendered/.test(d.message)));
  assert.match(render('a [link: https://x.dev]').svg, /<a href="https:\/\/x.dev" target="_blank"/);
});

test('an unsafe colour falls back to the theme colour', () => {
  const svg = render('a [fill: "red\\" onclick=\\"x"]').svg;
  assert.doesNotMatch(svg, /onclick/);
  assert.match(render('a [fill: rgb(1, 2, 3)]').svg, /fill="rgb\(1, 2, 3\)"/);
  assert.match(render('a [fill: hsl(350 80% 50% / 0.5)]').svg, /fill="hsl\(350 80% 50% \/ 0.5\)"/);
});
