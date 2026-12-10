/**
 * Mermaid event modeling to yuhwa. Each time frame becomes a node in a lane:
 * UI and processors in "UI / Automation", commands and read models in
 * "Commands / Read models", events in "Events", and one more lane per
 * namespace and type (`External.InventoryChanged`). Frames run left to right
 * in timeline order, joined frame to frame unless the next one is a reset
 * frame; `->> NN` adds a link to frame NN.
 */
import { type Converter, q, toId } from './util.ts';

const FRAME_RE = /^(tf|timeframe|rf|resetframe)\s+(\S+)\s+(\S+)\s+([^\s{[]+)\s*(.*)$/i;
const DATA_RE = /^data\s+([\p{L}\p{N}_.-]+)\s*(?:`(\w+)`)?\s*\{(.*)$/u;
const LINK_RE = /^->>\s*(\S+)\s*/;
const INLINE_RE = /^(?:`(\w+)`)?\s*\{(.*)\}\s*/;
const REF_RE = /^\[\[([^\]]+)\]\]\s*/;

type Kind = 'ui' | 'pcr' | 'cmd' | 'rmo' | 'evt';

const KINDS: Record<string, Kind> = {
  ui: 'ui',
  pcr: 'pcr',
  processor: 'pcr',
  cmd: 'cmd',
  command: 'cmd',
  rmo: 'rmo',
  readmodel: 'rmo',
  evt: 'evt',
  event: 'evt',
};

/** the lane each kind sits in, and its title */
const LANE: Record<Kind, [string, string]> = {
  ui: ['ui', 'UI / Automation'],
  pcr: ['ui', 'UI / Automation'],
  cmd: ['cmd', 'Commands / Read models'],
  rmo: ['cmd', 'Commands / Read models'],
  evt: ['evt', 'Events'],
};

/** event modeling's sticky-note colours */
const CLASSES: [Kind, string][] = [
  ['ui', '[color: slate]'],
  ['pcr', '[color: purple, shape: hexagon]'],
  ['cmd', '[color: blue]'],
  ['rmo', '[color: green]'],
  ['evt', '[color: orange]'],
];

interface Frame {
  num: string;
  id: string;
  kind: Kind;
  label: string;
  lane: string;
  reset: boolean;
  line: number;
  links: string[];
  data: string[];
  ref?: string;
}

export const eventmodeling: Converter = (lines, ctx) => {
  const frames: Frame[] = [];
  const byNum = new Map<string, Frame>();
  const lanes = new Map<string, { title: string; frames: Frame[] }>();
  const data = new Map<string, { fields: string[]; line: number }>();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = l.text.trim();
    if (/^(accTitle|accDescr)\b/.test(t)) {
      ctx.warnOnce('acc', l.line, 'accessibility titles (accTitle, accDescr) are skipped');
      continue;
    }
    const d = t.match(DATA_RE);
    if (d) {
      // the block runs to its closing brace, maybe on the same line
      const body: string[] = [];
      let depth = 1;
      let rest = d[3];
      for (;;) {
        for (const c of rest) {
          depth += c === '{' ? 1 : c === '}' ? -1 : 0;
        }
        body.push(depth > 0 ? rest : rest.replace(/\}\s*$/, ''));
        if (depth <= 0 || i + 1 >= lines.length) {
          break;
        }
        rest = lines[++i].text.trim();
      }
      if (depth > 0) {
        ctx.warn(l.line, `data block "${d[1]}" is missing its closing "}"`);
      }
      typeNote(d[2], l.line, ctx);
      if (data.has(d[1])) {
        ctx.warn(l.line, `data block "${d[1]}" is defined twice: the later one is used`);
      }
      data.set(d[1], { fields: fieldsOf(body.join('\n')), line: l.line });
      continue;
    }
    const m = t.match(FRAME_RE);
    if (!m) {
      ctx.warn(l.line, `could not read "${t}"`);
      continue;
    }
    const [, word, num, type, entity] = m;
    let rest = m[5];
    const kind = KINDS[type.toLowerCase()];
    if (!kind) {
      ctx.warn(l.line, `unknown entity type "${type}" (use ui, pcr, cmd, rmo or evt): the frame was skipped`);
      continue;
    }
    if (byNum.has(num)) {
      ctx.warn(l.line, `time frame ${num} is used twice: the later one was skipped`);
      continue;
    }
    // `Ns.Entity`: a lane per namespace and lane kind
    const dot = entity.lastIndexOf('.');
    const ns = dot > 0 ? entity.slice(0, dot) : '';
    const [laneKey, laneTitle] = LANE[kind];
    const lane = ns ? toId(`${ns}_${laneKey}`) : laneKey;
    const f: Frame = {
      num,
      id: toId(`f${num}`),
      kind,
      label: dot > 0 ? entity.slice(dot + 1) : entity,
      lane,
      reset: /^r/i.test(word),
      line: l.line,
      links: [],
      data: [],
    };
    while (rest) {
      const link = rest.match(LINK_RE);
      const inline = rest.match(INLINE_RE);
      const ref = rest.match(REF_RE);
      if (link) {
        f.links.push(link[1]);
        rest = rest.slice(link[0].length);
      } else if (inline) {
        typeNote(inline[1], l.line, ctx);
        f.data.push(...fieldsOf(inline[2]));
        rest = rest.slice(inline[0].length);
      } else if (ref) {
        f.ref = ref[1].trim();
        rest = rest.slice(ref[0].length);
      } else {
        ctx.warn(l.line, `could not read "${rest}" after frame ${num}: it was skipped`);
        break;
      }
    }
    frames.push(f);
    byNum.set(num, f);
    if (!lanes.has(lane)) {
      lanes.set(lane, { title: ns ? `${ns}: ${laneTitle}` : laneTitle, frames: [] });
    }
    lanes.get(lane)!.frames.push(f);
  }
  // data blocks fill in the frames that name them
  const used = new Set<string>();
  for (const f of frames) {
    if (!f.ref) {
      continue;
    }
    const block = data.get(f.ref);
    if (block) {
      used.add(f.ref);
      f.data.push(...block.fields);
    } else {
      ctx.warn(f.line, `data block "${f.ref}" is not defined`);
    }
  }
  for (const [id, block] of data) {
    if (!used.has(id)) {
      ctx.warn(block.line, `data block "${id}" is not used by any time frame`);
    }
  }

  const out: string[] = [];
  if (ctx.title !== undefined) {
    out.push(`title: ${ctx.title}`);
  }
  out.push('direction: right', 'lanes: true', '');
  const kinds = new Set(frames.map((f) => f.kind));
  for (const [kind, props] of CLASSES) {
    if (kinds.has(kind)) {
      out.push(`.${kind} ${props}`);
    }
  }
  for (const [id, lane] of lanes) {
    out.push('', `group ${id} ${q(lane.title)} {`);
    for (const f of lane.frames) {
      const sub = f.data.length ? ` [sub: ${q(f.data.join(', '))}]` : '';
      out.push(`  ${f.id} ${q(f.label)} .${f.kind}${sub}`);
    }
    out.push('}');
  }
  // the timeline: frame numbers in order, each joined to the next unless that one resets
  const timeline = [...frames].sort((a, b) => numOrder(a.num, b.num));
  const edges = new Set<string>();
  const edge = (a: Frame, b: Frame, tail = '') => {
    if (a !== b) {
      edges.add(`${a.id} -> ${b.id}${tail}`);
    }
  };
  timeline.forEach((f, i) => {
    const next = timeline[i + 1];
    // a reset frame has no relation to the one before, but keeps its place on the timeline
    if (next) {
      edge(f, next, next.reset ? ': [opacity: 0]' : '');
    }
  });
  for (const f of frames) {
    for (const n of f.links) {
      const to = byNum.get(n);
      if (to) {
        edge(f, to);
      } else {
        ctx.warn(f.line, `frame ${f.num} links to frame ${n}, which does not exist`);
      }
    }
  }
  if (edges.size) {
    out.push('', ...edges);
  }
  return out;
};

