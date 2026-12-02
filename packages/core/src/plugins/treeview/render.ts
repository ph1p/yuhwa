/** Treeview rows: their geometry and the SVG drawn for them. */
import type { PanelCtx, Box, Theme } from '../../plugin.ts';
import {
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
  const counts = new Map<string, number>();
  for (const n of nodes) {
    counts.set(bare(n.text), (counts.get(bare(n.text)) ?? 0) + 1);
  }
  return nodes.map((n, i) =>
    /^[\w.-]+$/.test(bare(n.text)) && counts.get(bare(n.text)) === 1 && !/^n\d+$/.test(bare(n.text))
      ? bare(n.text)
      : `n${i + 1}`,
  );
}

const num = (v: string | undefined) => (v !== undefined && /^\d+(\.\d+)?$/.test(v) ? Number(v) : undefined);
const on = (v: string | undefined) => v !== undefined && v !== 'false';
const pick = <T extends string>(v: string | undefined, values: readonly T[], fallback: T): T =>
  values.includes(v as T) ? (v as T) : fallback;
const colorProp = (v: string | undefined) => (v && isSafeCss(v) ? v : undefined);
const COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** the status a folder shows for the changes under it: one kind keeps its colour, a mix reads as modified */
function rollupOf(n: TreeEntry, memo: Map<TreeEntry, Set<Status>>): Set<Status> {
  let set = memo.get(n);
  if (set) {
    return set;
  }
  set = new Set();
  for (const c of n.children) {
    if (c.status && c.status !== 'ignored') {
      set.add(c.status);
    }
    for (const s of rollupOf(c, memo)) {
      set.add(s);
    }
  }
  memo.set(n, set);
  return set;
}

export const ICONS = ['color', 'mono', 'emoji', 'none'] as const;
export const LINES = ['solid', 'rounded', 'dashed', 'dotted', 'none'] as const;
export const SORTS = ['none', 'name', 'folders'] as const;
export const COUNTS = ['collapsed', 'all', 'none'] as const;
export const MARKS = ['letter', 'dot', 'none'] as const;

