/**
 * TypeScript source → a yuhwa class diagram.
 *
 * Classes, interfaces, enums and object type aliases become cards: properties
 * above a rule, methods below. `extends` and `implements` become edges with an
 * open head, and a property whose type names another declared type becomes an
 * association. The declarations are read by a built-in scanner
 * (`typescript/scan.ts`), so this needs no `typescript` package and runs
 * anywhere, the browser included.
 */
import type { ConvertResult } from './mermaid.ts';
import { edgeLabel, quote, settingValue, toId } from './mermaid/util.ts';
import { parseInline } from '../core/inline.ts';
import { scan, type Decl, type SourceFile } from './typescript/scan.ts';

export type { SourceFile } from './typescript/scan.ts';

export interface TypeScriptOptions {
  title?: string;
  /** diagram direction, default `down` */
  direction?: string;
  /** only exported declarations (default false) */
  exported?: boolean;
  /** draw an edge for a property whose type names another declared type (default true) */
  associations?: boolean;
  /** one group per file; default: on when more than one file has declarations */
  groups?: boolean;
}

const IDENT_RE = /[A-Za-z_$][\w$]*/g;

/**
 * Text a card body line shows as is: when yuhwa would read inline markup in
 * it, breaks that markup up
 * (`**`, `*x*`, `~~`, backticks, `{…}` spans, `||`, a leading
 * `|` and a ` //` comment).
 */
export function bodyText(text: string): string {
  const segments = parseInline(text);
  const risky = /(^|\s)\/\/|\|\||^\|/.test(text);
  if (!risky && segments.every((segment) => segment.kind === 'text')) {
    return text;
  }
  return (
    text
      .replace(/\*/g, '∗')
      .replace(/`/g, "'")
      .replace(/~~/g, '∼∼')
      .replace(/\[\[/g, '[ [')
      // a zero-width space: a key with it is no span key, and .trim() keeps it
      .replace(/\{(?=[^{}|\n]*\|[^}]*\})/g, '{\u200b')
      .replace(/\{(?=(?:#[0-9a-fA-F]{3,8}|[a-z]+(?:-\d{2,3})?):)/g, '{ ')
      .replace(/\|\|/g, '| |')
      .replace(/(^|\s)\/\//g, '$1∕∕')
      .replace(/^\|/, '¦')
  );
}

// ---------------------------------------------------------------- output

function cardLines(decl: Decl, indent: string) {
  const head = [decl.id, quote(bodyText(decl.label))];
  if (decl.sub) {
    head.push(`[sub: ${quote(decl.sub)}]`);
  }
  const rule = decl.attrs.length && decl.methods.length ? ['---'] : [];
  const body = [...decl.attrs, ...rule, ...decl.methods];
  if (!body.length) {
    return [indent + head.join(' ')];
  }
  return [
    `${indent}${head.join(' ')} {`,
    ...body.map((row) => (row === '---' ? `${indent}  ---` : `${indent}  ${bodyText(row)}`)),
    `${indent}}`,
  ];
}

export function fromTypeScript(files: SourceFile[], opts: TypeScriptOptions = {}): ConvertResult {
  const decls: Decl[] = [];
  const warnings: ConvertResult['warnings'] = [];
  for (const file of files) {
    const scanned = scan(file);
    decls.push(...scanned.decls.filter((decl) => decl.exported || !opts.exported));
    if (scanned.error) {
      // one warning per file: the first syntax problem
      const line = file.text.slice(0, scanned.error.pos).split('\n').length;
      warnings.push({ line, message: `${file.path}:${line}: ${scanned.error.text}` });
    }
  }

  // ids: the first declaration of a name keeps it, later ones get _2, _3
  const used = new Set<string>();
  const byName = new Map<string, Decl>();
  const uniqueId = (name: string) => {
    const base = toId(name);
    let id = base;
    for (let suffix = 2; used.has(id); suffix++) {
      id = `${base}_${suffix}`;
    }
    used.add(id);
    return id;
  };
  for (const decl of decls) {
    decl.id = uniqueId(decl.name);
    if (!byName.has(decl.name)) {
      byName.set(decl.name, decl);
    }
  }

  // extends/implements targets the input does not declare get a bare card
  const undeclared = new Map<string, string>();
  const targetId = (name: string) => {
    const decl = byName.get(name);
    if (decl) {
      return decl.id;
    }
    let id = undeclared.get(name);
    if (!id) {
      id = uniqueId(name);
      undeclared.set(name, id);
    }
    return id;
  };

  const edges: string[] = [];
  const seen = new Set<string>();
  const addEdge = (line: string) => {
    if (!seen.has(line)) {
      seen.add(line);
      edges.push(line);
    }
  };
  for (const decl of decls) {
    for (const base of decl.extends) {
      addEdge(`${decl.id} -- ${targetId(base)}: [head: open]`);
    }
    for (const iface of decl.implements) {
      addEdge(`${decl.id} ..> ${targetId(iface)}: [head: open]`);
    }
  }
  if (opts.associations !== false) {
    for (const decl of decls) {
      const associations = new Map<string, { fields: string[]; many: boolean }>();
      for (const ref of decl.refs) {
        const names = new Set(ref.type.match(IDENT_RE) ?? []);
        for (const name of names) {
          const referenced = byName.get(name);
          if (!referenced || referenced === decl) {
            continue;
          }
          const association = associations.get(referenced.id) ?? { fields: [], many: false };
          if (!association.fields.includes(ref.field)) {
            association.fields.push(ref.field);
          }
          association.many ||= ref.many;
          associations.set(referenced.id, association);
        }
      }
      for (const [to, association] of associations) {
        const props = association.many ? ` [caption: "0..n"]` : '';
        addEdge(`${decl.id} -> ${to}: ${edgeLabel(association.fields.join(', '))}${props}`);
      }
    }
  }

  const declFiles = [...new Set(decls.map((decl) => decl.file))];
  const grouped = opts.groups ?? declFiles.length > 1;
  const lines: string[] = [];
  if (grouped) {
    for (const file of declFiles) {
      let groupId = toId(file);
      while (used.has(groupId)) {
        groupId += '_file';
      }
      used.add(groupId);
      lines.push(`group ${groupId} ${quote(file)} {`);
      for (const decl of decls.filter((candidate) => candidate.file === file)) {
        lines.push(...cardLines(decl, '  '));
      }
      lines.push('}');
    }
  } else {
    for (const decl of decls) {
      lines.push(...cardLines(decl, ''));
    }
  }
  for (const [name, id] of undeclared) {
    lines.push(id === name ? id : `${id} ${quote(name)}`);
  }

  const head = [
    opts.title ? `title: ${settingValue(opts.title)}` : '',
    `direction: ${opts.direction ?? 'down'}`,
  ].filter(Boolean);
  const body = edges.length ? [...lines, '', ...edges] : lines;
  return { source: [...head, '', ...body].join('\n') + '\n', warnings };
}
