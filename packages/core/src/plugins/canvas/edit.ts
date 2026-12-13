/** Canvas edits: block color and hint, item text, color, block and order. */
import type { PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, quote, serializeProps, setTrailingProp, splitTrailingProps } from '../../plugin.ts';
import { freshText } from '../mindmap/outline.ts';
import { colorOf, isComment, ITEM_BULLET, padOf } from '../shared.ts';
import { type CBlock, type CItem, type Canvas, itemsOf, parseCanvas, readHead } from './parse.ts';

const reread = (body: string[], cv: Canvas) => parseCanvas(body, { type: cv.type }, () => {});

/** a block line with its color and hint set; `undefined` keeps the one written */
function headLine(line: string, cv: Canvas, color: string | null | undefined, text: string | null | undefined): string {
  const [core, tail] = splitTrailingProps(line.trim(), onlyColor);
  const head = readHead(core, cv.type)!;
  const tone = color === undefined ? (tail.color ?? (head.color ? colorOf(head.color) : undefined)) : color;
  const hint = text === undefined ? head.text?.trim() : text;
  return `${padOf(line)}${head.words}${tone ? ` [${serializeProps({ color: tone })}]` : ''}${hint ? `: ${hint}` : ''}`;
}

/**
 * the body with `item` moved to index `to` among its block's items; null when
 * it stays. The items shift through the block's item lines, so comments and
 * blank lines between them keep their place.
 */
export function moveItem(body: string[], cv: Canvas, item: CItem, to: number): string[] | null {
  const list = cv.blocks.find((block) => block.key === item.block)?.items ?? [];
  const from = list.indexOf(item);
  if (from < 0 || to === from || to < 0 || to >= list.length) {
    return null;
  }
  const texts = list.map((other) => body[other.line]);
  texts.splice(to, 0, ...texts.splice(from, 1));
  const out = [...body];
  list.forEach((other, index) => (out[other.line] = texts[index]));
  return out;
}

/** `index` places an item moved to another block (`set block`) among that block's items; at its end by default */
export function editCanvas(body: string[], edit: PartEdit, cv: Canvas, index?: number): PartChange | null {
  const items = itemsOf(cv);
  const block = cv.blocks.find((other) => other.key === edit.id);
  const item = block ? undefined : items.find((other) => other.id === edit.id);
  const heads = cv.blocks.filter((other) => other.line !== undefined && body[other.line] !== undefined);
  const blockPad = heads.length ? padOf(body[heads[0].line!]) : '';
  const itemPad = (target: CBlock) =>
    target.items.length
      ? padOf(body[target.items[0].line])
      : (target.line !== undefined ? padOf(body[target.line]) : blockPad) + '  ';
  /**
   * the body with a new line at index `slot` among the items of block `target` (at its
   * end by default; its head added first when missing), and that line's index
   */
  const append = (
    out: string[],
    target: CBlock,
    text: string,
    pad = itemPad(target),
    slot = target.items.length,
  ): [string[], number] => {
    if (target.line === undefined) {
      out.push(blockPad + target.key, pad + text);
      return [out, out.length - 1];
    }
    const at =
      slot < target.items.length
        ? target.items[Math.max(0, slot)].line
        : (target.items.at(-1)?.line ?? target.line) + 1;
    out.splice(at, 0, pad + text);
    return [out, at];
  };
  /** the change, with the id of the item now at line `at`; `text` must read back when given */
  const at = (out: string[], line: number, text?: string): PartChange | null => {
    const found = itemsOf(reread(out, cv)).find((other) => other.line === line);
    return found && (text === undefined || found.text === text) ? { body: out, id: found.id } : null;
  };
  switch (edit.op) {
    case 'set': {
      const { key, value } = edit;
      if (block) {
        const color = key === 'color' ? value || null : undefined;
        const text = key === 'hint' ? value?.trim() || null : undefined;
        const out = [...body];
        if (block.line === undefined) {
          if (!color && !text) {
            return null;
          }
          out.push(headLine(blockPad + block.key, cv, color, text));
        } else {
          out[block.line] = headLine(body[block.line], cv, color, text);
        }
        // a hint that reads back as something else (`a [red]` is a color) is refused
        const now = reread(out, cv).blocks.find((other) => other.key === block.key)!;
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
        if (!text || text.includes('"')) {
          return null;
        }
        const raw = body[item.line];
        const lead = raw.match(/^\s*(?:[-*]\s+)?/)![0];
        const [core, tail] = splitTrailingProps(raw.slice(lead.length).trim(), onlyColor);
        // text that would read as a block line, a comment or a color is quoted
        const odd = !/[-*]\s+$/.test(lead) && (!!readHead(text, cv.type) || isComment(text) || ITEM_BULLET.test(text));
        const quoted = /^"[^"]*"$/.test(core) || odd || /\]\s*$/.test(text);
        const props = serializeProps(tail);
        out[item.line] = `${lead}${quoted ? quote(text) : text}${props ? ` [${props}]` : ''}`;
        return at(out, item.line, text);
      }
      // `block`
      const to = cv.blocks.find((other) => other.key === value);
      if (!to || to.key === item.block) {
        return null;
      }
      const line = body[item.line].trim();
      const rest = [...body];
      rest.splice(item.line, 1);
      // the target, with its lines shifted past the cut
      const shift = (lineAt: number) => (lineAt > item.line ? lineAt - 1 : lineAt);
      const moved: CBlock = {
        ...to,
        line: to.line === undefined ? undefined : shift(to.line),
        items: to.items.map((other) => ({ ...other, line: shift(other.line) })),
      };
      const [next, newLine] = append(rest, moved, line, itemPad(to), index ?? to.items.length);
      return at(next, newLine);
    }
    case 'up':
    case 'down': {
      if (!item) {
        return null;
      }
      const list = cv.blocks.find((other) => other.key === item.block)!.items;
      const to = list.indexOf(item) + (edit.op === 'up' ? -1 : 1);
      const out = moveItem(body, cv, item, to);
      return out && at(out, list[to].line);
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
      const text = freshText(
        items.map((other) => other.text),
        'New item',
      );
      const [out, newLine] = append([...body], block, `- ${text}`);
      return at(out, newLine);
    }
  }
}
