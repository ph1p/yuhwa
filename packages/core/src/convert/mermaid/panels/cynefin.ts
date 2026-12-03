/**
 * Mermaid cynefin-beta to a yuhwa `cynefin` panel. The panel reads the same
 * domain blocks and transitions, so the body carries over: domain lines,
 * their quoted items (indented under them) and `a --> b : "label"` lines.
 */
import { type Converter, panel, panelId } from '../util.ts';
import { readStatements, type TitleState } from './common.ts';

const DOMAIN_RE = /^(complex|complicated|clear|chaotic|confusion)\s*$/i;
const ARROW_RE = /^([A-Za-z]+)\s*-->\s*([A-Za-z]+)\s*(?::\s*(.*))?$/;
const ITEM_RE = /^"([^"]*)"\s*$/;

export const cynefin: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  let domain = false;
  readStatements(lines, ctx, state, (l) => {
    const t = l.text.trim();
    let m: RegExpMatchArray | null;
    if ((m = t.match(DOMAIN_RE))) {
      body.push(m[1].toLowerCase());
      domain = true;
      return true;
    }
    if ((m = t.match(ARROW_RE))) {
      const [, a, b, label] = m;
      if (!DOMAIN_RE.test(a) || !DOMAIN_RE.test(b)) {
        return false;
      }
      if (a.toLowerCase() === b.toLowerCase()) {
        ctx.warn(l.line, `the self-loop on ${a} was dropped`);
        return true;
      }
      body.push(`${a.toLowerCase()} --> ${b.toLowerCase()}${label?.trim() ? ` : ${label.trim()}` : ''}`);
      return true;
    }
    if ((m = t.match(ITEM_RE))) {
      if (!domain) {
        ctx.warn(l.line, `"${m[1]}" comes before any domain and was dropped`);
        return true;
      }
      body.push(`  ${t}`);
      return true;
    }
    return false;
  });
  return panel('cynefin', panelId(state.title, 'cynefin'), state.title, [], body);
};
