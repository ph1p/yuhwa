/**
 * Mermaid classDiagram and erDiagram → yuhwa cards.
 *
 * A class becomes a node with a card body (attributes, a rule, methods); an
 * entity becomes a card with a table of its attributes. Relations become
 * edges with yuhwa end markers, and cardinalities become the edge caption.
 */
import {
  type Converter,
  type Ctx,
  type Line,
  DIRECTIONS,
  DIRECTION_RE,
  classDefLines,
  cleanLabel,
  edgeLabel,
  oneLine,
  quote,
  readLines,
  settingValue,
  styleOf,
  titleOf,
  uniqueId,
} from './util.ts';
import { table } from '../../core/guard.ts';

interface Card {
  id: string;
  label?: string;
  sub?: string;
  attrs: string[];
  methods: string[];
  rows: string[];
  classes: string[];
  style?: string;
  note?: boolean;
}

interface Scope {
  id: string;
  label: string;
  items: string[];
}

interface Rel {
  from: string;
  to: string;
  arrow: string;
  props: string[];
  label?: string;
}

/** The parts both converters share: the cards, the relations and the header settings. */
interface DiagramState {
  ctx: Ctx;
  lines: Line[];
  /** index of the line being read; block readers advance it past their body */
  index: number;
  cards: Map<string, Card>;
  /** Mermaid name to yuhwa id, so names that sanitize alike stay apart */
  ids: Map<string, string>;
  root: Scope;
  rels: Rel[];
  direction: string;
  title?: string;
}

/** Reads one statement. Returns true when it recognised the statement. */
type Statement<S extends DiagramState> = (text: string, state: S, line: number) => boolean;

const QUOTED_RE = /^"(.*)"$/;

function newCard(id: string): Card {
  return { id, attrs: [], methods: [], rows: [], classes: [] };
}

function newState(lines: Line[], ctx: Ctx): DiagramState {
  return {
    ctx,
    lines,
    index: 0,
    cards: new Map(),
    ids: new Map(),
    root: { id: '', label: '', items: [] },
    rels: [],
    direction: 'down',
    title: ctx.title,
  };
}

/** Runs the first matching statement reader on every line. */
function readStatements<S extends DiagramState>(state: S, statements: Statement<S>[]) {
  readLines(state, state.ctx, ({ text, line }) => statements.some((read) => read(text, state, line)));
}

/** Calls `onLine` for each line up to the closing `}`, leaving the index on it. */
function readBlock(state: DiagramState, onLine: (line: Line) => void) {
  while (++state.index < state.lines.length && state.lines[state.index].text !== '}') {
    onLine(state.lines[state.index]);
  }
}

// ---------------------------------------------------------------- shared statements

const readTitle: Statement<DiagramState> = (text, state) => {
  const title = titleOf(text, false);
  if (title !== undefined) {
    state.title = title;
  }
  return title !== undefined;
};

const readDirection: Statement<DiagramState> = (text, state) => {
  const match = text.match(DIRECTION_RE);
  if (match) {
    state.direction = DIRECTIONS[match[1].toUpperCase()];
  }
  return !!match;
};

// ---------------------------------------------------------------- output

function cardHeader(card: Card) {
  const head = [card.id];
  if (card.label !== undefined && card.label !== card.id) {
    head.push(quote(card.label));
  }
  for (const name of card.classes) {
    head.push(`.${name}`);
  }
  const props: string[] = [];
  if (card.note) {
    props.push('shape: note');
  }
  if (card.sub) {
    props.push(`sub: ${quote(card.sub)}`);
  }
  if (card.style) {
    props.push(card.style);
  }
  if (props.length) {
    head.push(`[${props.join(', ')}]`);
  }
  return head;
}

/** table rows for an entity, else attributes and methods split by a rule */
function cardBody(card: Card) {
  if (card.rows.length) {
    return card.rows;
  }
  const rule = card.attrs.length && card.methods.length ? ['---'] : [];
  return [...card.attrs, ...rule, ...card.methods];
}

function cardLines(card: Card, pad: string) {
  const head = cardHeader(card);
  const body = cardBody(card);
  if (!body.length) {
    return [pad + head.join(' ')];
  }
  if (head.length === 1) {
    head.push(quote(card.id));
  }
  return [`${pad}${head.join(' ')} {`, ...body.map((row) => `${pad}  ${row}`), `${pad}}`];
}

