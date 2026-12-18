import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchImports } from '../files.ts';
import { diskResolve, sharedFor } from '../integrations/node.ts';
import { findBlocks, isMarkdown } from '../markdown.ts';
import { UsageError } from './help.ts';
import { wholeNumber, type Args } from './args.ts';
import { readFile } from './io.ts';
import { openBrowser } from './open.ts';
import { saveEditorFiles } from './save.ts';
import { readBody } from './server.ts';

/** content types of the built editor's files; anything else is the page */
const ASSET_TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function editorDir() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const folder of [join(here, 'editor'), join(here, '..', 'dist', 'editor')]) {
    if (existsSync(join(folder, 'index.html'))) {
      return folder;
    }
  }
  throw new Error('editor assets not found — run `npm run build` first');
}

/** the file `edit` opens: `flow` is `flow.yu` when no file `flow` exists */
function editTarget(args: Args) {
  const given = args._[1];
  if (!given) {
    throw new UsageError('missing file to edit', 'edit');
  }
  if (args._.length > 2) {
    throw new UsageError(`edit opens one file, not ${args._.length - 1}`, 'edit');
  }
  return !existsSync(given) && !extname(given) ? `${given}.yu` : given;
}

/** how many yuhwa blocks the page has; throws when `--block` names none */
function checkEditBlock(file: string, blockIndex: number) {
  const count = findBlocks(readFile(file)).length;
  if (!count) {
    throw new Error(`${file} has no yuhwa blocks: add a \`\`\`yuhwa fence first`);
  }
  if (blockIndex >= count) {
    throw new UsageError(
      `${file} has no yuhwa block #${blockIndex} (it has ${count}: --block 0${count > 1 ? ` to ${count - 1}` : ''})`,
      'edit',
    );
  }
  return count;
}

export function cmdEdit(args: Args): void {
  const file = editTarget(args);
  const isMarkdownFile = isMarkdown(file);
  const blockIndex = wholeNumber(args, 'block', 0, 'edit');
  const firstPort = wholeNumber(args, 'port', 4747, 'edit');
  if (!existsSync(file)) {
    if (isMarkdownFile) {
      throw new Error(`${file}: no such file`);
    }
    if (!existsSync(dirname(resolve(file)))) {
      throw new Error(`${dirname(file)}: no such folder`);
    }
    writeFileSync(file, 'direction: right\n\nhello "Hello" -> world "World"\n');
    process.stderr.write(`created ${file}\n`);
  } else if (statSync(file).isDirectory()) {
    throw new Error(`${file} is a folder: give a .yu or Markdown file`);
  }
  const blockCount = isMarkdownFile ? checkEditBlock(file, blockIndex) : 0;
  const assetDir = editorDir();

  const base = dirname(resolve(file));
  const readSource = () => {
    const text = readFileSync(file, 'utf8');
    return isMarkdownFile ? findBlocks(text)[blockIndex].source : text;
  };
  const mainName = isMarkdownFile ? `${basename(file)} #${blockIndex}` : basename(file);
  const loaded = new Set<string>();

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    // only this machine's browser: a foreign Host is DNS rebinding, a foreign Origin another site
    const local = (host?: string) =>
      !!host && /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host.replace(/^https?:\/\//, ''));
    if (!local(req.headers.host) || (req.headers.origin && !local(req.headers.origin))) {
      res.statusCode = 403;
      res.end('forbidden');
      return;
    }
    if (url.pathname === '/api/source') {
      if (req.method === 'GET') {
        let source: string;
        try {
          source = readSource();
        } catch (error) {
          // the file was deleted or the markdown block is gone: report it, keep serving
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(error) }));
          return;
        }
        // imported files load as extra tabs; paths stay relative to the main file
        void fetchImports(
          source,
          basename(file),
          async (path) => diskResolve(join(base, path)) ?? Promise.reject(new Error(`cannot import ${path}`)),
        )
          .then((files) => {
            // the kit the diagram shares opens as a tab too, and saves back
            const { kit: kits, settings, vars, classes, themes } = sharedFor({}, file);
            const [kitPath] = kits ? [kits].flat() : [];
            const kit = kitPath && relative(base, kitPath).split(sep).join('/');
            if (kit) {
              files[kit] = readFileSync(kitPath, 'utf8');
            }
            for (const name of Object.keys(files)) {
              loaded.add(name);
            }
            res.setHeader('content-type', 'application/json');
            res.end(
              JSON.stringify({
                source,
                files,
                kit,
                shared: { settings, vars, classes, themes },
                name: mainName,
                mtime: statSync(file).mtimeMs,
              }),
            );
          })
          .catch((error: unknown) => {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(error) }));
          });
        return;
      }
      if (req.method === 'PUT') {
        readBody(req, 16 << 20)
          .then((body) => {
            const update = JSON.parse(body) as { source?: string; files?: Record<string, string> };
            const written = saveEditorFiles(file, mainName, isMarkdownFile ? blockIndex : undefined, loaded, update);
            res.end(JSON.stringify({ ok: true, written }));
          })
          .catch((error) => {
            res.statusCode = error.status ?? 400;
            res.end(JSON.stringify({ error: String(error) }));
          });
        return;
      }
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const assetPath = join(assetDir, name);
    if (!assetPath.startsWith(assetDir + sep) || !existsSync(assetPath) || statSync(assetPath).isDirectory()) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    res.setHeader('content-type', ASSET_TYPES[extname(name)] ?? 'text/html; charset=utf-8');
    res.end(readFileSync(assetPath));
  });
  // a taken default port moves on to the next free one; a port asked for with --port does not
  const portGiven = args.port !== undefined;
  const listen = (port: number) => {
    const failed = (error: NodeJS.ErrnoException) => {
      // a failed port's 'listening' listener would fire with the next port's: one tab per retried port
      server.off('listening', listening);
      if (error.code === 'EADDRINUSE' && !portGiven && port < firstPort + 20) {
        return listen(port + 1);
      }
      process.stderr.write(
        `yuhwa edit: ${error.code === 'EADDRINUSE' ? `port ${port} is in use (pick another with --port)` : error.message}\n`,
      );
      process.exitCode = 1;
    };
    const listening = () => {
      server.off('error', failed);
      const url = `http://127.0.0.1:${port}/?server=1`;
      const which =
        blockCount > 1
          ? ` (block #${blockIndex} of ${blockCount}; --block n edits another)`
          : isMarkdownFile
            ? ' (block #0)'
            : '';
      process.stderr.write(
        `editing ${file}${which}\n  ${url}\n` +
          `${args['no-open'] ? 'open the URL in your browser; ' : ''}saving writes the file. ctrl+c to stop\n`,
      );
      if (!args['no-open']) {
        openBrowser(url);
      }
    };
    server.once('error', failed);
    server.once('listening', listening);
    server.listen(port, '127.0.0.1');
  };
  listen(firstPort);
}
