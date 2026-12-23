// The CLI's commands and options, in one place: `yuhwa --help` lists the commands, `yuhwa help <command>` and
// `yuhwa <command> --help` print one, and the argument parser reads which flags take a value and which a command
// accepts from here, so a flag missing from its command's help is an unknown option.
import { didYouMean } from '../core/lint.ts';
import { VERSION } from '../version.ts';

export interface Option {
  /** the long name, without `--` */
  name: string;
  /** a one-letter alias, without `-` */
  short?: string;
  /** what the value is, for a flag that takes one: `file`, `n`, … */
  value?: string;
  /** the value may be left out (`--view` or `--view=base`): only `--flag=value` sets it */
  optional?: boolean;
  /** may be given more than once; every value is kept */
  repeat?: boolean;
  text: string;
}

export interface Command {
  /** one line for the command list */
  summary: string;
  /** usage lines, without the leading `yuhwa ` */
  usage: string[];
  /** what the command does, in a few lines */
  about: string;
  options: Option[];
  /** the command reads diagrams, so --kit, --no-kit and --var apply */
  diagrams?: boolean;
  examples?: string[];
  /** other names that run it */
  aliases?: string[];
}

const SOURCE: Option = { name: 'source', short: 'e', value: 'source', text: 'diagram source instead of a file' };
const THEME: Option = {
  name: 'theme',
  value: 'name|file.yu',
  text: "a theme name or theme file; a pair ('sepia, ocean') follows dark mode",
};
const SCHEME: Option = { name: 'scheme', value: 'light|dark', text: 'draw one side of a light/dark theme only' };
const LANG: Option = {
  name: 'lang',
  value: 'yuhwa,yu',
  text: 'the fence languages read in Markdown files (default yuhwa,yu)',
};
const JSON_OUT: Option = { name: 'json', text: 'print a machine-readable report on stdout' };
const FIT: Option = { name: 'fit', text: 'also warn where text likely overflows its box or covers other text' };

/** the options of `render` that pick and shape the output; `from` takes them too when it renders */
const OUTPUT: Option[] = [
  { name: 'out', short: 'o', value: 'file', text: 'write here; the extension picks .svg, .html, .png or .txt' },
  { name: 'html', text: 'a page that pans and zooms the diagram' },
  { name: 'png', text: 'a PNG (needs the optional @resvg/resvg-js package)' },
  { name: 'scale', value: 'n', text: 'PNG size as a multiple of the natural size (default 2)' },
  { name: 'font', value: 'file|dir', repeat: true, text: 'a font file or folder for the PNG' },
  { name: 'no-system-fonts', text: 'use only the --font fonts, the same on every machine' },
  { name: 'text', text: 'draw with box-drawing characters, for terminals and READMEs' },
  { name: 'ascii', text: 'draw with plain ASCII only' },
  THEME,
  SCHEME,
];

/** options every command accepts */
export const GLOBAL: Option[] = [
  { name: 'help', short: 'h', text: 'show help' },
  { name: 'version', short: 'v', text: 'print the version' },
  {
    name: 'plugin',
    value: 'module',
    repeat: true,
    text: 'load a plugin, as well as those the yuhwa config names (repeatable)',
  },
];

/** options of the commands that read diagrams */
export const SHARED: Option[] = [
  {
    name: 'kit',
    value: 'file.yu',
    repeat: true,
    text: 'use this kit instead of the nearest yuhwa.kit.yu (repeatable)',
  },
  { name: 'no-kit', text: 'use no kit' },
  { name: 'var', value: 'name=value', repeat: true, text: 'set $name for every diagram; the file’s own one wins' },
];

