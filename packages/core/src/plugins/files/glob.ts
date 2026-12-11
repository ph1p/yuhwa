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
  const add = (state: GlobState) => states.push(state) - 1;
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
      const char = glob[i++];
      const branch = alts[alts.length - 1];
      if (char === '*') {
        if (glob[i] === '*') {
          i++;
          if (glob[i] === '/') {
            i++;
            branch.push({ t: '**/' });
          } else {
            branch.push({ t: '**' });
          }
        } else {
          branch.push({ t: '*' });
        }
      } else if (char === '?') {
        branch.push({ t: '?' });
      } else if (char === '{') {
        branch.push({ t: 'alt', alts: seq(true) });
      } else if (char === '}' && inBraces) {
        return alts;
      } else if (char === ',' && inBraces) {
        alts.push([]);
      } else {
        branch.push({ t: 'lit', c: char.toLowerCase() });
      }
    }
    // an unclosed `{` runs to the end
    return alts;
  };
  const build = (items: Item[], next: number): number => {
    for (let index = items.length - 1; index >= 0; index--) {
      const item = items[index];
      if (item.t === 'lit') {
        next = add({ k: 'char', c: item.c, next });
      } else if (item.t === '?') {
        next = add({ k: 'seg', next });
      } else if (item.t === '*' || item.t === '**') {
        const fork = add({ k: 'split', outs: [] });
        const loop = add({ k: item.t === '*' ? 'seg' : 'any', next: fork });
        (states[fork] as { outs: number[] }).outs.push(loop, next);
        next = fork;
      } else if (item.t === '**/') {
        // (.*/)?: skip, or any run that ends in `/`
        const inner = add({ k: 'split', outs: [] });
        const loop = add({ k: 'any', next: inner });
        const slash = add({ k: 'char', c: '/', next });
        (states[inner] as { outs: number[] }).outs.push(loop, slash);
        next = add({ k: 'split', outs: [inner, next] });
      } else {
        next = add({ k: 'split', outs: item.alts.map((alt) => build(alt, next)) });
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
      const stateId = todo.pop()!;
      if (seen.has(stateId)) {
        continue;
      }
      seen.add(stateId);
      const state = states[stateId];
      if (state.k === 'split') {
        todo.push(...state.outs);
      }
    }
    return seen;
  };
  const first = close([start]);
  return {
    test(name) {
      let current = first;
      const low = name.toLowerCase();
      for (let index = 0; index < low.length; index++) {
        const char = low[index];
        const next: number[] = [];
        for (const stateId of current) {
          const state = states[stateId];
          if (state.k === 'split' || state.k === 'end') {
            continue;
          }
          if (state.k === 'char' ? state.c === char : state.k === 'seg' ? char !== '/' : true) {
            next.push(state.next);
          }
        }
        if (!next.length) {
          return false;
        }
        current = close(next);
      }
      for (const stateId of current) {
        if (states[stateId].k === 'end') {
          return true;
        }
      }
      return false;
    },
  };
}
