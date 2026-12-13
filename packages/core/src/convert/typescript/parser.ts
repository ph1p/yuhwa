import { TokenCursor } from './cursor.ts';
import { Lexer } from './lexer.ts';
import type { Decl, SourceFile } from './types.ts';

const MAX_TYPE = 40;
const MAX_PARAMS = 60;
const MANY_RE = /\[\]|\b(?:ReadonlyArray|Array|ReadonlySet|Set|ReadonlyMap|Map)</;

/** collapses whitespace and cuts a long type to `max` characters */
export function short(text: string, max: number = MAX_TYPE): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed.length > max ? collapsed.slice(0, max - 1) + '…' : collapsed;
}

const MEMBER_MODIFIERS = new Set([
  'public',
  'private',
  'protected',
  'static',
  'readonly',
  'abstract',
  'override',
  'declare',
  'accessor',
  'async',
]);
const PARAM_MODIFIERS = new Set(['public', 'private', 'protected', 'readonly', 'override']);

interface Param {
  modifiers: string[];
  name: string;
  rest: boolean;
  optional: boolean;
  type: string;
}

export class Parser extends TokenCursor {
  readonly decls: Decl[] = [];
  private readonly file: string;

  constructor(file: SourceFile) {
    super(new Lexer(file.text, /\.[jt]sx$/i.test(file.path)).all(), file.text);
    this.file = file.path;
  }

  run(): void {
    while (this.pos < this.tokens.length) {
      const start = this.pos;
      this.statement();
      if (this.pos === start) {
        this.pos++;
      }
    }
  }

  // ------------------------------------------------ statements

  private statement() {
    this.decorators();
    const modifiers = new Set<string>();
    for (;;) {
      const token = this.tok();
      const next = this.tok(1);
      if (!token || token.kind !== 'id' || !next) {
        break;
      }
      const word =
        token.text === 'export' ||
        token.text === 'declare' ||
        (token.text === 'default' && modifiers.has('export')) ||
        (token.text === 'abstract' && next.text === 'class') ||
        (token.text === 'const' && next.text === 'enum');
      if (!word) {
        break;
      }
      modifiers.add(token.text);
      this.pos++;
    }
    const keyword = this.tok();
    const name = this.tok(1);
    const named = name?.kind === 'id' && !['extends', 'implements'].includes(name.text);
    if (keyword?.text === 'class' && keyword.kind === 'id') {
      this.pos++;
      this.classDecl(named ? name.text : '', modifiers);
    } else if (keyword?.text === 'interface' && named) {
      this.pos += 2;
      this.interfaceDecl(name.text, modifiers);
    } else if (keyword?.text === 'enum' && named) {
      this.pos += 2;
      this.enumDecl(name.text, modifiers);
    } else if (keyword?.text === 'type' && named && (this.is('=', 2) || this.is('<', 2))) {
      this.pos += 2;
      this.typeDecl(name.text, modifiers);
    } else {
      this.skipStatement();
    }
  }

  private decl(name: string, modifiers: Set<string>, sub?: string): Decl {
    let label = name;
    if (this.is('<')) {
      label += `<${this.typeParams().join(', ')}>`;
    }
    return {
      name,
      id: '',
      label,
      sub,
      file: this.file,
      exported: modifiers.has('export'),
      attrs: [],
      methods: [],
      extends: [],
      implements: [],
      refs: [],
    };
  }

  /** the names of `<T, K extends X = Y>` */
  private typeParams(): string[] {
    const names: string[] = [];
    this.pos++;
    while (this.pos < this.tokens.length && !this.is('>')) {
      while (['const', 'in', 'out'].includes(this.tok()!.text) && this.tok(1)?.kind === 'id') {
        this.pos++;
      }
      if (this.tok()?.kind === 'id') {
        names.push(this.tok()!.text);
        this.pos++;
      }
      this.until([',', '>'], true);
      if (this.is(',')) {
        this.pos++;
      }
    }
    this.pos++;
    return names;
  }

  /** `Base<T>, Other` after `extends` or `implements`: the names without type arguments */
  private heritage(list: string[]) {
    do {
      this.pos++;
      const from = this.pos;
      while (this.tok()?.kind === 'id' || this.is('.')) {
        if (this.tok()!.text === 'implements' || (this.tok()!.text === 'extends' && this.pos > from)) {
          break;
        }
        this.pos++;
      }
      const name = this.slice(from, this.pos);
      if (this.is('<')) {
        this.angles();
      }
      if (this.is('(')) {
        this.group();
      }
      if (name) {
        list.push(name);
      } else {
        this.fail('type expected');
      }
    } while (this.is(','));
  }

  /** `{`, or a warning */
  private open() {
    if (this.is('{')) {
      this.pos++;
      return true;
    }
    this.fail("'{' expected");
    this.skipStatement();
    return false;
  }

  /** runs `member` up to the closing `}` */
  private body(member: () => void) {
    while (this.pos < this.tokens.length && !this.is('}')) {
      const start = this.pos;
      member();
      if (this.pos === start) {
        this.fail('unexpected token');
        this.pos++;
      }
    }
    if (this.is('}')) {
      this.pos++;
    } else {
      this.fail("'}' expected");
    }
  }

