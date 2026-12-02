/** Variables (`$name: value`) and components (`def name(a, b) { … }`, `name(1, 2)`). */
import { didYouMean } from './lint.ts';
import { table } from './guard.ts';
import { dedent } from './inline.ts';
import type { Component } from './types.ts';
import { blockBraces, lex, stripComment, unquote } from './lex.ts';
import type { Ctx, Parser } from './state.ts';

/** caps that keep a hostile source from hanging `render()` */
const MAX_LINE = 100_000;
const MAX_EXPANSION = 50_000;
const MAX_DEPTH = 16;
const VAR_RE = /\$\$|\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g;
// the value keeps its trailing space: a lazy `(.*?)\s*$` is quadratic on a long blank run
const VAR_DEF_RE = /^\s*\$([A-Za-z_]\w*)\s*[:=]\s*(.*)$/;
const DEF_RE = /^\s*def\s+([\p{L}_][\p{L}\p{N}_-]*)\s*\(([^)]*)\)\s*\{\s*$/u;
const CALL_RE = /^\s*([\p{L}_][\p{L}\p{N}_-]*)\s*\((.*)\)\s*$/u;
/** the components a component sees: those of the file it was defined in */
export const SCOPE: WeakMap<object, Record<string, Component>> = new WeakMap();

/** `a, "b, c", [x: 1]` → three parts; commas inside quotes and brackets stay */
export function splitList(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: string | null = null;
  let nest = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '\\') {
        cur += c + (s[++i] ?? '');
      } else {
        ((cur += c), c === q && (q = null));
      }
      continue;
    }
    if (c === '"' || c === "'") {
      q = c;
    } else if ('[({'.includes(c)) {
      nest++;
    } else if ('])}'.includes(c)) {
      nest--;
    } else if (c === ',' && !nest) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim() || out.length) {
    out.push(cur.trim());
  }
  return out;
}

/** `$name` → its value; params of a component call shadow the file's variables */
export function substitute(p: Parser, line: string, li: number, local?: Record<string, string>, quiet = false): string {
  const v = line.match(VAR_DEF_RE);
  if (v) {
    return line.slice(0, line.length - v[2].length) + substitute(p, v[2], li, local, quiet);
  }
  let size = line.length;
  const out = line.replace(VAR_RE, (all, braced: string | undefined, bare: string | undefined) => {
    const name = braced ?? bare;
    if (!name) {
      return '$';
    }
    const value = local?.[name] ?? p.vars[name];
    if (local?.[name] === undefined && value !== undefined) {
      p.used.add('$' + name);
    }
    if (value !== undefined) {
      return (size += value.length) > MAX_LINE ? all : value;
    }
    if (!quiet) {
      p.warn(
        li,
        `Unknown variable "$${name}"${didYouMean(name, [...Object.keys(local ?? {}), ...Object.keys(p.vars)])}`,
      );
    }
    return all;
  });
  if (size > MAX_LINE) {
    p.warn(li, `Variables make this line longer than ${MAX_LINE} characters`, 'error');
  }
  return out;
}

