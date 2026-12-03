/**
 * Railroad layout and drawing, in the style of Tab Atkins' railroad diagrams:
 * every element has a width and how far it reaches above (`up`) and below
 * (`down`) the track it sits on, and draws itself with the track entering on
 * the left and leaving on the right at the same height.
 *
 * Terminals are pills in the monospace font, nonterminals boxes, special
 * sequences dashed boxes. A choice puts its first branch on the track and
 * the others under it; an optional part has a bypass above; a repetition a
 * loop back below, labelled with its count when it has one.
 */
import type { Measure, Theme } from '../../plugin.ts';
import { esc, f, MONO, renderHead } from '../../plugin.ts';
import type { Expr, Rule } from './grammar.ts';

export interface Tone {
  fill: string;
  stroke: string;
  text: string;
}

export interface DrawCtx {
  T: Theme;
  fs: number;
  measure: Measure;
  terminal: Tone;
  nonterminal: Tone;
  /** prefix for the ids nonterminals link to */
  idPrefix: string;
  /** names of the rules, so a nonterminal can link to its rule */
  names: Set<string>;
}

export interface El {
  w: number;
  up: number;
  down: number;
  draw(x: number, y: number, out: string[]): void;
}

interface Dims {
  /** arc radius of every bend */
  R: number;
  /** height of a box */
  H: number;
  /** track between two boxes in a row */
  gap: number;
  /** clearance between stacked branches */
  vs: number;
}

const dims = (fs: number): Dims => ({ R: fs * 0.55, H: fs * 1.9, gap: fs * 0.85, vs: fs * 0.55 });

