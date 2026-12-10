import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { render, YuhwaDiagram } from '../src/browser.ts';

test('a late import or fetch failure cannot replace the active diagram', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL('https://example.test/') });
  t.after(() => {
    if (original) {
      Object.defineProperty(globalThis, 'location', original);
    } else {
      Reflect.deleteProperty(globalThis, 'location');
    }
  });
  let finishImport!: (value: Response) => void;
  let failRequest!: (reason: Error) => void;
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    if (path.endsWith('/first.yu')) {
      return new Response('import "./dep.yu"');
    }
    if (path.endsWith('/dep.yu')) {
      return new Promise<Response>((resolve) => (finishImport = resolve));
    }
    if (path.endsWith('/failed.yu')) {
      return new Promise<Response>((_, reject) => (failRequest = reject));
    }
    return new Response('current -> diagram');
  });
  let src = 'first.yu';
  const el = Object.assign(new YuhwaDiagram(), {
    isConnected: true,
    getAttribute: (name: string) => (name === 'src' ? src : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    setAttribute: () => {},
    hasAttribute: () => false,
    dispatchEvent: () => true,
    dataset: {},
    style: {},
  });
  el.attributeChangedCallback();
  await setImmediate();
  src = 'failed.yu';
  el.attributeChangedCallback();
  src = 'current.yu';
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

test('renderCanvas and svgToCanvas draw the SVG at its natural size times the scale', async (t) => {
  const drawn: { src: string; w: number; h: number; fill?: string }[] = [];
  const canvas = () => {
    const c = {
      width: 0,
      height: 0,
      fill: undefined as string | undefined,
      getContext: () => ({
        set fillStyle(v: string) {
          c.fill = v;
        },
        fillRect: () => {},
        drawImage: (img: { src: string }, _x: number, _y: number, w: number, h: number) =>
          drawn.push({ src: img.src, w, h, fill: c.fill }),
      }),
    };
    return c;
  };
  const g = globalThis as any;
  const saved = { document: g.document, Image: g.Image };
  g.document = { createElement: canvas };
  g.Image = class {
    src = '';
    decode = async () => {};
  };
  t.after(() => Object.assign(g, saved));

  const { renderCanvas, svgToCanvas } = await import('../src/browser.ts');
  const r = await renderCanvas('a -> b', { scale: 2, fonts: false });
  const [w, h] = [...r.svg.matchAll(/\s(width|height)="(\d+)"/g)].slice(0, 2).map((m) => Number(m[2]));
  assert.equal(r.canvas.width, w * 2);
  assert.equal(r.canvas.height, h * 2);
  assert.match(drawn[0].src, /^blob:/);

  const wide = render('a -> b', { transparent: true, width: '100%' }).svg;
  const c = await svgToCanvas(wide, { scale: 1, background: '#fff', fonts: false });
  assert.equal(c.width, w);
  assert.equal(drawn[1].fill, '#fff');
});

test('mount renders into an element, update re-renders in place, destroy empties it', async () => {
  const { mount } = await import('../src/browser.ts');
  const el = {
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => [],
    replaceChildren(this: { innerHTML: string }) {
      this.innerHTML = '';
    },
  } as unknown as HTMLElement;
  const m = mount(el, 'a -> b', { theme: 'paper' });
  assert.match(el.innerHTML, /^<svg/);
  assert.deepEqual(m.result.diagnostics, []);
  const first = el.innerHTML;
  const r = m.update('a -> b -> c');
  assert.notEqual(el.innerHTML, first);
  assert.equal(r, m.result);
  assert.equal(r.layout.nodes.size, 3);
  assert.ok(m.update('a -> b [color: nope]').diagnostics.length > 0, 'bad source reports, never throws');
  m.update('a -> b', { theme: 'midnight' });
  assert.match(el.innerHTML, /#0d1117/);
  m.destroy();
  assert.equal(el.innerHTML, '');
  m.update('x -> y');
  assert.equal(el.innerHTML, '', 'a destroyed mount stays empty');
});

test('mount follows the colour scheme only for no theme or auto, and looks for fonts when the theme font changes', async (t) => {
  const { mount } = await import('../src/browser.ts');
  const listeners = new Set<unknown>();
  const media = {
    matches: false,
    addEventListener: (_: string, f: unknown) => listeners.add(f),
    removeEventListener: (_: string, f: unknown) => listeners.delete(f),
  };
  let checks = 0;
  const fonts = {
    check: () => (checks++, true),
    addEventListener() {},
  };
  const g = globalThis as Record<string, unknown>;
  g.matchMedia = () => media;
  g.document = { fonts };
  t.after(() => {
    delete g.matchMedia;
    delete g.document;
  });
  const el = {
    innerHTML: '',
    isConnected: true,
    querySelector: () => null,
    querySelectorAll: () => [],
    replaceChildren() {},
  } as unknown as HTMLElement;
  const m = mount(el, 'a -> b', { theme: 'paper' });
  assert.equal(listeners.size, 0, 'a fixed theme ignores the scheme');
  const scanned = checks;
  assert.ok(scanned > 0);
  m.update('a -> b -> c');
  assert.equal(checks, scanned, 'same theme font: no new look for fonts');
  m.update('a -> b', { theme: 'paper, midnight' });
  assert.equal(listeners.size, 1);
  m.update('theme: midnight\na -> b', { theme: undefined });
  assert.equal(listeners.size, 0, 'the theme setting counts too');
  m.update('a -> b');
  assert.equal(listeners.size, 1, 'no theme follows the scheme');
  m.update('font: serif\na -> b');
  assert.ok(checks > scanned, 'a new theme font is looked for');
  m.destroy();
  assert.equal(listeners.size, 0);
});
