import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SaveQueue, SourceTyping } from '../src/editing.ts';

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
