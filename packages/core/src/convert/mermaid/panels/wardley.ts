/**
 * Mermaid wardley-beta to a yuhwa `wardley` panel. The panel reads the same
 * OWM statements, so most lines carry over as they are; a braced
 * `pipeline X { … }` becomes `pipeline X` with indented components, because a
 * `}` line closes a yuhwa panel.
 */
import { type Converter, panel, panelId } from '../util.ts';
import { readStatements, type TitleState } from './common.ts';

/** statements the panel reads as written */
const KEEP_RE =
  /^(anchor|component|market|submap|ecosystem|evolve|note|accelerator|deaccelerator|annotations?|evolution)\b/i;
const LINK_RE = /^("[^"]*"|[^"]+?)\s*(-\.->|-->|->|\+<>|\+<|\+'[^']*'>|\+>)\s*("[^"]*"|[^;]+?)\s*(;.*)?$/;
const PIPE_OPEN_RE = /^pipeline\s+(.+?)\s*\{\s*$/i;
const PIPE_SPAN_RE = /^pipeline\s+.+\[\s*-?[\d.]+\s*,\s*-?[\d.]+\s*\]\s*$/i;
const TREND_RE = /^.+?\s*-\.-\s*\(/;

export const wardley: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  let inPipe = false;
  readStatements(lines, ctx, state, (l) => {
    const t = l.text.trim();
    let m: RegExpMatchArray | null;
    if (inPipe) {
      if (t === '}') {
        inPipe = false;
        return true;
      }
      if (/^component\b/i.test(t)) {
        body.push(`  ${t}`);
        return true;
      }
      return false;
    }
    if ((m = t.match(PIPE_OPEN_RE))) {
      body.push(`pipeline ${m[1]}`);
      inPipe = true;
      return true;
    }
    if (PIPE_SPAN_RE.test(t) || KEEP_RE.test(t)) {
      body.push(t);
      return true;
    }
    if (/^size\b/i.test(t)) {
      ctx.warnOnce('size', l.line, 'size was dropped: drag the map corner to resize it');
      return true;
    }
    if (/^style\b/i.test(t)) {
      ctx.warnOnce('style', l.line, 'map styles (wardley, handwritten, …) were dropped');
      return true;
    }
    if (TREND_RE.test(t)) {
      ctx.warn(l.line, 'trend lines were dropped');
      return true;
    }
    if (LINK_RE.test(t)) {
      body.push(t);
      return true;
    }
    return false;
  });
  return panel('wardley', panelId(state.title, 'map'), state.title, [], body);
};
