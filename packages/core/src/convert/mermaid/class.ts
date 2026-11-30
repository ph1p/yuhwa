/**
 * Mermaid classDiagram and erDiagram → yuhwa cards.
 *
 * A class becomes a node with a card body (attributes, a rule, methods); an
 * entity becomes a card with a table of its attributes. Relations become
 * edges with yuhwa end markers, and cardinalities become the edge caption.
 */
import { type Converter, cleanLabel, cssProps, edgeLabel, oneLine, q, toId } from './util.ts';
import { table } from '../../core/guard.ts';

const DIRECTIONS: Record<string, string> = { TD: 'down', TB: 'down', BT: 'up', LR: 'right', RL: 'left' };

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

function cardLines(c: Card, pad: string): string[] {
  const head = [c.id];
  if (c.label !== undefined && c.label !== c.id) head.push(q(c.label));
  for (const cl of c.classes) head.push(`.${cl}`);
  const props: string[] = [];
  if (c.note) props.push('shape: note');
  if (c.sub) props.push(`sub: ${q(c.sub)}`);
  if (c.style) props.push(c.style);
  if (props.length) head.push(`[${props.join(', ')}]`);
  const body = c.rows.length
    ? c.rows
    : [...c.attrs, ...(c.attrs.length && c.methods.length ? ['---'] : []), ...c.methods];
  if (!body.length) return [pad + head.join(' ')];
  if (head.length === 1) head.push(q(c.id));
  return [`${pad}${head.join(' ')} {`, ...body.map((b) => `${pad}  ${b}`), `${pad}}`];
}

