import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyText, fromTypeScript, type SourceFile } from '../src/convert/typescript.ts';
import { parseInline } from '../src/core/inline.ts';
import { render } from '../src/index.ts';

function convert(files: SourceFile[] | string, opts = {}) {
  const list = typeof files === 'string' ? [{ path: 'a.ts', text: files }] : files;
  const result = fromTypeScript(list, opts);
  const errors = render(result.source).diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
  assert.deepEqual(errors, [], result.source);
  return result;
}

test('class members: visibility, static, abstract, parameter properties, accessors, generics', () => {
  const { source, warnings } = convert(`
    export abstract class Repo<T, K> extends Base {
      static count = 0;
      #secret: string;
      protected cache?: Map<K, T>;
      constructor(public readonly name: string, private db: Db, plain: number) { super(); }
      get size(): number { return 0; }
      set size(v: number) {}
      abstract find(id: K, ...rest: string[]): T | undefined;
      static of<T>({ a }: { a: T }, n = 1): Repo<T, string> { return null!; }
      private helper(): void {}
      helper2(): void;
      helper2(x?: number): void {}
    }
    interface Db {}
  `);
  assert.deepEqual(warnings, []);
  assert.match(source, /^Repo "Repo<T, K>" \[sub: "«abstract»"\] \{$/m);
  for (const row of [
    '+static count',
    '-#secret: string',
    '#cache?: Map<K, T>',
    '+name: string',
    '-db: Db',
    '+size: number',
    '---',
    '+abstract find(id: K, ...rest: string[]): T | undefined',
    '+static of({…}: { a: T }, n?): Repo<T, string>',
    '-helper(): void',
    '+helper2(): void',
  ]) {
    assert.ok(source.includes(`\n  ${row}\n`), `missing ${row} in\n${source}`);
  }
  assert.ok(!source.includes('plain'), 'a constructor parameter without a modifier is no property');
  assert.equal(source.match(/size/g)?.length, 1, 'get and set make one row');
  assert.equal(source.match(/helper2/g)?.length, 1, 'overloads make one row');
  assert.match(source, /^Base$/m, 'an undeclared base gets a bare card');
  assert.match(source, /^Repo -- Base: \[head: open\]$/m);
  assert.match(source, /^Repo -> Db: db$/m);
});

test('interfaces, implements, enums and type literals', () => {
  const { source } = convert(`
    interface Named { name: string }
    interface Pet extends Named, Fed { owner?: Person; speak(loud: boolean): string; (x: number): void; [k: string]: unknown }
    class Dog implements Pet { name = ''; speak() { return ''; } }
    enum Color { Red = 'red', Green, Blue = 3 }
    type Person = { name: string; pets: Pet[] };
    type Id = string | number;
  `);
  assert.match(source, /^Pet "Pet" \[sub: "«interface»"\] \{$/m);
  assert.match(source, /^ {2}\[k: string\]: unknown$/m);
  assert.match(source, /^ {2}\(x: number\): void$/m);
  assert.match(source, /^Pet -- Named: \[head: open\]$/m);
  assert.match(source, /^Pet -- Fed: \[head: open\]$/m);
  assert.match(source, /^Dog \.\.> Pet: \[head: open\]$/m);
  assert.match(source, /^Color "Color" \[sub: "«enum»"\] \{\n {2}Red = 'red'\n {2}Green\n {2}Blue = 3\n\}$/m);
  assert.match(source, /^Person "Person" \[sub: "«type»"\] \{$/m);
  assert.ok(!/^Id\b/m.test(source), 'a union alias is no card');
});

test('associations: one edge per target, many for collections, none to itself or undeclared types', () => {
  const { source } = convert(`
    class Order { lines: Line[]; tags: Set<Tag>; customer: Customer; billing: Customer; parent?: Order; ext: Foreign }
    class Line {}
    class Tag {}
    class Customer { orders: ReadonlyArray<Order> }
  `);
  assert.match(source, /^Order -> Line: lines \[caption: "0\.\.n"\]$/m);
  assert.match(source, /^Order -> Tag: tags \[caption: "0\.\.n"\]$/m);
  assert.match(source, /^Order -> Customer: customer, billing$/m);
  assert.match(source, /^Customer -> Order: orders \[caption: "0\.\.n"\]$/m);
  assert.ok(!/Order -> Order/.test(source));
  assert.ok(!/Foreign/.test(source.split('\n\n').pop()!), 'no edge to an undeclared type');
  const off = convert('class A { b: B }\nclass B {}', { associations: false }).source;
  assert.ok(!off.includes('->'));
});

test('exported only, title and direction', () => {
  const { source } = convert('export class A {}\nclass Hidden {}\nexport interface I {}', {
    exported: true,
    title: 'Model',
    direction: 'right',
  });
  assert.match(source, /^title: Model\ndirection: right\n/);
  assert.match(source, /^A "A"$/m);
  assert.match(source, /^I "I" \[sub: "«interface»"\]$/m);
  assert.ok(!source.includes('Hidden'));
});

test('two files: a group each, duplicate names get a suffix', () => {
  const { source } = convert([
    { path: 'src/user.ts', text: 'export class User { id: string }' },
    { path: 'src/admin.ts', text: 'export class Admin extends User {}\nexport class User {}' },
  ]);
  assert.match(source, /^group src_user_ts "src\/user\.ts" \{\n {2}User "User" \{\n {4}\+id: string\n {2}\}\n\}$/m);
  assert.match(source, /^group src_admin_ts "src\/admin\.ts" \{$/m);
  assert.match(source, /^ {2}User_2 "User"$/m);
  assert.match(source, /^Admin -- User: \[head: open\]$/m);
  const flat = convert([{ path: 'a.ts', text: 'class A {}' }], { groups: false }).source;
  assert.ok(!flat.includes('group'));
});

test('types yuhwa would read as markup stay plain text', () => {
  const { source } = convert(`
    interface Tricky {
      map: Record<string, {red: number}>;
      pick: { size: 1 | 2 };
      tpl: \`id-\${string}\`;
      gen: Generator<number, void, unknown>;
      tuple: [[string, number]];
      glob: '**/*.ts';
    }
  `);
  const rows = source.split('\n').filter((line) => line.startsWith('  +'));
  assert.equal(rows.length, 6, source);
  for (const row of rows) {
    assert.ok(
      parseInline(row.trim()).every((segment) => segment.kind === 'text'),
      `"${row}" reads as markup`,
    );
  }
});

test('long types and parameter lists are cut', () => {
  const { source } = convert(`
    interface L {
      long: { aaaaaaaa: string; bbbbbbbb: number; cccccccc: boolean };
      many(alpha: string, beta: number, gamma: boolean, delta: string[], epsilon: object): void;
    }
  `);
  assert.match(source, /^ {2}\+long: .{39}…$/m);
  assert.match(source, /^ {2}\+many\(…\): void$/m);
});

test('a syntax error is a warning with the file and line, and the rest still converts', () => {
  const result = fromTypeScript([{ path: 'bad.ts', text: 'class A {}\nclass B { x: = }' }]);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0].message, /^bad\.ts:2: /);
  assert.match(result.source, /^A "A"$/m);
});

test('bodies are skipped: strings, templates, regexes, comments and JSX hold no brackets that count', () => {
  const { source, warnings } = convert([
    {
      path: 'a.tsx',
      text: `
        // class Fake {}
        /* interface Fake2 { } */
        @Component({ selector: '}' })
        export class View extends React.Component<Props> {
          @Input() label = '}{';
          re = /[}{]\\//g;
          tpl = \`\${'}'} {\`;
          handler = () => {
            if (a / b > 1) return <div className="x">it's {'}'} <b>{1}</b></div>;
          };
          render(): JSX.Element { return <><Card title="{" /></>; }
          static {
            init();
          }
        }
        function helper() { const s = "class Nope {"; }
        export interface Props {
          label: string
          onClick?(e: MouseEvent): void
          readonly items: Array<{ id: number }>
        }
      `,
    },
  ]);
  assert.deepEqual(warnings, []);
  assert.ok(!/Fake|Nope/.test(source), source);
  assert.match(source, /^View "View" \{$/m);
  for (const row of ['+label', '+re', '+tpl', '+handler', '+render(): JSX.Element']) {
    assert.ok(source.includes(`\n  ${row}\n`), `missing ${row} in\n${source}`);
  }
  assert.match(source, /^View -- React_Component: \[head: open\]$/m);
  for (const row of ['+label: string', '+onClick?(e: MouseEvent): void', '+items: Array<{ id: number }>']) {
    assert.ok(source.includes(`\n  ${row}\n`), `missing ${row} in\n${source}`);
  }
});

test('members end at a line break without semicolons', () => {
  const { source, warnings } = convert(`
    class A {
      x = 1
      y: string
      [key: string]: unknown
      z = cond
        ? 1
        : 2
      go() {}
    }
    type T = {
      a: 'x'
        | 'y'
      b: number
    }
  `);
  assert.deepEqual(warnings, []);
  assert.match(
    source,
    /^A "A" \{\n {2}\+x\n {2}\+y: string\n {2}\+\[key: string\]: unknown\n {2}\+z\n {2}---\n {2}\+go\(\)\n\}$/m,
  );
  assert.match(source, /^ {2}\+a: 'x' \| 'y'$/m);
  assert.match(source, /^ {2}\+b: number$/m);
});

test('its own source converts without a warning', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const root = new URL('../src/', import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.ts'))
    .map((path) => ({ path, text: readFileSync(new URL(path, root), 'utf8') }));
  const result = fromTypeScript(files);
  assert.deepEqual(result.warnings, []);
  assert.match(result.source, /"Lexer"/);
});

test('bodyText leaves plain text alone and breaks markup', () => {
  assert.equal(bodyText('+a: Record<string, number>'), '+a: Record<string, number>');
  assert.equal(bodyText('+tpl: ${string}'), '+tpl: ${string}');
  for (const markup of ['**x**', '*x*', '~~x~~', '`x`', '{chip | x}', '{red | x}', '{font-size: 1 | 2}', '{a | b}']) {
    const out = bodyText(`+t: ${markup}`);
    assert.ok(
      parseInline(out).every((seg) => seg.kind === 'text'),
      `${markup} → ${out}`,
    );
  }
  assert.equal(bodyText('|x'), '¦x');
  assert.equal(bodyText('a || b'), 'a | | b');
  assert.equal(bodyText('x // y'), 'x ∕∕ y');
});
