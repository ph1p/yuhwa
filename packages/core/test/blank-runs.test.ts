/** A long run of blanks (or repeated parts) in one line must not stall the parser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyLines } from '../src/convert/mermaid/lines.ts';
import { registry } from '../src/core/plugin.ts';
import { render } from '../src/index.ts';
import { parseSeq } from '../src/plugins/sequence/parse.ts';
import { quick } from './timing.ts';

const BLANKS = ' '.repeat(2000);
/** far above a normal render, far below the several seconds a cubic expression needs */
const LIMIT_MS = 1500;

/** shorter: this renders hundreds of lines, and a cubic expression still takes over two seconds */
const SWEEP_BLANKS = ' '.repeat(1000);
const SWEEP_LIMIT_MS = 1000;

/** `~` marks where the blanks go; every line here once took more than five seconds */
const LINES: Record<string, string> = {
  'native class': 'class~!',
  'flowchart class': 'flowchart LR\nclass~!',
  'state class': 'stateDiagram-v2\nclass~!',
  'sequence message': 'sequenceDiagram\n  A->>~x',
  'sequence note': 'sequenceDiagram\n  note left of~x',
  'use case label': 'usecase-beta\n  U(~!',
  'use case entity': 'usecase-beta\n  A~!',
  'use case relation': 'usecase-beta\n  A~x~-->~B~!',
  'agentflow label': 'agentflow-beta\n  a[~!',
  'agentflow link': 'agentflow-beta\n  a --~x',
  'architecture item': 'architecture-beta\n  service a~!',
  'treemap item': 'treemap-beta\n"A"\n  "B"~:~x~!',
  'treemap plain item': 'treemap-beta\nA~b~!',
  'Mermaid wardley component': 'wardley-beta\n  component~!',
  'Mermaid wardley pipeline': 'wardley-beta\n  pipeline~!',
  'Mermaid wardley evolve': 'wardley-beta\n  evolve~!',
  'Mermaid wardley note': 'wardley-beta\n  note~!',
  'wardley note': 'wardley map "Map" {\n  note~!\n}',
  'wardley accelerator': 'wardley map "Map" {\n  accelerator~!\n}',
  'timing lane': 'timing {\n  A~b~!\n}',
  'journey task': 'journey {\n  A~b~: 5~: c~!\n}',
  'journey section': 'journey {\n  ---~A~-\n}',
  'gantt section': 'gantt {\n  ---~A~-\n}',
  'sankey flow': 'sankey {\n  A~->~B~:~x\n}',
  'venn sets': 'venn {\n  A~,~B~[ !\n}',
  'chart item': 'chart bar {\n  A~b~!\n}',
  'chart series': 'chart line {\n  A~b~1 2 !\n}',
  'timeline event': 'timeline {\n  A~b~!\n}',
  'treemap line': 'treemap {\n  A~b~!\n}',
  'quadrant point': 'quadrant {\n  A~at~0.5~!\n}',
  'git commit': 'git {\n  commit~A~b~[ !\n}',
};

for (const [name, source] of Object.entries(LINES)) {
  test(`blank runs stay fast: ${name}`, () => {
    quick(source.replaceAll('~', BLANKS), LIMIT_MS, name);
  });
}

test('blank runs stay fast in every panel example', () => {
  for (const [name, kind] of registry.panels) {
    const lines = (kind.example ?? '').split('\n');
    lines.forEach((line, index) => {
      for (const gap of line.trimEnd().matchAll(/(?<=\S)\s+(?=\S)/g)) {
        const broken = `${line.slice(0, gap.index)}${SWEEP_BLANKS}${line.slice(gap.index).trim()}${SWEEP_BLANKS}!`;
        quick(
          [...lines.slice(0, index), broken, ...lines.slice(index + 1)].join('\n'),
          SWEEP_LIMIT_MS,
          `${name}: ${line.trim()}`,
        );
      }
    });
  }
});

test('a line dashed like a section stays fast', () => {
  for (const kind of ['gantt', 'journey']) {
    quick(`${kind} {\n  ${'-'.repeat(20_000)} A\n}`, LIMIT_MS, kind);
  }
});

test('many venn sets on an unreadable line stay fast', () => {
  quick(`venn {\n  ${Array(200).fill('A').join(',   ')} [ !\n}`, LIMIT_MS, 'venn');
});

test('names of several words still read', () => {
  const texts = (source: string): string => {
    const { svg, diagnostics } = render(source);
    assert.deepEqual(diagnostics, []);
    return svg;
  };
  assert.match(texts('sequenceDiagram\n  participant A as Web  App\n  A ->> B : hi there'), /hi there/);
  assert.match(texts('treemap-beta\n"Big part"\n  "Small part" : 5'), /Small part/);
  assert.match(texts('journey day {\n  --- First day ---\n  Make tea: 5 by Me\n}'), /First day/);
  assert.match(texts('gantt plan {\n  --- Phase one ---\n  Design: 3d from 2026-01-01\n}'), /Phase one/);
  assert.match(texts('venn sets {\n  "A, B", C d: both\n}'), /C d/);
});

test('Mermaid lines collapse blank runs outside quotes only', () => {
  const lines = ['  a   b "c   d" e   f', '  "open   end', '  still   open"   x   y'];
  assert.deepEqual(
    bodyLines(lines, 0).map((line) => line.text),
    ['a b "c   d" e f', '"open   end', 'still   open" x y'],
  );
});

test('a very long blank run in a Mermaid line stays fast', () => {
  // just below the longest line that is read
  const blanks = ' '.repeat(19_000);
  for (const header of ['sequenceDiagram', 'treemap-beta', 'journey', 'gantt', 'pie', 'erDiagram']) {
    quick(`${header}\na${blanks}b`, LIMIT_MS, header);
  }
});

test('a sequence divider reads with and without closing dashes', () => {
  const dividers = (line: string): unknown[] =>
    parseSeq([line], {}, () => {}).steps.map((step) => ({ ...step, at: 0 }));
  for (const line of ['--- Later ---', '--- Later', '---Later-----']) {
    assert.deepEqual(dividers(line), [{ kind: 'divider', text: 'Later', at: 0 }], line);
  }
});
