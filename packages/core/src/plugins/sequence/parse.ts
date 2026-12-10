/** Sequence panel bodies read into participants and steps. */
import type { Props } from '../../plugin.ts';
import { isColor, parseProps, splitTrailingProps } from '../../plugin.ts';

export interface Part {
  id: string;
  /** its part name for layout and edits: the id, or `p-<id>` when the id looks like a row's */
  key: string;
  label: string;
  tone?: string;
  actor: boolean;
  /** body index of its `participant` line, of a `participant a, b` list, of its first use */
  decl?: number;
  list?: number;
  first: number;
}

export type Step =
  | {
      kind: 'msg';
      from: string;
      to: string;
      text: string;
      line: 'solid' | 'dashed' | 'dotted' | 'thick';
      n: number;
      tone?: string;
      /** `stroke-width`, `style`, `head` and the other props written after it */
      props: Props;
      at: number;
    }
  | { kind: 'note'; over: string[]; text: string; tone?: string; at: number }
  | { kind: 'divider'; text: string; at: number };

export interface Seq {
  parts: Part[];
  steps: Step[];
}

/** an id never ends in `-`, so `a-->b` reads as `a --> b` */
export const ID: string = String.raw`[\p{L}_](?:[\p{L}\p{N}_-]*[\p{L}\p{N}_])?`;
/** the part names rows take, see stepParts */
export const ROW_ID: RegExp = /^(?:m|note|d)\d+$/;
/**
 * message arrows and the line each draws; the first arrow of a line is the one
 * the editor offers, the rest are aliases (Mermaid's `->>` and `-->>`)
 */
export const LINES: {
  readonly '->': 'solid';
  readonly '-->': 'dashed';
  readonly '..>': 'dotted';
  readonly '=>': 'thick';
  readonly '->>': 'solid';
  readonly '-->>': 'dashed';
} = {
  '->': 'solid',
  '-->': 'dashed',
  '..>': 'dotted',
  '=>': 'thick',
  '->>': 'solid',
  '-->>': 'dashed',
} as const;
/** any key of LINES, longest first */
const ARROW = Object.keys(LINES)
  .sort((a, b) => b.length - a.length)
  .map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');
export const MSG_RE: RegExp = new RegExp(String.raw`^(${ID})\s*(${ARROW})\s*(${ID})\s*(?::\s*(.*))?$`, 'u');
/** `a -> b [red]: hi`: props before the colon, which messages do not take */
const MSG_PROPS_RE: RegExp = new RegExp(
  String.raw`^(${ID}\s*(?:${ARROW})\s*${ID})\s*\[([^\]]*)\]\s*(?::\s*(.*))?$`,
  'u',
);
/** one entry of `participant a "A" [red], b "B"` */
const ITEM: string = String.raw`${ID}(?:\s+"[^"]*")?(?:\s*\[[^\]]*\])?`;
/** `participant a "A"` declares one; `participant a, b, c` lists several and fixes the order */
export const PART_RE: RegExp = new RegExp(String.raw`^(participant|actor)\s+(${ITEM}(?:\s*,\s*${ITEM})*)$`, 'u');
export const ITEM_RE: RegExp = new RegExp(String.raw`(${ID})(?:\s+"([^"]*)")?(?:\s*\[([^\]]*)\])?`, 'gu');
export const NOTE_RE: RegExp = new RegExp(String.raw`^note\s+(${ID}(?:\s*,\s*${ID})*)\s*:\s*(.*)$`, 'u');
export const DIV_RE: RegExp = /^-{3,}\s*(.*?)\s*(?:-{3,})?$/;

/**
 * Trailing props on a message or note: `[red]`, `[#f80]`, `[color: red,
 * stroke-width: 2, dotted, head: open]`. A bracket with any other key stays text.
 */
const TAIL_KEYS = ['color', 'stroke-width', 'style', 'dashed', 'dotted', 'thick', 'head'];
const isTail = (p: Props): boolean => {
  const keys = Object.keys(p);
  return keys.length > 0 && keys.every((k) => TAIL_KEYS.includes(k)) && (!p.color || isColor(p.color));
};
export const splitTail = (text: string): [string, Props] => splitTrailingProps(text, isTail);

export function parseSeq(body: string[], _props: unknown, warn: (i: number, msg: string) => void): Seq {
  const parts: Part[] = [];
  const steps: Step[] = [];
  let i = 0;
  const part = (id: string) => {
    let p = parts.find((x) => x.id === id);
    if (!p) {
      parts.push((p = { id, key: id, label: id, actor: false, first: i }));
    }
    return p;
  };
  let n = 0;
  body.forEach((raw, at) => {
    i = at;
    const line = raw.trim();
    if (!line) {
      return;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(PART_RE))) {
      const items = [...m[2].matchAll(ITEM_RE)];
      for (const [, id, label, props] of items) {
        const p = part(id);
        p.actor = m[1] === 'actor';
        if (items.length === 1) {
          p.decl = i;
        } else {
          p.list ??= i;
        }
        if (label !== undefined) {
          p.label = label;
        }
        const color = props && parseProps(props).color;
        if (color) {
          p.tone = color;
        }
      }
    } else if ((m = line.match(NOTE_RE))) {
      const over = m[1].split(',').map((s) => s.trim());
      over.forEach(part);
      const [text, p] = splitTail(m[2]);
      steps.push({ kind: 'note', over, text, tone: p.color, at: i });
    } else if ((m = line.match(MSG_RE))) {
      part(m[1]);
      part(m[3]);
      const [text, props] = splitTail(m[4] ?? '');
      const { color: tone, ...rest } = props;
      steps.push({
        kind: 'msg',
        from: m[1],
        to: m[3],
        text: text.trim().replace(/^"(.*)"$/, '$1'),
        line: LINES[m[2] as keyof typeof LINES],
        n: ++n,
        tone,
        props: rest,
        at: i,
      });
    } else if ((m = line.match(DIV_RE))) {
      steps.push({ kind: 'divider', text: m[1], at: i });
    } else if ((m = line.match(MSG_PROPS_RE))) {
      warn(i, `sequence: props go at the end of a message: "${m[1]}${m[3] ? `: ${m[3]}` : ''} [${m[2]}]"`);
    } else {
      warn(
        i,
        `sequence: cannot read "${line}" (expected "a -> b: message", "note a: text", "participant a \\"Label\\"" or "--- section ---")`,
      );
    }
  });
  // participants and rows share the part namespace: a participant named like a row gets a prefix
  const taken = new Set(parts.map((p) => p.id));
  for (const p of parts) {
    if (!ROW_ID.test(p.id)) {
      continue;
    }
    let key = `p-${p.id}`;
    while (taken.has(key)) {
      key = `p-${key}`;
    }
    taken.add(key);
    p.key = key;
  }
  return { parts, steps };
}

/** part names of the rows: `m<n>` for message n, `note<n>`, `d<n>` for dividers */
export function stepParts(s: Seq): string[] {
  const count = { note: 0, divider: 0 };
  return s.steps.map((st) =>
    st.kind === 'msg' ? `m${st.n}` : st.kind === 'note' ? `note${++count.note}` : `d${++count.divider}`,
  );
}
