/**
 * `look: sketch` as geometry: every shape in a layer is redrawn as a path
 * whose points are pushed around by one smooth noise field. An SVG filter
 * would do the same in a line, but Safari rasterizes filtered content at 1x,
 * so a zoomed diagram turned blurry. Real geometry stays sharp at any zoom
 * and in every renderer.
 *
 * The field is a function of the point alone, in the layer's coordinates, so
 * lines that meet (an edge on a node border, two sides of a box) stay joined.
 */

interface Point {
  x: number;
  y: number;
}

/** a point of a flattened subpath; `corner` keeps a sharp turn sharp when smoothing */
interface Knot extends Point {
  corner: boolean;
}

interface Subpath {
  knots: Knot[];
  closed: boolean;
}

/** wobble strength in px either way, and the noise frequency (features ~55px apart) */
const AMPLITUDE = 2.5;
const FREQUENCY = 0.018;
/** straight runs are cut into pieces about this long, so they can bend */
const STEP = 20;
/** curves are flattened into pieces about this long before they wobble */
const CURVE_STEP = 10;

// ---------------------------------------------------------------- noise

/** a fixed permutation, so a diagram wobbles the same on every render */
const PERMUTATION = (() => {
  const values = Array.from({ length: 256 }, (_, index) => index);
  let seed = 7;
  for (let index = 255; index > 0; index--) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const other = seed % (index + 1);
    [values[index], values[other]] = [values[other], values[index]];
  }
  return [...values, ...values];
})();

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function gradient(hash: number, dx: number, dy: number) {
  switch (hash & 7) {
    case 0:
      return dx + dy;
    case 1:
      return dx - dy;
    case 2:
      return -dx + dy;
    case 3:
      return -dx - dy;
    case 4:
      return dx;
    case 5:
      return -dx;
    case 6:
      return dy;
    default:
      return -dy;
  }
}

/** 2D Perlin noise, roughly in [-1, 1] */
function perlin(x: number, y: number) {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  const fracX = x - cellX;
  const fracY = y - cellY;
  const ix = cellX & 255;
  const iy = cellY & 255;
  const corner = (offsetX: number, offsetY: number) =>
    gradient(PERMUTATION[PERMUTATION[ix + offsetX] + iy + offsetY], fracX - offsetX, fracY - offsetY);
  const blendX = fade(fracX);
  const top = corner(0, 0) + blendX * (corner(1, 0) - corner(0, 0));
  const bottom = corner(0, 1) + blendX * (corner(1, 1) - corner(0, 1));
  return top + fade(fracY) * (bottom - top);
}

/** where the field moves the point at (x, y) */
export function displace(x: number, y: number): Point {
  const u = x * FREQUENCY;
  const v = y * FREQUENCY;
  return {
    x: x + AMPLITUDE * perlin(u, v),
    // the second channel reads the same field far away, so it moves independently
    y: y + AMPLITUDE * perlin(u + 71.3, v + 37.9),
  };
}

// ---------------------------------------------------------------- flattening

/** cut the straight piece from `from` to `to` into steps of about `step` (the end included) */
function cut(from: Point, to: Point, step: number, corner: boolean, into: Knot[]) {
  const pieces = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / step));
  for (let piece = 1; piece <= pieces; piece++) {
    const t = piece / pieces;
    into.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, corner: corner && piece === pieces });
  }
}

/** points along a curve given as a function of t in [0, 1], about `CURVE_STEP` apart */
function sample(curve: (t: number) => Point, roughLength: number, into: Knot[]) {
  const pieces = Math.max(2, Math.ceil(roughLength / CURVE_STEP));
  for (let piece = 1; piece <= pieces; piece++) {
    const point = curve(piece / pieces);
    into.push({ x: point.x, y: point.y, corner: piece === pieces });
  }
}

