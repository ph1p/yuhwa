/** Canvas edits: block colour and hint, item text, colour, block and order. */
import type { PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, serializeProps, setTrailingProp, splitTrailingProps } from '../../plugin.ts';
import { colorOf, indentOf } from '../shared.ts';
import { BLOCKS, type CBlock, type Canvas, parseCanvas, readHead } from './parse.ts';

const reread = (body: string[], cv: Canvas) => parseCanvas(body, { type: cv.type }, () => {});

/** a block line with its colour and hint set; `undefined` keeps the one written */
function headLine(line: string, cv: Canvas, color: string | null | undefined, text: string | null | undefined): string {
  const lead = line.match(/^\s*/)![0];
  const [core, tail] = splitTrailingProps(line.trim(), onlyColor);
  const h = readHead(core, cv.type)!;
  const tone = color === undefined ? (tail.color ?? (h.color ? colorOf(h.color) : undefined)) : color;
  const hint = text === undefined ? h.text?.trim() : text;
  return `${lead}${h.words}${tone ? ` [${serializeProps({ color: tone })}]` : ''}${hint ? `: ${hint}` : ''}`;
}

export function editCanvas(body: string[], edit: PartEdit, cv: Canvas): PartChange | null {
  const block = cv.blocks.find((b) => b.key === edit.id);
  const item = block ? undefined : cv.items.find((x) => x.id === edit.id);
  const heads = cv.blocks.filter((b) => b.line !== undefined && body[b.line] !== undefined);
  const blockPad = heads.length ? indentOf(body[heads[0].line!]) : 0;
  const itemPad = (b: CBlock) =>
    ' '.repeat(
      b.items.length ? indentOf(body[b.items[0].line]) : (b.line !== undefined ? indentOf(body[b.line]) : blockPad) + 2,
    );
  const word = (b: CBlock) => BLOCKS[cv.type].find((d) => d.key === b.key)!.aliases[0];
  /** the body with a new line at the end of block `b` (its head added first when missing), and that line's index */
  const append = (out: string[], b: CBlock, text: string, pad = itemPad(b)): [string[], number] => {
    if (b.line === undefined) {
      out.push(' '.repeat(blockPad) + word(b), pad + text);
      return [out, out.length - 1];
    }
    const at = (b.items.length ? b.items[b.items.length - 1].line : b.line) + 1;
    out.splice(at, 0, pad + text);
    return [out, at];
  };
  /** the change, with the id of the item now at line `at` */
  const at = (out: string[], line: number): PartChange | null => {
    const it = reread(out, cv).items.find((x) => x.line === line);
    return it ? { body: out, id: it.id } : null;
  };
  switch (edit.op) {
    case 'set': {
      const { key, value } = edit;
      if (value && /[\r\n]/.test(value)) {
        return null;
      }
      if (block) {
        if (key !== 'color' && key !== 'hint') {
          return null;
        }
        const color = key === 'color' ? value || null : undefined;
        const text = key === 'hint' ? value?.trim() || null : undefined;
        const out = [...body];
        if (block.line === undefined) {
          if (!color && !text) {
            return null;
          }
          out.push(headLine(' '.repeat(blockPad) + word(block), cv, color, text));
        } else {
          out[block.line] = headLine(body[block.line], cv, color, text);
        }
        // a hint that reads back as something else (`a [red]` is a colour) is refused
        const now = reread(out, cv).blocks.find((b) => b.key === block.key)!;
        if (text !== undefined && now.text !== (text ?? undefined)) {
          return null;
        }
        return { body: out, id: block.key };
      }
      if (!item || body[item.line] === undefined) {
        return null;
      }
      const out = [...body];
      if (key === 'color') {
        out[item.line] = setTrailingProp(body[item.line], 'color', value || null, onlyColor);
        return { body: out, id: item.id };
      }
      if (key === 'text') {
        const text = value?.trim();
        if (!text) {
          return null;
        }
        const raw = body[item.line];
        const lead = raw.match(/^\s*(?:[-*]\s+)?/)![0];
        const [core, tail] = splitTrailingProps(raw.slice(lead.length).trim(), onlyColor);
        const quoted = /^"[^"]*"$/.test(core);
        const s = serializeProps(tail);
        out[item.line] = `${lead}${quoted ? `"${text}"` : text}${s ? ` [${s}]` : ''}`;
        const change = at(out, item.line);
        return change && reread(out, cv).items.find((x) => x.line === item.line)?.text === text ? change : null;
      }
      if (key === 'block') {
        const to = cv.blocks.find((b) => b.key === value);
        if (!to || to.key === item.block) {
          return null;
        }
        const line = body[item.line].trim();
        const rest = [...body];
        rest.splice(item.line, 1);
        // the target, with its lines shifted past the cut
        const shift = (n: number) => (n > item.line ? n - 1 : n);
        const moved: CBlock = {
          ...to,
          line: to.line === undefined ? undefined : shift(to.line),
          items: to.items.map((x) => ({ ...x, line: shift(x.line) })),
        };
        const [out, i] = append(rest, moved, line, itemPad(to));
        return at(out, i);
      }
      return null;
    }
    case 'up':
    case 'down': {
      if (!item) {
        return null;
      }
      const list = cv.blocks.find((b) => b.key === item.block)!.items;
      const k = list.indexOf(item);
      const other = list[edit.op === 'up' ? k - 1 : k + 1];
      if (!other) {
        return null;
      }
      const out = [...body];
      out[item.line] = body[other.line];
      out[other.line] = body[item.line];
      return at(out, other.line);
    }
    case 'remove': {
      if (!item) {
        return null;
      }
      const out = [...body];
      out.splice(item.line, 1);
      return { body: out };
    }
    case 'add': {
      if (!block) {
        return null;
      }
      const [out, i] = append([...body], block, '- New item');
      return at(out, i);
    }
  }
}