  private classDecl(name: string, modifiers: Set<string>) {
    if (name) {
      this.pos++;
    }
    const decl = this.decl(name, modifiers, modifiers.has('abstract') ? '«abstract»' : undefined);
    while (this.is('extends') || this.is('implements')) {
      this.heritage(this.tok()!.text === 'extends' ? decl.extends : decl.implements);
    }
    if (!this.open()) {
      return;
    }
    const seen = new Set<string>();
    this.body(() => this.classMember(decl, seen));
    if (name) {
      this.decls.push(decl);
    }
  }

  private interfaceDecl(name: string, modifiers: Set<string>) {
    const decl = this.decl(name, modifiers, '«interface»');
    if (this.is('extends')) {
      this.heritage(decl.extends);
    }
    if (!this.open()) {
      return;
    }
    const seen = new Set<string>();
    this.body(() => this.typeMember(decl, seen));
    this.decls.push(decl);
  }

  private enumDecl(name: string, modifiers: Set<string>) {
    const decl = this.decl(name, modifiers, '«enum»');
    if (!this.open()) {
      return;
    }
    this.body(() => {
      if (this.is(',')) {
        this.pos++;
        return;
      }
      const key = this.tok()!;
      this.pos++;
      const initialValue = this.initializer([',', '}']);
      decl.attrs.push(key.text + (initialValue ? ` = ${short(initialValue)}` : ''));
    });
    this.decls.push(decl);
  }

  /** `type X = { … }` is a card; any other alias is skipped */
  private typeDecl(name: string, modifiers: Set<string>) {
    const decl = this.decl(name, modifiers, '«type»');
    if (!this.is('=')) {
      this.fail("'=' expected");
      this.skipStatement();
      return;
    }
    this.pos++;
    if (!this.is('{') || this.mapped()) {
      this.type([';']);
      return;
    }
    this.pos++;
    const seen = new Set<string>();
    this.body(() => this.typeMember(decl, seen));
    const after = this.tok();
    if (!after || this.is(';') || (after.newlineBefore && !['&', '|', '[', '.'].includes(after.text))) {
      this.decls.push(decl);
    } else {
      // `{ … } & X`, `{ … }[]`: no object type
      this.type([';']);
    }
  }

  /** at `{`: a mapped type `{ -readonly [K in T]-?: … }`, no object type */
  private mapped() {
    let offset = 1;
    if (this.is('+', offset) || this.is('-', offset)) {
      offset++;
    }
    if (this.is('readonly', offset)) {
      offset++;
    }
    return this.is('[', offset) && this.tok(offset + 1)?.kind === 'id' && this.is('in', offset + 2);
  }

  // ------------------------------------------------ members

  /** a member's name: identifier, string, number, `#private` or `[computed]` */
  private memberName() {
    if (this.is('[')) {
      const from = this.pos;
      this.group();
      return this.slice(from, this.pos);
    }
    const tok = this.tok();
    if (!tok || tok.kind === 'punct') {
      this.fail('property name expected');
      return '';
    }
    this.pos++;
    return tok.text;
  }

  /** `?` (optional) or `!` (definite) after a name; true for `?` */
  private postfix() {
    if (this.is('?') || this.is('!')) {
      return this.tokens[this.pos++].text === '?';
    }
    return false;
  }

  /** the end of a member: `;` or `,`, else a line break */
  private memberEnd() {
    if (this.is(';') || this.is(',')) {
      this.pos++;
    }
  }

  private params(): Param[] {
    const parsed: Param[] = [];
    if (!this.is('(')) {
      this.fail("'(' expected");
      return parsed;
    }
    this.pos++;
    while (this.pos < this.tokens.length && !this.is(')')) {
      const start = this.pos;
      this.decorators();
      const modifiers: string[] = [];
      while (
        PARAM_MODIFIERS.has(this.tok()!.text) &&
        (this.nameStart(this.tok(1)) || this.is('{', 1) || this.is('...', 1))
      ) {
        modifiers.push(this.tok()!.text);
        this.pos++;
      }
      const rest = this.is('...');
      if (rest) {
        this.pos++;
      }
      let name: string;
      if (this.is('{') || this.is('[')) {
        name = this.is('{') ? '{…}' : '[…]';
        this.group();
      } else {
        name = this.memberName();
      }
      const optional = this.postfix();
      const type = this.annotation([',', '=']);
      const initialValue = this.initializer([',']);
      parsed.push({ modifiers, name, rest, optional: optional || !!initialValue, type });
      if (this.is(',')) {
        this.pos++;
      } else if (this.pos === start) {
        this.fail("')' expected");
        break;
      }
    }
    this.pos++;
    return parsed;
  }

  private paramList(params: Param[]) {
    const list = params.map(
      (param) =>
        `${param.rest ? '...' : ''}${param.name}${param.optional ? '?' : ''}${param.type ? `: ${short(param.type)}` : ''}`,
    );
    const joined = list.join(', ');
    return `(${joined.length > MAX_PARAMS ? '…' : joined})`;
  }

