/**
 * Checks a rendered SVG for text that does not fit: text running past the box
 * drawn around it, past the canvas, or over other text. Every layout sizes its
 * boxes from a width estimate, so this reads the SVG back with the same
 * estimate and reports where the drawing disagrees with it. It is a lint: a
 * finding is a warning on the line of the node, edge, group or panel the text
 * belongs to.
 */
import { unesc } from './inline.ts';
import { approxMeasure, FALLBACK_SLACK, isMonoFamily } from './measure.ts';
import type { Box, Diagnostic, Diagram } from './types.ts';

/** px a text may cross a box edge before it counts: antialiasing, rounding */
const TOLERANCE = 1;
/** the widest arc a box's corner may have */
const CORNER_RADIUS = 24;
/** how much of the smaller text box two texts must share to overlap */
const OVERLAP_SHARE = 0.3;
/** findings past this many are left out */
const MAX_FINDINGS = 20;
/** containers whose drawn content is not laid out by yuhwa */
const SKIPPED = new Set(['defs', 'marker', 'pattern', 'clipPath', 'mask', 'symbol', 'title', 'desc', 'foreignObject']);

interface Owner {
  kind: 'node' | 'group' | 'edge' | 'panel';
  id: string;
}

interface Scope {
  tag: string;
  dx: number;
  dy: number;
  skip: boolean;
  owner?: Owner;
}

interface Run {
  text: string;
  size: number;
  weight: number;
  mono: boolean;
}

interface DrawnText {
  content: string;
  box: Box;
  /** a point on the text's first ink, used to find the box it sits in */
  inkX: number;
  baseline: number;
  owner?: Owner;
}

const ATTR = /([a-zA-Z:-]+)="([^"]*)"/g;
const TAG = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;

const attrsOf = (source: string): Record<string, string> => {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(ATTR)) {
    attrs[match[1]] = unesc(match[2]);
  }
  return attrs;
};

const number = (value: string | undefined, fallback = 0): number => {
  const parsed = value === undefined ? NaN : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const isMono = (family: string | undefined): boolean | undefined =>
  family === undefined ? undefined : isMonoFamily(family);

/** a `translate(x, y)` transform as an offset; null for any other transform */
function translation(transform: string | undefined): { x: number; y: number } | null {
  if (!transform) {
    return { x: 0, y: 0 };
  }
  const match = /^\s*translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)\s*$/.exec(transform);
  return match ? { x: Number(match[1]), y: Number(match[2] ?? 0) } : null;
}

const hidden = (attrs: Record<string, string>): boolean =>
  attrs.display === 'none' || attrs.visibility === 'hidden' || attrs.opacity === '0' || 'clip-path' in attrs;

/**
 * The bounds of a closed path drawn only with absolute lines and small arcs,
 * such as a node's rounded rectangle, else undefined. An arc counts by its end
 * point, which is right only for a corner: wider arcs and curves (a pie slice)
 * leave the path out.
 */
function pathBounds(d: string): Box | undefined {
  if (!/z\s*$/i.test(d) || /[a-y]|[CSQT]/.test(d.replace(/e-?\d/gi, ''))) {
    return undefined;
  }
  const xs: number[] = [];
  const ys: number[] = [];
  let x = 0;
  let y = 0;
  for (const [, command, rawArgs] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/g)) {
    const values = rawArgs
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (command === 'H') {
      x = values[values.length - 1];
    } else if (command === 'V') {
      y = values[values.length - 1];
    } else if (command === 'A' && Math.max(values[0], values[1]) > CORNER_RADIUS) {
      return undefined;
    } else if (command !== 'Z' && values.length >= 2) {
      x = values[values.length - 2];
      y = values[values.length - 1];
    } else {
      continue;
    }
    xs.push(x);
    ys.push(y);
  }
  if (xs.length < 3 || ![...xs, ...ys].every(Number.isFinite)) {
    return undefined;
  }
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top };
}

/** a rect that shows: filled or outlined */
const visibleRect = (attrs: Record<string, string>): boolean => {
  const filled =
    attrs.fill !== undefined && attrs.fill !== 'none' && attrs.fill !== 'transparent' && attrs['fill-opacity'] !== '0';
  const stroked = attrs.stroke !== undefined && attrs.stroke !== 'none' && attrs.stroke !== 'transparent';
  return (filled || stroked) && !hidden(attrs);
};