/** frame numbers compare as numbers when both are, else as text */
function numOrder(a: string, b: string): number {
  const [x, y] = [Number(a), Number(b)];
  return Number.isFinite(x) && Number.isFinite(y) ? x - y : a.localeCompare(b);
}

/** `name: string, price: 20.4` or a JSON object's top-level entries, one string each */
function fieldsOf(body: string): string[] {
  const inner = body.trim().replace(/^\{|\}$/g, '');
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let quote = '';
  for (const c of inner) {
    if (quote) {
      quote = c === quote ? '' : quote;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '{' || c === '[') {
      depth++;
    } else if (c === '}' || c === ']') {
      depth--;
    } else if ((c === ',' || c === '\n') && !depth) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out
    .map((s) =>
      s
        .trim()
        .replace(/^["']([^"']*)["']\s*:/, '$1:')
        .replace(/:\s*["']([^"']*)["']$/, ': $1')
        .replace(/\s+/g, ' '),
    )
    .filter(Boolean);
}

/** a `json`, `md` … type prefix: Mermaid draws them all as text, and so does yuhwa */
function typeNote(type: string | undefined, line: number, ctx: Parameters<Converter>[1]): void {
  if (type) {
    ctx.warnOnce('data-type', line, `data types such as \`${type}\` are shown as plain text`);
  }
}
