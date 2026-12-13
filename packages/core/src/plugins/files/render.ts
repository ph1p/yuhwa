/** Files panel rows: their geometry and the SVG drawn for them. */
import type { PanelCtx, Box } from '../../plugin.ts';
import {
  startMeasure,
  isSafeCss,
  dashFor,
  perPass,
  esc,
  f,
  inkColor,
  nodeInk,
  parseInline,
  segsW,
  tspans,
  edgeWidthOf,
} from '../../plugin.ts';
import {
  bare,
  ELLIPSIS,
  isFolder,
  type Status,
  STATUS_MARK,
  STATUS_TONE,
  TREE_ICONS,
  type TreeEntry,
  walk,
} from './parse.ts';
import { EMOJI, fileIcon, glyph, QUIET_FOLDERS } from './icons.ts';
import { pick } from '../shared.ts';

interface Row {
  node: TreeEntry;
  part: string;
  depth: number;
  folder: boolean;
  open: boolean;
  /** last visible child of its parent: the guide line stops here */
  last: boolean;
  parent?: Row;
  /** a `...` entry: "more files" */
  more: boolean;
  label: string;
  icon: string;
  iconTone: string | undefined;
  /** an `icon:` that is not a glyph name: drawn as text */
  iconText?: string;
  textW: number;
  badgeW: number;
  /** entries under a folder, shown as a pill after its name */
  count?: string;
  countW: number;
  /** the status a folder rolls up from the files under it */
  rollup?: Status;
  sizeW: number;
  y: number;
  x: number;
}

export function entryParts(nodes: TreeEntry[]): string[] {
  const names = nodes.map((entry) => bare(entry.text));
  const counts = new Map<string, number>();
  for (const name of names) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return names.map((name, index) =>
    /^[\w.-]+$/.test(name) && counts.get(name) === 1 && !/^n\d+$/.test(name) ? name : `n${index + 1}`,
  );
}

const num = (value: string | undefined) =>
  value !== undefined && /^\d+(\.\d+)?$/.test(value) ? Number(value) : undefined;
const on = (value: string | undefined) => value !== undefined && value !== 'false';
const colorProp = (value: string | undefined) => (value && isSafeCss(value) ? value : undefined);
const COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** the status a folder shows for the changes under it: one kind keeps its color, a mix reads as modified */
function rollupOf(entry: TreeEntry, memo: Map<TreeEntry, Set<Status>>): Set<Status> {
  let set = memo.get(entry);
  if (set) {
    return set;
  }
  set = new Set();
  for (const child of entry.children) {
    if (child.status && child.status !== 'ignored') {
      set.add(child.status);
    }
    for (const status of rollupOf(child, memo)) {
      set.add(status);
    }
  }
  memo.set(entry, set);
  return set;
}

export const ICONS = ['color', 'mono', 'emoji', 'none'] as const;
export const LINES = ['solid', 'rounded', 'dashed', 'dotted', 'none'] as const;
export const SORTS = ['none', 'name', 'folders'] as const;
export const COUNTS = ['collapsed', 'all', 'none'] as const;
export const MARKS = ['letter', 'dot', 'none'] as const;