const ownerOf = (attrs: Record<string, string>): Owner | undefined => {
  if (attrs['data-node']) {
    return { kind: 'node', id: attrs['data-node'] };
  }
  if (attrs['data-group']) {
    return { kind: 'group', id: attrs['data-group'] };
  }
  if (attrs['data-panel']) {
    return { kind: 'panel', id: attrs['data-panel'] };
  }
  const edge = attrs['data-edge'] ?? attrs['data-edge-label'];
  return edge ? { kind: 'edge', id: edge } : undefined;
};

interface DrawnRect extends Box {
  /** rounded or stroked: a card, pill or bar, not a plain backdrop fill */
  framed: boolean;
}

interface TextLine {
  x: number;
  y: number;
  runs: Run[];
}

interface OpenText {
  attrs: Record<string, string>;
  scope: Scope;
  lines: TextLine[];
  /** the attrs of the tspans around the current run, innermost last */
  styles: Record<string, string>[];
  /** inside a `<title>` tooltip, which draws nothing */
  inTitle: boolean;
}

/** the boxes and texts an SVG draws, in canvas coordinates */
function read(svg: string): { rects: DrawnRect[]; texts: DrawnText[]; canvas?: Box } {
  const rects: DrawnRect[] = [];
  const texts: DrawnText[] = [];
  let canvas: Box | undefined;
  let rootMono = false;
  const stack: Scope[] = [{ tag: '', dx: 0, dy: 0, skip: false }];
  let open: OpenText | null = null;

  for (const match of svg.matchAll(TAG)) {
    const [, closing, tag, rawAttrs = '', selfClosing, content] = match;
    const scope = stack[stack.length - 1];
    if (content !== undefined) {
      if (open && !open.inTitle) {
        const style = Object.assign({}, open.attrs, ...open.styles);
        open.lines[open.lines.length - 1].runs.push({
          text: unesc(content),
          size: number(style['font-size'], 14),
          weight: number(style['font-weight'], 400),
          mono: isMono(style['font-family']) ?? rootMono,
        });
      }
      continue;
    }
    if (closing) {
      if (tag === 'title' && open) {
        open.inTitle = false;
        continue;
      }
      if (tag === 'tspan' && open) {
        open.styles.pop();
      } else if (tag === 'text' && open) {
        if (!open.scope.skip && !hidden(open.attrs)) {
          for (const line of open.lines) {
            const drawn = measureLine(open.attrs, open.scope, line);
            if (drawn) {
              texts.push(drawn);
            }
          }
        }
        open = null;
      }
      if (tag !== 'tspan' && tag !== 'text' && stack.length > 1 && stack[stack.length - 1].tag === tag) {
        stack.pop();
      }
      continue;
    }
    const attrs = attrsOf(rawAttrs);
    if (tag === 'svg' && !canvas) {
      const view = (attrs.viewBox ?? '').split(/[\s,]+/).map(Number);
      if (view.length === 4 && view.every(Number.isFinite)) {
        canvas = { x: view[0], y: view[1], w: view[2], h: view[3] };
      }
      rootMono = isMono(attrs['font-family']) ?? false;
    }
    if (tag === 'text') {
      const x = number(attrs.x);
      open = selfClosing
        ? null
        : { attrs, scope, lines: [{ x, y: number(attrs.y) + number(attrs.dy), runs: [] }], styles: [], inTitle: false };
      continue;
    }
    if (tag === 'title' && open) {
      open.inTitle = !selfClosing;
      continue;
    }
    if (tag === 'tspan' && open) {
      const current = open.lines[open.lines.length - 1];
      if (attrs.x !== undefined || attrs.y !== undefined || attrs.dy !== undefined) {
        const y = (attrs.y !== undefined ? number(attrs.y) : current.y) + number(attrs.dy);
        const line = { x: attrs.x !== undefined ? number(attrs.x) : current.x, y, runs: [] };
        if (current.runs.length) {
          open.lines.push(line);
        } else {
          open.lines[open.lines.length - 1] = line;
        }
      }
      if (!selfClosing) {
        open.styles.push(attrs);
      }
      continue;
    }
    if (tag === 'rect' && !scope.skip && visibleRect(attrs)) {
      const offset = translation(attrs.transform);
      const width = number(attrs.width);
      const height = number(attrs.height);
      if (offset && width > 0 && height > 0) {
        rects.push({
          x: number(attrs.x) + scope.dx + offset.x,
          y: number(attrs.y) + scope.dy + offset.y,
          w: width,
          h: height,
          framed: number(attrs.rx) > 0 || (attrs.stroke !== undefined && attrs.stroke !== 'none'),
        });
      }
    }
    if (tag === 'path' && !scope.skip && visibleRect(attrs)) {
      const offset = translation(attrs.transform);
      const bounds = offset && pathBounds(attrs.d ?? '');
      if (offset && bounds && bounds.w > 0 && bounds.h > 0) {
        rects.push({ ...bounds, x: bounds.x + scope.dx + offset.x, y: bounds.y + scope.dy + offset.y, framed: true });
      }
    }
    if (!selfClosing) {
      const offset = translation(attrs.transform);
      stack.push({
        tag,
        dx: scope.dx + (offset?.x ?? 0),
        dy: scope.dy + (offset?.y ?? 0),
        skip: scope.skip || !offset || SKIPPED.has(tag) || hidden(attrs),
        owner: ownerOf(attrs) ?? scope.owner,
      });
    }
  }
  return { rects, texts, canvas };
}

