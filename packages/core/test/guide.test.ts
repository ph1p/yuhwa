import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, render } from '../src/index.ts';
import { guide, guideFor } from '../src/core/guide.ts';

const GUIDE = guide();
import { registry } from '../src/core/plugin.ts';
import { KNOWN_SETTINGS } from '../src/core/parse.ts';
import { NODE_PROPS, EDGE_PROPS, GROUP_PROPS, PANEL_PROPS } from '../src/core/lint.ts';
import { THEME_KEYS, THEME_NAMES } from '../src/core/theme.ts';
import { editingOf } from '../src/core/edit/editing.ts';

test('every yuhwa snippet in the AI guide parses cleanly', () => {
  const blocks = [...GUIDE.matchAll(/```yuhwa\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 2);
  for (const b of blocks) {
    assert.deepEqual(parse(b).diagnostics, [], b);
  }
  const json = [...GUIDE.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const j of json) {
    assert.deepEqual(render(j).diagnostics, [], j);
  }
});

test('the AI guide names every setting, prop, theme key and panel', () => {
  const names = [...KNOWN_SETTINGS, ...NODE_PROPS, ...EDGE_PROPS, ...GROUP_PROPS, ...PANEL_PROPS];
  for (const n of [...names, ...Object.keys(THEME_KEYS), ...THEME_NAMES]) {
    assert.match(GUIDE, new RegExp(`\\b${n}\\b`), n);
  }
});

test('every built-in panel describes its body and its layout parts', () => {
  for (const p of registry.panels.values()) {
    assert.ok(p.guide, `${p.name}: no guide`);
    // the first letter is capitalised after the title and description
    assert.ok(GUIDE.includes(p.guide.slice(1)), p.name);
    if (editingOf(p).handles) {
      assert.ok(p.layoutParts && guideFor(p.name)?.includes(p.layoutParts), `${p.name}: no layoutParts`);
    }
  }
});

test('the AI guide names the card header props as they are written now', () => {
  const header = GUIDE.match(/`font-size`\/`font-weight`\/`([\w-]+)` style the header/);
  assert.ok(header && NODE_PROPS.includes(header[1]), `unknown header prop "${header?.[1]}"`);
});

test('the AI guide helps pick every built-in panel kind', () => {
  const pick = GUIDE.match(/## Pick the construct\n([\s\S]*?)\n## /)?.[1] ?? '';
  for (const name of registry.panels.keys()) {
    assert.ok(pick.includes('`' + name + '`'), name);
  }
});