export const COMMANDS: Record<string, Command> = {
  render: {
    summary: 'Render a diagram to SVG, HTML, PNG or text',
    usage: ['render <file|-|source> [options]', '<file|source> [options]'],
    about: `Renders one diagram to SVG on stdout, or to the file -o names. The input
can be yuhwa, a Mermaid flowchart or JSON; the format is detected. From
a Markdown file it renders one yuhwa block (--block).`,
    options: [
      SOURCE,
      ...OUTPUT,
      { name: 'block', value: 'n', text: 'the block of a Markdown file to render, from 0 (default 0)' },
      LANG,
    ],
    diagrams: true,
    examples: [
      'yuhwa flow.yu -o flow.svg',
      'yuhwa render "a -> b -> c" --text',
      'yuhwa render flow.yu -o flow.png --scale 3',
      "yuhwa render README.md --block 1 --theme 'sepia, ocean'",
      'cat flow.mmd | yuhwa render - -o flow.html',
    ],
  },
  check: {
    summary: 'Validate diagrams and report diagnostics',
    usage: ['check <file|-|source...> [options]'],
    about: `Parses and lays out each diagram without writing anything. Exits 1 on
errors; warnings pass unless --strict. A Markdown file is checked block by
block (every \`\`\`yuhwa and \`\`\`yu fence and <!--yuhwa --> comment), with
line numbers in the Markdown file. --fit also looks at the drawn SVG and warns
where text likely runs past its box or covers other text; widths are
estimated, so treat its warnings as hints.`,
    options: [SOURCE, JSON_OUT, { name: 'strict', text: 'fail on warnings too' }, FIT, LANG, THEME, SCHEME],
    diagrams: true,
    examples: [
      'yuhwa check flow.yu',
      'yuhwa check docs/*.md --strict',
      'yuhwa check flow.yu --fit --json',
      'yuhwa check --json -e "a -> b"',
    ],
  },
  lint: {
    summary: 'check, plus unused definitions and formatting',
    usage: ['lint <file...> [options]'],
    about: `Everything check reports, plus unused classes, variables and components,
edges drawn twice and unformatted files or Markdown blocks. Fails on any
finding, warnings included.`,
    options: [
      { name: 'fix', text: 'format .yu files and the blocks of Markdown files in place' },
      FIT,
      JSON_OUT,
      LANG,
      THEME,
      SCHEME,
    ],
    diagrams: true,
    examples: ['yuhwa lint diagrams/*.yu', 'yuhwa lint README.md --fix'],
  },
  convert: {
    summary: 'Turn Mermaid, JSON, SQL or a git log into yuhwa',
    usage: ['convert <file|-|source> [options]'],
    about: `Turns a Mermaid diagram, a JSON diagram, SQL CREATE TABLE statements or
\`git log --format=%h%x09%p%x09%D%x09%s\` output into yuhwa source.`,
    options: [SOURCE, { name: 'out', short: 'o', value: 'file', text: 'write the source here instead of stdout' }],
    examples: ['yuhwa convert flow.mmd -o flow.yu', 'pg_dump --schema-only db | yuhwa convert -'],
  },
  from: {
    summary: 'Draw a diagram from git, files, SQL, TypeScript, data or deps',
    usage: [
      'from git [dir] [revs...] [--max 40] [--since date] [--all] [--main name] [--activity]',
      'from files [dir] [--depth 3|all] [--sizes] [--no-git]',
      'from sql <schema.sql|->',
      'from class <file.ts|dir...> [--exported] [--no-assoc]',
      'from data <file.csv|.tsv|.json|.md|-> [--as chart|gantt|...] [--type bar] [--col role=Column]',
      'from deps [dir] [--external] [--production]',
    ],
    about: `Builds a diagram from the real thing and writes yuhwa source, or renders
it when -o names a .svg, .png, .html or .txt file.
  git    the history of a repository as a git panel; revs pick the branches
  files  the files git tracks (every file with --no-git), with status marks
  sql    an ER diagram from a schema dump (pg_dump --schema-only, mysqldump -d)
  class  a class diagram from TypeScript classes, interfaces, enums and types
  data   a table (CSV, TSV, JSON, Markdown) as the panel its columns suggest
  deps   package.json dependencies; in a workspace, which package uses which`,
    options: [
      ...OUTPUT,
      { name: 'title', value: 'text', text: 'the diagram title (default: the folder or file name)' },
      {
        name: 'set',
        value: 'key=value',
        repeat: true,
        text: 'set an option of the panel drawn, or a setting such as theme',
      },
      { name: 'direction', value: 'right|down|left|up', text: 'short for --set direction=…' },
      { name: 'max', value: 'n', text: 'git: the most commits to draw (default 40)' },
      { name: 'since', value: 'date', text: 'git: commits after this date (--activity: default 1.year)' },
      { name: 'all', text: 'git: every branch' },
      { name: 'main', value: 'name', text: 'git: the main branch' },
      { name: 'activity', text: 'git: commits per day as a calendar heatmap' },
      { name: 'depth', value: 'n|all', text: 'files: close folders deeper than this (default 3)' },
      { name: 'sizes', text: 'files: show file sizes' },
      { name: 'no-git', text: 'files: every file, not only those git tracks' },
      { name: 'exported', text: 'class: exported types only' },
      { name: 'no-assoc', text: 'class: no association edges' },
      {
        name: 'as',
        value: 'panel',
        text: 'data: chart, gantt, kanban, orgchart, calendar, timeline, treemap, sankey or quadrant',
      },
      { name: 'type', value: 'type', text: 'data: the chart type (bar, line, pie, …)' },
      {
        name: 'col',
        value: 'role=Column',
        repeat: true,
        text: 'data: the column for a role (label, value, start, end, status, owner, x, y, …)',
      },
      { name: 'external', text: 'deps: add packages from outside the workspace' },
      { name: 'production', text: 'deps: leave dev dependencies out' },
    ],
    diagrams: true,
    examples: [
      'yuhwa from git -o history.svg',
      'yuhwa from files src --depth 2',
      'yuhwa from data sales.csv --as chart --type bar -o sales.png',
      'yuhwa from deps --external --direction down',
    ],
  },
  md: {
    summary: 'Render the yuhwa blocks of Markdown files to images',
    usage: ['md <file.md...> [options]'],
    about: `Renders every yuhwa block of each Markdown file, writes the SVGs and
inserts or updates the image reference below each block.`,
    options: [
      { name: 'out-dir', value: 'dir', text: 'the folder for the SVGs, relative to the file (default diagrams)' },
      { name: 'no-dark', text: 'one image per block, no dark image and no <picture>' },
      { name: 'keep-fences', text: 'keep the ```yuhwa fences instead of turning them into comments' },
      {
        name: 'view',
        value: 'base',
        optional: true,
        text: 'link each image to a page that pans and zooms it (--view=<base>: your own serve)',
      },
    ],
    diagrams: true,
    examples: ['yuhwa md README.md', 'yuhwa md docs/*.md --out-dir img --view'],
  },
  edit: {
    summary: 'Open the visual editor on a file',
    usage: ['edit <file.yu|file.md> [options]'],
    about: `Opens the visual editor in your browser. Drag boxes, bend edges and move
labels; saving writes the layout back into your file, and imported files
and the kit open as tabs. A .yu file that does not exist yet is created
with a starter diagram; a name without an extension gets .yu.`,
    options: [
      { name: 'block', value: 'n', text: 'the yuhwa block of a Markdown file to edit, from 0 (default 0)' },
      { name: 'port', value: 'n', text: 'the port to serve on (default 4747, or the next free one)' },
      { name: 'no-open', text: 'print the URL without opening a browser' },
    ],
    examples: [
      'yuhwa edit flow.yu',
      'yuhwa edit architecture        # creates architecture.yu',
      'yuhwa edit README.md --block 2',
    ],
  },
  serve: {
    summary: 'Run the HTTP render service',
    usage: ['serve [options]'],
    about: `Serves diagrams as images, so <img src="http://host/svg?src=..."> works
anywhere. \`yuhwa url\` prints the links.`,
    options: [
      { name: 'port', value: 'n', text: 'the port (default 4749)' },
      { name: 'host', value: 'host', text: 'the address to listen on (default 127.0.0.1)' },
      { name: 'timeout', value: 'n', text: 'seconds one render may take (default 10, 0 for no limit)' },
    ],
    examples: ['yuhwa serve --port 8080 --host 0.0.0.0'],
  },
  url: {
    summary: 'Print an image or viewer URL for a diagram',
    usage: ['url <file|-|source> [options]'],
    about: `Prints an image URL for \`yuhwa serve\`, or with --view a link to a page that
pans and zooms the diagram (the hosted viewer, or your serve with --base).`,
    options: [
      SOURCE,
      { name: 'base', value: 'url', text: 'the serve address (default http://localhost:4749)' },
      { name: 'view', text: 'a viewer link instead of an image URL' },
    ],
    examples: ['yuhwa url flow.yu', 'yuhwa url "a -> b" --view'],
  },
  themes: {
    summary: 'List themes, or print one',
    usage: ['themes [name]'],
    about: `Lists every theme name, the built-in ones and those of the nearest kit.
With a name, prints that theme's whole definition, ready to copy into a
kit and change.`,
    options: [],
    diagrams: true,
    examples: ['yuhwa themes', 'yuhwa themes midnight > brand.yu'],
  },
  guide: {
    summary: 'Print the language reference for AI tools',
    usage: ['guide', 'guide <kind>'],
    about: `Prints the language reference (the same as llms.txt). AI agents: read
this first, then write source and run \`check --json\` until it is clean,
and \`render --text\` to look at the layout. With a panel kind (\`storymap\`,
\`gantt\`, …), prints that kind in full: a whole example, every header option
and the parts \`layout { }\` can move.`,
    options: [],
    examples: ['yuhwa guide', 'yuhwa guide storymap'],
    aliases: ['llms'],
  },
  plugins: {
    summary: 'List the loaded plugins and what they add',
    usage: ['plugins'],
    about: `Lists every plugin with its description and the panel kinds, statements
and themes it adds. Plugins load from \`--plugin\` and from the nearest
\`yuhwa.config.ts\` (or .js), \`yuhwa.config.json\` (or \`"yuhwa"\` in package.json): \`{ "plugins": ["name", "./file.js"] }\`.`,
    options: [{ name: 'json', text: 'print JSON' }],
    examples: ['yuhwa plugins', 'yuhwa plugins --plugin ./my-plugin.js'],
  },
};

