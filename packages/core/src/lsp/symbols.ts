/** Outline symbols and folding ranges. */
import { serializeProps, KNOWN_SETTINGS } from '../index.ts';
import type { DocumentSymbol, FoldingRange, Range, SymbolKind } from 'vscode-languageserver-types';
import { type Analysis, declLine, pos, range } from './analysis.ts';

const SYMBOL = {
  Module: 2,
  Namespace: 3,
  Class: 5,
  Property: 7,
  Function: 12,
  Variable: 13,
  Object: 19,
} as const;

export function symbols(a: Analysis): DocumentSymbol[] {
  const d = a.diagram;
  const blockAt = (li: number) => a.blocks.find((b) => b[0] === li);
  const lineEnd = (li: number) => a.lines[li].trimEnd().length;
  const flat: DocumentSymbol[] = [];
  const sym = (
    name: string,
    kind: SymbolKind,
    start: number,
    end: number,
    sel: Range | undefined,
    detail?: string,
  ): DocumentSymbol => {
    const r: Range = { start: pos(start, 0), end: pos(end, lineEnd(end)) };
    const s: DocumentSymbol = { name, kind, range: r, selectionRange: sel ?? r, detail, children: [] };
    flat.push(s);
    return s;
  };
  const sel = (key: string) => {
    const o = a.decl.get(key);
    return o && range(o.line, o.start, o.end);
  };

  for (let li = 0; li < a.lines.length; li++) {
    const t = a.toks[li];
    if (!t.length || a.depth[li] !== 0) {
      continue;
    }
    const k = t[0].value === 'export' && t.length > 2 ? 1 : 0;
    if (t[k].kind === 'ident' && t[k + 1]?.value === ':' && KNOWN_SETTINGS.has(t[k].value.toLowerCase())) {
      const value = a.lines[li].slice(t[k + 1].end).trim();
      sym(t[k].value, SYMBOL.Property, li, li, range(li, t[k].start, t[k].end), value);
    } else if (t[k].kind === 'ident' && t[k].value.startsWith('$') && t[k + 1]?.value === ':') {
      sym(t[k].value, SYMBOL.Variable, li, li, range(li, t[k].start, t[k].end));
    } else if (t[k].value === 'def' && t[k + 1]) {
      const b = blockAt(li);
      sym(
        t[k + 1].value.replace(/\(.*$/, ''),
        SYMBOL.Function,
        li,
        b?.[1] ?? li,
        range(li, t[k + 1].start, t[k + 1].end),
      );
    }
  }
  for (const [c, li] of Object.entries(d.classLines ?? {})) {
    sym('.' + c, SYMBOL.Class, li, li, sel('.' + c), serializeProps(d.classes[c]) || undefined);
  }
  for (const g of d.groups.values()) {
    if (!g.ref || g.ref.generated) {
      continue;
    }
    const b = blockAt(g.ref.line);
    sym(g.id, SYMBOL.Namespace, g.ref.line, b?.[1] ?? g.ref.line, sel(g.id), g.label !== g.id ? g.label : undefined);
  }
  for (const n of d.nodes.values()) {
    const li = declLine(n);
    if (li === undefined) {
      continue;
    }
    sym(n.id, SYMBOL.Object, li, n.bodyLines?.[1] ?? li, sel(n.id), n.label !== n.id ? n.label : undefined);
  }
  for (const x of d.panels) {
    if (x.lines) {
      sym(x.id, SYMBOL.Module, x.lines[0], x.lines[1], sel(x.id), x.label ?? x.kind);
    }
  }
  if (d.layoutBlock) {
    sym('layout', SYMBOL.Namespace, d.layoutBlock[0], d.layoutBlock[1], undefined);
  }

  // nest by line range: groups hold their nodes
  flat.sort((x, y) => x.range.start.line - y.range.start.line || y.range.end.line - x.range.end.line);
  const roots: DocumentSymbol[] = [];
  const stack: DocumentSymbol[] = [];
  for (const s of flat) {
    while (stack.length && stack[stack.length - 1].range.end.line < s.range.start.line) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent && parent.range.end.line >= s.range.end.line && parent !== s) {
      parent.children!.push(s);
    } else {
      roots.push(s);
    }
    if (s.range.end.line > s.range.start.line) {
      stack.push(s);
    }
  }
  for (const s of flat) {
    if (!s.children!.length) {
      delete s.children;
    }
  }
  return roots;
}

export function folding(a: Analysis): FoldingRange[] {
  const out: FoldingRange[] = a.blocks
    .filter(([s, e]) => e - 1 > s)
    .map(([s, e]) => ({ startLine: s, endLine: e - 1, kind: 'region' }));
  // runs of comment lines
  let run = -1;
  for (let i = 0; i <= a.lines.length; i++) {
    const comment = i < a.lines.length && !a.opaque[i] && /^\s*\/\//.test(a.lines[i]);
    if (comment && run < 0) {
      run = i;
    } else if (!comment && run >= 0) {
      if (i - 1 > run) {
        out.push({ startLine: run, endLine: i - 1, kind: 'comment' });
      }
      run = -1;
    }
  }
  return out.sort((x, y) => x.startLine - y.startLine);
}
