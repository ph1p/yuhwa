/**
 * Mermaid wardley-beta to a yuhwa `wardley` panel. OWM places (`[v, e]`)
 * become `at v e`, decorators like `(build)` and `label [x, y]` go into the
 * trailing `[ ]`, `evolve X 0.8` reads `evolve X to 0.8`, a dashed `-.->`
 * link becomes `-> … [dashed]` and `; label` becomes `: label`. A braced
 * `pipeline X { … }` becomes `pipeline X` with indented components, because a
 * `}` line closes a yuhwa panel.
 */
import { type Converter, panel, panelId } from '../util.ts';
import { readStatements, type TitleState } from './common.ts';

const NUM = String.raw`-?\d*\.?\d+`;
const PLACE = String.raw`\[\s*(${NUM})\s*,\s*(${NUM})\s*\]`;
const NODE_RE = new RegExp(String.raw`^(anchor|component|market|submap|ecosystem)\s+(.+?)\s*${PLACE}\s*(.*)$`, 'i');
const CHILD_RE = new RegExp(String.raw`^component\s+(.+?)\s*\[\s*(${NUM})\s*\]\s*(.*)$`, 'i');
const PIPE_SPAN_RE = new RegExp(String.raw`^pipeline\s+(.+?)\s*${PLACE}\s*$`, 'i');
const EVOLVE_RE = new RegExp(String.raw`^evolve\s+(.+?)\s+(${NUM})\b.*$`, 'i');
const AT_RE = new RegExp(String.raw`^(note|accelerator|deaccelerator)\s+(.+?)\s*${PLACE}\s*$`, 'i');
const ANNOTATIONS_RE = new RegExp(String.raw`^annotations\s*${PLACE}\s*$`, 'i');
const LABEL_RE = new RegExp(String.raw`label\s*${PLACE}`, 'i');
const PLACE_ALL_RE = new RegExp(PLACE, 'g');
const ANNOTATION_RE = /^annotation\s+(\d+)\s*,\s*(\[.*\])\s*(.*)$/i;
const LINK_RE = /^("[^"]*"|[^"]+?)\s*(-\.->|-->|->|\+<>|\+<|\+'[^']*'>|\+>)\s*("[^"]*"|[^;]+?)\s*(?:;\s*(.*))?$/;
const PIPE_OPEN_RE = /^pipeline\s+(.+?)\s*\{\s*$/i;
const TREND_RE = /^.+?\s*-\.-\s*\(/;

/** OWM decorators `(build)` and `label [x, y]` after a place, as yuhwa props */
function propsOf(rest: string): string {
  const props: string[] = [];
  for (const m of rest.matchAll(/\(\s*(build|buy|outsource|market|inertia)\s*\)/gi)) {
    props.push(m[1].toLowerCase());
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
function translate(t: string, child: boolean): string | null {
  let m: RegExpMatchArray | null;
  if (child && (m = t.match(CHILD_RE))) {
    return `component ${m[1]} at ${m[2]}${propsOf(m[3])}`;
  }
  if ((m = t.match(NODE_RE))) {
    return `${m[1].toLowerCase()} ${m[2]} at ${m[3]} ${m[4]}${propsOf(m[5])}`;
  }
  if ((m = t.match(PIPE_SPAN_RE))) {
    return `pipeline ${m[1]} ${m[2]}..${m[3]}`;
  }
  if ((m = t.match(EVOLVE_RE))) {
    return `evolve ${m[1]} to ${m[2]}`;
  }
  if ((m = t.match(AT_RE))) {
    return `${m[1].toLowerCase()} ${m[2]} at ${m[3]} ${m[4]}`;
  }
  if ((m = t.match(ANNOTATIONS_RE))) {
    return `annotations at ${m[1]} ${m[2]}`;
  }
  if ((m = t.match(ANNOTATION_RE))) {
    const places = [...m[2].matchAll(PLACE_ALL_RE)].map((p) => `${p[1]} ${p[2]}`);
    return places.length ? `annotation ${m[1]} at ${places.join(', ')}: ${m[3]}` : null;
  }
  if (/^evolution\b/i.test(t)) {
    return t;
  }
  if ((m = t.match(LINK_RE))) {
    const dashed = m[2] === '-.->';
    const op = dashed || m[2] === '-->' ? '->' : m[2];
    return `${m[1]} ${op} ${m[3]}${dashed ? ' [dashed]' : ''}${m[4] ? `: ${m[4].trim()}` : ''}`;
  }
  return null;
}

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
      const child = /^component\b/i.test(t) ? translate(t, true) : null;
      if (child) {
        body.push(`  ${child}`);
        return true;
      }
      return false;
    }
    if ((m = t.match(PIPE_OPEN_RE))) {
      body.push(`pipeline ${m[1]}`);
      inPipe = true;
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
    const out = translate(t, false);
    if (out) {
      body.push(out);
      return true;
    }
    return false;
  });
  return panel('wardley', panelId(state.title, 'map'), state.title, [], body);
};
