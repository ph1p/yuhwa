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

export function symbols(analysis: Analysis): DocumentSymbol[] {
  const diagram = analysis.diagram;
  const blockAt = (li: number) => analysis.blocks.find((block) => block[0] === li);
  const lineEnd = (li: number) => analysis.lines[li].trimEnd().length;
  const flat: DocumentSymbol[] = [];
  const sym = (
    name: string,
    kind: SymbolKind,
    start: number,
    end: number,
    selection: Range | undefined,
    detail?: string,
  ) => {
    const full = { start: pos(start, 0), end: pos(end, lineEnd(end)) };
    const symbol: DocumentSymbol = { name, kind, range: full, selectionRange: selection ?? full, detail, children: [] };
    flat.push(symbol);
    return symbol;
  };
  const sel = (key: string) => {
    const mention = analysis.decl.get(key);
    return mention && range(mention.line, mention.start, mention.end);
  };

  for (let li = 0; li < analysis.lines.length; li++) {
    const toks = analysis.toks[li];
    if (!toks.length || analysis.depth[li] !== 0) {
      continue;
    }
    const headAt = toks[0].value === 'export' && toks.length > 2 ? 1 : 0;
    if (
      toks[headAt].kind === 'ident' &&
      toks[headAt + 1]?.value === ':' &&
      KNOWN_SETTINGS.has(toks[headAt].value.toLowerCase())
    ) {
      const value = analysis.lines[li].slice(toks[headAt + 1].end).trim();
      sym(toks[headAt].value, SYMBOL.Property, li, li, range(li, toks[headAt].start, toks[headAt].end), value);
    } else if (toks[headAt].kind === 'ident' && toks[headAt].value.startsWith('$') && toks[headAt + 1]?.value === ':') {
      sym(toks[headAt].value, SYMBOL.Variable, li, li, range(li, toks[headAt].start, toks[headAt].end));
    } else if (toks[headAt].value === 'def' && toks[headAt + 1]) {
      const block = blockAt(li);
      sym(
        toks[headAt + 1].value.replace(/\(.*$/, ''),
        SYMBOL.Function,
        li,
        block?.[1] ?? li,
        range(li, toks[headAt + 1].start, toks[headAt + 1].end),
      );
    }
  }
  for (const [cls, li] of Object.entries(diagram.classLines ?? {})) {
    sym('.' + cls, SYMBOL.Class, li, li, sel('.' + cls), serializeProps(diagram.classes[cls]) || undefined);
  }
  for (const group of diagram.groups.values()) {
    if (!group.ref || group.ref.generated) {
      continue;
    }
    const block = blockAt(group.ref.line);
    sym(
      group.id,
      SYMBOL.Namespace,
      group.ref.line,
      block?.[1] ?? group.ref.line,
      sel(group.id),
      group.label !== group.id ? group.label : undefined,
    );
  }
  for (const node of diagram.nodes.values()) {
    const li = declLine(node);
    if (li === undefined) {
      continue;
    }
    sym(
      node.id,
      SYMBOL.Object,
      li,
      node.bodyLines?.[1] ?? li,
      sel(node.id),
      node.label !== node.id ? node.label : undefined,
    );
  }
  for (const panel of diagram.panels) {
    if (panel.lines) {
      sym(panel.id, SYMBOL.Module, panel.lines[0], panel.lines[1], sel(panel.id), panel.label ?? panel.kind);
    }
  }
  if (diagram.layoutBlock) {
    sym('layout', SYMBOL.Namespace, diagram.layoutBlock[0], diagram.layoutBlock[1], undefined);
  }

  // nest by line range: groups hold their nodes
  flat.sort(
    (left, right) => left.range.start.line - right.range.start.line || right.range.end.line - left.range.end.line,
  );
  const roots: DocumentSymbol[] = [];
  const stack: DocumentSymbol[] = [];
  for (const symbol of flat) {
    while (stack.length && stack[stack.length - 1].range.end.line < symbol.range.start.line) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent && parent.range.end.line >= symbol.range.end.line && parent !== symbol) {
      parent.children!.push(symbol);
    } else {
      roots.push(symbol);
    }
    if (symbol.range.end.line > symbol.range.start.line) {
      stack.push(symbol);
    }
  }
  for (const symbol of flat) {
    if (!symbol.children!.length) {
      delete symbol.children;
    }
  }
  return roots;
}

export function folding(analysis: Analysis): FoldingRange[] {
  const out: FoldingRange[] = analysis.blocks
    .filter(([start, end]) => end - 1 > start)
    .map(([start, end]) => ({ startLine: start, endLine: end - 1, kind: 'region' }));
  // runs of comment lines
  let run = -1;
  for (let line = 0; line <= analysis.lines.length; line++) {
    const comment = line < analysis.lines.length && !analysis.opaque[line] && /^\s*\/\//.test(analysis.lines[line]);
    if (comment && run < 0) {
      run = line;
    } else if (!comment && run >= 0) {
      if (line - 1 > run) {
        out.push({ startLine: run, endLine: line - 1, kind: 'comment' });
      }
      run = -1;
    }
  }
  return out.sort((left, right) => left.startLine - right.startLine);
}