/** where one line of a `<text>` element puts its ink, by the width estimate */
function measureLine(attrs: Record<string, string>, scope: Scope, line: TextLine): DrawnText | null {
  const content = line.runs.map((run) => run.text).join('');
  if (!content.trim() || attrs.transform || /\s/.test((attrs.x ?? '').trim()) || attrs.textLength) {
    return null;
  }
  const spacing = number(attrs['letter-spacing']);
  const anchor = attrs['text-anchor'] ?? 'start';
  // start-anchored text puts all of the estimate's error on its right edge (see `startMeasure`)
  // (monospace widths are predictable, so it gets none)
  const slack = anchor === 'start' ? FALLBACK_SLACK : 1;
  const width = line.runs.reduce(
    (sum, run) =>
      sum +
      approxMeasure(run.text, run.size, run.weight, run.mono) * (run.mono ? 1 : slack) +
      spacing * [...run.text].length,
    0,
  );
  const size = Math.max(...line.runs.map((run) => run.size));
  const x = line.x + scope.dx;
  const left = anchor === 'middle' ? x - width / 2 : anchor === 'end' ? x - width : x;
  const baseline = line.y + scope.dy;
  const central = attrs['dominant-baseline'] === 'central' || attrs['dominant-baseline'] === 'middle';
  const top = central ? baseline - size / 2 : baseline - size * 0.8;
  // a point just inside the first glyph, so text that starts at a chip's edge is not taken as inside it
  const inkX = anchor === 'middle' ? x : anchor === 'end' ? x - Math.min(2, width / 2) : x + Math.min(2, width / 2);
  return { content, box: { x: left, y: top, w: width, h: size }, inkX, baseline, owner: scope.owner };
}

const contains = (outer: Box, x: number, y: number): boolean =>
  x > outer.x && x < outer.x + outer.w && y >= outer.y && y <= outer.y + outer.h;

/**
 * The smallest drawn box around a text's first ink, else undefined (the
 * canvas). A plain fill counts only as a row band about the text's height:
 * taller ones are backdrops (quadrants, areas) that labels may cross. A box
 * drawn over a wider one of the same span (a bar's progress fill) gives way
 * to the wider one.
 */
function containerOf(text: DrawnText, rects: DrawnRect[]): Box | undefined {
  const middleY = text.box.y + text.box.h / 2;
  const holds = (rect: DrawnRect) =>
    rect.h + TOLERANCE >= text.box.h * 0.8 &&
    (rect.framed || rect.h <= text.box.h * 3) &&
    contains(rect, text.inkX, middleY);
  let best: DrawnRect | undefined;
  for (const rect of rects) {
    if (holds(rect) && (!best || rect.w * rect.h < best.w * best.h)) {
      best = rect;
    }
  }
  for (const rect of rects) {
    const sameSpan = best && Math.abs(rect.y - best.y) < TOLERANCE && Math.abs(rect.h - best.h) < TOLERANCE;
    if (
      best &&
      sameSpan &&
      rect.w > best.w &&
      rect.x <= best.x + TOLERANCE &&
      rect.x + rect.w + TOLERANCE >= best.x + best.w
    ) {
      best = rect;
    }
  }
  return best;
}

const shared = (first: Box, second: Box): number =>
  Math.max(0, Math.min(first.x + first.w, second.x + second.w) - Math.max(first.x, second.x)) *
  Math.max(0, Math.min(first.y + first.h, second.y + second.h) - Math.max(first.y, second.y));

