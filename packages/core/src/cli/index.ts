#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPlugins } from '../integrations/plugins.ts';
import { VERSION } from '../version.ts';
import { list, parseArgs, str, wholeNumber, type Args } from './args.ts';
import { cmdCheck, cmdLint } from './cmd-check.ts';
import { cmdConvert, cmdFrom, cmdMd, cmdUrl } from './cmd-convert.ts';
import { cmdEdit } from './cmd-edit.ts';
import { cmdGuide, cmdHelp, cmdPlugins, cmdThemes } from './cmd-info.ts';
import { cmdRender } from './cmd-render.ts';
import {
  COMMANDS,
  UsageError,
  checkFlags,
  commandHelp,
  commandHint,
  commandNamed,
  helpJson,
  overview,
  usageLine,
} from './help.ts';
import { inline, looksInline, setStdin, takeInline, takeShared } from './io.ts';
import { RENDER_TIMEOUT } from './render-pool.ts';
import { serve } from './server.ts';

/** the commands that take diagram source on the command line */
const TAKES_INLINE = new Set(['render', 'check', 'convert', 'url']);

/** commands that only encode or print text: they skip the plugin lookup */
const NO_DIAGRAMS = new Set(['url']);

/** the command to run: a file or diagram source in place of a command, or `-e` alone, is `render` */
function commandOf(args: Args) {
  const first = args._[0];
  if (first ? !commandNamed(first) && (existsSync(first) || looksInline(first)) : typeof args.source === 'string') {
    args._.unshift('render');
  }
  const given = args._[0];
  if (given === undefined || given === 'help' || given === 'version') {
    return given;
  }
  const command = commandNamed(given);
  if (!command) {
    // a path is a missing file; a word is a mistyped command
    throw /[./\\]/.test(given)
      ? new Error(`${given}: no such file`)
      : new UsageError(`unknown command "${given}"${commandHint(given)}`);
  }
  args._[0] = command;
  return command;
}

function main(argv = process.argv.slice(2)) {
  const { args, flags, problem } = parseArgs(argv);
  let commandName: string | undefined;
  try {
    commandName = commandOf(args);
    if (args.version || commandName === 'version') {
      return void process.stdout.write(VERSION + '\n');
    }
    if (commandName === 'help' || (!commandName && args.help)) {
      return cmdHelp(args._[1], Boolean(args.json));
    }
    if (!commandName) {
      return void process.stdout.write(overview());
    }
    if (args.help) {
      return void process.stdout.write(
        args.json ? JSON.stringify(helpJson(commandName), null, 2) + '\n' : commandHelp(commandName),
      );
    }
    if (problem) {
      throw new UsageError(problem, commandName);
    }
    checkFlags(commandName, flags);
    if (!NO_DIAGRAMS.has(commandName)) {
      loadPlugins(process.cwd(), list(args.plugin));
    }
    takeShared(args);
    if (TAKES_INLINE.has(commandName)) {
      takeInline(args);
    }
    if (commandName === 'render') {
      cmdRender(args);
    } else if (commandName === 'md') {
      cmdMd(args);
    } else if (commandName === 'edit') {
      cmdEdit(args);
    } else if (commandName === 'check') {
      cmdCheck(args);
    } else if (commandName === 'lint') {
      cmdLint(args);
    } else if (commandName === 'convert') {
      cmdConvert(args);
    } else if (commandName === 'from') {
      cmdFrom(args);
    } else if (commandName === 'url') {
      cmdUrl(args);
    } else if (commandName === 'serve') {
      serve(wholeNumber(args, 'port', 4749, 'serve'), str(args.host) ?? '127.0.0.1', {
        // a timer takes at most 2^31 - 1 milliseconds
        timeout: Math.min(wholeNumber(args, 'timeout', RENDER_TIMEOUT / 1000, 'serve') * 1000, 2 ** 31 - 1),
        plugins: list(args.plugin),
      });
    } else if (commandName === 'guide') {
      cmdGuide(args);
    } else if (commandName === 'themes') {
      cmdThemes(args);
    } else if (commandName === 'plugins') {
      cmdPlugins(args);
    } else {
      throw new Error(`unknown command "${commandName}"`);
    }
  } catch (thrown) {
    const usage = thrown instanceof UsageError;
    if (args.json) {
      // an agent asked for JSON: the failure is JSON as well, on stdout where it reads the report
      const command = usage ? (thrown.command ?? commandName) : commandName;
      const error = { message: (thrown as Error).message, kind: usage ? 'usage' : 'error', command };
      process.stdout.write(JSON.stringify({ ok: false, error }, null, 2) + '\n');
    }
    process.stderr.write(errorText(thrown, commandName));
    process.exitCode = usage ? 2 : 1;
  }
}

/** an error as printed: a usage error names the command and how to call it */
function errorText(thrown: unknown, commandName: string | undefined) {
  const message = (thrown as Error).message;
  if (!(thrown instanceof UsageError)) {
    return `yuhwa: ${message}\n`;
  }
  const command = thrown.command ?? (commandName && COMMANDS[commandName] ? commandName : undefined);
  return command
    ? `yuhwa ${command}: ${message}\n${usageLine(command)}\nrun 'yuhwa help ${command}' for every option\n`
    : `yuhwa: ${message}\nrun 'yuhwa --help' for the commands\n`;
}

export interface CliRun {
  code: number;
  stdout: string;
  stderr: string;
  /** stdout as bytes, for `--png` */
  bytes: Buffer;
}

/**
 * Run the CLI in this process and capture what it prints: the exit code it would
 * set, stdout and stderr. For the synchronous commands only (not `edit`, `serve`).
 */
export function runCli(argv: string[], opts: { stdin?: string; cwd?: string } = {}): CliRun {
  const outChunks: Buffer[] = [];
  const errChunks: Buffer[] = [];
  const capture =
    (into: Buffer[]) =>
    (chunk: string | Uint8Array): boolean => {
      into.push(Buffer.from(chunk));
      return true;
    };
  const { stdout, stderr } = process;
  const writes = [stdout.write, stderr.write] as const;
  const previousCode = process.exitCode;
  const previousCwd = process.cwd();
  stdout.write = capture(outChunks) as typeof stdout.write;
  stderr.write = capture(errChunks) as typeof stderr.write;
  process.exitCode = 0;
  inline.clear();
  setStdin(opts.stdin ?? '');
  try {
    if (opts.cwd) {
      process.chdir(opts.cwd);
    }
    main(argv);
    const bytes = Buffer.concat(outChunks);
    return {
      code: Number(process.exitCode ?? 0),
      stdout: bytes.toString('utf8'),
      stderr: Buffer.concat(errChunks).toString('utf8'),
      bytes,
    };
  } finally {
    [stdout.write, stderr.write] = writes;
    process.exitCode = previousCode;
    process.chdir(previousCwd);
    setStdin(undefined);
    inline.clear();
  }
}

/** run as the bin (or `node src/cli/index.ts`), not when imported */
const isMain =
  (import.meta as { main?: boolean }).main ??
  (!!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)));
if (isMain) {
  main();
}
