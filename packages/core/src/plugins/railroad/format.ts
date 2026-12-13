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
  text: string;
  kind: 'str' | 'word' | 'open' | 'close' | 'sep' | 'def' | 'end';
  /** whitespace before it in the source */
  spaced: boolean;
  /** newlines before it */
  newlines: number;
  start: number;
  end: number;
}

const DEF = /^(?:::=|:=|=\/|<-|=|←|:)/;

/** the body as atoms, or null for comments and unclosed strings */
function atoms(text: string) {
  const out: Atom[] = [];
  let i = 0;
  let spaced = false;
  let newlines = 0;
  const push = (kind: Atom['kind'], len: number) => {
    out.push({ text: text.slice(i, i + len), kind, spaced, newlines, start: i, end: i + len });
    i += len;
    spaced = false;
    newlines = 0;
  };
  while (i < text.length) {
    const char = text[i];
    const rest = text.slice(i);
    if (/\s/.test(char)) {
      spaced = true;
      newlines += char === '\n' ? 1 : 0;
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
    if (char === '"' || char === "'") {
      return null;
    }
    // a special sequence `? text ?` where an operand is expected
    const prev = out[out.length - 1];
    if (char === '?' && (!prev || /^(?:open|sep|def|end)$/.test(prev.kind))) {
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
      '([{'.includes(char)
        ? 'open'
        : ')]}'.includes(char)
          ? 'close'
          : char === ',' || char === '|'
            ? 'sep'
            : char === ';' || char === '.'
              ? 'end'
              : 'word',
      1,
    );
  }
  return out;
}

/** the atoms as one line, spaced the way they were */
const join = (list: Atom[]) => list.map((atom, i) => (i && atom.spaced ? ' ' : '') + atom.text).join('');

/** splits atoms at the top-level separators `separator` */
function split(list: Atom[], separator: string) {
  const out: Atom[][] = [[]];
  let depth = 0;
  for (const atom of list) {
    depth += atom.kind === 'open' ? 1 : atom.kind === 'close' ? -1 : 0;
    if (depth === 0 && atom.kind === 'sep' && atom.text === separator) {
      out.push([]);
    } else {
      out[out.length - 1].push(atom);
    }
  }
  return out;
}

/** `first` then `items`, as few lines as fit `width`, later lines starting with `indent` */
function fill(first: string, items: string[], comma: string, indent: string, width: number) {
  const lines: string[] = [];
  let current = first + items[0];
  for (const item of items.slice(1)) {
    if ((current + comma + item).length > width) {
      lines.push(current + comma.trimEnd());
      current = indent + item;
    } else {
      current += comma + item;
    }
  }
  lines.push(current);
  return lines;
}

/** one rule as lines no wider than `width` where it can break */
function rule(name: string, def: string, rhs: Atom[], end: string, width: number) {
  const tail = end === ';' ? ' ;' : end;
  const one = `${name} ${def} ${join(rhs)}${tail}`;
  if (one.length <= width) {
    return [one];
  }
  // the author's comma spacing: `a , b` or `a, b`
  const comma = rhs.some((atom, i) => atom.kind === 'sep' && atom.text === ',' && atom.spaced && i) ? ' , ' : ', ';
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
  const all = atoms(text);
  if (!all) {
    return null;
  }
  // statements: `name def … end`, ended at a top-level `;` or `.`
  const statements: Atom[][] = [];
  let current: Atom[] = [];
  let depth = 0;
  for (const atom of all) {
    depth += atom.kind === 'open' ? 1 : atom.kind === 'close' ? -1 : 0;
    current.push(atom);
    if (depth === 0 && atom.kind === 'end') {
      statements.push(current);
      current = [];
    }
  }
  if (current.length || depth) {
    return null;
  }
  const out: string[] = [];
  for (const statement of statements) {
    const [name, def] = statement;
    const rhs = statement.slice(2, -1);
    if (name?.kind !== 'word' || def?.kind !== 'def' || !rhs.length || rhs.some((atom) => atom.kind === 'def')) {
      return null;
    }
    if (out.length && name.newlines > 1) {
      out.push('');
    }
    const last = statement[statement.length - 1];
    const raw = text.slice(name.start, last.end).split('\n');
    const kept = raw.length > 1 && raw.every((line) => line.trimEnd().length <= width);
    out.push(...(kept ? raw.map((line) => line.trimEnd()) : rule(name.text, def.text, rhs, last.text, width)));
  }
  return out;
}
