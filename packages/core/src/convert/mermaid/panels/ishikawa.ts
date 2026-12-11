/** Mermaid ishikawa (fishbone): an event line, then causes as an indented tree. */
import { type Converter, common, oneLine, panel, panelId, quoteIf } from '../util.ts';
import { indentTree } from '../../../plugins/shared.ts';

/** a line the ishikawa body would read as something else goes in quotes */
const SPECIAL = /^[-*+]\s|^"|(^|\s)\/\/|^[{}]$/;

export const ishikawa: Converter = (lines, ctx) => {
  const body: string[] = [];
  let effect: string | undefined;
  let rootIndent = 0;
  // indents of the open causes above the current line
  const ancestors = indentTree();
  for (const statement of lines) {
    if (common(statement, ctx)) {
      continue;
    }
    const raw = oneLine(statement.text);
    if (!raw) {
      continue;
    }
    const text = quoteIf(raw, SPECIAL);
    if (effect === undefined) {
      effect = raw;
      rootIndent = statement.indent;
      body.push(text);
      continue;
    }
    // a line as shallow as the event is one more category
    if (statement.indent <= rootIndent) {
      ancestors.cut(0);
    }
    const depth = ancestors.enter(statement.indent) + 1;
    body.push('  '.repeat(depth) + text);
  }
  if (effect === undefined) {
    ctx.warn(lines[0]?.line ?? 1, 'ishikawa: no event line, so the diagram is empty');
  }
  return panel('ishikawa', panelId(ctx.title ?? effect, 'fishbone'), ctx.title, [], body);
};
