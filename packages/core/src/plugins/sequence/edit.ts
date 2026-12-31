/**
 * Sequence edits: the parts an editor lists and the body changes it asks for.
 *
 * Participants take a label, a type (participant or actor), a place in the
 * order and a color. A participant that a message or note still names is not
 * removed: the editor offers `remove` only once nothing refers to it, so no
 * message is lost on the way. Messages take their text, arrow and ends; notes
 * their text and the participants they sit over; dividers their text. Rows
 * move up and down past each other.
 */
import type { PanelOption, PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { moveActions, padOf } from '../shared.ts';
import { quote, serializeProps, setTrailingProp } from '../../plugin.ts';
import {
  ITEM_RE,
  LINES,
  literalText,
  MSG_RE,
  NOTE_RE,
  PART_RE,
  parseSeq,
  splitTail,
  stepParts,
  type Part,
  type Seq,
} from './parse.ts';

type PartAction = NonNullable<PanelPart['actions']>[number];

/** one arrow per line style: the first key of LINES, not its aliases */
const ARROWS: readonly string[] = Object.keys(LINES).filter(
  (arrow, i, keys) =>
    keys.findIndex((other) => LINES[other as keyof typeof LINES] === LINES[arrow as keyof typeof LINES]) === i,
);
const TYPES = ['participant', 'actor'] as const;
const MSG_D = new RegExp(MSG_RE.source, 'ud');
const NOTE_D = new RegExp(NOTE_RE.source, 'ud');

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]) {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

const withLine = (body: string[], i: number, line: string) => spliced(body, i, 1, line);

/** a message or note line split into its head and its trailing props as written */
function cut(line: string) {
  const pad = padOf(line);
  const trimmed = line.trim();
  const [head, props] = splitTail(trimmed);
  if (!Object.keys(props).length) {
    return { pad, head: trimmed, sep: '', tail: '' };
  }
  const rest = trimmed.slice(head.length);
  const tail = rest.trimStart();
  return { pad, head, sep: rest.slice(0, rest.length - tail.length) || ' ', tail };
}

/** quote trailing brackets in an edited message, even if they do not read as props */
const msgText = (text: string) => (text.endsWith(']') ? quote(text) : literalText(text));

/** the body after an edit, reparsed: the part id of the row now on line `at` */
function rowId(body: string[], at: number) {
  const seq = parseSeq(body, {}, () => {});
  const index = seq.steps.findIndex((step) => step.at === at);
  return index < 0 ? undefined : stepParts(seq)[index];
}

const declOf = (part: Part, keyword: string = part.actor ? 'actor' : 'participant') => `${keyword} ${part.id}`;

/** where a declaration for an undeclared participant goes: after its list line, or before its first use */
const declAt = (part: Part) => (part.list !== undefined ? part.list + 1 : part.first);

/**
 * the items of a `participant a "A" [red], b` line, each with where it sits
 * in the line; null when the line is no participant line
 */
function itemsOf(line: string) {
  const trimmed = line.trim();
  const match = trimmed.match(PART_RE);
  if (!match) {
    return null;
  }
  const at = padOf(line).length + trimmed.indexOf(match[2], match[1].length);
  const items = [...match[2].matchAll(ITEM_RE)].map((item) => ({
    id: item[1],
    from: at + item.index!,
    to: at + item.index! + item[0].length,
  }));
  return { kw: match[1], at, items };
}

/** a participant line with one item rewritten (or dropped, for `null`) */
function withItem(line: string, id: string, rewrite: (item: string) => string | null) {
  const parsed = itemsOf(line);
  const target = parsed?.items.find((item) => item.id === id);
  if (!parsed || !target) {
    return null;
  }
  const next = rewrite(line.slice(target.from, target.to));
  if (next !== null) {
    return line.slice(0, target.from) + next + line.slice(target.to);
  }
  const rest = parsed.items.filter((item) => item !== target).map((item) => line.slice(item.from, item.to));
  return rest.length ? line.slice(0, parsed.at) + rest.join(', ') : '';
}

/** one item with its label set, or dropped for `null` */
function labelled(item: string, label: string | null) {
  const match = new RegExp(`^${ITEM_RE.source}$`, 'u').exec(item)!;
  const props = match[3] !== undefined ? ` [${match[3]}]` : '';
  return `${match[1]}${label === null ? '' : ` "${label}"`}${props}`;
}

/** the color of a participant, message or note: the edit the panel took before it had fields */
function recolorSeq(body: string[], id: string, tone: string | null, seq: Seq) {
  const out = [...body];
  const part = seq.parts.find((candidate) => candidate.key === id);
  if (part) {
    if (part.decl !== undefined) {
      out[part.decl] = setTrailingProp(body[part.decl], 'color', tone);
      return out;
    }
    if (tone === null) {
      return out;
    }
    // undeclared: declare it right after its list line, or before its first use
    out.splice(declAt(part), 0, `${declOf(part)} [${serializeProps({ color: tone })}]`);
    return out;
  }
  const index = stepParts(seq).indexOf(id);
  const step = seq.steps[index];
  if (!step || step.kind === 'divider') {
    return null;
  }
  // keep the other props of the tail, swap its color
  const [head, rest] = splitTail(body[step.at]);
  let line = head;
  delete rest.color;
  const tail = serializeProps(tone ? { color: tone, ...rest } : rest);
  if (tail) {
    line =
      /:/.test(line.replace(/^.*?(-->|->|\.\.>|=>)/, '')) || step.kind === 'note'
        ? `${line} [${tail}]`
        : `${line}: [${tail}]`;
  } else {
    line = line.replace(/\s*:\s*$/, '');
  }
  out[step.at] = line;
  return out;
}

export function seqParts(seq: Seq): PanelPart[] {
  const ids = seq.parts.map((part) => part.id);
  const used = new Set(
    seq.steps.flatMap((step) => (step.kind === 'msg' ? [step.from, step.to] : step.kind === 'note' ? step.over : [])),
  );
  const rows = stepParts(seq);
  const stepCount = seq.steps.length;
  return [
    ...seq.parts.map((part, i): PanelPart => ({
      id: part.key,
      label: part.label,
      kind: 'participant',
      tone: part.tone,
      fields: { text: 'text', type: TYPES },
      values: { text: part.label, type: part.actor ? 'actor' : 'participant' },
      actions: [...moveActions(i, seq.parts.length), 'add', ...(used.has(part.id) ? [] : ['remove' as const])],
      adds: 'message',
    })),
    ...seq.steps.map((step, k): PanelPart => {
      const actions: PartAction[] = [...moveActions(k, stepCount), 'remove'];
      if (step.kind === 'msg') {
        return {
          id: rows[k],
          label: `${step.from} → ${step.to}${step.text ? `: ${step.text}` : ''}`,
          kind: 'message',
          tone: step.tone,
          fields: { text: 'text', arrow: ARROWS, from: ids, to: ids },
          values: {
            text: step.text,
            arrow: ARROWS.find((arrow) => LINES[arrow as keyof typeof LINES] === step.line)!,
            from: step.from,
            to: step.to,
          },
          actions: [...actions, 'add'],
          adds: 'message',
        };
      }
      if (step.kind === 'note') {
        return {
          id: rows[k],
          label: `note: ${step.text}`,
          kind: 'note',
          tone: step.tone,
          fields: { text: 'text', over: ids, to: ['', ...ids] as PanelOption },
          values: {
            text: step.text,
            over: step.over[0],
            to: step.over.length > 1 ? step.over[step.over.length - 1] : '',
          },
          actions,
        };
      }
      return {
        id: rows[k],
        label: `--- ${step.text} ---`,
        kind: 'divider',
        color: false,
        fields: { text: 'text' },
        values: { text: step.text },
        actions,
      };
    }),
  ];
}

/** a participant id not in use: `p1`, `p2`, … */
function freshId(seq: Seq) {
  const taken = new Set(seq.parts.map((part) => part.id));
  let next = 1;
  while (taken.has(`p${next}`)) {
    next++;
  }
  return `p${next}`;
}

/** the body with `b` (the participant right after `a`) moved in front of `a` */
function swapParts(body: string[], a: Part, b: Part) {
  const lineA = a.first;
  if (b.first === lineA) {
    // both first named by one list line: swap the two items
    const parsed = itemsOf(body[lineA]);
    const itemA = parsed?.items.find((item) => item.id === a.id);
    const itemB = parsed?.items.find((item) => item.id === b.id);
    if (itemA && itemB) {
      const line = body[lineA];
      const textA = line.slice(itemA.from, itemA.to);
      const textB = line.slice(itemB.from, itemB.to);
      return withLine(
        body,
        lineA,
        line.slice(0, itemA.from) + textB + line.slice(itemA.to, itemB.from) + textA + line.slice(itemB.to),
      );
    }
  }
  // its own declaration moves up in front of `a`, or a bare one is added there
  if (b.decl !== undefined && b.decl > lineA) {
    const line = body[b.decl];
    return spliced(spliced(body, b.decl, 1), lineA, 0, line);
  }
  return spliced(body, lineA, 0, padOf(body[lineA]) + declOf(b));
}

function editParticipant(body: string[], edit: PartEdit, seq: Seq, i: number): PartChange | null {
  const part = seq.parts[i];
  const id = part.key;
  if (edit.op === 'up' || edit.op === 'down') {
    const j = edit.op === 'up' ? i - 1 : i;
    if (j < 0 || j + 1 >= seq.parts.length) {
      return null;
    }
    return { body: swapParts(body, seq.parts[j], seq.parts[j + 1]), id };
  }
  if (edit.op === 'remove') {
    // refused while a message or note names it: removing those too would lose more than asked
    const named = seq.steps.some((step) =>
      step.kind === 'msg'
        ? step.from === part.id || step.to === part.id
        : step.kind === 'note' && step.over.includes(part.id),
    );
    if (named) {
      return null;
    }
    const out = [...body];
    for (let k = out.length - 1; k >= 0; k--) {
      const line = withItem(out[k], part.id, () => null);
      if (line === '') {
        out.splice(k, 1);
      } else if (line !== null) {
        out[k] = line;
      }
    }
    return { body: out };
  }
  if (edit.op === 'add') {
    // a message from it to its right neighbour, after the last row
    const to = seq.parts[i + 1] ?? seq.parts[i - 1] ?? part;
    const at = seq.steps.length ? Math.max(...seq.steps.map((step) => step.at)) + 1 : body.length;
    const out = spliced(body, at, 0, padOf(body[at - 1] ?? '') + `${part.id} -> ${to.id}: message`);
    return { body: out, id: rowId(out, at) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  if (edit.key === 'type') {
    const keyword = edit.value;
    if (keyword !== 'participant' && keyword !== 'actor') {
      return null;
    }
    if (part.decl === undefined) {
      return { body: spliced(body, declAt(part), 0, declOf(part, keyword)), id };
    }
    const line = body[part.decl];
    const trimmed = line.trim();
    const old = trimmed.match(/^\w+/)![0];
    return old === keyword
      ? null
      : { body: withLine(body, part.decl, padOf(line) + keyword + trimmed.slice(old.length)), id };
  }
  if (edit.key === 'text') {
    const label = edit.value?.trim().replace(/"/g, "'") || null;
    // the label sits in its own declaration, else in its list item
    const at = part.decl ?? part.list;
    if (at === undefined) {
      return label === null
        ? null
        : { body: spliced(body, part.first, 0, `${declOf(part)} ${JSON.stringify(label)}`), id };
    }
    const line = withItem(body[at], part.id, (item) => labelled(item, label));
    return line === null ? null : { body: withLine(body, at, line), id };
  }
  return null;
}

/** a message line with some of its from, arrow, to and text replaced */
function rewriteMsg(line: string, set: { from?: string; arrow?: string; to?: string; text?: string }) {
  const { pad, head, sep, tail } = cut(line);
  const match = MSG_D.exec(head);
  if (!match?.indices) {
    return null;
  }
  const [, fromSpan, arrowSpan, toSpan] = match.indices as [number, number][];
  let text = head.slice(toSpan[1]);
  if (set.text !== undefined) {
    text = set.text ? `: ${msgText(set.text)}` : '';
  }
  const ends =
    (set.from ?? match[1]) +
    head.slice(fromSpan[1], arrowSpan[0]) +
    (set.arrow ?? match[2]) +
    head.slice(arrowSpan[1], toSpan[0]) +
    (set.to ?? match[3]);
  // props need the colon even without text: `a -> b: [red]`
  const rest = tail ? (/:\s*\S/.test(text) ? text + sep + tail : `: ${tail}`) : text;
  return pad + ends + rest;
}

/** a note line with its participants or text replaced */
function rewriteNote(line: string, set: { over?: string[]; text?: string }) {
  const { pad, head, sep, tail } = cut(line);
  const match = NOTE_D.exec(head);
  if (!match?.indices) {
    return null;
  }
  const [, overSpan, textSpan] = match.indices as [number, number][];
  const over = set.over ? set.over.join(', ') : match[1];
  const text = set.text === undefined ? match[2] : literalText(set.text);
  const out = head.slice(0, overSpan[0]) + over + head.slice(overSpan[1], textSpan[0]) + text;
  return pad + out.trimEnd() + (tail ? (text ? sep : ' ') + tail : '');
}

function editRow(body: string[], edit: PartEdit, seq: Seq, k: number, id: string): PartChange | null {
  const step = seq.steps[k];
  if (edit.op === 'up' || edit.op === 'down') {
    const neighbour = seq.steps[edit.op === 'up' ? k - 1 : k + 1];
    if (!neighbour) {
      return null;
    }
    const out = [...body];
    out[step.at] = body[neighbour.at];
    out[neighbour.at] = body[step.at];
    return { body: out, id: rowId(out, neighbour.at) };
  }
  if (edit.op === 'remove') {
    return { body: spliced(body, step.at, 1) };
  }
  if (edit.op === 'add') {
    if (step.kind !== 'msg') {
      return null;
    }
    const out = spliced(body, step.at + 1, 0, `${padOf(body[step.at])}${step.from} -> ${step.to}: message`);
    return { body: out, id: rowId(out, step.at + 1) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const ids = seq.parts.map((part) => part.id);
  const value = edit.value?.trim() ?? '';
  let line: string | null = null;
  if (step.kind === 'msg') {
    if (edit.key === 'text') {
      line = rewriteMsg(body[step.at], { text: value });
    } else if (edit.key === 'arrow' && ARROWS.includes(value)) {
      line = rewriteMsg(body[step.at], { arrow: value });
    } else if ((edit.key === 'from' || edit.key === 'to') && ids.includes(value)) {
      line = rewriteMsg(body[step.at], { [edit.key]: value });
    }
  } else if (step.kind === 'note') {
    if (edit.key === 'text') {
      // a note keeps its text as written: a trailing bracket that reads as props is refused
      line =
        !cut(body[step.at]).tail && Object.keys(splitTail(value)[1]).length
          ? null
          : rewriteNote(body[step.at], { text: value });
    } else if (edit.key === 'over' && ids.includes(value)) {
      const to = step.over.length > 1 ? step.over[step.over.length - 1] : value;
      line = rewriteNote(body[step.at], { over: to === value ? [value] : [value, to] });
    } else if (edit.key === 'to' && (!value || ids.includes(value))) {
      line = rewriteNote(body[step.at], {
        over: !value || value === step.over[0] ? [step.over[0]] : [step.over[0], value],
      });
    }
  } else if (edit.key === 'text') {
    const match = body[step.at].trim().match(/^(-{3,}|={2,})/)!;
    line = padOf(body[step.at]) + (value ? `${match[1]} ${value} ${match[1]}` : match[1]);
  }
  if (line === null || line === body[step.at]) {
    return null;
  }
  const out = withLine(body, step.at, line);
  return { body: out, id: rowId(out, step.at) ?? id };
}

export function editSeq(body: string[], edit: PartEdit, seq: Seq): PartChange | null {
  if (edit.op === 'set' && edit.key === 'color') {
    const out = recolorSeq(body, edit.id, edit.value || null, seq);
    return out && { body: out, id: edit.id };
  }
  if (edit.op === 'add' && edit.id === undefined) {
    const id = freshId(seq);
    // after the last participant line while every participant is declared, else last so it joins the end
    const decl = body.flatMap((line, k) => (PART_RE.test(line.trim()) ? [k] : []));
    const all = seq.parts.every((part) => part.decl !== undefined || part.list !== undefined);
    const at = decl.length && all ? decl[decl.length - 1] + 1 : body.length;
    return { body: spliced(body, at, 0, padOf(body[at - 1] ?? '') + `participant ${id}`), id };
  }
  const id = edit.id ?? '';
  const i = seq.parts.findIndex((part) => part.key === id);
  if (i >= 0) {
    return editParticipant(body, edit, seq, i);
  }
  const k = stepParts(seq).indexOf(id);
  return k < 0 ? null : editRow(body, edit, seq, k, id);
}
