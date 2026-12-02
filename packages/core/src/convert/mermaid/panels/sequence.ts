/** Mermaid sequenceDiagram to a yuhwa sequence panel. */
import { type Converter, type Ctx, type Line, oneLine, panel, panelId, q, toId } from '../util.ts';
import { readStatements, type TitleState } from './common.ts';

// ---------------------------------------------------------------- sequence

const MSG_RE = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-]?)\s*(.+?)\s*:\s*(.*)$/;
const BLOCK_RE = /^(loop|alt|else|opt|par|and|critical|option|break)\b\s*(.*)$/;
const PARTICIPANT_RE = /^(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/;
const NOTE_RE = /^note\s+(?:right of|left of|over)\s+([^:]+?)\s*:\s*(.*)$/i;
const SEQUENCE_SKIPPED_RE = /^(activate|deactivate|create|destroy|box|link|links|properties|details)\b/;

/**
 * Maps Mermaid participant names to yuhwa ids. A participant is declared in
 * `body` the first time it gets a label, or when its id differs from its name.
 */
function participantIds(body: string[]) {
  const ids = new Map<string, string>();
  const declared = new Set<string>();
  return (raw: string, label?: string, actor = false): string => {
    const name = raw.trim();
    let id = ids.get(name);
    const fresh = !id;
    if (!id) {
      id = toId(name);
      ids.set(name, id);
    }
    if (label !== undefined || (fresh && id !== name)) {
      const keyword = actor ? 'actor' : 'participant';
      const text = label ?? name;
      if (!declared.has(id)) {
        body.push(text === id ? `${keyword} ${id}` : `${keyword} ${id} ${q(text)}`);
      }
      declared.add(id);
    }
    return id;
  };
}

/** warns about the parts of a message arrow yuhwa does not draw, returns the yuhwa arrow */
function sequenceArrow(arrow: string, activation: string, ctx: Ctx, line: number): string {
  if (activation) {
    ctx.warnOnce('act', line, 'activation markers (+/-) are skipped');
  }
  if (arrow.endsWith('x')) {
    ctx.warnOnce('cross', line, 'cross arrow ends (-x) are drawn as normal arrows');
  }
  if (arrow.startsWith('<<')) {
    ctx.warnOnce('bidi', line, 'two-way arrows (<<->>) are drawn one way');
  }
  return arrow.replace(/^<</, '').startsWith('--') ? '-->' : '->';
}

export const sequence: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const body: string[] = [];
  const participant = participantIds(body);
  let numbered = false;

  const readParticipant = (l: Line): boolean => {
    const m = l.text.match(PARTICIPANT_RE);
    if (!m) {
      return false;
    }
    const [, kind, rawName, alias] = m;
    let name = rawName;
    if (/@\{/.test(name)) {
      ctx.warnOnce('ptype', l.line, 'participant types (@{ "type": … }) are skipped');
      name = name.replace(/@\{.*$/, '');
    }
    participant(name, alias !== undefined ? oneLine(alias) : name.trim(), kind === 'actor');
    return true;
  };

  const readNote = (l: Line): boolean => {
    const m = l.text.match(NOTE_RE);
    if (!m) {
      return false;
    }
    const who = m[1].split(',').map((s) => participant(s));
    body.push(`note ${who.join(', ')}: ${oneLine(m[2])}`);
    return true;
  };

  const readBlock = (l: Line): boolean => {
    const m = l.text.match(BLOCK_RE);
    if (!m) {
      return false;
    }
    ctx.warnOnce('block', l.line, 'loop/alt/opt/par blocks become "--- … ---" dividers');
    body.push(`--- ${[m[1], oneLine(m[2])].filter(Boolean).join(' ')} ---`);
    return true;
  };

  const skipUnsupported = (l: Line): boolean => {
    if (/^rect\b/.test(l.text)) {
      ctx.warnOnce('rect', l.line, '"rect" highlight boxes are skipped');
      return true;
    }
    const m = l.text.match(SEQUENCE_SKIPPED_RE);
    if (!m) {
      return false;
    }
    ctx.warnOnce(m[1], l.line, `"${m[1]}" is not supported and was skipped`);
    return true;
  };

  const readMessage = (l: Line): boolean => {
    const m = l.text.match(MSG_RE);
    if (!m) {
      return false;
    }
    const [, from, arrow, activation, to, text] = m;
    const yuhwaArrow = sequenceArrow(arrow, activation, ctx, l.line);
    body.push(`${participant(from)} ${yuhwaArrow} ${participant(to)}: ${oneLine(text)}`);
    return true;
  };

  readStatements(lines, ctx, state, (l) => {
    if (l.text === 'autonumber' || l.text.startsWith('autonumber ')) {
      numbered = true;
      return true;
    }
    return (
      readParticipant(l) || readNote(l) || readBlock(l) || l.text === 'end' || skipUnsupported(l) || readMessage(l)
    );
  });
  return panel('sequence', panelId(state.title, 'seq'), state.title, numbered ? ['numbered'] : [], body);
};