/** a command by its name or alias */
export const commandNamed = (name: string): string | undefined =>
  name in COMMANDS ? name : Object.keys(COMMANDS).find((key) => COMMANDS[key].aliases?.includes(name));

const allOptions = () => [...GLOBAL, ...SHARED, ...Object.values(COMMANDS).flatMap((command) => command.options)];

/** long flags that take a value from the next argument */
export const VALUE_FLAGS: Set<string> = new Set(
  allOptions()
    .filter((option) => option.value && !option.optional)
    .map((option) => option.name),
);

/** flags that may be given more than once */
export const REPEATABLE: Set<string> = new Set(
  allOptions()
    .filter((option) => option.repeat)
    .map((option) => option.name),
);

/** one-letter aliases, `o` → `out` */
export const SHORT_FLAGS: Map<string, string> = new Map(
  allOptions().flatMap((option) => (option.short ? [[option.short, option.name] as [string, string]] : [])),
);

/** every option a command accepts */
export const optionsOf = (command: string): Option[] => {
  const spec = COMMANDS[command];
  return [...spec.options, ...(spec.diagrams ? SHARED : []), ...GLOBAL];
};

/** an error in how the command was called: printed with the command's usage */
export class UsageError extends Error {
  command?: string;
  constructor(message: string, command?: string) {
    super(message);
    this.command = command;
  }
}

