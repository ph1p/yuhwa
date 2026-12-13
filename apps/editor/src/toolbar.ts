/** The toolbar: theme, direction, curve, templates, kit and undo controls. */
import {
  DEFAULT_PAIR,
  joinPath,
  KIT_FILE,
  SETTING_VALUES,
  setSetting,
  themeNames,
  themePair,
  themeSource,
  writeLayout,
} from 'yuhwa';
import releaseReadiness from '../../docs/public/examples/release-readiness/main.yu?raw';
import releaseWorkboard from '../../docs/public/examples/release-readiness/workboard.yu?raw';
import { commit, commitLayout, doRedo, doUndo } from './edits.ts';
import { $, curveSel, dirSel, status, ta, templateSel, themeSel } from './dom.ts';
import { loadFiles, renderTabs, SAMPLE, switchTo } from './files.ts';
import { host, isKitFile, kitFile, persist } from './session.ts';
import { app, MAIN, S } from './state.ts';
import { TEMPLATES } from './templates.ts';

/** the theme select's last option */
const CUSTOMIZE = '\u0000customize';

/** the theme select's options: the file's own themes join the built-in ones, after the default pair and the diagram's own pair */
function themeOptions(): string[] {
  const own = S.diagram.settings.theme;
  const pairs = [DEFAULT_PAIR, ...(own && themePair(own).length === 2 ? [themePair(own).join(', ')] : [])];
  return [...new Set([...pairs, ...themeNames(S.diagram.themes)])];
}

export function syncToolbar(): void {
  const names = themeOptions();
  const options = names.map((name) => new Option(name.replace(', ', ' / '), name));
  if (host.editsKit) {
    // the last option copies the theme into the kit, to change it there
    options.push(new Option('Customize…', CUSTOMIZE));
  }
  if ([...themeSel.options].map((option) => option.value).join() !== options.map((option) => option.value).join()) {
    themeSel.replaceChildren(...options);
  }
  themeSel.value = shownTheme(names);
  dirSel.value = S.diagram.settings.direction || 'right';
  curveSel.value = S.diagram.settings.curve || 'smooth';
}

/** the theme select's value: the diagram's theme (a pair written `a, b`) when the select knows it */
function shownTheme(names = themeOptions()): string {
  const theme = S.diagram.settings.theme;
  const written = theme && themePair(theme).join(', ');
  return written && names.includes(written) ? written : 'paper';
}

// the core's setting values, so a new direction or curve shows up here by itself
for (const [select, key] of [
  [dirSel, 'direction'],
  [curveSel, 'curve'],
] as const) {
  select.replaceChildren(...SETTING_VALUES[key].map((value) => new Option(value, value)));
}
const templates = [
  { name: 'Release readiness', source: releaseReadiness, files: { 'workboard.yu': releaseWorkboard } },
  ...TEMPLATES,
];
for (const template of templates) {
  if (!host.onDisk || !template.files) {
    templateSel.append(new Option(template.name, template.name));
  }
}
templateSel.onchange = () => {
  const template = templates.find((entry) => entry.name === templateSel.value);
  templateSel.value = '';
  if (!template) {
    return;
  }
  if (template.files) {
    // replaces every tab, so ask first when there is work to lose
    S.files[S.current] = S.source;
    const work = Object.values(S.files).some((text) => text.trim() && text !== SAMPLE);
    if (work && !confirm(`Replace all files with "${template.name}"?`)) {
      return;
    }
    loadFiles({ files: { [MAIN]: template.source, ...template.files }, current: MAIN });
    ta.value = S.source;
    persist();
    renderTabs();
    app.rebuild(true);
    return;
  }
  // undo brings the previous diagram back
  commit(template.source);
};
// paper is the default, so drop the line, unless an import could supply another theme
themeSel.onchange = () => {
  if (themeSel.value === CUSTOMIZE) {
    themeSel.value = shownTheme();
    // a pair copies its light theme: the dark one stays as it is
    return customizeTheme(themePair(themeSel.value)[0]);
  }
  commit(
    setSetting(
      S.source,
      'theme',
      themeSel.value === 'paper' && !/^\s*import\b/m.test(S.source) ? null : themeSel.value,
    ),
  );
};

/** what a new kit starts with: one of everything it can share */
const KIT_STARTER = `// Every diagram in this folder and below shares what this file defines:
// variables, classes, components, themes and settings.
$brand: #8b5cf6
theme: paper, midnight
accent: $brand

.service [$brand, rounded]
`;

/** true when `text` defines `theme name` itself: bare, with `extends`, `[ … ]` or the old `{ … }` */
const definesTheme = (text: string, name: string) =>
  new RegExp(
    `^\\s*(?:export\\s+)?theme\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s*[{[]|\\s+extends\\b|\\s*(?://.*)?$)`,
    'm',
  ).test(text);

/** open the kit, making one next to the open file when there is none */
function openKit(starter = KIT_STARTER): string {
  const kit = kitFile() ?? (isKitFile(S.current) ? S.current : undefined);
  if (kit) {
    switchTo(kit);
    return kit;
  }
  const path = joinPath(S.current, KIT_FILE);
  S.files[path] = starter;
  switchTo(path);
  status(`${KIT_FILE}: shared by every diagram here`);
  return path;
}

/**
 * Copy a theme's whole definition into the kit, under its own name, so it
 * can be changed there: the kit's copy then wins over the built-in one.
 */
function customizeTheme(name: string) {
  if (definesTheme(S.source, name)) {
    return status(`${name} is defined in this file`);
  }
  const themes = S.diagram.themes;
  // a new kit gets no `theme:` line here: that would change the diagram's theme
  const kit = openKit('// Every diagram in this folder and below shares what this file defines.\n');
  const text = S.files[kit];
  if (definesTheme(text, name)) {
    return status(`${name} is defined in the kit`);
  }
  commit(text.replace(/\n*$/, '\n\n') + themeSource(name, themes));
  status(`${name} copied into the kit: change it there`);
}

const kitButton = $<HTMLButtonElement>('#kit');
kitButton.hidden = !host.editsKit;
kitButton.onclick = () => void openKit();
dirSel.onchange = () => {
  // a new direction makes old positions meaningless
  S.diagram.layout.nodes = {};
  S.diagram.layout.edges = {};
  // panel pins go too; part nudges are named by meaning and survive the switch
  for (const panel of Object.values(S.diagram.layout.panels ?? {})) {
    delete panel.at;
  }
  commit(setSetting(writeLayout(S.source, S.diagram.layout, S.diagram), 'direction', dirSel.value));
};
curveSel.onchange = () => commit(setSetting(S.source, 'curve', curveSel.value === 'smooth' ? null : curveSel.value));
$('#undo').onclick = doUndo;
$('#redo').onclick = doRedo;
$('#reset').onclick = () => {
  S.diagram.layout = { nodes: {}, edges: {} };
  commitLayout();
};
