/**
 * Mermaid cynefin-beta to a yuhwa `cynefin` panel. The panel reads the same
 * domain blocks and transitions: domain lines, their items (indented under
 * them, quoted only when they would read as something else) and
 * `a -> b: label` lines (Mermaid's `-->` is a plain transition).
 */
import { type Converter, panel, panelId } from '../util.ts';
import { unquote } from '../../../core/lex.ts';
import { readStatements, type TitleState } from './common.ts';

const DOMAIN_RE = /^(complex|complicated|clear|chaotic|confusion)\s*$/i;
const ARROW_RE = /^([A-Za-z]+)\s*-->\s*([A-Za-z]+)\s*(?::\s*(.*))?$/;
const ITEM_RE = /^"([^"]*)"\s*$/;
/** an item that would read back as a domain, an arrow, a bullet or props keeps its quotes */
const ODD_RE =
  /^(complex|complicated|clear|obvious|simple|chaotic|chaos|confused|confusion|disorder|title|acc(Title|Descr))\b|->|^[-*]\s|^%%|\]\s*$|^\s|\s$|^$/i;

export const cynefin: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  let domain = false;
  readStatements(lines, ctx, state, (statement) => {
    const text = statement.text.trim();
    let match: RegExpMatchArray | null;
    if ((match = text.match(DOMAIN_RE))) {
      body.push(match[1].toLowerCase());
      domain = true;
      return true;
    }
    if ((match = text.match(ARROW_RE))) {
      const [, from, to, label] = match;
      if (!DOMAIN_RE.test(from) || !DOMAIN_RE.test(to)) {
        return false;
      }
      if (from.toLowerCase() === to.toLowerCase()) {
        ctx.warn(statement.line, `the self-loop on ${from} was dropped`);
        return true;
      }
      const text = label?.trim() ? unquote(label.trim()) : '';
      body.push(`${from.toLowerCase()} -> ${to.toLowerCase()}${text ? `: ${text}` : ''}`);
      return true;
    }
    if ((match = text.match(ITEM_RE))) {
      if (!domain) {
        ctx.warn(statement.line, `"${match[1]}" comes before any domain and was dropped`);
        return true;
      }
      body.push(`  ${ODD_RE.test(match[1]) ? text : match[1]}`);
      return true;
    }
    return false;
  });
  return panel('cynefin', panelId(state.title, 'cynefin'), state.title, [], body);
};