/** throws a UsageError for a flag the command does not take */
export function checkFlags(command: string, flags: string[]): void {
  const known = optionsOf(command).map((option) => option.name);
  for (const flag of flags) {
    if (!known.includes(flag)) {
      const hint = didYouMean(flag, known).replace(/"([^"]+)"/, '--$1');
      throw new UsageError(`unknown option --${flag}${hint}`, command);
    }
  }
}

/** " (did you mean …?)" for a mistyped command */
export const commandHint = (name: string): string =>
  didYouMean(
    name,
    Object.keys(COMMANDS).flatMap((key) => [key, ...(COMMANDS[key].aliases ?? [])]),
  );

const flagLabel = (option: Option, pad = true) =>
  `${option.short ? `-${option.short}, ` : pad ? '    ' : ''}--${option.name}${option.value ? (option.optional ? `[=${option.value}]` : ` <${option.value}>`) : ''}`;

function optionLines(options: Option[]) {
  // short aliases get their own column only when one of the options has one
  const pad = options.some((option) => option.short);
  const width = Math.min(30, Math.max(...options.map((option) => flagLabel(option, pad).length)));
  return options
    .map((option) => {
      const label = flagLabel(option, pad);
      return label.length > width
        ? `  ${label}\n  ${' '.repeat(width)}  ${option.text}`
        : `  ${label.padEnd(width)}  ${option.text}`;
    })
    .join('\n');
}