const geometry = perPass(function geometry(roots: TreeEntry[], ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
  // names and notes are start-anchored, so they take the fallback slack
  const textMeasure = startMeasure(measure);
  const fs = ctx.fs * 0.92;
  const icons = pick(props.icons, ICONS, ICONS[0]);
  const sort = pick(props.sort, SORTS, SORTS[0]);
  const counts = props.counts === 'true' ? 'all' : pick(props.counts, COUNTS, COUNTS[0]);
  const marks = pick(props.marks, MARKS, MARKS[0]);
  const rollup = props.rollup !== 'false' && marks !== 'none';
  const compact = on(props.compact);
  const chevrons = on(props.chevrons);
  const maxDepth = num(props.depth);
  const folderTone = colorProp(props['folder-color']) ?? 'amber';
  const rowH = fs * ({ compact: 1.45, relaxed: 2.15 }[props.spacing as string] ?? 1.8);
  const iconW = icons === 'none' ? 0 : fs * 1.1;
  const chevW = chevrons ? fs * 0.85 : 0;
  const gap = icons === 'none' ? 0 : fs * 0.45;
  // the guide line runs under the middle of the icon
  const anchor = chevW + (iconW ? iconW / 2 : fs * 0.3);
  const indent = num(props.indent) ?? anchor + fs * 0.75;
  const all = walk(roots);
  const parts = entryParts(all);
  const partOf = new Map(all.map((entry, index) => [entry, parts[index]]));
  const memo = new Map<TreeEntry, Set<Status>>();
  const sizes = new Map<TreeEntry, number>();
  const descendants = (entry: TreeEntry): number => {
    let total = sizes.get(entry);
    if (total === undefined) {
      sizes.set(entry, (total = entry.children.reduce((sum, child) => sum + 1 + descendants(child), 0)));
    }
    return total;
  };
  const smallFs = fs * 0.7;
  const pillW = (text: string) => measure(text, smallFs, 600, theme.mono) + fs * 0.8;

  const ordered = (list: TreeEntry[]) => {
    if (sort === 'none') {
      return list;
    }
    // `...` stays at the end of its folder
    const more = (entry: TreeEntry) => Number(ELLIPSIS.test(entry.text));
    return [...list].sort(
      (a, b) =>
        more(a) - more(b) ||
        (sort === 'folders' ? Number(isFolder(b)) - Number(isFolder(a)) : 0) ||
        COLLATOR.compare(a.text, b.text),
    );
  };
  // a folder with nothing to say of its own folds into its only child folder
  const plain = (entry: TreeEntry) =>
    !entry.note &&
    !entry.badge &&
    !entry.size &&
    !entry.status &&
    !entry.highlight &&
    !entry.dim &&
    !entry.icon &&
    !entry.tone &&
    !entry.collapsed;

  const rows: Row[] = [];
  const visit = (list: TreeEntry[], depth: number, parent?: Row) => {
    const sorted = ordered(list);
    sorted.forEach((top, index) => {
      let entry = top;
      const closedAt = (candidate: TreeEntry) =>
        candidate.collapsed || (maxDepth !== undefined && depth + 1 >= maxDepth);
      const chain = [bare(entry.text)];
      while (
        compact &&
        entry.children.length === 1 &&
        isFolder(entry) &&
        isFolder(entry.children[0]) &&
        plain(entry) &&
        !closedAt(entry)
      ) {
        entry = entry.children[0];
        chain.push(bare(entry.text));
      }
      const folder = isFolder(entry);
      const more = !folder && ELLIPSIS.test(entry.text);
      const open = folder && !closedAt(entry) && entry.children.length > 0;
      let label = more ? '…' : chain.length > 1 ? chain.join('/') + (entry.text.endsWith('/') ? '/' : '') : entry.text;
      if (props.slashes === 'false') {
        label = label.replace(/\/$/, '');
      } else if (props.slashes === 'true' && folder && !label.endsWith('/')) {
        label += '/';
      }
      const [auto, autoTone] = folder
        ? [open ? 'folder-open' : 'folder', QUIET_FOLDERS.test(bare(entry.text)) ? 'gray' : folderTone]
        : fileIcon(entry.text);
      const iconName = entry.icon ?? auto;
      const glyphName = TREE_ICONS.includes(iconName) ? iconName : undefined;
      const weight = folder ? 600 : 400;
      const shown = counts === 'all' || (counts === 'collapsed' && !open);
      const count = folder && shown && entry.children.length ? String(descendants(entry)) : undefined;
      const changes = folder && rollup && !entry.status ? rollupOf(entry, memo) : undefined;
      const row: Row = {
        node: entry,
        part: partOf.get(entry)!,
        depth,
        folder,
        open,
        last: index === sorted.length - 1,
        parent,
        more,
        label,
        icon: glyphName ?? 'file',
        iconTone:
          entry.tone ?? (entry.status ? STATUS_TONE[entry.status] : undefined) ?? (entry.icon ? undefined : autoTone),
        iconText: glyphName ? undefined : entry.icon,
        textW: segsW(parseInline(label), fs, theme.mono, textMeasure, weight),
        badgeW: entry.badge ? measure(entry.badge, fs * 0.72, 600, theme.mono) + fs * 0.9 : 0,
        count,
        countW: count ? pillW(count) : 0,
        rollup: changes?.size ? (changes.size === 1 ? [...changes][0] : 'modified') : undefined,
        sizeW: entry.size ? measure(entry.size, fs * 0.82, 400, theme.mono) : 0,
        y: rows.length * rowH,
        x: depth * indent,
      };
      rows.push(row);
      if (open) {
        visit(entry.children, depth + 1, row);
      }
    });
  };
  visit(roots, 0);

  const textX = (row: Row) => (row.more ? row.x + chevW : row.x + chevW + iconW + gap);
  const badgeX = (row: Row) => textX(row) + row.textW + fs * 0.5;
  const countX = (row: Row) => (row.badgeW ? badgeX(row) + row.badgeW : textX(row) + row.textW) + fs * 0.45;
  const nameEnd = (row: Row) =>
    row.countW ? countX(row) + row.countW : row.badgeW ? badgeX(row) + row.badgeW : textX(row) + row.textW;
  const inline = props.notes === 'inline';
  const noteFs = fs * 0.88;
  let widest = 0;
  for (const row of rows) {
    widest = Math.max(widest, nameEnd(row));
  }
  const noteCol = widest + fs * 1.6;
  const noteX = (row: Row) => (inline ? nameEnd(row) + fs * 0.9 : noteCol);
  const noteW = (row: Row) =>
    row.node.note ? segsW(parseInline(row.node.note), noteFs, theme.mono, textMeasure, 400) : 0;
  const mark = (row: Row) =>
    marks !== 'none' && ((row.node.status && STATUS_MARK[row.node.status] !== '') || row.rollup !== undefined);
  const anyMark = rows.some(mark);
  let contentW = fs * 4;
  for (const row of rows) {
    contentW = Math.max(contentW, row.node.note ? noteX(row) + noteW(row) : nameEnd(row));
  }
  const sizeW = Math.max(0, ...rows.map((row) => row.sizeW));
  const sizeRight = sizeW ? contentW + fs * 1.4 + sizeW : contentW;
  const markX = sizeRight + fs * 1.2;
  return {
    rows,
    fs,
    smallFs,
    noteFs,
    rowH,
    icons,
    marks,
    iconW,
    chevW,
    anchor,
    textX,
    badgeX,
    countX,
    noteX,
    sizeRight,
    markX,
    mark,
    w: anyMark ? markX + fs * 0.8 : sizeRight,
    h: rows.length * rowH,
  };
});

