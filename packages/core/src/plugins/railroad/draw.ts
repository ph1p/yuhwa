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
  theme: Theme;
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
const track = (path: string, theme: Theme) =>
  `<path d="${path}" fill="none" stroke="${theme.edge.ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;

const line = (x1: number, x2: number, y: number, theme: Theme) =>
  x2 - x1 > 0.01 ? track(`M${f(x1)},${f(y)}H${f(x2)}`, theme) : '';

/** lays out one expression */
export function build(expr: Expr, context: DrawCtx): El {
  const { theme, fs, measure } = context;
  const { R, H, gap, vs } = dims(fs);

  const box = (text: string, kind: 'term' | 'nt' | 'special'): El => {
    const mono = kind === 'term';
    const textFs = mono ? fs * 0.92 : fs;
    const weight = kind === 'nt' ? 500 : 400;
    const textW = measure(text, textFs, weight, mono);
    const w = Math.max(H, textW + fs * 1.5);
    const tone = kind === 'term' ? context.terminal : kind === 'nt' ? context.nonterminal : null;
    return {
      w,
      up: H / 2,
      down: H / 2,
      draw(x, y, out) {
        const rx = kind === 'term' ? H / 2 : Math.min(theme.radius, H / 3);
        const dash = kind === 'special' ? ' stroke-dasharray="4 3"' : '';
        const fill = tone?.fill ?? theme.background;
        const stroke = tone?.stroke ?? theme.node.stroke;
        const ink = tone?.text ?? theme.node.sub;
        const font = mono ? ` font-family="${esc(MONO)}"` : '';
        const style = kind === 'special' ? ' font-style="italic"' : weight !== 400 ? ` font-weight="${weight}"` : '';
        let svg =
          `<rect x="${f(x)}" y="${f(y - H / 2)}" width="${f(w)}" height="${f(H)}" rx="${f(rx)}" fill="${fill}" stroke="${stroke}" stroke-width="1.4"${dash}/>` +
          `<text x="${f(x + w / 2)}" y="${f(y)}" dominant-baseline="central" text-anchor="middle" font-size="${f(textFs)}" fill="${ink}"${font}${style} xml:space="preserve">${esc(text)}</text>`;
        if (kind === 'nt' && context.names.has(text)) {
          svg = `<a href="#${esc(context.idPrefix + ruleAnchor(text))}">${svg}</a>`;
        }
        out.push(svg);
      },
    };
  };

  switch (expr.k) {
    case 'term':
      return box(expr.text, 'term');
    case 'nt':
      return box(expr.text, 'nt');
    case 'special':
      return box(expr.text, 'special');
    case 'skip':
      return { w: 0, up: 0, down: 0, draw() {} };
    case 'seq':
      return sequence(
        expr.items.map((item) => build(item, context)),
        gap,
        theme,
      );
    case 'choice':
    case 'opt': {
      // an optional part is a choice between skipping it (above) and it
      const items =
        expr.k === 'opt'
          ? [build(expr.item, context), { w: 0, up: 0, down: 0, draw() {} }]
          : expr.items.map((item) => build(item, context));
      const above = expr.k === 'opt' ? [items[1]] : [];
      const main = items[0];
      const below = expr.k === 'opt' ? [] : items.slice(1);
      const inner = Math.max(...items.map((item) => item.w));
      const w = inner + 4 * R;
      // track heights of the branches, relative to the main one
      const ys: number[] = [];
      let at = 0;
      let prev = main;
      for (const alt of above) {
        at -= Math.max(2 * R, prev.up + alt.down + vs);
        ys.push(at);
        prev = alt;
      }
      const aboveYs = [...ys];
      at = 0;
      prev = main;
      const belowYs: number[] = [];
      for (const alt of below) {
        at += Math.max(2 * R, prev.down + alt.up + vs);
        belowYs.push(at);
        prev = alt;
      }
      const up = Math.max(main.up, ...above.map((alt, i) => alt.up - aboveYs[i]));
      const down = Math.max(main.down, ...below.map((alt, i) => alt.down + belowYs[i]));
      return {
        w,
        up,
        down,
        draw(x, y, out) {
          const branch = (alt: El, dy: number) => {
            const left = x + 2 * R + (inner - alt.w) / 2;
            if (dy) {
              const sign = dy > 0 ? 1 : -1;
              const straight = dy - 2 * R * sign;
              // down (or up) from the entry, along the branch, back to the exit
              out.push(
                track(
                  `M${f(x)},${f(y)}a${f(R)},${f(R)} 0 0 ${sign > 0 ? 1 : 0} ${f(R)},${f(R * sign)}v${f(straight)}a${f(R)},${f(R)} 0 0 ${sign > 0 ? 0 : 1} ${f(R)},${f(R * sign)}H${f(left)}`,
                  theme,
                ),
                track(
                  `M${f(left + alt.w)},${f(y + dy)}H${f(x + w - 2 * R)}a${f(R)},${f(R)} 0 0 ${sign > 0 ? 0 : 1} ${f(R)},${f(-R * sign)}v${f(-straight)}a${f(R)},${f(R)} 0 0 ${sign > 0 ? 1 : 0} ${f(R)},${f(-R * sign)}`,
                  theme,
                ),
              );
            } else {
              out.push(line(x, left, y, theme), line(left + alt.w, x + w, y, theme));
            }
            alt.draw(left, y + dy, out);
          };
          branch(main, 0);
          above.forEach((alt, i) => branch(alt, aboveYs[i]));
          below.forEach((alt, i) => branch(alt, belowYs[i]));
        },
      };
    }
    case 'many': {
      const item = build(expr.item, context);
      const loopDepth = Math.max(2 * R, item.down + vs);
      const labelH = expr.label ? fs * 1.2 : 0;
      const w = item.w + 2 * R;
      return {
        w,
        up: item.up,
        down: loopDepth + labelH,
        draw(x, y, out) {
          out.push(
            line(x, x + R, y, theme),
            line(x + R + item.w, x + w, y, theme),
            track(
              `M${f(x + R + item.w)},${f(y)}a${f(R)},${f(R)} 0 0 1 ${f(R)},${f(R)}v${f(loopDepth - 2 * R)}a${f(R)},${f(R)} 0 0 1 ${f(-R)},${f(R)}H${f(x + R)}a${f(R)},${f(R)} 0 0 1 ${f(-R)},${f(-R)}v${f(-(loopDepth - 2 * R))}a${f(R)},${f(R)} 0 0 1 ${f(R)},${f(-R)}`,
              theme,
            ),
          );
          // an arrowhead pointing back along the loop
          const midX = x + w / 2;
          const arrow = fs * 0.28;
          out.push(
            renderHead({ x: midX - arrow * 0.6, y: y + loopDepth }, Math.PI, 'open', theme.edge.ink, 1.6, arrow * 1.7),
          );
          if (expr.label) {
            out.push(
              `<text x="${f(midX)}" y="${f(y + loopDepth + labelH * 0.6)}" dominant-baseline="central" text-anchor="middle" font-size="${f(fs * 0.78)}" fill="${theme.node.sub}">${esc(expr.label)}</text>`,
            );
          }
          item.draw(x + R, y, out);
        },
      };
    }
    case 'group': {
      const item = build(expr.item, context);
      const pad = fs * 0.5;
      const labelH = fs * 1.1;
      const labelW = measure(expr.label, fs * 0.75, 400, false);
      const w = Math.max(item.w + 2 * pad, labelW + 2 * pad);
      return {
        w,
        up: item.up + pad + labelH,
        down: item.down + pad,
        draw(x, y, out) {
          const left = x + (w - item.w) / 2;
          const top = y - item.up - pad - labelH;
          out.push(
            `<rect x="${f(x)}" y="${f(top)}" width="${f(w)}" height="${f(labelH + item.up + item.down + 2 * pad)}" rx="${f(Math.min(theme.radius, pad))}" fill="none" stroke="${theme.group.stroke}" stroke-width="1.2" stroke-dasharray="4 3"/>`,
            `<text x="${f(x + pad)}" y="${f(top + labelH * 0.6)}" dominant-baseline="central" font-size="${f(fs * 0.75)}" fill="${theme.node.sub}" font-style="italic">${esc(expr.label)}</text>`,
            line(x, left, y, theme),
            line(left + item.w, x + w, y, theme),
          );
          item.draw(left, y, out);
        },
      };
    }
  }
}

/** elements in a row, joined by track */
function sequence(items: El[], gap: number, theme: Theme): El {
  const parts = items.filter((item) => item.w > 0);
  if (!parts.length) {
    return { w: 0, up: 0, down: 0, draw() {} };
  }
  if (parts.length === 1) {
    return parts[0];
  }
  return {
    w: parts.reduce((sum, part) => sum + part.w, 0) + gap * (parts.length - 1),
    up: Math.max(...parts.map((part) => part.up)),
    down: Math.max(...parts.map((part) => part.down)),
    draw(x, y, out) {
      let at = x;
      parts.forEach((part, i) => {
        if (i) {
          out.push(line(at, at + gap, y, theme));
          at += gap;
        }
        part.draw(at, y, out);
        at += part.w;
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
export function layoutRule(rule: Rule, context: DrawCtx, wrap: number): RuleBox {
  const { fs } = context;
  const { R, gap, vs } = dims(fs);
  const lead = fs * 1.2;
  const nameH = fs * 1.9;
  const expr = rule.expr;
  const parts = expr.k === 'seq' ? expr.items.map((item) => build(item, context)) : [build(expr, context)];
  // greedy rows: each as long as fits within `wrap`
  const rows: El[][] = [[]];
  let rowW = 0;
  for (const part of parts) {
    const row = rows[rows.length - 1];
    const add = (row.length ? gap : 0) + part.w;
    if (wrap > 0 && row.length && rowW + add > wrap) {
      rows.push([part]);
      rowW = part.w;
    } else {
      row.push(part);
      rowW += add;
    }
  }
  const rowEls = rows.map((row) => sequence(row, gap, context.theme));
  const ys: number[] = [];
  let y = nameH + Math.max(rowEls[0].up, fs * 0.6);
  rowEls.forEach((el, i) => {
    if (i) {
      const prev = rowEls[i - 1];
      y += prev.down + vs + Math.max(2 * R, el.up + vs) + 2 * R;
    }
    ys.push(y);
  });
  const last = rowEls[rowEls.length - 1];
  const multi = rowEls.length > 1;
  const w = lead + (multi ? 2 * R : 0) + Math.max(...rowEls.map((row) => row.w)) + (multi ? 2 * R : 0) + lead;
  return { rule, rows: rowEls, ys, w, h: ys[ys.length - 1] + Math.max(last.down, fs * 0.6) };
}

export function drawRule(ruleBox: RuleBox, x: number, y: number, context: DrawCtx, out: string[]): void {
  const { theme, fs } = context;
  const { R, vs } = dims(fs);
  const lead = fs * 1.2;
  const multi = ruleBox.rows.length > 1;
  const x0 = x + lead + (multi ? 2 * R : 0);
  out.push(
    `<text id="${esc(context.idPrefix + ruleAnchor(ruleBox.rule.name))}" x="${f(x)}" y="${f(y + fs * 0.75)}" dominant-baseline="central" font-size="${f(fs * 1.05)}" font-weight="700" fill="${theme.node.text}" xml:space="preserve">${esc(ruleBox.rule.name)}</text>`,
  );
  const mark = (mx: number, my: number) =>
    `<path d="M${f(mx)},${f(my - fs * 0.6)}V${f(my + fs * 0.6)}M${f(mx + fs * 0.3)},${f(my - fs * 0.6)}V${f(my + fs * 0.6)}" stroke="${theme.edge.ink}" stroke-width="1.8" stroke-linecap="round"/>`;
  ruleBox.rows.forEach((el, i) => {
    const trackY = y + ruleBox.ys[i];
    if (i === 0) {
      out.push(mark(x + fs * 0.1, trackY), line(x + fs * 0.4, x0, trackY, theme));
    }
    el.draw(x0, trackY, out);
    const end = x0 + el.w;
    if (i === ruleBox.rows.length - 1) {
      const endX = x + ruleBox.w - fs * 0.4;
      out.push(line(end, endX, trackY, theme), mark(endX, trackY));
      return;
    }
    // back under this row, to the start of the next
    const nextY = y + ruleBox.ys[i + 1];
    const back = trackY + el.down + vs + R;
    const right = x0 + Math.max(...ruleBox.rows.map((row) => row.w));
    out.push(
      track(
        `M${f(end)},${f(trackY)}H${f(right)}a${f(R)},${f(R)} 0 0 1 ${f(R)},${f(R)}V${f(back - R)}a${f(R)},${f(R)} 0 0 1 ${f(-R)},${f(R)}H${f(x0 - R)}a${f(R)},${f(R)} 0 0 0 ${f(-R)},${f(R)}V${f(nextY - R)}a${f(R)},${f(R)} 0 0 0 ${f(R)},${f(R)}H${f(x0)}`,
        theme,
      ),
    );
  });
}
