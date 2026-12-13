import { basename } from 'node:path';
import { renderText } from '../index.ts';
import { isMarkdown } from '../markdown.ts';
import { svgToPng } from '../integrations/png.ts';
import { UsageError } from './help.ts';
import { list, str, wholeNumber, type Args } from './args.ts';
import { blocksOf, fileOpts, offsetLines, printDiagnostics, readInput, renderAs, writeOut } from './io.ts';
import { passes } from './report.ts';
import { viewerPage } from './view.ts';

export function cmdRender(args: Args): void {
  const file = args._[1];
  if (!file) {
    throw new UsageError('missing input file', 'render');
  }
  const blockIndex = wholeNumber(args, 'block', 0, 'render');
  let source = readInput(file);
  let lineOffset = 0;
  if (isMarkdown(file)) {
    const blocks = blocksOf(args, file, source);
    const block = blocks[blockIndex];
    if (!block) {
      throw new Error(
        blocks.length
          ? `${file} has no yuhwa block #${blockIndex} (it has ${blocks.length})`
          : `${file} has no yuhwa blocks`,
      );
    }
    ({ source, line: lineOffset } = block);
  }
  const out = str(args.out);
  if (args.text || args.ascii || /\.txt$/i.test(out ?? '')) {
    const drawn = renderText(source, { ...fileOpts(file), ascii: !!args.ascii });
    printDiagnostics(file, offsetLines(drawn.diagnostics, lineOffset));
    writeOut(out, drawn.text + '\n');
    if (!passes(drawn.diagnostics)) {
      process.exitCode = 1;
    }
    return;
  }
  const result = renderAs(args, file, source);
  printDiagnostics(file, offsetLines(result.diagnostics, lineOffset));
  const kind =
    args.html || /\.html?$/i.test(out ?? '') ? 'html' : args.png || /\.png$/i.test(out ?? '') ? 'png' : 'svg';
  if (kind === 'png') {
    writeOut(
      out,
      svgToPng(result.svg, {
        scale: Number(str(args.scale) ?? 2),
        fonts: list(args.font),
        systemFonts: !args['no-system-fonts'],
      }),
    );
  } else if (kind === 'html') {
    const title = result.diagram.settings.title ?? basename(file);
    writeOut(out, viewerPage(result.svg, { title, background: result.layout.theme.background }));
  } else {
    writeOut(out, result.svg + '\n');
  }
  if (!passes(result.diagnostics)) {
    process.exitCode = 1;
  }
}
