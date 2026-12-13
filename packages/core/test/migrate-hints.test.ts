import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/index.ts';

/** every diagnostic message of a source, one per line */
const messages = (src: string) =>
  parse(src)
    .diagnostics.map((diagnostic) => diagnostic.message)
    .join('\n');

test('1.x prop names point to their 2.0 name', () => {
  assert.match(messages('a [tone: blue]'), /"tone" is now "color": write \[color: blue\]/);
  assert.match(messages('a [label-color: red]'), /"label-color" is now "text-color"/);
  assert.match(messages('a [border: 2]'), /"border" is now "stroke-width"/);
  assert.match(messages('a -> b\n  width: 3'), /"width" is now "stroke-width"/);
  assert.match(messages('a [stickman]'), /write \[actor\]/);
  assert.match(messages('a [text]'), /write \[plain\]/);
});

test('an edge width after the target warns that it sizes the node', () => {
  assert.match(messages('a -> b [width: 3]'), /sizes node "b".*-> b: \[stroke-width: 3\]/);
  assert.doesNotMatch(messages('a -> b [width: 200]'), /sizes node/);
});

test('1.x arrows and panel names point to the 2.0 form', () => {
  assert.match(messages('a ==> b'), /thick arrow is now "=>"/);
  assert.match(messages('a .. b'), /"\.\." is no arrow: write a -- b \[dotted\]/);
  assert.match(messages('a - b'), /"-" is no arrow: write a -- b/);
  assert.equal(messages('treeview t {\n  src\n}'), '"treeview" is not a panel kind: write "files t {"');
  assert.match(
    messages('mindmap m {\n  layout: both\n  root\n    kid\n}'),
    /"layout" is now "sides": write sides: both/,
  );
});

test('1.x spans and chips point to the 2.0 span', () => {
  assert.match(messages('a "x {red: hot}"'), /write \{red \| hot\}/);
  assert.match(messages('a "{size: 18 | big}"'), /Unknown span style "size: 18"/);
  assert.match(messages('a "[[green: ok]]"'), /write \{chip, green \| ok\}/);
  assert.match(messages('a -> b: "go [[now]]"'), /write \{chip \| now\}/);
  assert.equal(messages('a "{chip, green | ok} {#f00 | r} **b**"'), '');
  assert.equal(messages('a "config {retries: 3}"'), '');
});

test('theme cycles, base keys and number keys warn', () => {
  assert.match(
    messages('theme a1 extends b1\ntheme b1 extends a1\ntheme: a1\nx'),
    /extends itself: a1 extends b1 extends a1/,
  );
  assert.match(messages('theme a1 extends a1\ntheme: a1\nx'), /extends itself/);
  assert.doesNotMatch(messages('theme midnight extends midnight [accent: red]\ntheme: midnight\nx'), /extends itself/);
  assert.match(messages('theme brand\n  base: paper\na'), /names its base with extends, theme NAME extends paper/);
  assert.match(messages('theme brand [radius: big]\ntheme: brand\na'), /radius takes a number of 0 or more, got "big"/);
  assert.doesNotMatch(messages('theme brand [radius: 4]\ntheme: brand\na'), /takes a number/);
});

test('a class built on one defined further down says so', () => {
  assert.match(
    messages('.a1 extends .b1 [bold]\n.b1 [blue]\nx .a1'),
    /\.a1 extends \.b1, which is defined further down/,
  );
  assert.match(messages('.hot extends .nope\na .hot'), /Unknown class "\.nope"/);
});