const quoted = (text: string): string => `"${text.length > 32 ? text.slice(0, 31).trimEnd() + '…' : text}"`;

/** the 1-based source line the owning statement sits on */
function lineOf(owner: Owner | undefined, diagram: Diagram, content = ''): number {
  if (!owner) {
    return 1;
  }
  const panel = owner.kind === 'panel' ? diagram.panels.find((candidate) => candidate.id === owner.id) : undefined;
  // a panel's text points at the body line that holds it, when there is one
  const bodyLine = panel?.bodyAt !== undefined && content ? panel.body.findIndex((line) => line.includes(content)) : -1;
  if (panel?.bodyAt !== undefined && bodyLine >= 0) {
    return panel.bodyAt + bodyLine + 1;
  }
  const zeroBased =
    owner.kind === 'node'
      ? diagram.nodes.get(owner.id)?.ref?.line
      : owner.kind === 'group'
        ? diagram.groups.get(owner.id)?.ref?.line
        : owner.kind === 'edge'
          ? diagram.edges.find((edge) => edge.key === owner.id)?.ref?.line
          : diagram.panels.find((panel) => panel.id === owner.id)?.lines?.[0];
  return (zeroBased ?? 0) + 1;
}

const describe = (owner: Owner | undefined): string => (owner ? `${owner.kind} ${owner.id}` : 'the diagram');

/** what to change when an owner's text runs past its box */
const OVERFLOW_FIX: Record<Owner['kind'], string> = {
  node: 'shorten the label, wrap it with \\n or widen the node with [width: …]',
  group: 'shorten the label or widen the group with [width: …]',
  edge: 'shorten the label, or give the edge room with [length: 2] after its colon',
  panel:
    'shorten the text or widen the panel with [width: …]; `yuhwa guide <kind>` lists the options that hide or move its notes',
};

/**
 * Text in a rendered diagram that runs past its box or the canvas, or covers
 * other text, as warnings (`overflow`, `overlap`). Widths are estimated, so a
 * finding means the drawing is off by the estimate the layout itself used.
 */
export function checkFit(svg: string, diagram: Diagram): Diagnostic[] {
  const { rects, texts, canvas } = read(svg);
  const found: Diagnostic[] = [];
  const add = (owner: Owner | undefined, code: 'overflow' | 'overlap', message: string, content: string) => {
    if (found.length < MAX_FINDINGS) {
      found.push({ line: lineOf(owner, diagram, content), message, severity: 'warning', code });
    }
  };
  const boxes = rects.filter((rect) => !canvas || rect.w < canvas.w || rect.h < canvas.h);
  for (const text of texts) {
    if (found.length >= MAX_FINDINGS) {
      return found;
    }
    const container = containerOf(text, boxes) ?? canvas;
    if (!container) {
      continue;
    }
    const past = Math.max(container.x - text.box.x, text.box.x + text.box.w - (container.x + container.w));
    if (past > TOLERANCE) {
      const where = container === canvas ? 'the canvas' : 'its box';
      add(
        text.owner,
        'overflow',
        `${describe(text.owner)}: text ${quoted(text.content)} runs ${Math.ceil(past)}px past ${where}: ${text.owner ? OVERFLOW_FIX[text.owner.kind] : 'shorten it'}`,
        text.content,
      );
    }
  }
  for (let first = 0; first < texts.length && found.length < MAX_FINDINGS; first++) {
    for (let second = first + 1; second < texts.length; second++) {
      const [one, other] = [texts[first], texts[second]];
      const overlap = shared(one.box, other.box);
      const smaller = Math.min(one.box.w * one.box.h, other.box.w * other.box.h);
      const sameSpot = one.content === other.content && Math.abs(one.box.x - other.box.x) < TOLERANCE;
      // runs of one line sit side by side by construction; where they touch is estimate error
      const sameLine =
        describe(one.owner) === describe(other.owner) && Math.abs(one.baseline - other.baseline) < TOLERANCE;
      if (smaller > 0 && !sameSpot && !sameLine && overlap / smaller > OVERLAP_SHARE) {
        add(
          one.owner,
          'overlap',
          `${describe(one.owner)}: text ${quoted(one.content)} covers ${quoted(other.content)}`,
          one.content,
        );
      }
    }
  }
  return found;
}
