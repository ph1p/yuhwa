export const SANS: string =
  "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const MONO: string = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
export const SERIF: string = "ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif";

export const FONT_KEYWORDS: Record<string, string> = { sans: SANS, serif: SERIF, mono: MONO };
const GENERIC_FONT =
  /^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-(serif|sans-serif|monospace|rounded))$/i;

/** whether `family` is a CSS generic family such as `serif` or `system-ui` */
export const isGenericFont = (family: string): boolean => GENERIC_FONT.test(family);

/** the family names of a CSS font stack, unquoted */
export const fontFamilies = (stack: string): string[] =>
  stack
    .split(',')
    .map((family) => family.trim().replace(/^(['"])(.*)\1$/, '$2'))
    .filter(Boolean);

/** a CSS font stack, and whether its first font is monospace */
export interface FontStack {
  font: string;
  mono: boolean;
}

/**
 * a font setting as a CSS font stack: a family name or a fallback list such
 * as `Lora, Georgia, serif`. `sans`, `serif` and `mono` expand to their
 * stacks; a list that ends without a generic family gets one that matches
 * the first font
 */
export function fontStack(font: string): FontStack {
  const names = font
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const first = fontFamilies(font)[0] ?? 'sans';
  const mono = first === 'mono' || /mono|code|courier/i.test(first);
  // a keyword's stack may repeat fonts the list already names: keep the first of each
  const stack = [
    ...new Set(names.flatMap((name) => (FONT_KEYWORDS[name] ?? name).split(',').map((part) => part.trim()))),
  ];
  const last = names.at(-1) ?? '';
  if (!FONT_KEYWORDS[last] && !isGenericFont(last)) {
    stack.push(mono ? 'ui-monospace, monospace' : 'ui-sans-serif, system-ui, sans-serif');
  }
  return { font: stack.join(', '), mono };
}

/**
 * An element's or a span's `font` as a stack: `sans`, `serif`, `mono` or font
 * names. Undefined when unset, or when it holds more than names, quotes and commas.
 */
export function textFamily(value: string | undefined): FontStack | undefined {
  if (!value || !/^[\w\s'",.-]+$/.test(value)) {
    return undefined;
  }
  let stack = FAMILIES.get(value);
  if (!stack) {
    FAMILIES.set(value, (stack = fontStack(value)));
  }
  return stack;
}
// a diagram uses a handful of font values; each is read once per element per render
const FAMILIES = new Map<string, FontStack>();