function cubicAt(p0: Point, p1: Point, p2: Point, p3: Point) {
  return (t: number): Point => {
    const s = 1 - t;
    return {
      x: s * s * s * p0.x + 3 * s * s * t * p1.x + 3 * s * t * t * p2.x + t * t * t * p3.x,
      y: s * s * s * p0.y + 3 * s * s * t * p1.y + 3 * s * t * t * p2.y + t * t * t * p3.y,
    };
  };
}

function quadraticAt(p0: Point, p1: Point, p2: Point) {
  return (t: number): Point => {
    const s = 1 - t;
    return { x: s * s * p0.x + 2 * s * t * p1.x + t * t * p2.x, y: s * s * p0.y + 2 * s * t * p1.y + t * t * p2.y };
  };
}

const polylineLength = (points: Point[]) =>
  points
    .slice(1)
    .reduce((sum, point, index) => sum + Math.hypot(point.x - points[index].x, point.y - points[index].y), 0);

/** an SVG elliptical arc, from the endpoint form to points (SVG 1.1 F.6.5) */
function arc(
  from: Point,
  radiusX: number,
  radiusY: number,
  rotationDeg: number,
  largeArc: boolean,
  sweep: boolean,
  to: Point,
  into: Knot[],
) {
  if (!radiusX || !radiusY || (from.x === to.x && from.y === to.y)) {
    cut(from, to, STEP, true, into);
    return;
  }
  let rx = Math.abs(radiusX);
  let ry = Math.abs(radiusY);
  const phi = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const halfX = (from.x - to.x) / 2;
  const halfY = (from.y - to.y) / 2;
  const x1 = cos * halfX + sin * halfY;
  const y1 = -sin * halfX + cos * halfY;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const factor = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator));
  const centerX1 = (factor * rx * y1) / ry;
  const centerY1 = (-factor * ry * x1) / rx;
  const centerX = cos * centerX1 - sin * centerY1 + (from.x + to.x) / 2;
  const centerY = sin * centerX1 + cos * centerY1 + (from.y + to.y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
    return sign * Math.acos(Math.min(1, Math.max(-1, dot)));
  };
  const start = angle(1, 0, (x1 - centerX1) / rx, (y1 - centerY1) / ry);
  let delta = angle((x1 - centerX1) / rx, (y1 - centerY1) / ry, (-x1 - centerX1) / rx, (-y1 - centerY1) / ry);
  if (!sweep && delta > 0) {
    delta -= 2 * Math.PI;
  } else if (sweep && delta < 0) {
    delta += 2 * Math.PI;
  }
  sample(
    (t) => {
      const theta = start + delta * t;
      return {
        x: centerX + rx * Math.cos(theta) * cos - ry * Math.sin(theta) * sin,
        y: centerY + rx * Math.cos(theta) * sin + ry * Math.sin(theta) * cos,
      };
    },
    Math.abs(delta) * Math.max(rx, ry),
    into,
  );
  // the end lands exactly on `to`, so the next segment joins
  const last = into[into.length - 1];
  last.x = to.x;
  last.y = to.y;
}

/** the numbers and commands of path data; arc flags may be written without separators ("011") */
function tokenize(data: string) {
  const tokens: (string | number)[] = [];
  const numberPattern = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/y;
  let command = '';
  let argument = 0;
  let cursor = 0;
  while (cursor < data.length) {
    const char = data[cursor];
    if (/[\s,]/.test(char)) {
      cursor++;
    } else if (/[MmLlHhVvCcSsQqTtAaZz]/.test(char)) {
      command = char;
      argument = 0;
      tokens.push(char);
      cursor++;
    } else if ((command === 'A' || command === 'a') && (argument % 7 === 3 || argument % 7 === 4)) {
      // a flag is one character, 0 or 1
      tokens.push(char === '1' ? 1 : char === '0' ? 0 : Number.NaN);
      argument++;
      cursor++;
    } else {
      numberPattern.lastIndex = cursor;
      const match = numberPattern.exec(data);
      if (!match) {
        tokens.push(Number.NaN);
        break;
      }
      tokens.push(Number(match[0]));
      argument++;
      cursor = numberPattern.lastIndex;
    }
  }
  return tokens;
}

