import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { YuhwaDiagram } from '../src/browser.ts';

test('a late import or fetch failure cannot replace the active diagram', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL('https://example.test/') });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'location', original);
    else Reflect.deleteProperty(globalThis, 'location');
  });
  let finishImport!: (value: Response) => void;
  let failRequest!: (reason: Error) => void;
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    if (path.endsWith('/first.yuhwa')) return new Response('import "./dep.yuhwa"');
    if (path.endsWith('/dep.yuhwa')) return new Promise<Response>((resolve) => (finishImport = resolve));
    if (path.endsWith('/failed.yuhwa')) return new Promise<Response>((_, reject) => (failRequest = reject));
    return new Response('current -> diagram');
  });
  let src = 'first.yuhwa';
  const el = Object.assign(new YuhwaDiagram(), {
    isConnected: true,
    getAttribute: (name: string) => (name === 'src' ? src : null),
    querySelector: () => null,
    setAttribute: () => {},
    hasAttribute: () => false,
    dispatchEvent: () => true,
    dataset: {},
    style: {},
  });
  el.attributeChangedCallback();
  await setImmediate();
  src = 'failed.yuhwa';
  el.attributeChangedCallback();
  src = 'current.yuhwa';
  el.attributeChangedCallback();
  await setImmediate();
  const svg = el.innerHTML;
  assert.match(svg, /<svg/);
  finishImport(new Response('old'));
  failRequest(new Error('obsolete request'));
  await setImmediate();
  assert.equal(el.source, 'current -> diagram');
  assert.equal(el.innerHTML, svg);
  assert.ok(!el.textContent);
});
