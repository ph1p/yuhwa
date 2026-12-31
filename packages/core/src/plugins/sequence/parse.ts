/** Sequence panel bodies read into participants and steps. */
import type { Props } from '../../plugin.ts';
import { isColor, parseProps, quote, splitTrailingProps, unescape } from '../../plugin.ts';
import { sectionParts } from '../shared.ts';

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
  .map((arrow) => arrow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');
export const MSG_RE: RegExp = new RegExp(String.raw`^(${ID})\s*(${ARROW})\s*(${ID})\s*(?::\s*(.*))?$`, 'u');
/** `a -> b [red]: hi`: props before the colon, which messages do not take */
const MSG_PROPS_RE = new RegExp(String.raw`^(${ID}\s*(?:${ARROW})\s*${ID})\s*\[([^\]]*)\]\s*(?::\s*(.*))?$`, 'u');
/** one entry of `participant a "A" [red], b "B"` */
const ITEM = String.raw`${ID}(?:\s+"[^"]*")?(?:\s*\[[^\]]*\])?`;
/** `participant a "A"` declares one; `participant a, b, c` lists several and fixes the order */
export const PART_RE: RegExp = new RegExp(String.raw`^(participant|actor)\s+(${ITEM}(?:\s*,\s*${ITEM})*)$`, 'u');
export const ITEM_RE: RegExp = new RegExp(String.raw`(${ID})(?:\s+"([^"]*)")?(?:\s*\[([^\]]*)\])?`, 'gu');
export const NOTE_RE: RegExp = new RegExp(String.raw`^note\s+(${ID}(?:\s*,\s*${ID})*)\s*:\s*(.*)$`, 'u');

/**
 * Trailing props on a message or note: `[red]`, `[#f80]`, `[color: red,
 * stroke-width: 2, dotted, head: open]`. A bracket with any other key stays text.
 */
const TAIL_KEYS = ['color', 'stroke-width', 'style', 'dashed', 'dotted', 'thick', 'head'];
const isTail = (props: Props) => {
  const keys = Object.keys(props);
  return keys.length > 0 && keys.every((key) => TAIL_KEYS.includes(key)) && (!props.color || isColor(props.color));
};
export const splitTail = (text: string): [string, Props] => splitTrailingProps(text, isTail);

const QUOTED_TEXT = /^"(.*)"$/;
const readText = (text: string) => text.trim().replace(QUOTED_TEXT, (_, value: string) => unescape(value));

/** Write literal row text without turning it into props or a comment. */
export function literalText(text: string): string {
  return QUOTED_TEXT.test(text) || /(?:^|\s)\/\//.test(text) || splitTail(text)[0] !== text ? quote(text) : text;
}

export function parseSeq(body: string[], _props: unknown, warn: (i: number, msg: string) => void): Seq {
  const parts: Part[] = [];
  const steps: Step[] = [];
  let i = 0;
  const part = (id: string) => {
    let found = parts.find((existing) => existing.id === id);
    if (!found) {
      parts.push((found = { id, key: id, label: id, actor: false, first: i }));
    }
    return found;
  };
  let msgCount = 0;
  body.forEach((raw, at) => {
    i = at;
    const line = raw.trim();
    if (!line) {
      return;
    }
    let match: RegExpMatchArray | null;
    if ((match = line.match(PART_RE))) {
      const items = [...match[2].matchAll(ITEM_RE)];
      for (const [, id, label, props] of items) {
        const participant = part(id);
        participant.actor = match[1] === 'actor';
        if (items.length === 1) {
          participant.decl = i;
        } else {
          participant.list ??= i;
        }
        if (label !== undefined) {
          participant.label = label;
        }
        const color = props && parseProps(props).color;
        if (color) {
          participant.tone = color;
        }
      }
    } else if ((match = line.match(NOTE_RE))) {
      const over = match[1].split(',').map((id) => id.trim());
      over.forEach(part);
      const [text, noteProps] = splitTail(match[2]);
      steps.push({ kind: 'note', over, text: readText(text), tone: noteProps.color, at: i });
    } else if ((match = line.match(MSG_RE))) {
      part(match[1]);
      part(match[3]);
      const [text, props] = splitTail(match[4] ?? '');
      const { color: tone, ...rest } = props;
      steps.push({
        kind: 'msg',
        from: match[1],
        to: match[3],
        text: readText(text),
        line: LINES[match[2] as keyof typeof LINES],
        n: ++msgCount,
        tone,
        props: rest,
        at: i,
      });
    } else if (line.startsWith('---')) {
      // the closing dashes are optional here
      const text = sectionParts(line)?.name ?? line.replace(/^-+\s*/, '');
      steps.push({ kind: 'divider', text, at: i });
    } else if ((match = line.match(MSG_PROPS_RE))) {
      warn(
        i,
        `sequence: props go at the end of a message: "${match[1]}${match[3] ? `: ${match[3]}` : ''} [${match[2]}]"`,
      );
    } else if ((match = line.match(/^note\s+(?:over|left of|right of)\s+([^:]+):\s*(.*)$/))) {
      warn(i, `sequence: write note ${match[1].trim()}: ${match[2]} (a note sits over the participants it names)`);
    } else if (
      (match = line.match(
        /^(alt|else|opt|loop|par|and|critical|break|rect|end|activate|deactivate|autonumber|box)\b\s*(.*)$/,
      ))
    ) {
      // Mermaid's blocks and activations
      warn(
        i,
        match[1] === 'autonumber'
          ? 'sequence: "autonumber" is Mermaid syntax: write the line numbered: true'
          : match[1] === 'end' || match[1].endsWith('activate')
            ? `sequence: there are no blocks or activations, so "${match[1]}" has nothing to do: drop the line`
            : `sequence: there are no "${match[1]}" blocks: mark the phase with "--- ${match[2] || match[1]} ---"`,
      );
    } else {
      warn(
        i,
        `sequence: cannot read "${line}" (expected "a -> b: message", "note a: text", "participant a \\"Label\\"" or "--- section ---")`,
      );
    }
  });
  // participants and rows share the part namespace: a participant named like a row gets a prefix
  const taken = new Set(parts.map((participant) => participant.id));
  for (const participant of parts) {
    if (!ROW_ID.test(participant.id)) {
      continue;
    }
    let key = `p-${participant.id}`;
    while (taken.has(key)) {
      key = `p-${key}`;
    }
    taken.add(key);
    participant.key = key;
  }
  return { parts, steps };
}

/** part names of the rows: `m<n>` for message n, `note<n>`, `d<n>` for dividers */
export function stepParts(seq: Seq): string[] {
  const count = { note: 0, divider: 0 };
  return seq.steps.map((step) =>
    step.kind === 'msg' ? `m${step.n}` : step.kind === 'note' ? `note${++count.note}` : `d${++count.divider}`,
  );
}
