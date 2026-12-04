/**
 * Sequence edits: the parts an editor lists and the body changes it asks for.
 *
 * Participants take a label, a type (participant or actor), a place in the
 * order and a colour. A participant that a message or note still names is not
 * removed: the editor offers `remove` only once nothing refers to it, so no
 * message is lost on the way. Messages take their text, arrow and ends; notes
 * their text and the participants they sit over; dividers their text. Rows
 * move up and down past each other.
 */
import type { PanelOption, PanelPart, PartChange, PartEdit } from '../../plugin.ts';
import { moveActions, padOf } from '../shared.ts';

type PartAction = NonNullable<PanelPart['actions']>[number];
import { serializeProps, setTrailingProp } from '../../plugin.ts';
import {
  ITEM_RE,
  LINES,
  MSG_RE,
  NOTE_RE,
  PART_RE,
  parseSeq,
  splitTail,
  stepParts,
  type Part,
  type Seq,
  type Step,
} from './parse.ts';

/** one arrow per line style: the first key of LINES, not its aliases */
const ARROWS: readonly string[] = Object.keys(LINES).filter(
  (a, i, keys) => keys.findIndex((b) => LINES[b as keyof typeof LINES] === LINES[a as keyof typeof LINES]) === i,
);
const TYPES = ['participant', 'actor'] as const;
const MSG_D = new RegExp(MSG_RE.source, 'ud');
const NOTE_D = new RegExp(NOTE_RE.source, 'ud');

/** a copy of `body` with `drop` lines at `i` replaced by `add` */
function spliced(body: string[], i: number, drop: number, ...add: string[]): string[] {
  const out = [...body];
  out.splice(i, drop, ...add);
  return out;
}

const withLine = (body: string[], i: number, line: string) => spliced(body, i, 1, line);

/** a message or note line split into its head and its trailing props as written */
function cut(line: string): { pad: string; head: string; sep: string; tail: string } {
  const pad = padOf(line);
  const t = line.trim();
  const [head, props] = splitTail(t);
  if (!Object.keys(props).length) {
    return { pad, head: t, sep: '', tail: '' };
  }
  const rest = t.slice(head.length);
  const tail = rest.trimStart();
  return { pad, head, sep: rest.slice(0, rest.length - tail.length) || ' ', tail };
}

/** a message text as written: quoted when it would read as props or lose its quotes */
const msgText = (t: string) => (/\]\s*$|^".*"$/.test(t) ? `"${t}"` : t);

/** the body after an edit, reparsed: the part id of the row now on line `at` */
function rowId(body: string[], at: number): string | undefined {
  const s = parseSeq(body, {}, () => {});
  const k = s.steps.findIndex((st) => st.at === at);
  return k < 0 ? undefined : stepParts(s)[k];
}

const declOf = (p: Part, kw: string = p.actor ? 'actor' : 'participant') => `${kw} ${p.id}`;

/** where a declaration for an undeclared participant goes: after its list line, or before its first use */
const declAt = (p: Part) => (p.list !== undefined ? p.list + 1 : p.first);

/**
 * the items of a `participant a "A" [red], b` line, each with where it sits
 * in the line; null when the line is no participant line
 */
function itemsOf(line: string): { kw: string; at: number; items: { id: string; from: number; to: number }[] } | null {
  const t = line.trim();
  const m = t.match(PART_RE);
  if (!m) {
    return null;
  }
  const at = padOf(line).length + t.indexOf(m[2], m[1].length);
  const items = [...m[2].matchAll(ITEM_RE)].map((x) => ({
    id: x[1],
    from: at + x.index!,
    to: at + x.index! + x[0].length,
  }));
  return { kw: m[1], at, items };
}

/** a participant line with one item rewritten (or dropped, for `null`) */
function withItem(line: string, id: string, fn: (item: string) => string | null): string | null {
  const r = itemsOf(line);
  const it = r?.items.find((x) => x.id === id);
  if (!r || !it) {
    return null;
  }
  const next = fn(line.slice(it.from, it.to));
  if (next !== null) {
    return line.slice(0, it.from) + next + line.slice(it.to);
  }
  const rest = r.items.filter((x) => x !== it).map((x) => line.slice(x.from, x.to));
  return rest.length ? line.slice(0, r.at) + rest.join(', ') : '';
}