/** path data to flattened subpaths, or null when it cannot be read */
export function flattenPath(data: string): Subpath[] | null {
  const tokens = tokenize(data);
  const subpaths: Subpath[] = [];
  let knots: Knot[] = [];
  let current: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  // the last control point, for S and T
  let lastControl: Point | null = null;
  let lastCommand = '';
  let index = 0;
  let command = '';
  const finish = (closed: boolean) => {
    if (knots.length > 1) {
      subpaths.push({ knots, closed });
    }
    knots = [];
  };
  const take = () => {
    const value = tokens[index++];
    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new Error('path data');
    }
    return value;
  };
  try {
    while (index < tokens.length) {
      if (typeof tokens[index] === 'string') {
        command = tokens[index++] as string;
      } else if (!command || command === 'Z' || command === 'z') {
        return null;
      }
      const relative = command === command.toLowerCase();
      const base = relative ? current : { x: 0, y: 0 };
      const point = () => {
        const x = take();
        return { x: base.x + x, y: base.y + take() };
      };
      switch (command.toUpperCase()) {
        case 'M': {
          finish(false);
          current = point();
          start = current;
          knots.push({ ...current, corner: true });
          // further pairs are line-tos
          command = relative ? 'l' : 'L';
          lastControl = null;
          break;
        }
        case 'L': {
          const to = point();
          cut(current, to, STEP, true, knots);
          current = to;
          lastControl = null;
          break;
        }
        case 'H': {
          const to = { x: (relative ? current.x : 0) + take(), y: current.y };
          cut(current, to, STEP, true, knots);
          current = to;
          lastControl = null;
          break;
        }
        case 'V': {
          const to = { x: current.x, y: (relative ? current.y : 0) + take() };
          cut(current, to, STEP, true, knots);
          current = to;
          lastControl = null;
          break;
        }
        case 'C':
        case 'S': {
          const smooth = command.toUpperCase() === 'S';
          const first: Point = smooth
            ? lastControl && /[CcSs]/.test(lastCommand)
              ? { x: 2 * current.x - lastControl.x, y: 2 * current.y - lastControl.y }
              : current
            : point();
          const second = point();
          const to = point();
          sample(cubicAt(current, first, second, to), polylineLength([current, first, second, to]), knots);
          lastControl = second;
          current = to;
          break;
        }
        case 'Q':
        case 'T': {
          const smooth = command.toUpperCase() === 'T';
          const control: Point = smooth
            ? lastControl && /[QqTt]/.test(lastCommand)
              ? { x: 2 * current.x - lastControl.x, y: 2 * current.y - lastControl.y }
              : current
            : point();
          const to = point();
          sample(quadraticAt(current, control, to), polylineLength([current, control, to]), knots);
          lastControl = control;
          current = to;
          break;
        }
        case 'A': {
          const radiusX = take();
          const radiusY = take();
          const rotation = take();
          const largeArc = take() !== 0;
          const sweep = take() !== 0;
          const to = point();
          arc(current, radiusX, radiusY, rotation, largeArc, sweep, to, knots);
          current = to;
          lastControl = null;
          break;
        }
        case 'Z': {
          if (knots.length && (current.x !== start.x || current.y !== start.y)) {
            cut(current, start, STEP, true, knots);
          }
          // the closing point duplicates the first; the closed spline wraps instead
          if (knots.length > 1) {
            const first = knots[0];
            const last = knots[knots.length - 1];
            if (Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) {
              knots.pop();
            }
          }
          finish(true);
          current = start;
          knots.push({ ...current, corner: true });
          lastControl = null;
          break;
        }
        default:
          return null;
      }
      lastCommand = command;
    }
  } catch {
    return null;
  }
  finish(false);
  return subpaths;
}

// ---------------------------------------------------------------- shapes

