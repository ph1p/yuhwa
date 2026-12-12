/** Mermaid `sankey` / `sankey-beta` to a yuhwa sankey panel. */
import { type Converter, panel, panelId, quoteIf } from '../util.ts';
import { csvFields } from '../../../plugins/sankey/parse.ts';
import { readStatements, type TitleState } from './common.ts';

const NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** a node name in a flow line that would not read back bare goes in quotes */
const SPECIAL = /[,[\]:"]|->|^$/;
const name = (text: string) => quoteIf(text, SPECIAL);

export const sankey: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  readStatements(lines, ctx, state, (statement) => {
    const cells = csvFields(statement.text);
    if (cells.length !== 3 || !NUM_RE.test(cells[2]) || !cells[0] || !cells[1]) {
      return false;
    }
    const [source, target, value] = cells;
    body.push(`${name(source)} -> ${name(target)}: ${value}`);
    return true;
  });
  // Mermaid colors links with a gradient unless its config says otherwise
  return panel('sankey', panelId(state.title, 'sankey'), state.title, ['links: gradient'], body);
};