function relLine(relation: Rel) {
  const label = relation.label ? edgeLabel(relation.label) : '';
  // Mermaid's `..` is a dotted line without heads; in yuhwa `..` is a range
  const dotted = relation.arrow === '..';
  const allProps = dotted ? ['dotted', ...relation.props] : relation.props;
  const props = allProps.length ? `[${allProps.join(', ')}]` : '';
  const tail = [label, props].filter(Boolean).join(' ');
  return `${relation.from} ${dotted ? '--' : relation.arrow} ${relation.to}${tail ? ': ' + tail : ''}`;
}

function emit(state: DiagramState, classDefs: string[], scopes: Scope[]) {
  const cardsOf = (scope: Scope, pad: string) => scope.items.flatMap((id) => cardLines(state.cards.get(id)!, pad));
  const out = cardsOf(state.root, '');
  for (const scope of scopes) {
    out.push(`group ${scope.id} ${quote(scope.label)} {`, ...cardsOf(scope, '  '), '}');
  }
  if (state.rels.length) {
    out.push('');
  }
  out.push(...state.rels.map(relLine));
  const head = [state.title ? `title: ${settingValue(state.title)}` : '', `direction: ${state.direction}`].filter(
    Boolean,
  );
  return [...head, ...(classDefs.length ? ['', ...classDefs] : []), '', ...out];
}

// ---------------------------------------------------------------- class

// Mermaid relation ends → yuhwa markers
const MARK: Record<string, string> = table({
  '<|': 'open',
  '|>': 'open',
  '*': 'diamond',
  o: 'diamond',
  '<': 'arrow',
  '>': 'arrow',
});

