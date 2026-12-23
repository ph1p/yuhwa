/**
 * Mermaid wardley-beta to a yuhwa `wardley` panel. OWM places (`[v, e]`)
 * become `at v e`, decorators like `(build)` and `label [x, y]` go into the
 * trailing `[ ]`, `evolve X 0.8` reads `evolve X to 0.8`, a dashed `-.->`
 * link becomes `-> … [dashed]` and `; label` becomes `: label`. A braced
 * `pipeline X { … }` becomes `pipeline X` with indented components, because a
 * `}` line closes a yuhwa panel.
 */
import { words, wordsWithout } from '../../../core/lex.ts';
import { type Converter, panel, panelId } from '../util.ts';
import { readStatements, type TitleState } from './common.ts';

const NUM = String.raw`-?\d*\.?\d+`;
const PLACE = String.raw`\[\s*(${NUM})\s*,\s*(${NUM})\s*\]`;
const NODE_RE = new RegExp(
  String.raw`^(anchor|component|market|submap|ecosystem)\s+(${words()})\s*${PLACE}\s*(.*)$`,
  'i',
);
const CHILD_RE = new RegExp(String.raw`^component\s+(${words()})\s*\[\s*(${NUM})\s*\]\s*(.*)$`, 'i');
const PIPE_SPAN_RE = new RegExp(String.raw`^pipeline\s+(${words()})\s*${PLACE}\s*$`, 'i');
const EVOLVE_RE = new RegExp(String.raw`^evolve\s+(${words()})\s+(${NUM})\b.*$`, 'i');
const AT_RE = new RegExp(String.raw`^(note|accelerator|deaccelerator)\s+(${words()})\s*${PLACE}\s*$`, 'i');
const ANNOTATIONS_RE = new RegExp(String.raw`^annotations\s*${PLACE}\s*$`, 'i');
const LABEL_RE = new RegExp(String.raw`label\s*${PLACE}`, 'i');
const PLACE_ALL_RE = new RegExp(PLACE, 'g');
const ANNOTATION_RE = /^annotation\s+(\d+)\s*,\s*(\[.*\])\s*(.*)$/i;
const LINK_RE = new RegExp(
  String.raw`^("[^"]*"|${wordsWithout('"')})\s*(-\.->|-->|->|\+<>|\+<|\+'[^']*'>|\+>)\s*("[^"]*"|${wordsWithout(';')})\s*(?:;\s*(.*))?$`,
);
const PIPE_OPEN_RE = new RegExp(String.raw`^pipeline\s+(${words()})\s*\{\s*$`, 'i');
const TREND_RE = /^.+?-\.-\s*\(/;

/** OWM decorators `(build)` and `label [x, y]` after a place, as yuhwa props */
function propsOf(rest: string): string {
  const props: string[] = [];
  for (const match of rest.matchAll(/\(\s*(build|buy|outsource|market|inertia)\s*\)/gi)) {
    props.push(match[1].toLowerCase());
  }
  const label = rest.match(LABEL_RE);
  if (label) {
    props.push(`label: ${label[1]} ${label[2]}`);
  }
  if (/\binertia\b/i.test(rest) && !props.includes('inertia')) {
    props.push('inertia');
  }
  return props.length ? ` [${props.join(', ')}]` : '';
}

/** one OWM statement in the panel's syntax, or null when it is not one the panel reads */
function translate(text: string, child: boolean): string | null {
  let match: RegExpMatchArray | null;
  if (child && (match = text.match(CHILD_RE))) {
    return `component ${match[1]} at ${match[2]}${propsOf(match[3])}`;
  }
  if ((match = text.match(NODE_RE))) {
    return `${match[1].toLowerCase()} ${match[2]} at ${match[3]} ${match[4]}${propsOf(match[5])}`;
  }
  if ((match = text.match(PIPE_SPAN_RE))) {
    return `pipeline ${match[1]} ${match[2]}..${match[3]}`;
  }
  if ((match = text.match(EVOLVE_RE))) {
    return `evolve ${match[1]} to ${match[2]}`;
  }
  if ((match = text.match(AT_RE))) {
    return `${match[1].toLowerCase()} ${match[2]} at ${match[3]} ${match[4]}`;
  }
  if ((match = text.match(ANNOTATIONS_RE))) {
    return `annotations at ${match[1]} ${match[2]}`;
  }
  if ((match = text.match(ANNOTATION_RE))) {
    const places = [...match[2].matchAll(PLACE_ALL_RE)].map((place) => `${place[1]} ${place[2]}`);
    return places.length ? `annotation ${match[1]} at ${places.join(', ')}: ${match[3]}` : null;
  }
  if (/^evolution\b/i.test(text)) {
    return text;
  }
  if ((match = text.match(LINK_RE))) {
    const dashed = match[2] === '-.->';
    const arrow = dashed || match[2] === '-->' ? '->' : match[2];
    return `${match[1]} ${arrow} ${match[3]}${dashed ? ' [dashed]' : ''}${match[4] ? `: ${match[4].trim()}` : ''}`;
  }
  return null;
}

export const wardley: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  let inPipe = false;
  readStatements(lines, ctx, state, (statement) => {
    const text = statement.text.trim();
    let match: RegExpMatchArray | null;
    if (inPipe) {
      if (text === '}') {
        inPipe = false;
        return true;
      }
      const child = /^component\b/i.test(text) ? translate(text, true) : null;
      if (child) {
        body.push(`  ${child}`);
        return true;
      }
      return false;
    }
    if ((match = text.match(PIPE_OPEN_RE))) {
      body.push(`pipeline ${match[1]}`);
      inPipe = true;
      return true;
    }
    if (/^size\b/i.test(text)) {
      ctx.warnOnce('size', statement.line, 'size was dropped: drag the map corner to resize it');
      return true;
    }
    if (/^style\b/i.test(text)) {
      ctx.warnOnce('style', statement.line, 'map styles (wardley, handwritten, …) were dropped');
      return true;
    }
    if (TREND_RE.test(text)) {
      ctx.warn(statement.line, 'trend lines were dropped');
      return true;
    }
    const out = translate(text, false);
    if (out) {
      body.push(out);
      return true;
    }
    return false;
  });
  return panel('wardley', panelId(state.title, 'map'), state.title, [], body);
};