/** stamp out a component call: bind the arguments, then run the body's lines */
function expand(p: Parser, def: Component, argText: string, li: number): void {
  // both limits report once: a runaway recursion would otherwise warn on every call
  if (p.depth >= MAX_DEPTH) {
    if (!p.tooDeep.has(def.name)) {
      p.warn(li, `${def.name}(): calls nest too deep`, 'error');
    }
    return void p.tooDeep.add(def.name);
  }
  if ((p.expanded += def.body.length) > MAX_EXPANSION) {
    if (p.expanded - def.body.length <= MAX_EXPANSION) {
      p.warn(li, `${def.name}(): components expand to more than ${MAX_EXPANSION} lines`, 'error');
    }
    return;
  }
  const args = splitList(argText);
  const local: Record<string, string> = table({});
  let pos = 0;
  for (const a of args) {
    const named = a.match(/^([A-Za-z_]\w*)\s*[:=]\s*([\s\S]*)$/);
    if (named && def.params.some((x) => x.name === named[1])) {
      local[named[1]] = unquote(named[2]);
    } else if (pos < def.params.length) {
      local[def.params[pos++].name] = unquote(a);
    } else {
      return void p.warn(li, `${def.name}() takes ${def.params.length} argument(s), got ${args.length}`, 'error');
    }
  }
  for (const x of def.params) {
    if (x.name in local) {
      continue;
    }
    if (x.default === undefined) {
      return void p.warn(
        li,
        `${def.name}(): missing argument "${x.name}" (${def.params.map((y) => y.name).join(', ')})`,
        'error',
      );
    }
    local[x.name] = x.default;
  }
  const open = p.stack.length;
  const was = p.gen;
  p.gen = true;
  p.depth++;
  const lines = def.body.map((l) => substitute(p, l, li, local));
  const scope = SCOPE.get(def) ?? p.defs;
  for (const l of lines) {
    p.step(l, li, true, scope);
  }
  p.depth--;
  p.gen = was;
  if (p.stack.length > open) {
    p.warn(li, `${def.name}(): a block inside the component is not closed`, 'error');
    p.stack.length = open;
  }
}

/** a line inside `def name() { … }`: kept raw until the brace that opened it closes */
export function defBodyLine(p: Parser, top: Ctx, raw: string, li: number, scope: Record<string, Component>): void {
  for (const b of blockBraces(lex(raw).tokens)) {
    top.depth! += b === '{' ? 1 : -1;
  }
  if (top.depth! > 0) {
    return void top.lines!.push(raw);
  }
  p.stack.pop();
  if (raw.trim() !== '}') {
    p.warn(li, `Expected "}" alone on the line that closes ${top.id}()`, 'error');
  }
  const params = top.params!;
  // the file's variables are fixed now, so an exported component carries them along
  const own = table(Object.fromEntries(params.map((x) => [x.name, `\${${x.name}}`])));
  const def: Component = {
    name: top.id!,
    params,
    body: dedent(top.lines!).map((l) => substitute(p, l, li, own, true)),
  };
  SCOPE.set(def, scope);
  if (p.defs[def.name]) {
    p.warn(top.start!, `Component "${def.name}" is defined twice`);
  }
  p.defs[def.name] = def;
  (p.d.defLines ??= {})[def.name] = top.start!;
}

/**
 * `$name: value`, `def name(a, b = "x") {` or `name(args)`: true when the line
 * was one of them and is handled. `done`: variables are already substituted.
 */
export function componentLine(
  p: Parser,
  raw: string,
  li: number,
  done: boolean,
  scope: Record<string, Component>,
): boolean {
  const v = raw.match(VAR_DEF_RE);
  if (v) {
    p.vars[v[1]] = unquote(stripComment(done ? v[2] : substitute(p, v[2], li)).trimEnd());
    (p.d.varLines ??= {})[v[1]] = li;
    return true;
  }
  const h = raw.match(DEF_RE);
  if (h) {
    if (p.stack.length) {
      p.warn(li, 'def must be at the top level', 'error');
    }
    const params = splitList(h[2]).map((x) => {
      const m = x.match(/^([A-Za-z_]\w*)\s*(?:[:=]\s*([\s\S]*))?$/);
      if (!m) {
        p.warn(li, `Bad parameter "${x}": def name(a, b = "default") {`, 'error');
      }
      return { name: m?.[1] ?? x, default: m?.[2] !== undefined ? unquote(m[2]) : undefined };
    });
    p.stack.push({ kind: 'def', id: h[1], start: li, lines: [], depth: 1, params });
    return true;
  }
  const c = stripComment(raw).match(CALL_RE);
  if (c) {
    const def = scope[c[1]] ?? p.defs[c[1]];
    if (def) {
      p.used.add(c[1]);
      expand(p, def, done ? c[2] : substitute(p, c[2], li), li);
      return true;
    }
    if (!lex(raw).tokens.some((x) => x.kind === 'arrow')) {
      p.warn(li, `Unknown component "${c[1]}"${didYouMean(c[1], Object.keys(p.defs))}`, 'error');
      return true;
    }
  }
  return false;
}
