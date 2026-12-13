/** Variables (`$name: value`) and components (`def name(a, b) { … }`, `name(1, 2)`). */
import { didYouMean } from './lint.ts';
import { table } from './guard.ts';
import { dedent } from './inline.ts';
import type { Component } from './types.ts';
import { blockBraces, lex, stripComment, unquote } from './lex.ts';
import type { Ctx, Parser } from './state.ts';
import { foreignHint } from './foreign.ts';

/** caps that keep a hostile source from hanging `render()` */
const MAX_LINE = 100_000;
const MAX_EXPANSION = 50_000;
const MAX_DEPTH = 16;
const VAR_RE = /\$\$|\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g;
// the value keeps its trailing space: a lazy `(.*?)\s*$` is quadratic on a long blank run
const VAR_DEF_RE = /^\s*\$([A-Za-z_]\w*)\s*:\s*(.*)$/;
const DEF_RE = /^\s*def\s+([\p{L}_][\p{L}\p{N}_-]*)\s*\(([^)]*)\)\s*\{\s*$/u;
const CALL_RE = /^\s*([\p{L}_][\p{L}\p{N}_-]*)\s*\((.*)\)\s*$/u;
/** the components a component sees: those of the file it was defined in */
export const SCOPE: WeakMap<object, Record<string, Component>> = new WeakMap();

/** `a, "b, c", [x: 1]` → three parts; commas inside quotes and brackets stay */
export function splitList(text: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoteChar: string | null = null;
  let nest = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoteChar) {
      if (char === '\\') {
        current += char + (text[++index] ?? '');
      } else {
        current += char;
        if (char === quoteChar) {
          quoteChar = null;
        }
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quoteChar = char;
    } else if ('[({'.includes(char)) {
      nest++;
    } else if ('])}'.includes(char)) {
      nest--;
    } else if (char === ',' && !nest) {
      out.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim() || out.length) {
    out.push(current.trim());
  }
  return out;
}

/** `$name` → its value; params of a component call shadow the file's variables */
export function substitute(
  parser: Parser,
  line: string,
  lineIndex: number,
  local?: Record<string, string>,
  quiet = false,
): string {
  const varDef = line.match(VAR_DEF_RE);
  if (varDef) {
    return line.slice(0, line.length - varDef[2].length) + substitute(parser, varDef[2], lineIndex, local, quiet);
  }
  let size = line.length;
  const out = line.replace(VAR_RE, (all, braced: string | undefined, bare: string | undefined) => {
    const name = braced ?? bare;
    if (!name) {
      return '$';
    }
    const value = local?.[name] ?? parser.vars[name];
    if (local?.[name] === undefined && value !== undefined) {
      parser.used.add('$' + name);
    }
    if (value !== undefined) {
      return (size += value.length) > MAX_LINE ? all : value;
    }
    if (!quiet) {
      parser.warn(
        lineIndex,
        `Unknown variable "$${name}"${didYouMean(name, [...Object.keys(local ?? {}), ...Object.keys(parser.vars)])}`,
      );
    }
    return all;
  });
  if (size > MAX_LINE) {
    parser.warn(lineIndex, `Variables make this line longer than ${MAX_LINE} characters`, 'error');
  }
  return out;
}

/** stamp out a component call: bind the arguments, then run the body's lines */
function expand(parser: Parser, def: Component, argText: string, lineIndex: number): void {
  // both limits report once: a runaway recursion would otherwise warn on every call
  if (parser.depth >= MAX_DEPTH) {
    if (!parser.tooDeep.has(def.name)) {
      parser.warn(lineIndex, `${def.name}(): calls nest too deep`, 'error');
    }
    return void parser.tooDeep.add(def.name);
  }
  if ((parser.expanded += def.body.length) > MAX_EXPANSION) {
    if (parser.expanded - def.body.length <= MAX_EXPANSION) {
      parser.warn(lineIndex, `${def.name}(): components expand to more than ${MAX_EXPANSION} lines`, 'error');
    }
    return;
  }
  const args = splitList(argText);
  const local: Record<string, string> = table({});
  let pos = 0;
  for (const arg of args) {
    const named = arg.match(/^([A-Za-z_]\w*)\s*:\s*([\s\S]*)$/);
    if (named && def.params.some((param) => param.name === named[1])) {
      local[named[1]] = unquote(named[2]);
    } else if (pos < def.params.length) {
      local[def.params[pos++].name] = unquote(arg);
    } else {
      return void parser.warn(
        lineIndex,
        `${def.name}() takes ${def.params.length} argument(s), got ${args.length}`,
        'error',
      );
    }
  }
  for (const param of def.params) {
    if (param.name in local) {
      continue;
    }
    if (param.default === undefined) {
      return void parser.warn(
        lineIndex,
        `${def.name}(): missing argument "${param.name}" (${def.params.map((listed) => listed.name).join(', ')})`,
        'error',
      );
    }
    local[param.name] = param.default;
  }
  const open = parser.stack.length;
  const wasGenerated = parser.gen;
  parser.gen = true;
  parser.depth++;
  const lines = def.body.map((line) => substitute(parser, line, lineIndex, local));
  const scope = SCOPE.get(def) ?? parser.defs;
  for (const line of lines) {
    parser.step(line, lineIndex, true, scope);
  }
  parser.depth--;
  parser.gen = wasGenerated;
  if (parser.stack.length > open) {
    parser.warn(lineIndex, `${def.name}(): a block inside the component is not closed`, 'error');
    parser.stack.length = open;
  }
}

/** a line inside `def name() { … }`: kept raw until the brace that opened it closes */
export function defBodyLine(
  parser: Parser,
  top: Ctx,
  raw: string,
  lineIndex: number,
  scope: Record<string, Component>,
): void {
  for (const brace of blockBraces(lex(raw).tokens)) {
    top.depth! += brace === '{' ? 1 : -1;
  }
  if (top.depth! > 0) {
    return void top.lines!.push(raw);
  }
  parser.stack.pop();
  if (raw.trim() !== '}') {
    parser.warn(lineIndex, `Expected "}" alone on the line that closes ${top.id}()`, 'error');
  }
  const params = top.params!;
  // the file's variables are fixed now, so an exported component carries them along
  const own = table(Object.fromEntries(params.map((param) => [param.name, `\${${param.name}}`])));
  const def: Component = {
    name: top.id!,
    params,
    body: dedent(top.lines!).map((line) => substitute(parser, line, lineIndex, own, true)),
  };
  SCOPE.set(def, scope);
  if (parser.defs[def.name]) {
    parser.warn(top.start!, `Component "${def.name}" is defined twice`);
  }
  parser.defs[def.name] = def;
  (parser.d.defLines ??= {})[def.name] = top.start!;
}

/**
 * `$name: value`, `def name(a, b: x) {` or `name(args)`: true when the line
 * was one of them and is handled. `done`: variables are already substituted.
 */
export function componentLine(
  parser: Parser,
  raw: string,
  lineIndex: number,
  done: boolean,
  scope: Record<string, Component>,
): boolean {
  const varDef = raw.match(VAR_DEF_RE);
  if (varDef) {
    parser.vars[varDef[1]] = unquote(
      stripComment(done ? varDef[2] : substitute(parser, varDef[2], lineIndex)).trimEnd(),
    );
    (parser.d.varLines ??= {})[varDef[1]] = lineIndex;
    return true;
  }
  const header = raw.match(DEF_RE);
  if (header) {
    if (parser.stack.length) {
      parser.warn(lineIndex, 'def must be at the top level', 'error');
    }
    const params = splitList(header[2]).map((param) => {
      const match = param.match(/^([A-Za-z_]\w*)\s*(?::\s*([\s\S]*))?$/);
      if (!match) {
        parser.warn(lineIndex, `Bad parameter "${param}": def name(a, b: default) {`, 'error');
      }
      return { name: match?.[1] ?? param, default: match?.[2] !== undefined ? unquote(match[2]) : undefined };
    });
    parser.stack.push({ kind: 'def', id: header[1], start: lineIndex, lines: [], depth: 1, params });
    return true;
  }
  const call = stripComment(raw).match(CALL_RE);
  if (call) {
    const def = scope[call[1]] ?? parser.defs[call[1]];
    if (def) {
      parser.used.add(call[1]);
      expand(parser, def, done ? call[2] : substitute(parser, call[2], lineIndex), lineIndex);
      return true;
    }
    const tokens = lex(raw).tokens;
    // `C((Hub))`, or `A(Round)` with no def in sight: Mermaid shapes, reported by foreignHint
    const mermaid =
      /^[([]/.test(call[2]) ||
      (/^\p{Lu}/u.test(call[1]) && !Object.keys(parser.defs).length && !Object.keys(scope).length);
    if (mermaid && foreignHint(tokens, raw)) {
      return false;
    }
    if (!tokens.some((token) => token.kind === 'arrow')) {
      parser.warn(lineIndex, `Unknown component "${call[1]}"${didYouMean(call[1], Object.keys(parser.defs))}`, 'error');
      return true;
    }
  }
  return false;
}
