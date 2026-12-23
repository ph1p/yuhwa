/** Mermaid treemap (and treemap-beta) to a yuhwa treemap panel. */
import {
  type Converter,
  type Line,
  CLASS_DEF_RE,
  cleanLabel,
  oneLine,
  panel,
  panelId,
  quote,
  quoteIf,
} from '../util.ts';
import { wordsWithout } from '../../../core/lex.ts';
import { indentTree } from '../../../plugins/shared.ts';
import { readStatements, type TitleState } from './common.ts';

// `"Name"`, `"Name": 12`, either with `:::class` at the end
const ITEM_RE = new RegExp(
  String.raw`^("[^"]*"|'[^']*'|${wordsWithout(':')})(?:\s*:\s*(-?\d*\.?\d+(?:e[+-]?\d+)?))?(?:\s*:::([\w-]+))?\s*;?$`,
  'i',
);

/** a node name that would confuse the line syntax, or is empty, goes in quotes */
const SPECIAL = /[[\]:]|^"|^(\/\/|#)|^$/;

export const treemap: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const fills = new Map<string, string>();
  const items: { statement: Line; name: string; value?: string; className?: string }[] = [];
  readStatements(lines, ctx, state, (statement) => {
    const def = statement.text.match(CLASS_DEF_RE);
    if (def) {
      const fill = def[2].match(/(?:^|[,;])\s*fill\s*:\s*([^,;]+)/)?.[1].trim();
      for (const className of def[1].split(',')) {
        if (fill) {
          fills.set(className.trim(), fill);
        }
      }
      if (/(?:^|[,;])\s*(?!fill\b)[\w-]+\s*:/.test(def[2])) {
        ctx.warnOnce('classdef', statement.line, 'only the fill of a classDef carries over, as the color');
      }
      return true;
    }
    const match = statement.text.match(ITEM_RE);
    if (match) {
      items.push({ statement, name: oneLine(cleanLabel(match[1])), value: match[2], className: match[3] });
    }
    return !!match;
  });
  // indentation → depth: each line one deeper than the closest shallower line above
  const open = indentTree();
  const body = items.map(({ statement, name, value, className }) => {
    const depth = open.enter(statement.indent);
    let color = '';
    if (className) {
      const fill = fills.get(className);
      if (fill) {
        color = ` [${/^[\w#]+$/.test(fill) ? fill : quote(fill)}]`;
      } else {
        ctx.warnOnce(`class:${className}`, statement.line, `class "${className}" has no fill to carry over`);
      }
    }
    return `${'  '.repeat(depth)}${quoteIf(name, SPECIAL)}${color}${value === undefined ? '' : `: ${value}`}`;
  });
  return panel('treemap', panelId(state.title, 'treemap'), state.title, [], body);
};
