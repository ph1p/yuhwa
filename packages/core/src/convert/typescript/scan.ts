/**
 * A small TypeScript declaration scanner: enough of the language to list the
 * top-level classes, interfaces, enums and object type aliases of a file with
 * their members. Function bodies and initializers are skipped by bracket
 * matching, so it needs no type checker and no `typescript` package.
 *
 * The lexer knows comments, strings, template literals, regular expressions
 * and (in .tsx/.jsx) JSX, the places where a bracket does not count.
 */
import { Parser } from './parser.ts';
import type { Scan, SourceFile } from './types.ts';

export type { Decl, Ref, Scan, SourceFile } from './types.ts';

/** the declarations of one file */
export function scan(file: SourceFile): Scan {
  const parser = new Parser(file);
  parser.run();
  return { decls: parser.decls, error: parser.error };
}
