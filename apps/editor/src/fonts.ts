// Which font the editor really shows for a font stack, and which fonts to suggest.
import { fontFamilies, isGenericFont } from 'yuhwa';

/** the font keywords first, then common fonts that ship with macOS, Windows or Linux */
export const FONT_SUGGESTIONS: string[] = [
  'sans',
  'serif',
  'mono',
  'Inter',
  'Helvetica',
  'Arial',
  'Verdana',
  'Segoe UI',
  'Roboto',
  'Ubuntu',
  'Georgia',
  'Times New Roman',
  'Palatino',
  'Cambria',
  'Menlo',
  'Consolas',
  'Courier New',
  'JetBrains Mono',
  'Fira Code',
];

let measureContext: CanvasRenderingContext2D | null | undefined;
// probes run on every inspector rebuild: keep the answers until a web font loads
const probed = new Map<string, boolean>();
globalThis.document?.fonts?.addEventListener('loadingdone', () => probed.clear());
/** whether the browser can draw `family`: an installed font or a loaded web font */
export function available(family: string): boolean {
  if (isGenericFont(family)) {
    return true;
  }
  measureContext ??= document.createElement('canvas').getContext('2d');
  if (!measureContext) {
    return true;
  }
  const known = probed.get(family);
  if (known !== undefined) {
    return known;
  }
  const context = measureContext;
  const width = (font: string) => ((context.font = `72px ${font}`), context.measureText('mmmwwwiiilllQ@&10').width);
  const quoted = JSON.stringify(family);
  // a missing font falls through to the base, so every width stays the same
  const drawable = ['monospace', 'serif', 'sans-serif'].some((base) => width(`${quoted}, ${base}`) !== width(base));
  probed.set(family, drawable);
  return drawable;
}

/** the first family of the stack the browser can draw, and the ones it skipped */
export function shownFont(
  stack: string,
  has: (family: string) => boolean = available,
): { shown: string; missing: string[] } {
  const missing: string[] = [];
  for (const family of fontFamilies(stack)) {
    if (has(family)) {
      const generic = family === 'system-ui' ? 'the system font' : `the system ${family.replace(/^ui-/, '')} font`;
      return { shown: isGenericFont(family) ? generic : family, missing };
    }
    missing.push(family);
  }
  return { shown: 'the browser default', missing };
}
