/** Canvas edits: block colour and hint, item text, colour, block and order. */
import type { PartChange, PartEdit } from '../../plugin.ts';
import { onlyColor, quote, serializeProps, setTrailingProp, splitTrailingProps } from '../../plugin.ts';
import { freshText } from '../mindmap/outline.ts';
import { colorOf, isComment, ITEM_BULLET, padOf } from '../shared.ts';
import { BLOCKS, type CBlock, type CItem, type Canvas, itemsOf, parseCanvas, readHead } from './parse.ts';

const reread = (body: string[], cv: Canvas) => parseCanvas(body, { type: cv.type }, () => {});

/** a block line with its colour and hint set; `undefined` keeps the one written */
function headLine(line: string, cv: Canvas, color: string | null | undefined, text: string | null | undefined): string {
  const [core, tail] = splitTrailingProps(line.trim(), onlyColor);
  const h = readHead(core, cv.type)!;
  const tone = color === undefined ? (tail.color ?? (h.color ? colorOf(h.color) : undefined)) : color;
  const hint = text === undefined ? h.text?.trim() : text;
  return `${padOf(line)}${h.words}${tone ? ` [${serializeProps({ color: tone })}]` : ''}${hint ? `: ${hint}` : ''}`;
}

/**
 * the body with `item` moved to index `k` among its block's items; null when
 * it stays. The items shift through the block's item lines, so comments and
 * blank lines between them keep their place.
 */
export function moveItem(body: string[], cv: Canvas, item: CItem, k: number): string[] | null {
  const list = cv.blocks.find((b) => b.key === item.block)?.items ?? [];
  const from = list.indexOf(item);
  if (from < 0 || k === from || k < 0 || k >= list.length) {
    return null;
  }
  const texts = list.map((x) => body[x.line]);
  texts.splice(k, 0, ...texts.splice(from, 1));
  const out = [...body];
  list.forEach((x, i) => (out[x.line] = texts[i]));
  return out;
}

/** `index` places an item moved to another block (`set block`) among that block's items; at its end by default */
export function editCanvas(body: string[], edit: PartEdit, cv: Canvas, index?: number): PartChange | null {
  const items = itemsOf(cv);
  const block = cv.blocks.find((b) => b.key === edit.id);
  const item = block ? undefined : items.find((x) => x.id === edit.id);
  const heads = cv.blocks.filter((b) => b.line !== undefined && body[b.line] !== undefined);
  const blockPad = heads.length ? padOf(body[heads[0].line!]) : '';
  const itemPad = (b: CBlock) =>
    b.items.length ? padOf(body[b.items[0].line]) : (b.line !== undefined ? padOf(body[b.line]) : blockPad) + '  ';
  const word = (b: CBlock) => BLOCKS[cv.type].find((d) => d.key === b.key)!.aliases[0];
  /**
   * the body with a new line at index `k` among the items of block `b` (at its
   * end by default; its head added first when missing), and that line's index
   */
  const append = (out: string[], b: CBlock, text: string, pad = itemPad(b), k = b.items.length): [string[], number] => {
    if (b.line === undefined) {
      out.push(blockPad + word(b), pad + text);
      return [out, out.length - 1];
    }
    const at = k < b.items.length ? b.items[Math.max(0, k)].line : (b.items.at(-1)?.line ?? b.line) + 1;
    out.splice(at, 0, pad + text);
    return [out, at];
  };
  /** the change, with the id of the item now at line `at`; `text` must read back when given */
  const at = (out: string[], line: number, text?: string): PartChange | null => {
    const it = itemsOf(reread(out, cv)).find((x) => x.line === line);
    return it && (text === undefined || it.text === text) ? { body: out, id: it.id } : null;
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
          out.push(headLine(blockPad + word(block), cv, color, text));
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
        if (!text || text.includes('"')) {
          return null;
        }
        const raw = body[item.line];
        const lead = raw.match(/^\s*(?:[-*]\s+)?/)![0];
        const [core, tail] = splitTrailingProps(raw.slice(lead.length).trim(), onlyColor);
        // text that would read as a block line, a comment or a colour is quoted
        const odd = !/[-*]\s+$/.test(lead) && (!!readHead(text, cv.type) || isComment(text) || ITEM_BULLET.test(text));
        const quoted = /^"[^"]*"$/.test(core) || odd || /\]\s*$/.test(text);
        const s = serializeProps(tail);
        out[item.line] = `${lead}${quoted ? quote(text) : text}${s ? ` [${s}]` : ''}`;
        return at(out, item.line, text);
      }
      // `block`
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
      const [next, i] = append(rest, moved, line, itemPad(to), index ?? to.items.length);
      return at(next, i);
    }
    case 'up':
    case 'down': {
      if (!item) {
        return null;
      }
      const list = cv.blocks.find((b) => b.key === item.block)!.items;
      const k = list.indexOf(item) + (edit.op === 'up' ? -1 : 1);
      const out = moveItem(body, cv, item, k);
      return out && at(out, list[k].line);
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
        items.map((x) => x.text),
        'New item',
      );
      const [out, i] = append([...body], block, `- ${text}`);
      return at(out, i);
    }
  }
}