const REL_SPACED =
  /^(\S+?)\s+(?:"([^"]*)"\s+)?(<\||\*|o|<|)(--|\.\.)(\|>|\*|o|>|)\s+(?:"([^"]*)"\s+)?(\S+?)\s*(?::\s*(.*))?$/;
const REL_TIGHT =
  /^([^\s<*.-]+?)\s*(?:"([^"]*)"\s*)?(<\||\*|<|)(--|\.\.)(\|>|\*|>|)\s*(?:"([^"]*)"\s*)?([^\s:]+?)\s*(?::\s*(.*))?$/;
/** `class Name~T~["Label"]:::style {` with optional generic, label, style class and body */
const CLASS_RE = /^class\s+([^\s[{:~]+)(~[^~]+~)?(?:\["([^"]*)"\])?(?::::([\w-]+))?\s*(\{)?\s*(\})?$/;
const NAMESPACE_RE = /^namespace\s+(\S+)\s*\{$/;
const ANNOTATION_RE = /^<<(.+)>>$/;
const ANNOTATION_FOR_RE = /^<<(.+)>>\s+(\S+)$/;
const NOTE_FOR_RE = /^note\s+for\s+(\S+)\s+"(.*)"$/;
const NOTE_RE = /^note\s+"(.*)"$/;
const CSS_CLASS_RE = /^cssClass\s+"([^"]+)"\s+([\w-]+)$/;
const INTERACTION_RE = /^(click|callback|link)\b/;
const MEMBER_RE = /^([^\s:]+)\s*:\s*(.*)$/;

const generic = (text: string) => text.replace(/~([^~]*)~/g, '<$1>');
const bare = (text: string) => text.replace(/~[^~]*~/g, '');
const stereotype = (name: string) => `«${name.trim()}»`;

interface ClassState extends DiagramState {
  scopes: Scope[];
  /** the namespace new classes go into, or the root */
  scope: Scope;
  classDefs: string[];
  notes: number;
}

/** the card for a class name, created in the current namespace on first use */
function classCard(state: ClassState, raw: string) {
  const id = uniqueId(bare(raw), state.ids);
  let card = state.cards.get(id);
  if (!card) {
    card = newCard(id);
    if (id !== raw || /~/.test(raw)) {
      card.label = generic(raw.replace(QUOTED_RE, '$1'));
    }
    state.cards.set(id, card);
    state.scope.items.push(id);
  }
  return card;
}

/** an attribute, a method (has parentheses) or a `<<stereotype>>` line */
function addMember(card: Card, raw: string) {
  const text = generic(raw.trim());
  if (!text) {
    return;
  }
  const annotation = text.match(ANNOTATION_RE);
  if (annotation) {
    card.sub = stereotype(annotation[1]);
  } else {
    (text.includes('(') ? card.methods : card.attrs).push(text);
  }
}

function addNote(state: ClassState, label: string) {
  const id = `note${++state.notes}`;
  state.cards.set(id, { ...newCard(id), label: cleanLabel(label), note: true });
  state.scope.items.push(id);
  return id;
}

const readNamespace: Statement<ClassState> = (text, state) => {
  const match = text.match(NAMESPACE_RE);
  if (match) {
    state.scope = { id: uniqueId(match[1], state.ids), label: match[1], items: [] };
    state.scopes.push(state.scope);
  }
  return !!match;
};

const readNamespaceEnd: Statement<ClassState> = (text, state, line) => {
  if (text !== '}') {
    return false;
  }
  if (state.scope !== state.root) {
    state.scope = state.root;
  } else {
    state.ctx.warn(line, '"}" without a namespace');
  }
  return true;
};

const readClass: Statement<ClassState> = (text, state) => {
  const match = text.match(CLASS_RE);
  if (!match) {
    return false;
  }
  const [, name, genericPart, label, styleClass, open, close] = match;
  const card = classCard(state, name + (genericPart ?? ''));
  if (label !== undefined) {
    card.label = oneLine(label);
  }
  if (styleClass) {
    card.classes.push(styleClass);
  }
  if (open && !close) {
    readBlock(state, (line) => addMember(card, line.text));
  }
  return true;
};

const readAnnotation: Statement<ClassState> = (text, state) => {
  const match = text.match(ANNOTATION_FOR_RE);
  if (match) {
    classCard(state, match[2]).sub = stereotype(match[1]);
  }
  return !!match;
};

const readNoteFor: Statement<ClassState> = (text, state) => {
  const match = text.match(NOTE_FOR_RE);
  if (match) {
    const id = addNote(state, match[2]);
    state.rels.push({ from: id, to: classCard(state, match[1]).id, arrow: '..', props: [] });
  }
  return !!match;
};

const readNote: Statement<ClassState> = (text, state) => {
  const match = text.match(NOTE_RE);
  if (match) {
    addNote(state, match[1]);
  }
  return !!match;
};

const readClassDef: Statement<ClassState> = (text, state, line) => {
  const lines = classDefLines(text, (message) => state.ctx.warn(line, message));
  state.classDefs.push(...(lines ?? []));
  return !!lines;
};

const readCssClass: Statement<ClassState> = (text, state) => {
  const match = text.match(CSS_CLASS_RE);
  if (match) {
    for (const name of match[1].split(',')) {
      classCard(state, name.trim()).classes.push(match[2]);
    }
  }
  return !!match;
};

const readStyle: Statement<ClassState> = (text, state, line) => {
  const style = styleOf(text, (message) => state.ctx.warn(line, message));
  if (style) {
    classCard(state, style.target).style = style.props;
  }
  return !!style;
};

const skipInteraction: Statement<ClassState> = (text, state, line) => {
  if (!INTERACTION_RE.test(text)) {
    return false;
  }
  state.ctx.warnOnce('click', line, 'click, link and callback are skipped');
  return true;
};

/** `A "1" <|-- "*" B : label`: end markers become head/tail, cardinalities the caption */
const readRelation: Statement<ClassState> = (text, state, line) => {
  const match = text.match(REL_SPACED) ?? text.match(REL_TIGHT);
  if (!match) {
    return false;
  }
  const [, from, fromCount, tailMark, arrow, headMark, toCount, to, label] = match;
  const props: string[] = [];
  if (tailMark) {
    props.push(`tail: ${MARK[tailMark]}`);
  }
  if (headMark) {
    props.push(`head: ${MARK[headMark]}`);
  }
  if (tailMark === 'o' || headMark === 'o') {
    state.ctx.warnOnce('aggr', line, 'aggregation (o--) is drawn with a filled diamond, like composition');
  }
  const counts = [fromCount, toCount].filter((count) => count !== undefined);
  if (counts.length) {
    props.push(`caption: ${quote(counts.join(' to '))}`);
  }
  state.rels.push({
    from: classCard(state, from).id,
    to: classCard(state, to).id,
    arrow,
    props,
    label: label ? oneLine(label) : undefined,
  });
  return true;
};

/** `Name : +member` outside a class body */
const readMember: Statement<ClassState> = (text, state) => {
  const match = text.match(MEMBER_RE);
  if (match) {
    addMember(classCard(state, match[1]), match[2]);
  }
  return !!match;
};

const CLASS_STATEMENTS: Statement<ClassState>[] = [
  readTitle,
  readDirection,
  readNamespace,
  readNamespaceEnd,
  readClass,
  readAnnotation,
  readNoteFor,
  readNote,
  readClassDef,
  readCssClass,
  readStyle,
  skipInteraction,
  readRelation,
  readMember,
];

export const classDiagram: Converter = (lines, ctx) => {
  const base = newState(lines, ctx);
  const state: ClassState = { ...base, scopes: [], scope: base.root, classDefs: [], notes: 0 };
  readStatements(state, CLASS_STATEMENTS);
  return emit(state, state.classDefs, state.scopes);
};

// ---------------------------------------------------------------- ER

const LEFT: Record<string, string> = { '||': '1', '|o': '0..1', '}|': '1..n', '}o': '0..n' };
const RIGHT: Record<string, string> = { '||': '1', 'o|': '0..1', '|{': '1..n', 'o{': '0..n' };

const ER_REL = /^("[^"]*"|[^\s|}o{]+?)\s*(\|\||\|o|\}\||\}o)(--|\.\.)(\|\||o\||\|\{|o\{)\s*("[^"]*"|\S+?)\s*:\s*(.*)$/;
const ER_ATTR = /^(\S+)\s+(\S+)((?:\s+(?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)?)(?:\s+"([^"]*)")?$/;
/** `NAME["Label"] {` opening an attribute block, or `NAME {}` */
const ER_BLOCK = /^("[^"]*"|[^\s[{]+)(?:\s*\["?([^"\]]*)"?\])?\s*\{\s*(\})?$/;
/** `NAME["Label"]` alias without a block */
const ER_ALIAS = /^("[^"]*"|[^\s[]+)\s*\["?([^"\]]*)"?\]$/;
const ER_STYLE = /^(classDef|class|style)\b/;
const ER_NAME = /^("[^"]*"|[\w-]+)$/;

/** the card for an entity name, created on first use */
function entity(state: DiagramState, raw: string) {
  const name = raw.replace(QUOTED_RE, '$1');
  const id = uniqueId(name, state.ids);
  let card = state.cards.get(id);
  if (!card) {
    card = newCard(id);
    if (id !== name) {
      card.label = name;
    }
    state.cards.set(id, card);
    state.root.items.push(id);
  }
  return card;
}

/** `type name PK, FK "comment"` → a table row; `|` would split the cell, so it becomes `/` */
function addAttribute(state: DiagramState, card: Card, line: Line) {
  const match = line.text.match(ER_ATTR);
  if (!match) {
    state.ctx.warn(line.line, `could not read attribute "${line.text}"`);
    return;
  }
  const [, type, name, keyList, comment] = match;
  const keys = keyList.replace(/\s+/g, '').replace(/,/g, ', ');
  const cells = [type, name, keys, comment ?? ''].map((cell) => cell.replace(/\|/g, '/'));
  card.rows.push(`| ${cells.join(' | ')} |`);
}

const readEntityBlock: Statement<DiagramState> = (text, state) => {
  const match = text.match(ER_BLOCK);
  if (!match) {
    return false;
  }
  const [, name, label, closed] = match;
  const card = entity(state, name);
  if (label !== undefined) {
    card.label = label;
  }
  if (!closed) {
    readBlock(state, (line) => addAttribute(state, card, line));
  }
  return true;
};

const readEntityRelation: Statement<DiagramState> = (text, state) => {
  const match = text.match(ER_REL);
  if (!match) {
    return false;
  }
  const [, from, fromEnd, arrow, toEnd, to, label] = match;
  state.rels.push({
    from: entity(state, from).id,
    to: entity(state, to).id,
    arrow: arrow === '..' ? '..' : '--',
    props: [`caption: ${quote(`${LEFT[fromEnd]} to ${RIGHT[toEnd]}`)}`],
    label: oneLine(label) || undefined,
  });
  return true;
};

const readEntityAlias: Statement<DiagramState> = (text, state) => {
  const match = text.match(ER_ALIAS);
  if (match) {
    entity(state, match[1]).label = match[2];
  }
  return !!match;
};

const skipEntityStyle: Statement<DiagramState> = (text, state, line) => {
  if (!ER_STYLE.test(text)) {
    return false;
  }
  state.ctx.warnOnce('erstyle', line, 'ER styles and classes are skipped');
  return true;
};

const readEntityName: Statement<DiagramState> = (text, state) => {
  if (!ER_NAME.test(text)) {
    return false;
  }
  entity(state, text);
  return true;
};

const ER_STATEMENTS: Statement<DiagramState>[] = [
  readTitle,
  readDirection,
  readEntityBlock,
  readEntityRelation,
  readEntityAlias,
  skipEntityStyle,
  readEntityName,
];

export const erDiagram: Converter = (lines, ctx) => {
  const state = newState(lines, ctx);
  readStatements(state, ER_STATEMENTS);
  return emit(state, [], []);
};
