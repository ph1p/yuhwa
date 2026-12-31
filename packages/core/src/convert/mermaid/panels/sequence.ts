/** Mermaid sequenceDiagram to a yuhwa sequence panel. */
import { type Converter, type Ctx, type Line, oneLine, panel, panelId, quote, toId } from '../util.ts';
import { words, wordsWithout } from '../../../core/lex.ts';
import { literalText } from '../../../plugins/sequence/parse.ts';
import { readStatements, type TitleState } from './common.ts';

const MSG_RE = new RegExp(
  String.raw`^(${words()})\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)(?:\s*([+-]))?\s*(${words()})\s*:\s*(.*)$`,
);
const BLOCK_RE = /^(loop|alt|else|opt|par|and|critical|option|break)\b\s*(.*)$/;
const PARTICIPANT_RE = new RegExp(String.raw`^(participant|actor)\s+(${words()})(?:\s+as\s+(.+))?$`);
const NOTE_RE = new RegExp(String.raw`^note\s+(?:right of|left of|over)\s+(${wordsWithout(':')})\s*:\s*(.*)$`, 'i');
const SEQUENCE_SKIPPED_RE = /^(activate|deactivate|create|destroy|box|link|links|properties|details)\b/;

/**
 * Maps Mermaid participant names to yuhwa ids. A participant is declared in
 * `body` the first time it gets a label, or when its id differs from its name.
 */
function participantIds(body: string[]) {
  const ids = new Map<string, string>();
  const declared = new Set<string>();
  return (raw: string, label?: string, actor = false) => {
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
        body.push(text === id ? `${keyword} ${id}` : `${keyword} ${id} ${quote(text)}`);
      }
      declared.add(id);
    }
    return id;
  };
}

/** warns about the parts of a message arrow yuhwa does not draw, returns the yuhwa arrow */
function sequenceArrow(arrow: string, activation: string | undefined, ctx: Ctx, line: number): string {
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

  const readParticipant = (statement: Line) => {
    const match = statement.text.match(PARTICIPANT_RE);
    if (!match) {
      return false;
    }
    const [, kind, rawName, alias] = match;
    let name = rawName;
    if (/@\{/.test(name)) {
      ctx.warnOnce('ptype', statement.line, 'participant types (@{ "type": … }) are skipped');
      name = name.replace(/@\{.*$/, '');
    }
    participant(name, alias !== undefined ? oneLine(alias) : name.trim(), kind === 'actor');
    return true;
  };

  const readNote = (statement: Line) => {
    const match = statement.text.match(NOTE_RE);
    if (!match) {
      return false;
    }
    const who = match[1].split(',').map((name) => participant(name));
    body.push(`note ${who.join(', ')}: ${literalText(oneLine(match[2]))}`);
    return true;
  };

  const readBlock = (statement: Line) => {
    const match = statement.text.match(BLOCK_RE);
    if (!match) {
      return false;
    }
    ctx.warnOnce('block', statement.line, 'loop/alt/opt/par blocks become "--- … ---" dividers');
    body.push(`--- ${[match[1], oneLine(match[2])].filter(Boolean).join(' ')} ---`);
    return true;
  };

  const skipUnsupported = (statement: Line) => {
    if (/^rect\b/.test(statement.text)) {
      ctx.warnOnce('rect', statement.line, '"rect" highlight boxes are skipped');
      return true;
    }
    const match = statement.text.match(SEQUENCE_SKIPPED_RE);
    if (!match) {
      return false;
    }
    ctx.warnOnce(match[1], statement.line, `"${match[1]}" is not supported and was skipped`);
    return true;
  };

  const readMessage = (statement: Line) => {
    const match = statement.text.match(MSG_RE);
    if (!match) {
      return false;
    }
    const [, from, arrow, activation, to, text] = match;
    const yuhwaArrow = sequenceArrow(arrow, activation, ctx, statement.line);
    body.push(`${participant(from)} ${yuhwaArrow} ${participant(to)}: ${literalText(oneLine(text))}`);
    return true;
  };

  readStatements(lines, ctx, state, (statement) => {
    if (statement.text === 'autonumber' || statement.text.startsWith('autonumber ')) {
      numbered = true;
      return true;
    }
    return (
      readParticipant(statement) ||
      readNote(statement) ||
      readBlock(statement) ||
      statement.text === 'end' ||
      skipUnsupported(statement) ||
      readMessage(statement)
    );
  });
  return panel('sequence', panelId(state.title, 'seq'), state.title, numbered ? ['numbered'] : [], body);
};