/** `yuhwa help <command>` */
export function commandHelp(name: string): string {
  const command = COMMANDS[name];
  const parts = [
    `yuhwa ${name} — ${command.summary.charAt(0).toLowerCase()}${command.summary.slice(1)}`,
    `Usage\n${command.usage.map((line) => `  yuhwa ${line}`).join('\n')}`,
    command.about,
  ];
  if (command.aliases?.length) {
    parts.push(`Alias: ${command.aliases.map((alias) => `yuhwa ${alias}`).join(', ')}`);
  }
  if (command.options.length) {
    parts.push(`Options\n${optionLines(command.options)}`);
  }
  if (command.diagrams) {
    parts.push(`Kit and variables\n${optionLines(SHARED)}`);
  }
  if (command.examples?.length) {
    parts.push(`Examples\n${command.examples.map((example) => `  ${example}`).join('\n')}`);
  }
  return parts.join('\n\n') + '\n';
}

/** `yuhwa --help`: the commands, one line each */
export function overview(): string {
  const names = Object.keys(COMMANDS);
  const width = Math.max(...names.map((name) => name.length));
  return `yuhwa ${VERSION} — diagrams that look good and stay where you put them

Usage
  yuhwa <command> [options]
  yuhwa <file|source> [options]   same as yuhwa render

Commands
${names.map((name) => `  ${name.padEnd(width)}  ${COMMANDS[name].summary}`).join('\n')}

Input can be yuhwa, a Mermaid flowchart or JSON; the format is detected.
Give a file, - for stdin, or the source itself: yuhwa render "a -> b".
Diagrams share the nearest yuhwa.kit.yu: its themes, classes and components.

Run yuhwa help <command> (or yuhwa <command> --help) for its options and
examples, yuhwa help all for every command, yuhwa help --json for all of it
as data.

Exit status: 0 success, 1 diagram errors or a failed command, 2 usage error.

AI agents: read yuhwa guide (the language) and yuhwa guide <kind> for a
panel, write the file, then loop on yuhwa check file.yu --strict --fit --json
until it is clean; yuhwa render file.yu --text shows the layout as text. With --json, a failure is JSON on stdout too.
`;
}

/** `yuhwa help all`: the overview, then every command */
export const fullHelp = (): string =>
  [overview(), ...Object.keys(COMMANDS).map(commandHelp)].join('\n' + '─'.repeat(72) + '\n\n');

/** the first usage line of a command, for an error */
export const usageLine = (command: string): string => `usage: yuhwa ${COMMANDS[command].usage[0]}`;

/** one option as data, for `yuhwa help --json` */
const optionData = (option: Option) => ({
  flag: `--${option.name}`,
  ...(option.short && { short: `-${option.short}` }),
  ...(option.value && { value: option.value }),
  ...(option.optional && { optional: true }),
  ...(option.repeat && { repeat: true }),
  description: option.text,
});

/** one command as data, its shared options included */
const commandData = (name: string) => {
  const command = COMMANDS[name];
  return {
    name,
    ...(command.aliases && { aliases: command.aliases }),
    summary: command.summary,
    usage: command.usage.map((line) => `yuhwa ${line}`),
    description: command.about,
    options: optionsOf(name).map(optionData),
    examples: command.examples ?? [],
  };
};

/**
 * `yuhwa help --json`: every command, or one, as data, so a tool or an agent can build calls without parsing
 * the help text
 */
export const helpJson = (name?: string): object =>
  name
    ? commandData(name)
    : {
        version: VERSION,
        exitCodes: EXIT_CODES,
        globalOptions: GLOBAL.map(optionData),
        commands: Object.keys(COMMANDS).map(commandData),
      };

/** what the exit status means, for the help and `help --json` */
export const EXIT_CODES = {
  0: 'success',
  1: 'the diagram has errors, or the command failed (a missing file, a failed render)',
  2: 'usage error: an unknown command or option, or a missing or bad argument',
};
