/**
 * Formatting for EBNF railroad bodies: one rule per line, and a rule too long
 * for one line broken at its top-level `|` (one alternative per line) and `,`
 * (filled greedily, continuation lines indented). A rule already written over
 * several lines that all fit stays as its author wrote it. Only whitespace
 * changes.
 *
 * ABNF and PEG bodies, bodies with comments and anything this does not read
 * whole are left alone (`null`): there a line break can carry meaning.
 */

interface Atom {
  t: string;
  kind: 'str' | 'word' | 'open' | 'close' | 'sep' | 'def' | 'end';
  /** whitespace before it in the source */
  sp: boolean;
  /** newlines before it */
  nl: number;
  start: number;
  end: number;
}

const DEF = /^(?:::=|:=|=\/|<-|=|←|:)/;

/** the body as atoms, or null for comments and unclosed strings */
function atoms(text: string): Atom[] | null {
  const out: Atom[] = [];
  let i = 0;
  let sp = false;
  let nl = 0;
  const push = (kind: Atom['kind'], len: number) => {
    out.push({ t: text.slice(i, i + len), kind, sp, nl, start: i, end: i + len });
    i += len;
    sp = false;
    nl = 0;
  };
  while (i < text.length) {
    const c = text[i];
    const rest = text.slice(i);
    if (/\s/.test(c)) {
      sp = true;
      nl += c === '\n' ? 1 : 0;
      i++;
      continue;
    }
    if (rest.startsWith('(*') || rest.startsWith('/*')) {
      return null;
    }
    const str = rest.match(/^"(?:[^"\\\n]|\\.)*"|^'(?:[^'\\\n]|\\.)*'/);
    if (str) {
      push('str', str[0].length);
      continue;
    }
    if (c === '"' || c === "'") {
      return null;
    }
    // a special sequence `? text ?` where an operand is expected
    const prev = out[out.length - 1];
    if (c === '?' && (!prev || /^(?:open|sep|def|end)$/.test(prev.kind))) {
      const close = rest.indexOf('?', 1);
      if (close > 0 && !rest.slice(0, close).includes('\n')) {
        push('str', close + 1);
        continue;
      }
    }
    const name = rest.match(/^<[^<>\n]+>(?!-)/) ?? rest.match(/^[\p{L}_][\p{L}\p{N}_-]*|^\d+/u);
    if (name && !rest.startsWith('<-')) {
      push('word', name[0].length);
      continue;
    }
    const def = rest.match(DEF);
    if (def) {
      push('def', def[0].length);
      continue;
    }
    push(
      '([{'.includes(c)
        ? 'open'
        : ')]}'.includes(c)
          ? 'close'
          : c === ',' || c === '|'
            ? 'sep'
            : c === ';' || c === '.'
              ? 'end'
              : 'word',
      1,
    );
  }
  return out;
}

/** the atoms as one line, spaced the way they were */
const join = (as: Atom[]): string => as.map((a, i) => (i && a.sp ? ' ' : '') + a.t).join('');

/** splits atoms at the top-level separators `s` */
function split(as: Atom[], s: string): Atom[][] {
  const out: Atom[][] = [[]];
  let depth = 0;
  for (const a of as) {
    depth += a.kind === 'open' ? 1 : a.kind === 'close' ? -1 : 0;
    if (depth === 0 && a.kind === 'sep' && a.t === s) {
      out.push([]);
    } else {
      out[out.length - 1].push(a);
    }
  }
  return out;
}

/** `first` then `items`, as few lines as fit `width`, later lines starting with `cont` */
function fill(first: string, items: string[], comma: string, cont: string, width: number): string[] {
  const lines: string[] = [];
  let cur = first + items[0];
  for (const item of items.slice(1)) {
    if ((cur + comma + item).length > width) {
      lines.push(cur + comma.trimEnd());
      cur = cont + item;
    } else {
      cur += comma + item;
    }
  }
  lines.push(cur);
  return lines;
}

/** one rule as lines no wider than `width` where it can break */
function rule(name: string, def: string, rhs: Atom[], end: string, width: number): string[] {
  const tail = end === ';' ? ' ;' : end;
  const one = `${name} ${def} ${join(rhs)}${tail}`;
  if (one.length <= width) {
    return [one];
  }
  // the author's comma spacing: `a , b` or `a, b`
  const comma = rhs.some((a, i) => a.kind === 'sep' && a.t === ',' && a.sp && i) ? ' , ' : ', ';
  const alts = split(rhs, '|');
  // plain alternatives fill lines too; sequences get a line each
  if (alts.length > 1 && alts.every((alt) => split(alt, ',').length === 1)) {
    const lines = fill(`${name} ${def} `, alts.map(join), ' | ', '  | ', width);
    // a line break goes before the `|`, not after it
    for (let i = 0; i < lines.length - 1; i++) {
      lines[i] = lines[i].replace(/ \|$/, '');
    }
    lines[lines.length - 1] += tail;
    return lines;
  }
  const lines: string[] = [];
  alts.forEach((alt, i) => {
    const items = split(alt, ',').map(join);
    const first = i === 0 ? `${name} ${def} ` : '  | ';
    lines.push(...fill(first, items, comma, alts.length > 1 ? '      ' : '  ', width));
  });
  lines[lines.length - 1] += tail;
  return lines;
}

/** the EBNF body formatted, or null when it is left as it is */
export function formatGrammar(body: string[], width: number): string[] | null {
  const text = body.join('\n');
  const as = atoms(text);
  if (!as) {
    return null;
  }
  // statements: `name def … end`, ended at a top-level `;` or `.`
  const stmts: Atom[][] = [];
  let cur: Atom[] = [];
  let depth = 0;
  for (const a of as) {
    depth += a.kind === 'open' ? 1 : a.kind === 'close' ? -1 : 0;
    cur.push(a);
    if (depth === 0 && a.kind === 'end') {
      stmts.push(cur);
      cur = [];
    }
  }
  if (cur.length || depth) {
    return null;
  }
  const out: string[] = [];
  for (const s of stmts) {
    const [name, def] = s;
    const rhs = s.slice(2, -1);
    if (name?.kind !== 'word' || def?.kind !== 'def' || !rhs.length || rhs.some((a) => a.kind === 'def')) {
      return null;
    }
    if (out.length && name.nl > 1) {
      out.push('');
    }
    const raw = text.slice(name.start, s[s.length - 1].end).split('\n');
    const kept = raw.length > 1 && raw.every((l) => l.trimEnd().length <= width);
    out.push(...(kept ? raw.map((l) => l.trimEnd()) : rule(name.t, def.t, rhs, s[s.length - 1].t, width)));
  }
  return out;
}
