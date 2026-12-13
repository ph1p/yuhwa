import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addNode, groupNodes, parse, removeElement } from 'yuhwa';
import { SaveQueue, SourceTyping } from '../src/editing.ts';

test('grouping existing nodes preserves their declarations and edges', () => {
  const source = 'a "Start" [red]\r\na -> b: next\r\nlayout {\r\n  a at 20 40\r\n}\r\n';
  const next = groupNodes(source, 'selection', ['a', 'b']);
  const d = parse(next);
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.nodes.get('a')?.label, 'Start');
  assert.equal(d.edges.length, 1);
  assert.equal(d.nodes.get('a')?.group, 'selection');
  assert.equal(d.nodes.get('b')?.group, 'selection');
  assert.deepEqual(d.layout.nodes.a, { x: 20, y: 40 });
  assert.equal(removeElement(next, { kind: 'group', id: 'selection' }), source);
  const extended = parse(addNode(next, { id: 'c', group: 'selection', label: 'End', from: 'b' }));
  assert.deepEqual(extended.diagnostics, []);
  assert.equal(extended.nodes.get('c')?.group, 'selection');
  assert.equal(extended.nodes.get('c')?.label, 'End');
});

test('grouping siblings creates a group within their shared parent', () => {
  const source = 'group outer {\n  a, b, c\n}\n';
  const next = groupNodes(source, 'selection', ['a', 'b']);
  const d = parse(next);
  assert.deepEqual(d.diagnostics, []);
  assert.equal(d.groups.get('selection')?.parent, 'outer');
  assert.equal(d.nodes.get('a')?.group, 'selection');
  assert.equal(d.nodes.get('c')?.group, 'outer');
  const ungrouped = parse(removeElement(next, { kind: 'group', id: 'selection' }));
  assert.equal(ungrouped.nodes.get('a')?.group, 'outer');
});

test('switching files mid-typing preserves both sources and independent undo groups', () => {
  const files = [
    { text: 'A', undo: [] as string[] },
    { text: 'B', undo: [] as string[] },
  ];
  let current = files[0];
  const typing = new SourceTyping(
    (text, startGroup) => {
      if (startGroup) {
        current.undo.push(current.text);
      }
      current.text = text;
    },
    () => {},
  );
  typing.input('A1');
  typing.input('A12');
  typing.end();
  current = files[1];
  typing.input('B1');
  typing.end();
  assert.deepEqual(files, [
    { text: 'A12', undo: ['A'] },
    { text: 'B1', undo: ['B'] },
  ]);
});

test('edits during a save stay dirty until the newer write completes', async () => {
  const pending: ((message: string) => void)[] = [];
  const status: string[] = [];
  const saves = new SaveQueue(
    () => new Promise((resolve) => pending.push(resolve)),
    (message) => status.push(message),
  );
  saves.changed();
  const done = saves.save();
  saves.changed();
  await saves.save();
  assert.equal(pending.length, 1);
  pending.shift()!('first saved');
  await Promise.resolve();
  assert.equal(saves.dirty, true);
  assert.deepEqual(status, []);
  pending.shift()!('second saved');
  await done;
  assert.equal(saves.dirty, false);
  assert.deepEqual(status, ['second saved']);
});

test('failed writes leave unsaved edits available for retry', async () => {
  let fail = true;
  const status: string[] = [];
  const saves = new SaveQueue(
    async () => {
      if (fail) {
        throw Error('offline');
      }
      return 'saved';
    },
    (message) => status.push(message),
  );
  saves.changed();
  await saves.save();
  assert.equal(saves.dirty, true);
  fail = false;
  await saves.save();
  assert.equal(saves.dirty, false);
  assert.deepEqual(status, ['save failed', 'saved']);
});
