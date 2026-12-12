/**
 * Mermaid event modeling to yuhwa. Each time frame becomes a node in a lane:
 * UI and processors in "UI / Automation", commands and read models in
 * "Commands / Read models", events in "Events", and one more lane per
 * namespace and type (`External.InventoryChanged`). Frames run left to right
 * in timeline order, joined frame to frame unless the next one is a reset
 * frame; `->> NN` adds a link to frame NN.
 */
import { type Converter, quote, settingValue, toId } from './util.ts';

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

/** event modeling's sticky-note colors */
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
    const line = lines[i];
    const text = line.text.trim();
    if (/^(accTitle|accDescr)\b/.test(text)) {
      ctx.warnOnce('acc', line.line, 'accessibility titles (accTitle, accDescr) are skipped');
      continue;
    }
    const dataMatch = text.match(DATA_RE);
    if (dataMatch) {
      // the block runs to its closing brace, maybe on the same line
      const body: string[] = [];
      let depth = 1;
      let rest = dataMatch[3];
      for (;;) {
        for (const char of rest) {
          depth += char === '{' ? 1 : char === '}' ? -1 : 0;
        }
        body.push(depth > 0 ? rest : rest.replace(/\}\s*$/, ''));
        if (depth <= 0 || i + 1 >= lines.length) {
          break;
        }
        rest = lines[++i].text.trim();
      }
      if (depth > 0) {
        ctx.warn(line.line, `data block "${dataMatch[1]}" is missing its closing "}"`);
      }
      typeNote(dataMatch[2], line.line, ctx);
      if (data.has(dataMatch[1])) {
        ctx.warn(line.line, `data block "${dataMatch[1]}" is defined twice: the later one is used`);
      }
      data.set(dataMatch[1], { fields: fieldsOf(body.join('\n')), line: line.line });
      continue;
    }
    const frameMatch = text.match(FRAME_RE);
    if (!frameMatch) {
      ctx.warn(line.line, `could not read "${text}"`);
      continue;
    }
    const [, word, num, type, entity] = frameMatch;
    let rest = frameMatch[5];
    const kind = KINDS[type.toLowerCase()];
    if (!kind) {
      ctx.warn(line.line, `unknown entity type "${type}" (use ui, pcr, cmd, rmo or evt): the frame was skipped`);
      continue;
    }
    if (byNum.has(num)) {
      ctx.warn(line.line, `time frame ${num} is used twice: the later one was skipped`);
      continue;
    }
    // `Ns.Entity`: a lane per namespace and lane kind
    const dot = entity.lastIndexOf('.');
    const namespaceName = dot > 0 ? entity.slice(0, dot) : '';
    const [laneKey, laneTitle] = LANE[kind];
    const lane = namespaceName ? toId(`${namespaceName}_${laneKey}`) : laneKey;
    const frame: Frame = {
      num,
      id: toId(`f${num}`),
      kind,
      label: dot > 0 ? entity.slice(dot + 1) : entity,
      lane,
      reset: /^r/i.test(word),
      line: line.line,
      links: [],
      data: [],
    };
    while (rest) {
      const link = rest.match(LINK_RE);
      const inline = rest.match(INLINE_RE);
      const ref = rest.match(REF_RE);
      if (link) {
        frame.links.push(link[1]);
        rest = rest.slice(link[0].length);
      } else if (inline) {
        typeNote(inline[1], line.line, ctx);
        frame.data.push(...fieldsOf(inline[2]));
        rest = rest.slice(inline[0].length);
      } else if (ref) {
        frame.ref = ref[1].trim();
        rest = rest.slice(ref[0].length);
      } else {
        ctx.warn(line.line, `could not read "${rest}" after frame ${num}: it was skipped`);
        break;
      }
    }
    frames.push(frame);
    byNum.set(num, frame);
    if (!lanes.has(lane)) {
      lanes.set(lane, { title: namespaceName ? `${namespaceName}: ${laneTitle}` : laneTitle, frames: [] });
    }
    lanes.get(lane)!.frames.push(frame);
  }
  // data blocks fill in the frames that name them
  const used = new Set<string>();
  for (const frame of frames) {
    if (!frame.ref) {
      continue;
    }
    const block = data.get(frame.ref);
    if (block) {
      used.add(frame.ref);
      frame.data.push(...block.fields);
    } else {
      ctx.warn(frame.line, `data block "${frame.ref}" is not defined`);
    }
  }
  for (const [id, block] of data) {
    if (!used.has(id)) {
      ctx.warn(block.line, `data block "${id}" is not used by any time frame`);
    }
  }

  const out: string[] = [];
  if (ctx.title !== undefined) {
    out.push(`title: ${settingValue(ctx.title)}`);
  }
  out.push('direction: right', 'lanes: true', '');
  const kinds = new Set(frames.map((frame) => frame.kind));
  for (const [kind, props] of CLASSES) {
    if (kinds.has(kind)) {
      out.push(`.${kind} ${props}`);
    }
  }
  for (const [id, lane] of lanes) {
    out.push('', `group ${id} ${quote(lane.title)} {`);
    for (const frame of lane.frames) {
      const sub = frame.data.length ? ` [sub: ${quote(frame.data.join(', '))}]` : '';
      out.push(`  ${frame.id} ${quote(frame.label)} .${frame.kind}${sub}`);
    }
    out.push('}');
  }
  // the timeline: frame numbers in order, each joined to the next unless that one resets
  const timeline = [...frames].sort((left, right) => numOrder(left.num, right.num));
  const edges = new Set<string>();
  const edge = (from: Frame, to: Frame, tail = '') => {
    if (from !== to) {
      edges.add(`${from.id} -> ${to.id}${tail}`);
    }
  };
  timeline.forEach((frame, i) => {
    const next = timeline[i + 1];
    // a reset frame has no relation to the one before, but keeps its place on the timeline
    if (next) {
      edge(frame, next, next.reset ? ': [opacity: 0]' : '');
    }
  });
  for (const frame of frames) {
    for (const linked of frame.links) {
      const to = byNum.get(linked);
      if (to) {
        edge(frame, to);
      } else {
        ctx.warn(frame.line, `frame ${frame.num} links to frame ${linked}, which does not exist`);
      }
    }
  }
  if (edges.size) {
    out.push('', ...edges);
  }
  return out;
};

/** frame numbers compare as numbers when both are, else as text */
function numOrder(left: string, right: string) {
  const [x, y] = [Number(left), Number(right)];
  return Number.isFinite(x) && Number.isFinite(y) ? x - y : left.localeCompare(right);
}

/** `name: string, price: 20.4` or a JSON object's top-level entries, one string each */
function fieldsOf(body: string) {
  const inner = body.trim().replace(/^\{|\}$/g, '');
  const out: string[] = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (const char of inner) {
    if (quote) {
      quote = char === quote ? '' : quote;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '{' || char === '[') {
      depth++;
    } else if (char === '}' || char === ']') {
      depth--;
    } else if ((char === ',' || char === '\n') && !depth) {
      out.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  out.push(current);
  return out
    .map((field) =>
      field
        .trim()
        .replace(/^["']([^"']*)["']\s*:/, '$1:')
        .replace(/:\s*["']([^"']*)["']$/, ': $1')
        .replace(/\s+/g, ' '),
    )
    .filter(Boolean);
}

/** a `json`, `md` … type prefix: Mermaid draws them all as text, and so does yuhwa */
function typeNote(type: string | undefined, line: number, ctx: Parameters<Converter>[1]) {
  if (type) {
    ctx.warnOnce('data-type', line, `data types such as \`${type}\` are shown as plain text`);
  }
}
