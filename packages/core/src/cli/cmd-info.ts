import { parse, themeNames, themeSource } from '../index.ts';
import { resolve } from 'node:path';
import { guide, guideFor, guideKinds } from '../core/guide.ts';
import { registry } from '../core/plugin.ts';
import { commandHelp, commandHint, commandNamed, fullHelp, helpJson, overview, UsageError } from './help.ts';
import type { Args } from './args.ts';
import { fileOpts } from './io.ts';

/**
 * `yuhwa themes`: every theme name, the built-in ones, then those of the
 * nearest kit. `yuhwa themes midnight` prints a theme as a `theme name`
 * definition with every key, ready to copy into a kit and change.
 */
export function cmdThemes(args: Args): void {
  // an empty diagram in the current folder: it holds the nearest kit's themes
  const kitThemes = parse('', fileOpts(resolve('kit-probe.yu'))).themes;
  const names = themeNames(kitThemes);
  const name = args._[1];
  if (!name) {
    return void process.stdout.write(names.join('\n') + '\n');
  }
  if (!names.includes(name)) {
    throw new Error(`unknown theme "${name}" (themes: ${names.join(', ')})`);
  }
  process.stdout.write(themeSource(name, kitThemes));
}

/** `plugins` lists the registered plugins and what each adds */
export function cmdPlugins(args: Args): void {
  const plugins = registry.plugins.map((plugin) => ({
    name: plugin.name,
    description: plugin.description,
    panels: (plugin.panels ?? []).map((panel) => panel.name),
    statements: (plugin.statements ?? []).map((statement) => statement.keyword),
    themes: (plugin.themes ?? []).map((theme) => theme.name),
  }));
  if (args.json) {
    return void process.stdout.write(JSON.stringify(plugins, null, 2) + '\n');
  }
  const lines = plugins.map((plugin) => {
    const adds = [
      ...plugin.panels,
      ...plugin.statements.map((keyword) => `${keyword} (statement)`),
      ...plugin.themes.map((theme) => `${theme} (theme)`),
    ];
    const about = [plugin.description?.replace(/\.$/, ''), adds.length ? `adds ${adds.join(', ')}` : '']
      .filter(Boolean)
      .join('; ');
    return about ? `${plugin.name}: ${about}` : plugin.name;
  });
  process.stdout.write(lines.join('\n') + '\n');
}

/** `guide` prints the whole reference, `guide <kind>` one panel kind in full */
export function cmdGuide(args: Args): void {
  const kind = args._[1];
  if (kind === undefined) {
    process.stdout.write(guide());
    return;
  }
  const page = guideFor(String(kind));
  if (!page) {
    throw new UsageError(`unknown panel kind "${kind}" (one of: ${guideKinds().join(', ')})`, 'guide');
  }
  process.stdout.write(page);
}

/** `yuhwa help [command|all]` */
export function cmdHelp(topic: string | undefined, json: boolean): void {
  const name = topic && topic !== 'all' ? commandNamed(topic) : undefined;
  if (topic && topic !== 'all' && !name) {
    throw new UsageError(`no command "${topic}"${commandHint(topic)}`);
  }
  if (json) {
    return void process.stdout.write(JSON.stringify(helpJson(name), null, 2) + '\n');
  }
  if (!topic) {
    return void process.stdout.write(overview());
  }
  if (topic === 'all') {
    return void process.stdout.write(fullHelp());
  }
  process.stdout.write(commandHelp(name!));
}