/** one item with its label set, or dropped for `null` */
function labelled(item: string, label: string | null): string {
  const m = new RegExp(`^${ITEM_RE.source}$`, 'u').exec(item)!;
  const props = m[3] !== undefined ? ` [${m[3]}]` : '';
  return `${m[1]}${label === null ? '' : ` "${label}"`}${props}`;
}

/** the colour of a participant, message or note: the edit the panel took before it had fields */
function recolorSeq(body: string[], id: string, tone: string | null, s: Seq): string[] | null {
  const out = [...body];
  const p = s.parts.find((x) => x.key === id);
  if (p) {
    if (p.decl !== undefined) {
      out[p.decl] = setTrailingProp(body[p.decl], 'color', tone);
      return out;
    }
    if (tone === null) {
      return out;
    }
    // undeclared: declare it right after its list line, or before its first use
    out.splice(declAt(p), 0, `${declOf(p)} [${serializeProps({ color: tone })}]`);
    return out;
  }
  const k = stepParts(s).indexOf(id);
  const st = s.steps[k];
  if (!st || st.kind === 'divider') {
    return null;
  }
  // keep the other props of the tail, swap its colour
  const [head, rest] = splitTail(body[st.at]);
  let line = head;
  delete rest.color;
  const tail = serializeProps(tone ? { color: tone, ...rest } : rest);
  if (tail) {
    line =
      /:/.test(line.replace(/^.*?(-->|->|\.\.>|=>)/, '')) || st.kind === 'note'
        ? `${line} [${tail}]`
        : `${line}: [${tail}]`;
  } else {
    line = line.replace(/\s*:\s*$/, '');
  }
  out[st.at] = line;
  return out;
}

export function seqParts(s: Seq): PanelPart[] {
  const ids = s.parts.map((p) => p.id);
  const used = new Set(
    s.steps.flatMap((st) => (st.kind === 'msg' ? [st.from, st.to] : st.kind === 'note' ? st.over : [])),
  );
  const rows = stepParts(s);
  const n = s.steps.length;
  return [
    ...s.parts.map((p, i): PanelPart => ({
      id: p.key,
      label: p.label,
      kind: 'participant',
      tone: p.tone,
      fields: { text: 'text', type: TYPES },
      values: { text: p.label, type: p.actor ? 'actor' : 'participant' },
      actions: [...moveActions(i, s.parts.length), 'add', ...(used.has(p.id) ? [] : ['remove' as const])],
      adds: 'message',
    })),
    ...s.steps.map((st, k): PanelPart => {
      const actions: PartAction[] = [...moveActions(k, n), 'remove'];
      if (st.kind === 'msg') {
        return {
          id: rows[k],
          label: `${st.from} → ${st.to}${st.text ? `: ${st.text}` : ''}`,
          kind: 'message',
          tone: st.tone,
          fields: { text: 'text', arrow: ARROWS, from: ids, to: ids },
          values: {
            text: st.text,
            arrow: ARROWS.find((a) => LINES[a as keyof typeof LINES] === st.line)!,
            from: st.from,
            to: st.to,
          },
          actions: [...actions, 'add'],
          adds: 'message',
        };
      }
      if (st.kind === 'note') {
        return {
          id: rows[k],
          label: `note: ${st.text}`,
          kind: 'note',
          tone: st.tone,
          fields: { text: 'text', over: ids, to: ['', ...ids] as PanelOption },
          values: { text: st.text, over: st.over[0], to: st.over.length > 1 ? st.over[st.over.length - 1] : '' },
          actions,
        };
      }
      return {
        id: rows[k],
        label: `--- ${st.text} ---`,
        kind: 'divider',
        color: false,
        fields: { text: 'text' },
        values: { text: st.text },
        actions,
      };
    }),
  ];
}

/** a participant id not in use: `p1`, `p2`, … */
function freshId(s: Seq): string {
  const taken = new Set(s.parts.map((p) => p.id));
  let n = 1;
  while (taken.has(`p${n}`)) {
    n++;
  }
  return `p${n}`;
}