const number = (attributes: Map<string, string>, name: string) => {
  const value = parseFloat(attributes.get(name) ?? '');
  return Number.isFinite(value) ? value : 0;
};

/** a rect, circle, ellipse, line, polyline or polygon as path data, or null when it draws nothing */
function shapeData(tag: string, attributes: Map<string, string>): string | null {
  const read = (name: string) => number(attributes, name);
  switch (tag) {
    case 'rect': {
      const [x, y, width, height] = [read('x'), read('y'), read('width'), read('height')];
      if (width <= 0 || height <= 0) {
        return null;
      }
      // a missing rx or ry takes the other's value; both stop at half the side
      const rxAttribute = attributes.has('rx') ? read('rx') : attributes.has('ry') ? read('ry') : 0;
      const ryAttribute = attributes.has('ry') ? read('ry') : rxAttribute;
      const rx = Math.min(Math.max(rxAttribute, 0), width / 2);
      const ry = Math.min(Math.max(ryAttribute, 0), height / 2);
      if (!rx || !ry) {
        return `M${x} ${y}H${x + width}V${y + height}H${x}Z`;
      }
      return (
        `M${x + rx} ${y}H${x + width - rx}A${rx} ${ry} 0 0 1 ${x + width} ${y + ry}` +
        `V${y + height - ry}A${rx} ${ry} 0 0 1 ${x + width - rx} ${y + height}` +
        `H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + height - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
      );
    }
    case 'circle':
    case 'ellipse': {
      const [cx, cy] = [read('cx'), read('cy')];
      const rx = tag === 'circle' ? read('r') : read('rx');
      const ry = tag === 'circle' ? read('r') : read('ry');
      if (rx <= 0 || ry <= 0) {
        return null;
      }
      return `M${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}Z`;
    }
    case 'line':
      return `M${read('x1')} ${read('y1')}L${read('x2')} ${read('y2')}`;
    case 'polyline':
    case 'polygon': {
      const values = (attributes.get('points') ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (values.length < 4 || values.some(Number.isNaN)) {
        return null;
      }
      const pairs: string[] = [];
      for (let index = 0; index + 1 < values.length; index += 2) {
        pairs.push(`${values[index]} ${values[index + 1]}`);
      }
      return `M${pairs.join('L')}${tag === 'polygon' ? 'Z' : ''}`;
    }
    default:
      return attributes.get('d') ?? null;
  }
}

const round = (value: number) => (Math.round(value * 10) / 10).toString();

/**
 * Displaced subpaths as smooth path data: a cubic Catmull-Rom spline through
 * the moved points, with one-sided tangents at corners so they stay corners.
 * `offset` places the subpaths in the layer, so the field is read where they
 * are drawn.
 */
function wobbledData(subpaths: Subpath[], offset: Point) {
  let data = '';
  for (const { knots, closed } of subpaths) {
    const moved = knots.map((knot) => {
      const shifted = displace(knot.x + offset.x, knot.y + offset.y);
      return { x: shifted.x - offset.x, y: shifted.y - offset.y, corner: knot.corner };
    });
    const count = moved.length;
    const at = (index: number) => moved[closed ? (index + count) % count : Math.min(Math.max(index, 0), count - 1)];
    const isEnd = (index: number) => !closed && (index <= 0 || index >= count - 1);
    // the tangent leaving point `index` (side 1) or arriving at it (side -1)
    const tangent = (index: number, side: 1 | -1) => {
      const here = at(index);
      if (here.corner || isEnd(index)) {
        const other = at(index + side);
        return { x: (other.x - here.x) * side, y: (other.y - here.y) * side };
      }
      const next = at(index + 1);
      const previous = at(index - 1);
      return { x: (next.x - previous.x) / 2, y: (next.y - previous.y) / 2 };
    };
    data += `M${round(moved[0].x)} ${round(moved[0].y)}`;
    const segments = closed ? count : count - 1;
    for (let index = 0; index < segments; index++) {
      const from = at(index);
      const to = at(index + 1);
      const leave = tangent(index, 1);
      const arrive = tangent(index + 1, -1);
      data +=
        `C${round(from.x + leave.x / 3)} ${round(from.y + leave.y / 3)} ` +
        `${round(to.x - arrive.x / 3)} ${round(to.y - arrive.y / 3)} ${round(to.x)} ${round(to.y)}`;
    }
    if (closed) {
      data += 'Z';
    }
  }
  return data;
}

// ---------------------------------------------------------------- layers

const ATTRIBUTE = /\s([\w:-]+)\s*=\s*"([^"]*)"/g;
/** geometry attributes that the path data replaces */
const GEOMETRY = new Set([
  'x',
  'y',
  'width',
  'height',
  'rx',
  'ry',
  'cx',
  'cy',
  'r',
  'x1',
  'y1',
  'x2',
  'y2',
  'points',
  'd',
]);

/**
 * What a layer's scan meets: 1 a shape (tag in 2, attributes in 3, the rest
 * of the element in 4), 5 a part left as it is (definitions, text, embedded
 * HTML, images), 7 a group opening (attributes in 8), 9 a group closing.
 */
const SCAN = new RegExp(
  [
    String.raw`(<(rect|path|line|polyline|polygon|circle|ellipse)\b([^>]*?)(\/>|>[\s\S]*?<\/\2>))`,
    String.raw`(<(defs|clipPath|mask|marker|pattern|symbol|linearGradient|radialGradient|filter|style|text|foreignObject|title|desc)\b[\s\S]*?<\/\6>)`,
    String.raw`(<(?:g|a|svg)\b([^>]*)>)`,
    String.raw`(<\/(?:g|a|svg)>)`,
  ].join('|'),
  'g',
);

/** the offset of a `translate(...)` transform; others are read in their own coordinates */
function translation(attributes: string): Point {
  const transform = attributes.match(
    /\stransform\s*=\s*"\s*translate\(\s*([-+.\deE]+)(?:[\s,]+([-+.\deE]+))?\s*\)\s*"/,
  );
  return transform ? { x: Number(transform[1]) || 0, y: Number(transform[2]) || 0 } : { x: 0, y: 0 };
}

/** one shape element redrawn as a wobbled path; left alone when it cannot be read */
function wobbleShape(element: string, tag: string, attributeText: string, rest: string, offset: Point) {
  const attributes = new Map<string, string>();
  for (const [, name, value] of attributeText.matchAll(ATTRIBUTE)) {
    attributes.set(name, value);
  }
  const own = translation(attributeText);
  const data = shapeData(tag, attributes);
  const subpaths = data ? flattenPath(data) : null;
  if (!subpaths?.length) {
    return element;
  }
  const kept = [...attributeText.matchAll(ATTRIBUTE)]
    .filter(([, name]) => !GEOMETRY.has(name))
    .map(([, name, value]) => ` ${name}="${value}"`)
    .join('');
  const pathData = wobbledData(subpaths, { x: offset.x + own.x, y: offset.y + own.y });
  const body = rest === '/>' ? '/>' : rest.replace(new RegExp(`</${tag}>$`), '</path>');
  return `<path d="${pathData}"${kept}${body}`;
}

/** a layer's markup with every shape wobbled in place; text, images and definitions stay as they are */
export function sketchMarkup(body: string): string {
  const offsets: Point[] = [{ x: 0, y: 0 }];
  return body.replace(SCAN, (element, shape, tag, attributeText, rest, kept, _keptTag, opening, openingAttributes) => {
    const offset = offsets[offsets.length - 1];
    if (shape) {
      return wobbleShape(element, tag, attributeText, rest, offset);
    }
    if (kept) {
      return element;
    }
    if (opening) {
      if (!element.endsWith('/>')) {
        const own = translation(openingAttributes);
        offsets.push({ x: offset.x + own.x, y: offset.y + own.y });
      }
      return element;
    }
    if (offsets.length > 1) {
      offsets.pop();
    }
    return element;
  });
}
