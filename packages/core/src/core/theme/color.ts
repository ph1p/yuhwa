export const HEX_RE: RegExp = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** CSS named colors, as `name` + 6 hex digits, joined */
const NAMED = new Map(
  (
    'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 ' +
    'black 000000 blanchedalmond ffebcd blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 ' +
    'chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c ' +
    'darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkkhaki bdb76b ' +
    'darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a ' +
    'darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 ' +
    'deeppink ff1493 deepskyblue 00bfff dimgray 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 ' +
    'forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 ' +
    'greenyellow adff2f honeydew f0fff0 hotpink ff69b4 indianred cd5c5c ivory fffff0 khaki f0e68c lavender e6e6fa ' +
    'lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff ' +
    'lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightpink ffb6c1 lightsalmon ffa07a ' +
    'lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightsteelblue b0c4de lightyellow ffffe0 ' +
    'limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd ' +
    'mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a ' +
    'mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 ' +
    'moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orangered ff4500 ' +
    'orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 ' +
    'peachpuff ffdab9 peru cd853f plum dda0dd powderblue b0e0e6 rebeccapurple 663399 rosybrown bc8f8f ' +
    'royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee ' +
    'sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 snow fffafa springgreen 00ff7f ' +
    'steelblue 4682b4 tan d2b48c thistle d8bfd8 tomato ff6347 turquoise 40e0d0 wheat f5deb3 white ffffff ' +
    'whitesmoke f5f5f5 yellowgreen 9acd32'
  )
    .match(/\S+ \S+/g)!
    .map((pair) => pair.split(' ') as [string, string]),
);

const hex2 = (value: number) =>
  Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, '0');

/** `rgb()` / `hsl()` channel: a number, a percentage of `max`, or an angle */
const channel = (value: string, max: number) =>
  value.endsWith('%') ? (parseFloat(value) / 100) * max : parseFloat(value);

/**
 * Any CSS color this library can mix, as `#rrggbb`: `#rgb`, `#rgba`,
 * `#rrggbb(aa)`, `rgb()`/`rgba()`, `hsl()`/`hsla()` (comma or space syntax)
 * and the CSS color names. Color names are not CSS colors: see `isColor`.
 */
export function cssHex(value: string): string | undefined {
  const color = value.trim().toLowerCase();
  const digits = color.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)?.[1];
  if (digits) {
    return (
      '#' +
      (digits.length <= 4
        ? digits
            .slice(0, 3)
            .split('')
            .map((digit) => digit + digit)
            .join('')
        : digits.slice(0, 6))
    );
  }
  const func = color.match(/^(rgba?|hsla?)\(\s*([^)]*)\)$/);
  if (func) {
    const args = func[2].split(/\s*[,/]\s*|\s+/).filter(Boolean);
    if (args.length < 3 || args.slice(0, 3).some((arg) => !Number.isFinite(parseFloat(arg)))) {
      return undefined;
    }
    if (func[1].startsWith('rgb')) {
      return (
        '#' +
        args
          .slice(0, 3)
          .map((arg) => hex2(channel(arg, 255)))
          .join('')
      );
    }
    const hue = (((parseFloat(args[0]) % 360) + 360) % 360) / 360;
    const sat = Math.min(1, channel(args[1], 1) / (args[1].endsWith('%') ? 1 : 100));
    const lig = Math.min(1, channel(args[2], 1) / (args[2].endsWith('%') ? 1 : 100));
    const upper = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    const lower = 2 * lig - upper;
    const hueToChannel = (offset: number) => {
      offset = (offset + 1) % 1;
      return offset < 1 / 6
        ? lower + (upper - lower) * 6 * offset
        : offset < 1 / 2
          ? upper
          : offset < 2 / 3
            ? lower + (upper - lower) * (2 / 3 - offset) * 6
            : lower;
    };
    return '#' + [hue + 1 / 3, hue, hue - 1 / 3].map((shifted) => hex2(hueToChannel(shifted) * 255)).join('');
  }
  const named = NAMED.get(color);
  return named ? '#' + named : undefined;
}

const rgb = (hex: string) => {
  const digits =
    hex.length === 4
      ? hex
          .slice(1)
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
};

/** a dark background: its luminance is under half */
export const isDarkHex = (hex: string): boolean => {
  const [red, green, blue] = rgb(hex);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue < 128;
};

/** `color` mixed into `base` by `share` (0..1), both hex */
export const mix = (color: string, base: string, share: number): string => {
  const baseRgb = rgb(base);
  return (
    '#' +
    rgb(color)
      .map((channelValue, i) => Math.round(channelValue * share + baseRgb[i] * (1 - share)))
      .map((channelValue) => channelValue.toString(16).padStart(2, '0'))
      .join('')
  );
};

/** WCAG relative luminance of a `#rrggbb` color, 0 (black) to 1 (white) */
const luminance = (hex: string) => {
  const [red, green, blue] = rgb(hex).map((value) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** WCAG contrast ratio of two `#rrggbb` colors, 1 to 21 */
const contrast = (first: string, second: string) => {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};

/**
 * `ink` when it reads on `fill`, else a dark or light shade of it that does:
 * a `fill:` set on its own keeps the theme's text color, which a light fill
 * under a dark theme (or a dark fill under a light one) would hide.
 */
export function readableOn(fill: string, ink: string): string {
  const fillHex = cssHex(fill);
  const inkHex = cssHex(ink);
  if (!fillHex || !inkHex || contrast(fillHex, inkHex) >= 3) {
    return ink;
  }
  return isDarkHex(fillHex) ? mix(inkHex, '#ffffff', 0.12) : mix(inkHex, '#000000', 0.18);
}