/** the body with `b` (the participant right after `a`) moved in front of `a` */
function swapParts(body: string[], a: Part, b: Part): string[] {
  const la = a.first;
  if (b.first === la) {
    // both first named by one list line: swap the two items
    const r = itemsOf(body[la]);
    const ia = r?.items.find((x) => x.id === a.id);
    const ib = r?.items.find((x) => x.id === b.id);
    if (ia && ib) {
      const line = body[la];
      const ta = line.slice(ia.from, ia.to);
      const tb = line.slice(ib.from, ib.to);
      return withLine(body, la, line.slice(0, ia.from) + tb + line.slice(ia.to, ib.from) + ta + line.slice(ib.to));
    }
  }
  // its own declaration moves up in front of `a`, or a bare one is added there
  if (b.decl !== undefined && b.decl > la) {
    const line = body[b.decl];
    return spliced(spliced(body, b.decl, 1), la, 0, line);
  }
  return spliced(body, la, 0, padOf(body[la]) + declOf(b));
}

function editParticipant(body: string[], edit: PartEdit, s: Seq, i: number): PartChange | null {
  const p = s.parts[i];
  const id = p.key;
  if (edit.op === 'up' || edit.op === 'down') {
    const j = edit.op === 'up' ? i - 1 : i;
    if (j < 0 || j + 1 >= s.parts.length) {
      return null;
    }
    return { body: swapParts(body, s.parts[j], s.parts[j + 1]), id };
  }
  if (edit.op === 'remove') {
    // refused while a message or note names it: removing those too would lose more than asked
    const named = s.steps.some((st) =>
      st.kind === 'msg' ? st.from === p.id || st.to === p.id : st.kind === 'note' && st.over.includes(p.id),
    );
    if (named) {
      return null;
    }
    const out = [...body];
    for (let k = out.length - 1; k >= 0; k--) {
      const line = withItem(out[k], p.id, () => null);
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
    const to = s.parts[i + 1] ?? s.parts[i - 1] ?? p;
    const at = s.steps.length ? Math.max(...s.steps.map((st) => st.at)) + 1 : body.length;
    const out = spliced(body, at, 0, padOf(body[at - 1] ?? '') + `${p.id} -> ${to.id}: message`);
    return { body: out, id: rowId(out, at) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  if (edit.key === 'type') {
    const kw = edit.value;
    if (kw !== 'participant' && kw !== 'actor') {
      return null;
    }
    if (p.decl === undefined) {
      return { body: spliced(body, declAt(p), 0, declOf(p, kw)), id };
    }
    const line = body[p.decl];
    const t = line.trim();
    const old = t.match(/^\w+/)![0];
    return old === kw ? null : { body: withLine(body, p.decl, padOf(line) + kw + t.slice(old.length)), id };
  }
  if (edit.key === 'text') {
    const label = edit.value?.trim().replace(/"/g, "'") || null;
    // the label sits in its own declaration, else in its list item
    const at = p.decl ?? p.list;
    if (at === undefined) {
      return label === null ? null : { body: spliced(body, p.first, 0, `${declOf(p)} ${JSON.stringify(label)}`), id };
    }
    const line = withItem(body[at], p.id, (item) => labelled(item, label));
    return line === null ? null : { body: withLine(body, at, line), id };
  }
  return null;
}

/** a message line with some of its from, arrow, to and text replaced */
function rewriteMsg(line: string, set: { from?: string; arrow?: string; to?: string; text?: string }): string | null {
  const { pad, head, sep, tail } = cut(line);
  const m = MSG_D.exec(head);
  if (!m?.indices) {
    return null;
  }
  const [, f, a, t] = m.indices as [number, number][];
  let text = head.slice(t[1]);
  if (set.text !== undefined) {
    text = set.text ? `: ${msgText(set.text)}` : '';
  }
  const ends =
    (set.from ?? m[1]) + head.slice(f[1], a[0]) + (set.arrow ?? m[2]) + head.slice(a[1], t[0]) + (set.to ?? m[3]);
  // props need the colon even without text: `a -> b: [red]`
  const rest = tail ? (/:\s*\S/.test(text) ? text + sep + tail : `: ${tail}`) : text;
  return pad + ends + rest;
}

/** a note line with its participants or text replaced */
function rewriteNote(line: string, set: { over?: string[]; text?: string }): string | null {
  const { pad, head, sep, tail } = cut(line);
  const m = NOTE_D.exec(head);
  if (!m?.indices) {
    return null;
  }
  const [, o, x] = m.indices as [number, number][];
  const over = set.over ? set.over.join(', ') : m[1];
  const text = set.text ?? m[2];
  const out = head.slice(0, o[0]) + over + head.slice(o[1], x[0]) + text;
  return pad + (tail ? out.replace(/\s+$/, '') + (text ? sep : ' ') + tail : out.replace(/\s+$/, ''));
}

function editRow(body: string[], edit: PartEdit, s: Seq, k: number, id: string): PartChange | null {
  const st: Step = s.steps[k];
  if (edit.op === 'up' || edit.op === 'down') {
    const nb = s.steps[edit.op === 'up' ? k - 1 : k + 1];
    if (!nb) {
      return null;
    }
    const out = [...body];
    out[st.at] = body[nb.at];
    out[nb.at] = body[st.at];
    return { body: out, id: rowId(out, nb.at) };
  }
  if (edit.op === 'remove') {
    return { body: spliced(body, st.at, 1) };
  }
  if (edit.op === 'add') {
    if (st.kind !== 'msg') {
      return null;
    }
    const out = spliced(body, st.at + 1, 0, `${padOf(body[st.at])}${st.from} -> ${st.to}: message`);
    return { body: out, id: rowId(out, st.at + 1) };
  }
  if (edit.op !== 'set') {
    return null;
  }
  const ids = s.parts.map((p) => p.id);
  const v = edit.value?.trim() ?? '';
  let line: string | null = null;
  if (st.kind === 'msg') {
    if (edit.key === 'text') {
      line = rewriteMsg(body[st.at], { text: v });
    } else if (edit.key === 'arrow' && ARROWS.includes(v)) {
      line = rewriteMsg(body[st.at], { arrow: v });
    } else if ((edit.key === 'from' || edit.key === 'to') && ids.includes(v)) {
      line = rewriteMsg(body[st.at], { [edit.key]: v });
    }
  } else if (st.kind === 'note') {
    if (edit.key === 'text') {
      // a note keeps its text as written: a trailing bracket that reads as props is refused
      line =
        !cut(body[st.at]).tail && Object.keys(splitTail(v)[1]).length ? null : rewriteNote(body[st.at], { text: v });
    } else if (edit.key === 'over' && ids.includes(v)) {
      const to = st.over.length > 1 ? st.over[st.over.length - 1] : v;
      line = rewriteNote(body[st.at], { over: to === v ? [v] : [v, to] });
    } else if (edit.key === 'to' && (!v || ids.includes(v))) {
      line = rewriteNote(body[st.at], { over: !v || v === st.over[0] ? [st.over[0]] : [st.over[0], v] });
    }
  } else if (edit.key === 'text') {
    const m = body[st.at].trim().match(/^(-{3,}|={2,})/)!;
    line = padOf(body[st.at]) + (v ? `${m[1]} ${v} ${m[1]}` : m[1]);
  }
  if (line === null || line === body[st.at]) {
    return null;
  }
  const out = withLine(body, st.at, line);
  return { body: out, id: rowId(out, st.at) ?? id };
}

export function editSeq(body: string[], edit: PartEdit, s: Seq): PartChange | null {
  if (edit.op === 'set' && edit.key === 'color') {
    const out = recolorSeq(body, edit.id, edit.value || null, s);
    return out && { body: out, id: edit.id };
  }
  if (edit.op === 'add' && edit.id === undefined) {
    const id = freshId(s);
    // after the last participant line while every participant is declared, else last so it joins the end
    const decl = body.flatMap((l, k) => (PART_RE.test(l.trim()) ? [k] : []));
    const all = s.parts.every((p) => p.decl !== undefined || p.list !== undefined);
    const at = decl.length && all ? decl[decl.length - 1] + 1 : body.length;
    return { body: spliced(body, at, 0, padOf(body[at - 1] ?? '') + `participant ${id}`), id };
  }
  const id = edit.id ?? '';
  const i = s.parts.findIndex((p) => p.key === id);
  if (i >= 0) {
    return editParticipant(body, edit, s, i);
  }
  const k = stepParts(s).indexOf(id);
  return k < 0 ? null : editRow(body, edit, s, k, id);
}