/** the track as a path */
const track = (d: string, T: Theme) =>
  `<path d="${d}" fill="none" stroke="${T.edge.ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;

const line = (x1: number, x2: number, y: number, T: Theme) =>
  x2 - x1 > 0.01 ? track(`M${f(x1)},${f(y)}H${f(x2)}`, T) : '';

/** lays out one expression */
export function build(e: Expr, c: DrawCtx): El {
  const { T, fs, measure } = c;
  const { R, H, gap, vs } = dims(fs);

  const box = (text: string, kind: 'term' | 'nt' | 'special'): El => {
    const mono = kind === 'term';
    const tfs = mono ? fs * 0.92 : fs;
    const weight = kind === 'nt' ? 500 : 400;
    const tw = measure(text, tfs, weight, mono);
    const w = Math.max(H, tw + fs * 1.5);
    const tone = kind === 'term' ? c.terminal : kind === 'nt' ? c.nonterminal : null;
    return {
      w,
      up: H / 2,
      down: H / 2,
      draw(x, y, out) {
        const rx = kind === 'term' ? H / 2 : Math.min(T.radius, H / 3);
        const dash = kind === 'special' ? ' stroke-dasharray="4 3"' : '';
        const fill = tone?.fill ?? T.background;
        const stroke = tone?.stroke ?? T.node.stroke;
        const ink = tone?.text ?? T.node.sub;
        const font = mono ? ` font-family="${esc(MONO)}"` : '';
        const style = kind === 'special' ? ' font-style="italic"' : weight !== 400 ? ` font-weight="${weight}"` : '';
        let el =
          `<rect x="${f(x)}" y="${f(y - H / 2)}" width="${f(w)}" height="${f(H)}" rx="${f(rx)}" fill="${fill}" stroke="${stroke}" stroke-width="1.4"${dash}/>` +
          `<text x="${f(x + w / 2)}" y="${f(y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(tfs)}" fill="${ink}"${font}${style} xml:space="preserve">${esc(text)}</text>`;
        if (kind === 'nt' && c.names.has(text)) {
          el = `<a href="#${esc(c.idPrefix + ruleAnchor(text))}">${el}</a>`;
        }
        out.push(el);
      },
    };
  };

  switch (e.k) {
    case 'term':
      return box(e.text, 'term');
    case 'nt':
      return box(e.text, 'nt');
    case 'special':
      return box(e.text, 'special');
    case 'skip':
      return { w: 0, up: 0, down: 0, draw() {} };
    case 'seq':
      return sequence(
        e.items.map((x) => build(x, c)),
        gap,
        T,
      );
    case 'choice':
    case 'opt': {
      // an optional part is a choice between skipping it (above) and it
      const items =
        e.k === 'opt' ? [build(e.item, c), { w: 0, up: 0, down: 0, draw() {} }] : e.items.map((x) => build(x, c));
      const above = e.k === 'opt' ? [items[1]] : [];
      const main = items[0];
      const below = e.k === 'opt' ? [] : items.slice(1);
      const inner = Math.max(...items.map((x) => x.w));
      const w = inner + 4 * R;
      // track heights of the branches, relative to the main one
      const ys: number[] = [];
      let at = 0;
      let prev = main;
      for (const b of above) {
        at -= Math.max(2 * R, prev.up + b.down + vs);
        ys.push(at);
        prev = b;
      }
      const aboveYs = [...ys];
      at = 0;
      prev = main;
      const belowYs: number[] = [];
      for (const b of below) {
        at += Math.max(2 * R, prev.down + b.up + vs);
        belowYs.push(at);
        prev = b;
      }
      const up = Math.max(main.up, ...above.map((b, i) => b.up - aboveYs[i]));
      const down = Math.max(main.down, ...below.map((b, i) => b.down + belowYs[i]));
      return {
        w,
        up,
        down,
        draw(x, y, out) {
          const branch = (b: El, dy: number) => {
            const left = x + 2 * R + (inner - b.w) / 2;
            if (dy) {
              const s = dy > 0 ? 1 : -1;
              const v = dy - 2 * R * s;
              // down (or up) from the entry, along the branch, back to the exit
              out.push(
                track(
                  `M${f(x)},${f(y)}a${f(R)},${f(R)} 0 0 ${s > 0 ? 1 : 0} ${f(R)},${f(R * s)}v${f(v)}a${f(R)},${f(R)} 0 0 ${s > 0 ? 0 : 1} ${f(R)},${f(R * s)}H${f(left)}`,
                  T,
                ),
                track(
                  `M${f(left + b.w)},${f(y + dy)}H${f(x + w - 2 * R)}a${f(R)},${f(R)} 0 0 ${s > 0 ? 0 : 1} ${f(R)},${f(-R * s)}v${f(-v)}a${f(R)},${f(R)} 0 0 ${s > 0 ? 1 : 0} ${f(R)},${f(-R * s)}`,
                  T,
                ),
              );
            } else {
              out.push(line(x, left, y, T), line(left + b.w, x + w, y, T));
            }
            b.draw(left, y + dy, out);
          };
          branch(main, 0);
          above.forEach((b, i) => branch(b, aboveYs[i]));
          below.forEach((b, i) => branch(b, belowYs[i]));
        },
      };
    }
    case 'many': {
      const item = build(e.item, c);
      const dd = Math.max(2 * R, item.down + vs);
      const labelH = e.label ? fs * 1.2 : 0;
      const w = item.w + 2 * R;
      return {
        w,
        up: item.up,
        down: dd + labelH,
        draw(x, y, out) {
          out.push(
            line(x, x + R, y, T),
            line(x + R + item.w, x + w, y, T),
            track(
              `M${f(x + R + item.w)},${f(y)}a${f(R)},${f(R)} 0 0 1 ${f(R)},${f(R)}v${f(dd - 2 * R)}a${f(R)},${f(R)} 0 0 1 ${f(-R)},${f(R)}H${f(x + R)}a${f(R)},${f(R)} 0 0 1 ${f(-R)},${f(-R)}v${f(-(dd - 2 * R))}a${f(R)},${f(R)} 0 0 1 ${f(R)},${f(-R)}`,
              T,
            ),
          );
          // an arrowhead pointing back along the loop
          const mx = x + w / 2;
          const a = fs * 0.28;
          out.push(renderHead({ x: mx - a * 0.6, y: y + dd }, Math.PI, 'open', T.edge.ink, 1.6, a * 1.7));
          if (e.label) {
            out.push(
              `<text x="${f(mx)}" y="${f(y + dd + labelH * 0.6)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.78)}" fill="${T.node.sub}">${esc(e.label)}</text>`,
            );
          }
          item.draw(x + R, y, out);
        },
      };
    }
    case 'group': {
      const item = build(e.item, c);
      const P = fs * 0.5;
      const labelH = fs * 1.1;
      const lw = measure(e.label, fs * 0.75, 400, false);
      const w = Math.max(item.w + 2 * P, lw + 2 * P);
      return {
        w,
        up: item.up + P + labelH,
        down: item.down + P,
        draw(x, y, out) {
          const left = x + (w - item.w) / 2;
          const top = y - item.up - P - labelH;
          out.push(
            `<rect x="${f(x)}" y="${f(top)}" width="${f(w)}" height="${f(labelH + item.up + item.down + 2 * P)}" rx="${f(Math.min(T.radius, P))}" fill="none" stroke="${T.group.stroke}" stroke-width="1.2" stroke-dasharray="4 3"/>`,
            `<text x="${f(x + P)}" y="${f(top + labelH * 0.6)}" dominant-baseline="central" font-size="${f(fs * 0.75)}" fill="${T.node.sub}" font-style="italic">${esc(e.label)}</text>`,
            line(x, left, y, T),
            line(left + item.w, x + w, y, T),
          );
          item.draw(left, y, out);
        },
      };
    }
  }
}

/** elements in a row, joined by track */
function sequence(items: El[], gap: number, T: Theme): El {
  const parts = items.filter((x) => x.w > 0);
  if (!parts.length) {
    return { w: 0, up: 0, down: 0, draw() {} };
  }
  if (parts.length === 1) {
    return parts[0];
  }
  return {
    w: parts.reduce((s, x) => s + x.w, 0) + gap * (parts.length - 1),
    up: Math.max(...parts.map((x) => x.up)),
    down: Math.max(...parts.map((x) => x.down)),
    draw(x, y, out) {
      let at = x;
      parts.forEach((p, i) => {
        if (i) {
          out.push(line(at, at + gap, y, T));
          at += gap;
        }
        p.draw(at, y, out);
        at += p.w;
      });
    },
  };
}

/** the anchor id of a rule */
export const ruleAnchor = (name: string): string => 'rule-' + name.replace(/[^\p{L}\p{N}_-]+/gu, '_');

export interface RuleBox {
  rule: Rule;
  /** rows of the diagram: one, or several when it wraps */
  rows: El[];
  /** track height of each row, from the top of the diagram */
  ys: number[];
  w: number;
  h: number;
}

/**
 * Lays out a rule: its name above, then the diagram between a start and an end
 * mark. A top-level sequence wider than `wrap` breaks into rows, each one
 * joined to the next by a line that runs back under it.
 */
export function layoutRule(rule: Rule, c: DrawCtx, wrap: number): RuleBox {
  const { fs } = c;
  const { R, gap, vs } = dims(fs);
  const lead = fs * 1.2;
  const nameH = fs * 1.9;
  const expr = rule.expr;
  const parts = expr.k === 'seq' ? expr.items.map((x) => build(x, c)) : [build(expr, c)];
  // greedy rows: each as long as fits within `wrap`
  const rows: El[][] = [[]];
  let rowW = 0;
  for (const p of parts) {
    const cur = rows[rows.length - 1];
    const add = (cur.length ? gap : 0) + p.w;
    if (wrap > 0 && cur.length && rowW + add > wrap) {
      rows.push([p]);
      rowW = p.w;
    } else {
      cur.push(p);
      rowW += add;
    }
  }
  const els = rows.map((r) => sequence(r, gap, c.T));
  const ys: number[] = [];
  let y = nameH + Math.max(els[0].up, fs * 0.6);
  els.forEach((el, i) => {
    if (i) {
      const prev = els[i - 1];
      y += prev.down + vs + Math.max(2 * R, el.up + vs) + 2 * R;
    }
    ys.push(y);
  });
  const last = els[els.length - 1];
  const multi = els.length > 1;
  const w = lead + (multi ? 2 * R : 0) + Math.max(...els.map((e) => e.w)) + (multi ? 2 * R : 0) + lead;
  return { rule, rows: els, ys, w, h: ys[ys.length - 1] + Math.max(last.down, fs * 0.6) };
}

export function drawRule(b: RuleBox, x: number, y: number, c: DrawCtx, out: string[]): void {
  const { T, fs } = c;
  const { R, vs } = dims(fs);
  const lead = fs * 1.2;
  const multi = b.rows.length > 1;
  const x0 = x + lead + (multi ? 2 * R : 0);
  out.push(
    `<text id="${esc(c.idPrefix + ruleAnchor(b.rule.name))}" x="${f(x)}" y="${f(y + fs * 0.75)}" dominant-baseline="central" font-size="${f(fs * 1.05)}" font-weight="700" fill="${T.node.text}" xml:space="preserve">${esc(b.rule.name)}</text>`,
  );
  const mark = (mx: number, my: number) =>
    `<path d="M${f(mx)},${f(my - fs * 0.6)}V${f(my + fs * 0.6)}M${f(mx + fs * 0.3)},${f(my - fs * 0.6)}V${f(my + fs * 0.6)}" stroke="${T.edge.ink}" stroke-width="1.8" stroke-linecap="round"/>`;
  b.rows.forEach((el, i) => {
    const ty = y + b.ys[i];
    if (i === 0) {
      out.push(mark(x + fs * 0.1, ty), line(x + fs * 0.4, x0, ty, T));
    }
    el.draw(x0, ty, out);
    const end = x0 + el.w;
    if (i === b.rows.length - 1) {
      const ex = x + b.w - fs * 0.4;
      out.push(line(end, ex, ty, T), mark(ex, ty));
      return;
    }
    // back under this row, to the start of the next
    const ny = y + b.ys[i + 1];
    const back = ty + el.down + vs + R;
    const right = x0 + Math.max(...b.rows.map((r) => r.w));
    out.push(
      track(
        `M${f(end)},${f(ty)}H${f(right)}a${f(R)},${f(R)} 0 0 1 ${f(R)},${f(R)}V${f(back - R)}a${f(R)},${f(R)} 0 0 1 ${f(-R)},${f(R)}H${f(x0 - R)}a${f(R)},${f(R)} 0 0 0 ${f(-R)},${f(R)}V${f(ny - R)}a${f(R)},${f(R)} 0 0 0 ${f(R)},${f(R)}H${f(x0)}`,
        T,
      ),
    );
  });
}
