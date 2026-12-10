/** The globs of `match` rules, compiled to a linear-time matcher. */

/** a compiled glob: `test` is true when the whole name or path matches */
export interface Glob {
  test(s: string): boolean;
}

// one NFA state: a character, any character but `/`, any character, or a fork
type GlobState =
  | { k: 'char'; c: string; next: number }
  | { k: 'seg'; next: number }
  | { k: 'any'; next: number }
  | { k: 'split'; outs: number[] }
  | { k: 'end' };

/**
 * `*`, `**`, `?` and `{a,b}` over a name or a `/` path, case-insensitive:
 * `*` and `?` stay inside one segment, `**` crosses `/`, and `**` right
 * before a `/` may also match nothing. Run as a state set, not a backtracking regex, so it is linear in
 * the name whatever the glob.
 */
export function compileGlob(glob: string): Glob {
  const states: GlobState[] = [];
  const add = (st: GlobState) => states.push(st) - 1;
  // fragments are built back to front: each item gets the state after it
  type Item =
    | { t: 'lit'; c: string }
    | { t: '?' }
    | { t: '*' }
    | { t: '**' }
    | { t: '**/' }
    | { t: 'alt'; alts: Item[][] };
  let i = 0;
  const seq = (inBraces: boolean): Item[][] => {
    const alts: Item[][] = [[]];
    while (i < glob.length) {
      const c = glob[i++];
      const cur = alts[alts.length - 1];
      if (c === '*') {
        if (glob[i] === '*') {
          i++;
          if (glob[i] === '/') {
            i++;
            cur.push({ t: '**/' });
          } else {
            cur.push({ t: '**' });
          }
        } else {
          cur.push({ t: '*' });
        }
      } else if (c === '?') {
        cur.push({ t: '?' });
      } else if (c === '{') {
        cur.push({ t: 'alt', alts: seq(true) });
      } else if (c === '}' && inBraces) {
        return alts;
      } else if (c === ',' && inBraces) {
        alts.push([]);
      } else {
        cur.push({ t: 'lit', c: c.toLowerCase() });
      }
    }
    // an unclosed `{` runs to the end
    return alts;
  };
  const build = (items: Item[], next: number): number => {
    for (let k = items.length - 1; k >= 0; k--) {
      const it = items[k];
      if (it.t === 'lit') {
        next = add({ k: 'char', c: it.c, next });
      } else if (it.t === '?') {
        next = add({ k: 'seg', next });
      } else if (it.t === '*' || it.t === '**') {
        const fork = add({ k: 'split', outs: [] });
        const loop = add({ k: it.t === '*' ? 'seg' : 'any', next: fork });
        (states[fork] as { outs: number[] }).outs.push(loop, next);
        next = fork;
      } else if (it.t === '**/') {
        // (.*/)?: skip, or any run that ends in `/`
        const inner = add({ k: 'split', outs: [] });
        const loop = add({ k: 'any', next: inner });
        const slash = add({ k: 'char', c: '/', next });
        (states[inner] as { outs: number[] }).outs.push(loop, slash);
        next = add({ k: 'split', outs: [inner, next] });
      } else {
        next = add({ k: 'split', outs: it.alts.map((a) => build(a, next)) });
      }
    }
    return next;
  };
  const top = seq(false);
  const start = build(top.length > 1 ? [{ t: 'alt', alts: top }] : top[0], add({ k: 'end' }));
  // the states reachable from `from` without reading a character
  const close = (from: number[]): Set<number> => {
    const seen = new Set<number>();
    const todo = [...from];
    while (todo.length) {
      const n = todo.pop()!;
      if (seen.has(n)) {
        continue;
      }
      seen.add(n);
      const st = states[n];
      if (st.k === 'split') {
        todo.push(...st.outs);
      }
    }
    return seen;
  };
  const first = close([start]);
  return {
    test(s: string) {
      let cur = first;
      const low = s.toLowerCase();
      for (let k = 0; k < low.length; k++) {
        const ch = low[k];
        const next: number[] = [];
        for (const n of cur) {
          const st = states[n];
          if (st.k === 'split' || st.k === 'end') {
            continue;
          }
          if (st.k === 'char' ? st.c === ch : st.k === 'seg' ? ch !== '/' : true) {
            next.push(st.next);
          }
        }
        if (!next.length) {
          return false;
        }
        cur = close(next);
      }
      for (const n of cur) {
        if (states[n].k === 'end') {
          return true;
        }
      }
      return false;
    },
  };
}
