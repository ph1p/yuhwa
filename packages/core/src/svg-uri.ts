const PREFIX = 'data:image/svg+xml,';

/** the SVG as a `data:` URI, for an `<img src>` */
export const svgDataUri = (svg: string): string => PREFIX + encodeURIComponent(svg);

/** the SVG inside a URI made by `svgDataUri`, or `undefined` for any other URI */
export const svgFromDataUri = (uri: string): string | undefined =>
  uri.startsWith(PREFIX) ? decodeURIComponent(uri.slice(PREFIX.length)) : undefined;
