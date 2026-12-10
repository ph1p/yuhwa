/** Mermaid packet (and packet-beta) to a yuhwa packet panel. */
import { type Converter, oneLine, panel, panelId, quoteIf } from '../util.ts';
import { readStatements, type TitleState } from './common.ts';

const FIELD_RE = /^(\d+(?:\s*-\s*\d+)?|\+\s*\d+)\s*:\s*(.+)$/;

/** a field label that would read as props or a comment, or is empty, goes in quotes */
const SPECIAL = /[[\]]|^"|^(\/\/|#)|^$/;

export const packet: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  readStatements(lines, ctx, state, (l) => {
    const m = l.text.match(FIELD_RE);
    if (m) {
      body.push(`${m[1].replace(/\s+/g, '').replace('-', '..')}: ${quoteIf(oneLine(m[2]), SPECIAL)}`);
    }
    return !!m;
  });
  return panel('packet', panelId(state.title, 'packet'), state.title, [], body);
};
