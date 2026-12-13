import { THEMES, THEME_NAMES } from '../theme.ts';
import { NODE_PROPS, EDGE_PROPS, GROUP_PROPS, ENUMS, BOOLS, NUMBERS } from '../lint.ts';
import { KNOWN_SETTINGS } from '../settings.ts';
import { PANELS, STATEMENTS, TRANSFORMS } from '../registry.ts';
import { SHAPE_KINDS, MARKER_KINDS, AFTER_LAYOUT, POST_RENDER } from '../extend.ts';
import { SHAPES, SHAPE_ALIASES } from '../shapes.ts';
import { clearOwners } from '../guard.ts';
import { PANEL_ALIASES } from '../foreign.ts';
import type { Registry } from './types.ts';

/** the tables as they are now; the returned function puts them back, so `unuse` can rebuild them */
export function snapshot(registry: Registry): () => void {
  const sets = [KNOWN_SETTINGS].map((set) => [set, [...set]] as const);
  const maps = [PANELS, PANEL_ALIASES, STATEMENTS, SHAPE_KINDS, MARKER_KINDS, registry.frames].map(
    (map) => [map, [...map]] as const,
  );
  const lists = [
    TRANSFORMS,
    AFTER_LAYOUT,
    POST_RENDER,
    NODE_PROPS,
    EDGE_PROPS,
    GROUP_PROPS,
    BOOLS,
    NUMBERS,
    THEME_NAMES,
    SHAPES,
    registry.rows,
    registry.decorations,
  ].map((list) => [list as unknown[], [...list]] as const);
  // ENUMS.head and ENUMS.tail may be one array: keep that
  const enums = Object.entries(ENUMS).map(([key, values]) => [key, values, [...values]] as const);
  const themes = { ...THEMES };
  const aliases = { ...SHAPE_ALIASES };
  return () => {
    for (const [set, values] of sets) {
      set.clear();
      for (const value of values) {
        set.add(value);
      }
    }
    for (const [map, entries] of maps) {
      map.clear();
      for (const [key, value] of entries) {
        (map as Map<string, unknown>).set(key, value);
      }
    }
    for (const [list, values] of lists) {
      list.splice(0, list.length, ...values);
    }
    for (const key of Object.keys(ENUMS)) {
      delete ENUMS[key];
    }
    for (const [key, array, values] of enums) {
      array.splice(0, array.length, ...values);
      ENUMS[key] = array;
    }
    for (const key of Object.keys(THEMES)) {
      delete THEMES[key];
    }
    Object.assign(THEMES, themes);
    for (const key of Object.keys(SHAPE_ALIASES)) {
      delete SHAPE_ALIASES[key];
    }
    Object.assign(SHAPE_ALIASES, aliases);
    clearOwners();
  };
}
