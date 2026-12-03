import { MONO } from './theme.ts';

export type Measure = (text: string, fontSize: number, weight: number, mono: boolean) => number;

const NARROW = new Set('iljtfr.,;:\'!|()[]{} "`'.split(''));
const WIDE = new Set('mwMW@%'.split(''));

/** Font-independent width estimate, tuned for Inter / system UI fonts. */
export const approxMeasure: Measure = (text, fontSize, weight, mono) => {
  if (mono) {
    return [...text].length * fontSize * 0.6;
  }
  let w = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp > 0x2000) {
      w += cp > 0x1f000 ? 1.2 : 1.0;
    } else if (NARROW.has(ch)) {
      w += 0.3;
    } else if (WIDE.has(ch)) {
      w += 0.86;
    } else if (ch >= 'A' && ch <= 'Z') {
      w += 0.66;
    } else if (ch >= '0' && ch <= '9') {
      w += 0.58;
    } else {
      w += 0.54;
    }
  }
  return w * fontSize * (weight >= 600 ? 1.05 : 1);
};

/**
 * how much wider than `approxMeasure` a fallback font may run: the estimate is
 * tuned for Inter, but an SVG shown as `<img>` cannot load web fonts and falls
 * back to a system face up to ~8% wider
 */
export const FALLBACK_SLACK = 1.08;

/**
 * the measure for start-anchored text that sizes its own box (a list, a card,
 * the title frame): all of the estimate's error lands on the right edge there,
 * so with the approximation it reserves the fallback font's extra width. A real
 * measure (canvas, a loaded font) is returned unchanged.
 */
export function startMeasure(measure: Measure): Measure {
  return measure === approxMeasure
    ? (text, fontSize, weight, mono) => approxMeasure(text, fontSize, weight, mono) * FALLBACK_SLACK
    : measure;
}

let canvasCtx: CanvasRenderingContext2D | null | undefined;

/** Accurate measurement using a canvas when running in a browser. */
export function canvasMeasure(fontFamily: string): Measure {
  return (text, fontSize, weight, mono) => {
    if (canvasCtx === undefined) {
      try {
        canvasCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
      } catch {
        canvasCtx = null;
      }
    }
    if (!canvasCtx) {
      return approxMeasure(text, fontSize, weight, mono);
    }
    // card bodies are always set in a monospace face, whatever the theme font
    const family = mono && !/mono|courier|consolas|menlo/i.test(fontFamily) ? MONO : fontFamily;
    canvasCtx.font = `${weight} ${fontSize}px ${family}`;
    return canvasCtx.measureText(text).width;
  };
}
