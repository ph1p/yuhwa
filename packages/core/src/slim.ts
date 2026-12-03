/**
 * The yuhwa API with no plugin registered. Register what the diagrams need from
 * `yuhwa/plugins`; without `themes` only the default theme exists, without
 * `shapes` only boxes, and a panel kind nobody registered is reported as unknown.
 *
 *   import { render, use } from 'yuhwa/slim';
 *   import { themes, shapes, sequence } from 'yuhwa/plugins';
 *   use(themes, shapes, sequence);
 */
export * from './api.ts';