  /** `<T>(…): R` from the `<` or `(`: the parameter list and the return type */
  private signature(): { params: Param[]; returnType: string } {
    if (this.is('<')) {
      this.angles();
    }
    const params = this.params();
    const returnType = this.annotation([';', ',', '{', '=']);
    return { params, returnType };
  }

  private property(decl: Decl, modifiers: string[], name: string, optional: boolean, type: string) {
    decl.attrs.push(`${prefix(modifiers, name)}${name}${optional ? '?' : ''}${type ? ': ' + short(type) : ''}`);
    if (type) {
      decl.refs.push({ field: name, type, many: MANY_RE.test(type) });
    }
  }

  private method(
    decl: Decl,
    modifiers: string[],
    name: string,
    optional: boolean,
    signature: { params: Param[]; returnType: string },
  ) {
    const returnType = signature.returnType ? `: ${short(signature.returnType)}` : '';
    decl.methods.push(
      `${prefix(modifiers, name)}${name}${optional ? '?' : ''}${this.paramList(signature.params)}${returnType}`,
    );
  }

  private classMember(decl: Decl, seen: Set<string>) {
    if (this.is(';')) {
      this.pos++;
      return;
    }
    this.decorators();
    if (this.is('static') && this.is('{', 1)) {
      this.pos++;
      this.group();
      return;
    }
    const modifiers: string[] = [];
    while (MEMBER_MODIFIERS.has(this.tok()?.text ?? '') && this.nameStart(this.tok(1)) && !this.tok(1)!.newlineBefore) {
      modifiers.push(this.tokens[this.pos++].text);
    }
    if (this.is('*')) {
      this.pos++;
    }
    let accessor = '';
    if ((this.is('get') || this.is('set')) && this.nameStart(this.tok(1)) && !this.is('*', 1)) {
      accessor = this.tokens[this.pos++].text;
    }
    const name = this.memberName();
    const optional = this.postfix();
    if (this.is('(') || this.is('<')) {
      const signature = this.signature();
      if (this.is('{')) {
        this.group();
      } else {
        this.memberEnd();
      }
      if (name === 'constructor') {
        for (const param of signature.params) {
          if (param.modifiers.length) {
            this.property(decl, param.modifiers, param.name, param.optional, param.type);
          }
        }
      } else if (accessor) {
        const key = `accessor ${name}`;
        if (!seen.has(key)) {
          seen.add(key);
          this.property(
            decl,
            modifiers,
            name,
            false,
            accessor === 'get' ? signature.returnType : (signature.params[0]?.type ?? ''),
          );
        }
      } else {
        const key = (modifiers.includes('static') ? 'static ' : '') + name;
        if (!seen.has(key)) {
          seen.add(key);
          this.method(decl, modifiers, name, optional, signature);
        }
      }
      return;
    }
    // no `,`: an initializer such as `new Map<K, V>()` has one at depth 0
    const type = this.annotation([';', '=']);
    this.initializer([';']);
    this.memberEnd();
    if (name) {
      this.property(decl, modifiers, name, optional, type);
    }
  }

  /** a member of an interface or object type */
  private typeMember(decl: Decl, seen: Set<string>) {
    if (this.is(';') || this.is(',')) {
      this.pos++;
      return;
    }
    const modifiers: string[] = [];
    while ((this.is('readonly') || this.is('get') || this.is('set')) && this.nameStart(this.tok(1))) {
      this.pos++;
    }
    if (this.is('(') || this.is('<') || (this.is('new') && (this.is('(', 1) || this.is('<', 1)))) {
      const ctor = this.is('new');
      if (ctor) {
        this.pos++;
      }
      const signature = this.signature();
      this.memberEnd();
      decl.methods.push(
        `${ctor ? 'new ' : ''}${this.paramList(signature.params)}${signature.returnType ? `: ${short(signature.returnType)}` : ''}`,
      );
      return;
    }
    if (this.is('[') && this.tok(1)?.kind === 'id' && this.is(':', 2)) {
      const key = this.tok(1)!.text;
      this.pos += 3;
      const keyType = this.type([']']);
      if (this.is(']')) {
        this.pos++;
      }
      const type = this.annotation([';', ',']);
      this.memberEnd();
      decl.attrs.push(`[${key}: ${short(keyType)}]: ${short(type)}`);
      return;
    }
    const name = this.memberName();
    const optional = this.postfix();
    if (this.is('(') || this.is('<')) {
      const signature = this.signature();
      this.memberEnd();
      if (!seen.has(name)) {
        seen.add(name);
        this.method(decl, modifiers, name, optional, signature);
      }
      return;
    }
    const type = this.annotation([';', ',']);
    this.memberEnd();
    if (name) {
      this.property(decl, modifiers, name, optional, type);
    }
  }
}

/** `+`, `-` or `#`, then `static ` and `abstract ` */
function prefix(modifiers: string[], name: string) {
  const visibility =
    modifiers.includes('private') || name.startsWith('#') ? '-' : modifiers.includes('protected') ? '#' : '+';
  return (
    visibility + (modifiers.includes('static') ? 'static ' : '') + (modifiers.includes('abstract') ? 'abstract ' : '')
  );
}