const dash = (style: string | undefined) => {
  const dasharray = dashFor(style, 1);
  return dasharray ? ` stroke-dasharray="${dasharray}"${style === 'dotted' ? ' stroke-linecap="round"' : ''}` : '';
};

/** the panel's size */
export function measureFiles(roots: TreeEntry[], ctx: PanelCtx): { w: number; h: number } {
  if (!roots.length) {
    return { w: 0, h: 0 };
  }
  const layout = geometry(roots, ctx);
  return { w: layout.w, h: layout.h };
}

export function renderFiles(roots: TreeEntry[], box: Box, ctx: PanelCtx): string {
  if (!roots.length) {
    return '';
  }
  const theme = ctx.theme;
  const layout = geometry(roots, ctx);
  const { props } = ctx;
  const X = (value: number) => box.x + value;
  const Y = (value: number) => box.y + value;
  const bands: string[] = [];
  const guides: string[] = [];
  const out: string[] = [];
  const lines = pick(props.lines, LINES, LINES[0]);
  const ink = (color: string | undefined, fallback: string) => inkColor(color, theme, fallback);
  const guide = ink(colorProp(props['line-color']), theme.edge.stroke);
  const highlightTone = colorProp(props['highlight-color']);
  const badgeTone = colorProp(props['badge-color']) ?? 'blue';
  const noteInk = ink(colorProp(props['note-color']), theme.node.sub);
  const strikeInk = ink(colorProp(props['strike-color']), theme.node.sub);
  const strikeW = num(props['strike-width']) ?? Math.max(1.25, layout.fs * 0.11);
  // hairline guides unless the panel sets edge-width
  const guideW = edgeWidthOf(props) ?? 1;
  const guideStyle = `fill="none" stroke="${guide}" stroke-width="${f(guideW)}" stroke-opacity="0.55"${dash(lines)}${lines === 'rounded' ? ' stroke-linejoin="round"' : ''}`;
  const bandR = Math.min(num(props.radius) ?? theme.radius, (layout.rowH - 2) / 2);
  // a panel made wider (`width`, or a long title) stretches the bands and keeps
  // the size and status columns on its right edge
  const extra = Math.max(0, box.w - layout.w);
  const sizeRight = layout.sizeRight + extra;
  const markX = layout.markX + extra;
  const bandX = f(X(-layout.fs * 0.35));
  const bandW = f(layout.w + extra + layout.fs * 0.7);

  layout.rows.forEach((row, index) => {
    const entry = row.node;
    const cy = row.y + layout.rowH / 2;
    const parts: string[] = [];
    if (entry.highlight) {
      const tone = entry.tone ?? highlightTone;
      const toneColors = tone ? theme.tone(tone) : undefined;
      bands.push(
        `<rect x="${bandX}" y="${f(Y(row.y + 1))}" width="${bandW}" height="${f(layout.rowH - 2)}" rx="${f(props.radius ? bandR : Math.min(theme.radius, layout.rowH / 3))}" fill="${toneColors?.fill ?? theme.accent}"${toneColors ? '' : ' fill-opacity="0.14"'}/>`,
      );
    } else if (props.rows === 'striped' && index % 2 === 1) {
      bands.push(
        `<rect x="${bandX}" y="${f(Y(row.y))}" width="${bandW}" height="${f(layout.rowH)}" fill="${theme.node.text}" fill-opacity="0.045"/>`,
      );
    }

    // the guide: down from the parent's icon to the last child, then across to each row
    if (lines !== 'none' && row.parent) {
      const parentX = row.parent.x + layout.anchor;
      const tick = Math.max(parentX, row.x - layout.fs * 0.2);
      if (row.last) {
        const top =
          row.parent.y + layout.rowH / 2 + (layout.iconW ? layout.iconW / 2 + layout.fs * 0.1 : layout.fs * 0.5);
        // rounded: the elbow turns on a quarter curve instead of a corner
        const elbow = lines === 'rounded' ? Math.min(layout.fs * 0.45, tick - parentX, cy - top) : 0;
        guides.push(
          elbow > 0
            ? `<path d="M${f(X(parentX))},${f(Y(top))}V${f(Y(cy - elbow))}Q${f(X(parentX))},${f(Y(cy))} ${f(X(parentX + elbow))},${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`
            : `<path d="M${f(X(parentX))},${f(Y(top))}V${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`,
        );
      } else {
        guides.push(`<path d="M${f(X(parentX))},${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`);
      }
    }

    if (layout.chevW && row.folder) {
      const cx = X(row.x + layout.chevW * 0.45);
      const size = layout.fs * 0.22;
      const path = row.open
        ? `M${f(cx - size)},${f(Y(cy) - size / 2)}L${f(cx)},${f(Y(cy) + size / 2)}L${f(cx + size)},${f(Y(cy) - size / 2)}`
        : `M${f(cx - size / 2)},${f(Y(cy) - size)}L${f(cx + size / 2)},${f(Y(cy))}L${f(cx - size / 2)},${f(Y(cy) + size)}`;
      parts.push(
        `<path d="${path}" fill="none" stroke="${theme.node.sub}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    }

    if (layout.iconW && !row.more) {
      const iconX = X(row.x + layout.chevW);
      const iconY = Y(cy - layout.iconW / 2);
      if (row.iconText || layout.icons === 'emoji') {
        parts.push(
          `<text x="${f(iconX + layout.iconW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(layout.fs * 0.95)}">${esc(row.iconText ?? EMOJI[row.icon] ?? '📄')}</text>`,
        );
      } else {
        const mono = layout.icons === 'mono';
        const toneColors = !mono && row.iconTone ? theme.tone(row.iconTone) : undefined;
        const stroke = mono || !row.iconTone ? theme.node.sub : ink(row.iconTone, theme.node.sub);
        const fill = toneColors?.fill ?? theme.node.fill;
        parts.push(
          `<g transform="translate(${f(iconX)},${f(iconY)}) scale(${f(layout.iconW / 16)})" stroke-width="1.3" stroke-linejoin="round">${glyph(row.icon, fill, stroke)}</g>`,
        );
      }
    }

    // a drawn strike under the glyphs in the muted ink: text-decoration is as
    // heavy as the letters, takes their color and swallows hyphens
    if (entry.status === 'deleted') {
      const strikeX = X(layout.textX(row));
      parts.push(
        `<line x1="${f(strikeX - layout.fs * 0.15)}" y1="${f(Y(cy))}" x2="${f(strikeX + row.textW + layout.fs * 0.15)}" y2="${f(Y(cy))}" stroke="${strikeInk}" stroke-width="${f(strikeW)}" stroke-linecap="round"/>`,
      );
    }
    const statusInk = entry.status ? ink(STATUS_TONE[entry.status], theme.node.text) : undefined;
    const text = row.more
      ? theme.node.sub
      : entry.tone
        ? ink(entry.tone, theme.node.text)
        : (statusInk ?? theme.node.text);
    const attrs = [
      entry.status === 'deleted' ? ' opacity="0.8"' : '',
      entry.status === 'ignored' ? ' opacity="0.55"' : '',
      row.folder ? ' font-weight="600"' : '',
    ].join('');
    parts.push(
      `<text x="${f(X(layout.textX(row)))}" y="${f(Y(cy))}" dominant-baseline="central" font-size="${f(layout.fs)}"${attrs} xml:space="preserve">${tspans(parseInline(row.label), nodeInk(theme, text, text), theme)}</text>`,
    );

    if (entry.badge) {
      const toneColors = theme.tone(entry.tone ?? badgeTone);
      const badgeLeft = X(layout.badgeX(row));
      const badgeHeight = layout.fs * 1.15;
      parts.push(
        `<rect x="${f(badgeLeft)}" y="${f(Y(cy) - badgeHeight / 2)}" width="${f(row.badgeW)}" height="${f(badgeHeight)}" rx="${f(badgeHeight / 2)}" fill="${toneColors?.fill ?? theme.node.fill}" stroke="${toneColors?.stroke ?? theme.node.stroke}"/>` +
          `<text x="${f(badgeLeft + row.badgeW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(layout.fs * 0.72)}" font-weight="600" fill="${toneColors?.text ?? theme.node.text}">${esc(entry.badge)}</text>`,
      );
    }

    if (row.count) {
      const cx = X(layout.countX(row));
      const pillHeight = layout.fs * 1.05;
      parts.push(
        `<rect x="${f(cx)}" y="${f(Y(cy) - pillHeight / 2)}" width="${f(row.countW)}" height="${f(pillHeight)}" rx="${f(pillHeight / 2)}" fill="${theme.node.sub}" fill-opacity="0.12"/>` +
          `<text x="${f(cx + row.countW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(layout.smallFs)}" font-weight="600" fill="${theme.node.sub}">${row.count}</text>`,
      );
    }

    if (entry.note) {
      parts.push(
        `<text x="${f(X(layout.noteX(row)))}" y="${f(Y(cy))}" dominant-baseline="central" font-size="${f(layout.noteFs)}" xml:space="preserve">${tspans(parseInline(entry.note), { text: noteInk, sub: noteInk, stroke: noteInk }, theme, true)}</text>`,
      );
    }

    if (entry.size) {
      parts.push(
        `<text x="${f(X(sizeRight))}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="end" font-size="${f(layout.fs * 0.82)}" fill="${theme.node.sub}">${esc(entry.size)}</text>`,
      );
    }

    if (layout.mark(row)) {
      const status = entry.status ?? row.rollup!;
      const color = ink(STATUS_TONE[status], theme.node.text);
      if (layout.marks === 'dot' || !entry.status) {
        parts.push(`<circle cx="${f(X(markX))}" cy="${f(Y(cy))}" r="${f(layout.fs * 0.22)}" fill="${color}"/>`);
      } else {
        parts.push(
          `<text x="${f(X(markX))}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(layout.fs * 0.85)}" font-weight="700" fill="${color}">${STATUS_MARK[status]}</text>`,
        );
      }
    }
    out.push(entry.dim ? `<g opacity="0.45">${parts.join('')}</g>` : parts.join(''));
  });
  return bands.join('') + guides.join('') + out.join('');
}