function emit(
  title: string | undefined,
  direction: string,
  classDefs: string[],
  cards: Map<string, Card>,
  root: Scope,
  scopes: Scope[],
  rels: Rel[],
): string[] {
  const out: string[] = [];
  for (const id of root.items) out.push(...cardLines(cards.get(id)!, ''));
  for (const s of scopes) {
    out.push(`group ${s.id} ${q(s.label)} {`);
    for (const id of s.items) out.push(...cardLines(cards.get(id)!, '  '));
    out.push('}');
  }
  if (rels.length) out.push('');
  for (const r of rels) {
    const tail = [r.label ? edgeLabel(r.label) : '', r.props.length ? `[${r.props.join(', ')}]` : '']
      .filter(Boolean)
      .join(' ');
    out.push(`${r.from} ${r.arrow} ${r.to}${tail ? ': ' + tail : ''}`);
  }
  const head = [title ? `title: ${title}` : '', `direction: ${direction}`].filter(Boolean);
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

const generic = (s: string) => s.replace(/~([^~]*)~/g, '<$1>');
const bare = (s: string) => s.replace(/~[^~]*~/g, '');

export const classDiagram: Converter = (lines, ctx) => {
  const cards = new Map<string, Card>();
  const root: Scope = { id: '', label: '', items: [] };
  const scopes: Scope[] = [];
  let scope = root;
  const rels: Rel[] = [];
  const classDefs: string[] = [];
  let direction = 'down';
  let title = ctx.title;
  let notes = 0;

  const card = (raw: string): Card => {
    const id = toId(bare(raw));
    let c = cards.get(id);
    if (!c) {
      c = { id, attrs: [], methods: [], rows: [], classes: [] };
      if (id !== raw || /~/.test(raw)) c.label = generic(raw.replace(/^"(.*)"$/, '$1'));
      cards.set(id, c);
      scope.items.push(id);
    }
    return c;
  };
  const member = (c: Card, m: string) => {
    const t = generic(m.trim());
    if (!t) return;
    const anno = t.match(/^<<(.+)>>$/);
    if (anno) c.sub = `«${anno[1].trim()}»`;
    else (t.includes('(') ? c.methods : c.attrs).push(t);
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = l.text;
    const warn = (m: string) => ctx.warn(l.line, m);
    if (/^(accTitle|accDescr)\b/.test(t)) {
      ctx.warnOnce('acc', l.line, 'accessibility titles (accTitle, accDescr) are skipped');
      continue;
    }
    const tt = t.match(/^title\s*:?\s*(.*)$/);
    if (tt) {
      title = cleanLabel(tt[1]);
      continue;
    }
    const d = t.match(/^direction\s+(TD|TB|BT|LR|RL)$/i);
    if (d) {
      direction = DIRECTIONS[d[1].toUpperCase()];
      continue;
    }
    const ns = t.match(/^namespace\s+(\S+)\s*\{$/);
    if (ns) {
      scope = { id: toId(ns[1]), label: ns[1], items: [] };
      scopes.push(scope);
      continue;
    }
    if (t === '}') {
      if (scope !== root) scope = root;
      else warn('"}" without a namespace');
      continue;
    }
    const cl = t.match(/^class\s+([^\s[{:~]+)(~[^~]+~)?(?:\["([^"]*)"\])?(?::::([\w-]+))?\s*(\{)?\s*(\})?$/);
    if (cl) {
      const c = card(cl[1] + (cl[2] ?? ''));
      if (cl[3] !== undefined) c.label = oneLine(cl[3]);
      if (cl[4]) c.classes.push(cl[4]);
      if (cl[5] && !cl[6]) {
        while (++i < lines.length && lines[i].text !== '}') member(c, lines[i].text);
      }
      continue;
    }
    const an = t.match(/^<<(.+)>>\s+(\S+)$/);
    if (an) {
      card(an[2]).sub = `«${an[1].trim()}»`;
      continue;
    }
    const nf = t.match(/^note\s+for\s+(\S+)\s+"(.*)"$/);
    if (nf) {
      const id = `note${++notes}`;
      cards.set(id, { id, label: cleanLabel(nf[2]), attrs: [], methods: [], rows: [], classes: [], note: true });
      scope.items.push(id);
      rels.push({ from: id, to: card(nf[1]).id, arrow: '..', props: [] });
      continue;
    }
    const n = t.match(/^note\s+"(.*)"$/);
    if (n) {
      const id = `note${++notes}`;
      cards.set(id, { id, label: cleanLabel(n[1]), attrs: [], methods: [], rows: [], classes: [], note: true });
      scope.items.push(id);
      continue;
    }
    const cd = t.match(/^classDef\s+([\w,-]+)\s+(.*)$/);
    if (cd) {
      const props = cssProps(cd[2], warn);
      for (const name of cd[1].split(',')) classDefs.push(`.${name.trim()} [${props}]`);
      continue;
    }
    const cc = t.match(/^cssClass\s+"([^"]+)"\s+([\w-]+)$/);
    if (cc) {
      for (const name of cc[1].split(',')) card(name.trim()).classes.push(cc[2]);
      continue;
    }
    const sty = t.match(/^style\s+(\S+)\s+(.*)$/);
    if (sty) {
      card(sty[1]).style = cssProps(sty[2], warn);
      continue;
    }
    if (/^(click|callback|link)\b/.test(t)) {
      ctx.warnOnce('click', l.line, 'click, link and callback are skipped');
      continue;
    }
    const r = t.match(REL_SPACED) ?? t.match(REL_TIGHT);
    if (r) {
      const [, a, ca, ta, line, hb, cb, b, label] = r;
      const props: string[] = [];
      if (ta) props.push(`tail: ${MARK[ta]}`);
      if (hb) props.push(`head: ${MARK[hb]}`);
      if (ta === 'o' || hb === 'o')
        ctx.warnOnce('aggr', l.line, 'aggregation (o--) is drawn with a filled diamond, like composition');
      const card2 = [ca, cb].filter((x) => x !== undefined);
      if (card2.length) props.push(`caption: ${q(card2.join(' to '))}`);
      rels.push({
        from: card(a).id,
        to: card(b).id,
        arrow: line,
        props,
        label: label ? oneLine(label) : undefined,
      });
      continue;
    }
    const mem = t.match(/^([^\s:]+)\s*:\s*(.*)$/);
    if (mem) {
      member(card(mem[1]), mem[2]);
      continue;
    }
    warn(`could not read "${t}"`);
  }
  return emit(title, direction, classDefs, cards, root, scopes, rels);
};

// ---------------------------------------------------------------- ER

const LEFT: Record<string, string> = { '||': '1', '|o': '0..1', '}|': '1..n', '}o': '0..n' };
const RIGHT: Record<string, string> = { '||': '1', 'o|': '0..1', '|{': '1..n', 'o{': '0..n' };

const ER_REL = /^("[^"]*"|[^\s|}o{]+?)\s*(\|\||\|o|\}\||\}o)(--|\.\.)(\|\||o\||\|\{|o\{)\s*("[^"]*"|\S+?)\s*:\s*(.*)$/;
const ER_ATTR = /^(\S+)\s+(\S+)((?:\s+(?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)?)(?:\s+"([^"]*)")?$/;

export const erDiagram: Converter = (lines, ctx) => {
  const cards = new Map<string, Card>();
  const root: Scope = { id: '', label: '', items: [] };
  const rels: Rel[] = [];
  let direction = 'down';
  let title = ctx.title;

  const entity = (raw: string): Card => {
    const name = raw.replace(/^"(.*)"$/, '$1');
    const id = toId(name);
    let c = cards.get(id);
    if (!c) {
      c = { id, attrs: [], methods: [], rows: [], classes: [] };
      if (id !== name) c.label = name;
      cards.set(id, c);
      root.items.push(id);
    }
    return c;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = l.text;
    if (/^(accTitle|accDescr)\b/.test(t)) {
      ctx.warnOnce('acc', l.line, 'accessibility titles (accTitle, accDescr) are skipped');
      continue;
    }
    const tt = t.match(/^title\s*:?\s*(.*)$/);
    if (tt) {
      title = cleanLabel(tt[1]);
      continue;
    }
    const d = t.match(/^direction\s+(TD|TB|BT|LR|RL)$/i);
    if (d) {
      direction = DIRECTIONS[d[1].toUpperCase()];
      continue;
    }
    const blk = t.match(/^("[^"]*"|[^\s[{]+)\s*(?:\["?([^"\]]*)"?\])?\s*\{\s*(\})?$/);
    if (blk) {
      const c = entity(blk[1]);
      if (blk[2] !== undefined) c.label = blk[2];
      if (blk[3]) continue;
      while (++i < lines.length && lines[i].text !== '}') {
        const a = lines[i].text.match(ER_ATTR);
        if (!a) {
          ctx.warn(lines[i].line, `could not read attribute "${lines[i].text}"`);
          continue;
        }
        const keys = a[3].replace(/\s+/g, '').replace(/,/g, ', ');
        const cells = [a[1], a[2], keys, a[4] ?? ''].map((x) => x.replace(/\|/g, '/'));
        c.rows.push(`| ${cells.join(' | ')} |`);
      }
      continue;
    }
    const r = t.match(ER_REL);
    if (r) {
      const [, a, ea, line, eb, b, label] = r;
      rels.push({
        from: entity(a).id,
        to: entity(b).id,
        arrow: line === '..' ? '..' : '--',
        props: [`caption: ${q(`${LEFT[ea]} to ${RIGHT[eb]}`)}`],
        label: oneLine(label) || undefined,
      });
      continue;
    }
    const al = t.match(/^("[^"]*"|[^\s[]+)\s*\["?([^"\]]*)"?\]$/);
    if (al) {
      entity(al[1]).label = al[2];
      continue;
    }
    if (/^(classDef|class|style)\b/.test(t)) {
      ctx.warnOnce('erstyle', l.line, 'ER styles and classes are skipped');
      continue;
    }
    if (/^("[^"]*"|[\w-]+)$/.test(t)) {
      entity(t);
      continue;
    }
    ctx.warn(l.line, `could not read "${t}"`);
  }
  return emit(title, direction, [], cards, root, [], rels);
};