const geometry = perPass(function geometry(roots: TreeEntry[], ctx: PanelCtx) {
  const { theme, measure, props } = ctx;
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
  const partOf = new Map(all.map((n, i) => [n, parts[i]]));
  const memo = new Map<TreeEntry, Set<Status>>();
  const sizes = new Map<TreeEntry, number>();
  const descendants = (n: TreeEntry): number => {
    let c = sizes.get(n);
    if (c === undefined) {
      sizes.set(n, (c = n.children.reduce((s, k) => s + 1 + descendants(k), 0)));
    }
    return c;
  };
  const smallFs = fs * 0.7;
  const pillW = (t: string) => measure(t, smallFs, 600, theme.mono) + fs * 0.8;

  const ordered = (list: TreeEntry[]) => {
    if (sort === 'none') {
      return list;
    }
    // `...` stays at the end of its folder
    const more = (n: TreeEntry) => Number(ELLIPSIS.test(n.text));
    return [...list].sort(
      (a, b) =>
        more(a) - more(b) ||
        (sort === 'folders' ? Number(isFolder(b)) - Number(isFolder(a)) : 0) ||
        COLLATOR.compare(a.text, b.text),
    );
  };
  // a folder with nothing to say of its own folds into its only child folder
  const plain = (n: TreeEntry) =>
    !n.note && !n.badge && !n.size && !n.status && !n.highlight && !n.dim && !n.icon && !n.tone && !n.collapsed;

  const rows: Row[] = [];
  const visit = (list: TreeEntry[], depth: number, parent?: Row) => {
    const sorted = ordered(list);
    sorted.forEach((top, k) => {
      let n = top;
      const closedAt = (e: TreeEntry) => e.collapsed || (maxDepth !== undefined && depth + 1 >= maxDepth);
      const chain = [bare(n.text)];
      while (compact && n.children.length === 1 && isFolder(n) && isFolder(n.children[0]) && plain(n) && !closedAt(n)) {
        n = n.children[0];
        chain.push(bare(n.text));
      }
      const folder = isFolder(n);
      const more = !folder && ELLIPSIS.test(n.text);
      const open = folder && !closedAt(n) && n.children.length > 0;
      let label = more ? '…' : chain.length > 1 ? chain.join('/') + (n.text.endsWith('/') ? '/' : '') : n.text;
      if (props.slashes === 'false') {
        label = label.replace(/\/$/, '');
      } else if (props.slashes === 'true' && folder && !label.endsWith('/')) {
        label += '/';
      }
      const [auto, autoTone] = folder
        ? [open ? 'folder-open' : 'folder', QUIET_FOLDERS.test(bare(n.text)) ? 'gray' : folderTone]
        : fileIcon(n.text);
      const iconName = n.icon ?? auto;
      const glyphName = TREE_ICONS.includes(iconName) ? iconName : undefined;
      const weight = folder ? 600 : 400;
      const shown = counts === 'all' || (counts === 'collapsed' && !open);
      const count = folder && shown && n.children.length ? String(descendants(n)) : undefined;
      const changes = folder && rollup && !n.status ? rollupOf(n, memo) : undefined;
      const r: Row = {
        node: n,
        part: partOf.get(n)!,
        depth,
        folder,
        open,
        last: k === sorted.length - 1,
        parent,
        more,
        label,
        icon: glyphName ?? 'file',
        iconTone: n.tone ?? (n.status ? STATUS_TONE[n.status] : undefined) ?? (n.icon ? undefined : autoTone),
        iconText: glyphName ? undefined : n.icon,
        textW: segsW(parseInline(label), fs, theme.mono, measure, weight),
        badgeW: n.badge ? measure(n.badge, fs * 0.72, 600, theme.mono) + fs * 0.9 : 0,
        count,
        countW: count ? pillW(count) : 0,
        rollup: changes?.size ? (changes.size === 1 ? [...changes][0] : 'modified') : undefined,
        sizeW: n.size ? measure(n.size, fs * 0.82, 400, theme.mono) : 0,
        y: rows.length * rowH,
        x: depth * indent,
      };
      rows.push(r);
      if (open) {
        visit(n.children, depth + 1, r);
      }
    });
  };
  visit(roots, 0);

  const textX = (r: Row) => (r.more ? r.x + chevW : r.x + chevW + iconW + gap);
  const badgeX = (r: Row) => textX(r) + r.textW + fs * 0.5;
  const countX = (r: Row) => (r.badgeW ? badgeX(r) + r.badgeW : textX(r) + r.textW) + fs * 0.45;
  const nameEnd = (r: Row) => (r.countW ? countX(r) + r.countW : r.badgeW ? badgeX(r) + r.badgeW : textX(r) + r.textW);
  const inline = props.notes === 'inline';
  const noteFs = fs * 0.88;
  let widest = 0;
  for (const r of rows) {
    widest = Math.max(widest, nameEnd(r));
  }
  const noteCol = widest + fs * 1.6;
  const noteX = (r: Row) => (inline ? nameEnd(r) + fs * 0.9 : noteCol);
  const noteW = (r: Row) => (r.node.note ? segsW(parseInline(r.node.note), noteFs, theme.mono, measure, 400) : 0);
  const mark = (r: Row) =>
    marks !== 'none' && ((r.node.status && STATUS_MARK[r.node.status] !== '') || r.rollup !== undefined);
  const anyMark = rows.some(mark);
  let contentW = fs * 4;
  for (const r of rows) {
    contentW = Math.max(contentW, r.node.note ? noteX(r) + noteW(r) : nameEnd(r));
  }
  const sizeW = Math.max(0, ...rows.map((r) => r.sizeW));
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

const dash = (s: string | undefined) => {
  const d = dashFor(s, 1);
  return d ? ` stroke-dasharray="${d}"${s === 'dotted' ? ' stroke-linecap="round"' : ''}` : '';
};

/** the panel's size */
export function measureTreeview(roots: TreeEntry[], ctx: PanelCtx): { w: number; h: number } {
  if (!roots.length) {
    return { w: 0, h: 0 };
  }
  const g = geometry(roots, ctx);
  return { w: g.w, h: g.h };
}

export function renderTreeview(roots: TreeEntry[], box: Box, ctx: PanelCtx): string {
  if (!roots.length) {
    return '';
  }
  const T: Theme = ctx.theme;
  const g = geometry(roots, ctx);
  const { props } = ctx;
  const X = (v: number) => box.x + v;
  const Y = (v: number) => box.y + v;
  const bands: string[] = [];
  const guides: string[] = [];
  const out: string[] = [];
  const lines = pick(props.lines, LINES, LINES[0]);
  const ink = (c: string | undefined, fallback: string) => inkColor(c, T, fallback);
  const guide = ink(colorProp(props['line-color']), T.edge.stroke);
  const highlightTone = colorProp(props['highlight-color']);
  const badgeTone = colorProp(props['badge-color']) ?? 'blue';
  const noteInk = ink(colorProp(props['note-color']), T.node.sub);
  const strikeInk = ink(colorProp(props['strike-color']), T.node.sub);
  const strikeW = num(props['strike-width']) ?? Math.max(1.25, g.fs * 0.11);
  // hairline guides unless the panel sets edge-width
  const guideW = edgeWidthOf(props) ?? 1;
  const guideStyle = `fill="none" stroke="${guide}" stroke-width="${f(guideW)}" stroke-opacity="0.55"${dash(lines)}${lines === 'rounded' ? ' stroke-linejoin="round"' : ''}`;
  const bandR = Math.min(num(props.radius) ?? T.radius, (g.rowH - 2) / 2);
  // a panel made wider (`width`, or a long title) stretches the bands and keeps
  // the size and status columns on its right edge
  const extra = Math.max(0, box.w - g.w);
  const sizeRight = g.sizeRight + extra;
  const markX = g.markX + extra;
  const bandX = f(X(-g.fs * 0.35));
  const bandW = f(g.w + extra + g.fs * 0.7);

  g.rows.forEach((r, k) => {
    const n = r.node;
    const cy = r.y + g.rowH / 2;
    const row: string[] = [];
    if (n.highlight) {
      const tone = n.tone ?? highlightTone;
      const tc = tone ? T.tone(tone) : undefined;
      bands.push(
        `<rect x="${bandX}" y="${f(Y(r.y + 1))}" width="${bandW}" height="${f(g.rowH - 2)}" rx="${f(props.radius ? bandR : Math.min(T.radius, g.rowH / 3))}" fill="${tc?.fill ?? T.accent}"${tc ? '' : ' fill-opacity="0.14"'}/>`,
      );
    } else if (props.rows === 'striped' && k % 2 === 1) {
      bands.push(
        `<rect x="${bandX}" y="${f(Y(r.y))}" width="${bandW}" height="${f(g.rowH)}" fill="${T.node.text}" fill-opacity="0.045"/>`,
      );
    }

    // the guide: down from the parent's icon to the last child, then across to each row
    if (lines !== 'none' && r.parent) {
      const px = r.parent.x + g.anchor;
      const tick = Math.max(px, r.x - g.fs * 0.2);
      if (r.last) {
        const top = r.parent.y + g.rowH / 2 + (g.iconW ? g.iconW / 2 + g.fs * 0.1 : g.fs * 0.5);
        // rounded: the elbow turns on a quarter curve instead of a corner
        const rr = lines === 'rounded' ? Math.min(g.fs * 0.45, tick - px, cy - top) : 0;
        guides.push(
          rr > 0
            ? `<path d="M${f(X(px))},${f(Y(top))}V${f(Y(cy - rr))}Q${f(X(px))},${f(Y(cy))} ${f(X(px + rr))},${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`
            : `<path d="M${f(X(px))},${f(Y(top))}V${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`,
        );
      } else {
        guides.push(`<path d="M${f(X(px))},${f(Y(cy))}H${f(X(tick))}" ${guideStyle}/>`);
      }
    }

    if (g.chevW && r.folder) {
      const cx = X(r.x + g.chevW * 0.45);
      const s = g.fs * 0.22;
      const d = r.open
        ? `M${f(cx - s)},${f(Y(cy) - s / 2)}L${f(cx)},${f(Y(cy) + s / 2)}L${f(cx + s)},${f(Y(cy) - s / 2)}`
        : `M${f(cx - s / 2)},${f(Y(cy) - s)}L${f(cx + s / 2)},${f(Y(cy))}L${f(cx - s / 2)},${f(Y(cy) + s)}`;
      row.push(
        `<path d="${d}" fill="none" stroke="${T.node.sub}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    }

    if (g.iconW && !r.more) {
      const ix = X(r.x + g.chevW);
      const iy = Y(cy - g.iconW / 2);
      if (r.iconText || g.icons === 'emoji') {
        row.push(
          `<text x="${f(ix + g.iconW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(g.fs * 0.95)}">${esc(r.iconText ?? EMOJI[r.icon] ?? '📄')}</text>`,
        );
      } else {
        const mono = g.icons === 'mono';
        const tc = !mono && r.iconTone ? T.tone(r.iconTone) : undefined;
        const stroke = mono || !r.iconTone ? T.node.sub : ink(r.iconTone, T.node.sub);
        const fill = tc?.fill ?? T.node.fill;
        row.push(
          `<g transform="translate(${f(ix)},${f(iy)}) scale(${f(g.iconW / 16)})" stroke-width="1.3" stroke-linejoin="round">${glyph(r.icon, fill, stroke)}</g>`,
        );
      }
    }

    // a drawn strike under the glyphs in the muted ink: text-decoration is as
    // heavy as the letters, takes their colour and swallows hyphens
    if (n.status === 'deleted') {
      const sx = X(g.textX(r));
      row.push(
        `<line x1="${f(sx - g.fs * 0.15)}" y1="${f(Y(cy))}" x2="${f(sx + r.textW + g.fs * 0.15)}" y2="${f(Y(cy))}" stroke="${strikeInk}" stroke-width="${f(strikeW)}" stroke-linecap="round"/>`,
      );
    }
    const statusInk = n.status ? ink(STATUS_TONE[n.status], T.node.text) : undefined;
    const text = r.more ? T.node.sub : n.tone ? ink(n.tone, T.node.text) : (statusInk ?? T.node.text);
    const attrs = [
      n.status === 'deleted' ? ' opacity="0.8"' : '',
      n.status === 'ignored' ? ' opacity="0.55"' : '',
      r.folder ? ' font-weight="600"' : '',
    ].join('');
    row.push(
      `<text x="${f(X(g.textX(r)))}" y="${f(Y(cy))}" dominant-baseline="central" font-size="${f(g.fs)}"${attrs} xml:space="preserve">${tspans(parseInline(r.label), nodeInk(T, text, text), T)}</text>`,
    );

    if (n.badge) {
      const tc = T.tone(n.tone ?? badgeTone);
      const bx = X(g.badgeX(r));
      const bh = g.fs * 1.15;
      row.push(
        `<rect x="${f(bx)}" y="${f(Y(cy) - bh / 2)}" width="${f(r.badgeW)}" height="${f(bh)}" rx="${f(bh / 2)}" fill="${tc?.fill ?? T.node.fill}" stroke="${tc?.stroke ?? T.node.stroke}"/>` +
          `<text x="${f(bx + r.badgeW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(g.fs * 0.72)}" font-weight="600" fill="${tc?.text ?? T.node.text}">${esc(n.badge)}</text>`,
      );
    }

    if (r.count) {
      const cx = X(g.countX(r));
      const ch = g.fs * 1.05;
      row.push(
        `<rect x="${f(cx)}" y="${f(Y(cy) - ch / 2)}" width="${f(r.countW)}" height="${f(ch)}" rx="${f(ch / 2)}" fill="${T.node.sub}" fill-opacity="0.12"/>` +
          `<text x="${f(cx + r.countW / 2)}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(g.smallFs)}" font-weight="600" fill="${T.node.sub}">${r.count}</text>`,
      );
    }

    if (n.note) {
      row.push(
        `<text x="${f(X(g.noteX(r)))}" y="${f(Y(cy))}" dominant-baseline="central" font-size="${f(g.noteFs)}" xml:space="preserve">${tspans(parseInline(n.note), { text: noteInk, sub: noteInk, stroke: noteInk }, T, true)}</text>`,
      );
    }

    if (n.size) {
      row.push(
        `<text x="${f(X(sizeRight))}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="end" font-size="${f(g.fs * 0.82)}" fill="${T.node.sub}">${esc(n.size)}</text>`,
      );
    }

    if (g.mark(r)) {
      const status = n.status ?? r.rollup!;
      const color = ink(STATUS_TONE[status], T.node.text);
      if (g.marks === 'dot' || !n.status) {
        row.push(`<circle cx="${f(X(markX))}" cy="${f(Y(cy))}" r="${f(g.fs * 0.22)}" fill="${color}"/>`);
      } else {
        row.push(
          `<text x="${f(X(markX))}" y="${f(Y(cy))}" dominant-baseline="central" text-anchor="middle" font-size="${f(g.fs * 0.85)}" font-weight="700" fill="${color}">${STATUS_MARK[status]}</text>`,
        );
      }
    }
    out.push(n.dim ? `<g opacity="0.45">${row.join('')}</g>` : row.join(''));
  });
  return bands.join('') + guides.join('') + out.join('');
}
