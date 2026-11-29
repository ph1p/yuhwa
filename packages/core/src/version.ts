import pkg from '../package.json' with { type: 'json' };

/** the package version, inlined by the build */
export const VERSION: string = pkg.version;
