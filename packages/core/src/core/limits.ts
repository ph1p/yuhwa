/** The longest line that is read. Longer ones are generated or hostile, and reading them can take minutes. */
const MAX_LINE = 20_000;

/** what is wrong with a line that is too long to read, else undefined; inlined `data:` images do not count */
export function tooLong(line: string): string | undefined {
  if (line.length <= MAX_LINE) {
    return undefined;
  }
  const { length } = line.replace(/data:[^\s"]+/g, '');
  return length > MAX_LINE
    ? `This line has ${length} characters; at most ${MAX_LINE} are read. Split it into shorter lines`
    : undefined;
}

/** `source` with every line that is too long left empty, so the lines below keep their numbers, and what was wrong */
export function readableLines(source: string): { readable: string; findings: { line: number; message: string }[] } {
  const findings: { line: number; message: string }[] = [];
  const lines = source.split('\n').map((line, index) => {
    const message = tooLong(line);
    if (message) {
      findings.push({ line: index + 1, message });
    }
    return message ? '' : line;
  });
  return { readable: lines.join('\n'), findings };
}
