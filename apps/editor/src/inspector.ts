/** The sidebar: the diagram's settings, or the selected element's props. */
import {
  setProp,
  setSetting,
  addEdge,
  PANEL_PROP_HELP,
  lineStyle,
  SHAPES,
  themeNames,
  registry,
  optionKind,
  ENUMS,
  ALIGN_SIDES,
  SETTING_VALUES,
} from 'yuhwa';
import { inspector } from './dom.ts';
import { app, panelDecl, S } from './state.ts';
import {
  button,
  colorField,
  commitLabel,
  explained,
  fontField,
  help,
  hint,
  inheritedGap,
  labelOf,
  numberField,
  dateField,
  partsList,
  resetButton,
  scope,
  section,
  select,
  shades,
  textField,
  toggle,
  toneField,
} from './inspector/fields.ts';

const LINE_STYLES = ['', ...ENUMS.style];
const CURVES = ['', ...SETTING_VALUES.curve];

const SETTING_HINT =
  "Click a box, edge, group or panel to style it · <kbd>Shift</kbd>-click nodes to select and group them · double-click to edit text · drag to move · drag an edge to bend it · drag a panel's dots to adjust it · double-click a bend or dot to reset it · hold <kbd>Alt</kbd> to bypass snapping · <kbd>←</kbd><kbd>→</kbd> nudge";

/**
 * The window chrome around a card: `frame: browser shop.example.com`. A kind
 * picks the chrome, the text after it is the url, title or path it shows.
 */
function frameFields(value: string, inherited: string | undefined, write: (v: string) => void) {
  const [kind = '', ...rest] = value.trim().split(/\s+/).filter(Boolean);
  const text = rest.join(' ');
  const [inheritedKind] = (inherited ?? '').split(/\s+/);
  const join = (k: string, t: string) => (k ? [k, t.trim()].filter(Boolean).join(' ') : '');
  const placeholders: Record<string, string> = { browser: 'url', window: 'title', terminal: 'path' };
  return [
    explained(
      select('frame', ['', ...registry.frames.keys()], kind, (k) => write(join(k, text))),
      inheritedKind
        ? `Window chrome around the card. From its class: ${inheritedKind}.`
        : 'Window chrome around the card: a browser, window or terminal.',
    ),
    !!kind &&
      textField(`${kind} ${placeholders[kind] ?? 'text'}`, text, (t) => write(join(kind, t)), placeholders[kind]),
  ];
}

/** with nothing selected: the diagram's own settings */
function renderSettings() {
  const s = S.diagram.settings;
  const set = (key: string) => (v: string) => app.commit(setSetting(S.source, key, v || null));
  const vertical = s.direction === 'down' || s.direction === 'up';
  const head = document.createElement('div');
  head.className = 'title';
  head.innerHTML = '<small>diagram</small>settings';
  inspector.append(
    head,
    scope('Whole diagram. Groups, nodes and edges can override some of these with their own props.'),
  );
  section(
    'Text',
    textField('title', s.title ?? '', set('title')),
    textField('subtitle', s.subtitle ?? '', set('subtitle')),
    ...fontField(s.font ?? '', set('font')),
    numberField('font size', s['font-size'] ?? '', set('font-size'), '14'),
  );
  section(
    'Style',
    select('theme', ['', ...themeNames(S.diagram.themes)], s.theme ?? '', set('theme')),
    colorField('accent', s.accent ?? '', set('accent'), 'theme'),
    colorField('background', s.background ?? '', set('background'), 'theme'),
    numberField('radius', s.radius ?? '', set('radius'), 'theme'),
    numberField('stroke', s['stroke-width'] ?? '', set('stroke-width'), 'theme'),
    colorField('edge color', s['edge-color'] ?? '', set('edge-color'), 'theme'),
    numberField('edge width', s['edge-width'] ?? '', set('edge-width'), 'theme'),
    toggle('shadow', !!s.shadow && s.shadow !== 'false', (on) => set('shadow')(on ? 'true' : '')),
    select('shape', ['', ...SHAPES], s.shape ?? '', set('shape')),
    help('look', select('look', ['', ...SETTING_VALUES.look], s.look ?? '', set('look'))),
  );
  section(
    'Extras',
    explained(
      textField('footer', s.footer ?? '', set('footer'), 'a | b | c'),
      'A strip under the diagram. Items split at |.',
    ),
    explained(
      textField('legend', s.legend ?? '', set('legend'), '.class Label | #hex Label | --> Label'),
      'A key under the diagram. Items split at |: a class, a color or an arrow, then its label.',
    ),
  );
  section(
    'Layout',
    select('direction', ['', ...SETTING_VALUES.direction], s.direction ?? '', set('direction')),
    select('curve', CURVES, s.curve ?? '', set('curve')),
    select('merge', ['', ...SETTING_VALUES.merge], s.merge ?? '', set('merge')),
    shades(help('gap', numberField('node gap', s.gap ?? '', set('gap'), '36')), { kind: 'gap' }),
    // a rank is a column when the flow runs sideways, a row when it runs down or up
    shades(
      help('rank-gap', numberField(vertical ? 'row gap' : 'column gap', s['rank-gap'] ?? '', set('rank-gap'), 'auto')),
      { kind: 'rank-gap' },
    ),
    shades(help('padding', numberField('padding', s.padding ?? '', set('padding'), '24')), { kind: 'padding' }),
    help('wrap', numberField('wrap', s.wrap ?? '', set('wrap'), 'off')),
    help('panels', select('panels', ['', ...SETTING_VALUES.panels], s.panels ?? '', set('panels'))),
    shades(help('panel-gap', numberField('panel gap', s['panel-gap'] ?? '', set('panel-gap'), '48')), {
      kind: 'panel-gap',
    }),
    toggle('grid', !!s.grid && s.grid !== 'false', (on) => set('grid')(on ? 'true' : '')),
    help(
      'lanes',
      toggle('lanes', !!s.lanes && s.lanes !== 'false', (on) => set('lanes')(on ? 'true' : '')),
    ),
  );
  inspector.append(hint(SETTING_HINT));
}

export function renderInspector(): void {
  inspector.innerHTML = '';
  if (S.selectedNodes.size) {
    const title = document.createElement('div');
    title.className = 'title';
    const count = document.createElement('span');
    count.textContent = `${S.selectedNodes.size} nodes selected`;
    title.append(count, button('Group', app.groupSelection));
    inspector.append(title);
    return;
  }
  if (!S.selection) {
    return renderSettings();
  }
  const sel = S.selection;
  const title = document.createElement('div');
  title.className = 'title';
  const kind = document.createElement('small');
  kind.textContent = sel.kind;
  const name = document.createElement('span');
  name.textContent = sel.id;
  const del = button('Delete', app.deleteSelection, 'delete');
  del.title = `delete this ${sel.kind} (Delete)`;
  const clear = button(
    '×',
    () => {
      S.selection = null;
      app.rebuild(false);
    },
    'clear',
  );
  clear.title = 'deselect (Esc)';
  title.append(kind, name, del, clear);
  inspector.append(
    title,
    scope(`Only this ${sel.kind}. Empty fields fall back to its classes, then the diagram settings.`),
  );
  const target = { kind: sel.kind, id: sel.id };
  const set = (key: string) => (v: string) => app.commit(setProp(S.source, target, key, v || null));
  const flag = (key: string, props: Record<string, string>) =>
    toggle(key, !!props[key] && props[key] !== 'false', (on) => set(key)(on ? 'true' : ''));
  // the text props every element shares: color, font, size, weight, italic
  const textStyle = (props: Record<string, string>, size = 'auto', c: Record<string, string> = {}) => [
    colorField('text', props['text-color'] ?? '', set('text-color'), c['text-color']),
    ...fontField(props.font ?? '', set('font'), true),
    numberField('font size', props['font-size'] ?? '', set('font-size'), c['font-size'] ?? size),
    numberField('font weight', props['font-weight'] ?? '', set('font-weight'), c['font-weight'] ?? 'auto'),
    flag('italic', props),
  ];
  // how a node or group lines up and joins its edges; class values show as placeholders.
  // `align: [side] [id]` is split into a side and the id to line up with: on a
  // group, a side without an id lines up the group's own members
  const arrange = (props: Record<string, string>, c: Record<string, string>, group: boolean) => {
    const words = (props.align ?? '').trim().split(/\s+/).filter(Boolean);
    const side = (ALIGN_SIDES as string[]).includes(words[0]) ? words[0] : '';
    const id = words.slice(side ? 1 : 0).join(' ');
    const write = (s: string, i: string) => set('align')([s, i.trim()].filter(Boolean).join(' '));
    return [
      select('merge', ['', ...ENUMS.merge], props.merge ?? '', set('merge')),
      select(group && !id ? 'align members' : 'align', ['', ...ALIGN_SIDES], side, (s) => write(s, id)),
      textField('align with', id, (i) => write(side, i), c.align ?? (group ? 'id, or empty for the members' : 'id')),
    ];
  };
  const label = labelOf(target);
  const labelField =
    label !== null && textField(sel.kind === 'panel' ? 'title' : 'label', label, (v) => commitLabel(target, v));
  if (sel.kind === 'panel') {
    const p = panelDecl(sel)!;
    const pk = registry.panels.get(p.kind);
    kind.textContent = p.kind;
    const opts = pk?.options ?? {};
    const editable = !!p.ref && !p.ref.generated;
    section('Text', labelField, ...(editable ? textStyle(p.props, 'theme') : []));
    if (editable) {
      section(
        'Options',
        ...Object.entries(opts).map(([key, opt]) => {
          const o = optionKind(opt);
          const v = p.props[key] ?? '';
          const field = (() => {
            switch (o.kind) {
              case 'select':
                return select(key, ['', ...o.values], v, set(key));
              case 'flag':
                return flag(key, p.props);
              case 'color':
                return colorField(key, v, set(key), 'default');
              case 'number':
                return numberField(key, v, set(key));
              case 'text':
                return textField(key, v, set(key));
              case 'date':
                return dateField(key, v, set(key), { now: true });
              default:
                return o satisfies never;
            }
          })();
          return explained(field, pk?.help?.[key]);
        }),
      );
      section(
        'Size',
        explained(numberField('width', p.props.width ?? '', set('width'), 'auto'), PANEL_PROP_HELP.width),
        explained(numberField('height', p.props.height ?? '', set('height'), 'auto'), PANEL_PROP_HELP.height),
        hint('Or drag the square at the frame’s corner on the canvas.'),
      );
      // every panel has a frame and can take a color
      section(
        'Style',
        toneField('color', p.props.color ?? '', set('color')),
        select('theme', ['', ...themeNames(S.diagram.themes)], p.props.theme ?? '', set('theme')),
        colorField('background', p.props.background ?? p.props.fill ?? '', set('background'), 'theme'),
        colorField('border', p.props.stroke ?? '', set('stroke'), 'theme'),
        select('border style', LINE_STYLES, lineStyle(p.props) ?? '', set('style')),
        numberField('border width', p.props['stroke-width'] ?? '', set('stroke-width'), '1'),
        colorField('edge color', p.props['edge-color'] ?? '', set('edge-color'), 'theme'),
        numberField('edge width', p.props['edge-width'] ?? '', set('edge-width'), 'theme'),
        numberField('radius', p.props.radius ?? '', set('radius'), '10'),
        flag('shadow', p.props),
        toggle('frame', p.props.frame !== 'false', (on) => set('frame')(on ? '' : 'false')),
      );
    }
    const parts = (!p.failed && pk?.parts?.(p.data as never)) || [];
    const canStyle = editable && !!pk?.editPart && p.bodyAt !== undefined;
    if (parts.length) {
      section(
        'Parts',
        canStyle
          ? partsList(sel.id, parts, pk?.adds)
          : hint('Write the panel body on its own lines to color its parts here.'),
      );
    }
    const o = S.diagram.layout.panels?.[sel.id];
    section(
      'Layout',
      resetButton('Unpin', o?.at, () => delete o!.at),
      resetButton('Reset layout', o?.parts, () => delete o!.parts),
    );
    return;
  }
  if (sel.kind === 'node') {
    const n = S.diagram.nodes.get(sel.id)!;
    // values from classes show as placeholders
    const c: Record<string, string> = Object.assign({}, ...n.classes.map((k) => S.diagram.classes[k] ?? {}));
    const v = (k: string) => n.props[k] ?? '';
    section(
      'Text',
      labelField,
      textField('sub', v('sub'), set('sub'), c.sub),
      colorField('sub color', v('sub-color'), set('sub-color'), c['sub-color'] ?? 'muted'),
      explained(textField('meta', v('meta'), set('meta'), c.meta), 'Small muted text at the top right of the card.'),
      ...textStyle(n.props, 'auto', c),
      flag('bold', n.props),
      flag('mono', n.props),
      explained(flag('caps', n.props), 'Small-caps header.'),
      numberField('body size', v('body-size'), set('body-size'), c['body-size'] ?? 'auto'),
      numberField('body weight', v('body-weight'), set('body-weight'), c['body-weight'] ?? 'auto'),
      colorField('body color', v('body-color'), set('body-color'), c['body-color'] ?? 'from text'),
      explained(
        numberField('line height', v('line-height'), set('line-height'), c['line-height'] ?? '1'),
        'Body row height, as a multiple of the default.',
      ),
      textField('icon', v('icon'), set('icon'), c.icon),
      textField('link', v('link'), set('link'), c.link),
      textField('tooltip', v('tooltip'), set('tooltip'), c.tooltip),
    );
    section(
      'Color',
      toneField('color', v('color'), set('color'), c.color),
      colorField('fill', v('fill'), set('fill'), c.fill ?? 'from color'),
      colorField('stroke', v('stroke'), set('stroke'), c.stroke ?? 'from color'),
    );
    section(
      'Shape',
      select('shape', ['', ...SHAPES], v('shape'), set('shape')),
      select('border', LINE_STYLES, lineStyle(n.props) ?? '', set('style')),
      numberField('border width', v('stroke-width'), set('stroke-width'), c['stroke-width'] ?? 'theme'),
      numberField('radius', v('radius'), set('radius'), c.radius ?? 'theme'),
      numberField('opacity', v('opacity'), set('opacity'), '1'),
      flag('shadow', n.props),
      ...frameFields(v('frame'), c.frame, set('frame')),
    );
    const others = [...S.diagram.nodes.keys()].filter((k) => k !== sel.id);
    section(
      'Connect',
      button('+ Connected node', () => app.addNodeAt({ from: sel.id, group: n.group })),
      others.length > 0 &&
        select(
          'connect to',
          ['', ...others],
          '',
          (to) => to && app.commit(addEdge(S.source, { from: sel.id, to }, S.diagram)),
        ),
    );
    section(
      'Size',
      numberField('width', v('width'), set('width'), 'auto'),
      numberField('height', v('height'), set('height'), 'auto'),
      numberField('max width', v('max-width'), set('max-width'), 'auto'),
    );
    section(
      'Layout',
      ...arrange(n.props, c, false),
      resetButton('Unpin', S.diagram.layout.nodes[sel.id], () => delete S.diagram.layout.nodes[sel.id]),
    );
    if (c.shape && !n.props.shape) {
      title.title = `shape ${c.shape} from class`;
    }
  } else if (sel.kind === 'edge') {
    const e = S.diagram.edges.find((x) => x.key === sel.id)!;
    const v = (k: string) => e.props[k] ?? '';
    const heads = ['', 'arrow', 'open', 'dot', 'diamond', 'bar', 'none'];
    const sides = ['', 'top', 'right', 'bottom', 'left', 'auto'];
    section(
      'Text',
      labelField,
      explained(textField('caption', v('caption'), set('caption')), 'Small muted text under the label.'),
      ...textStyle(e.props),
      colorField('label fill', v('label-fill'), set('label-fill')),
      explained(flag('rotate', e.props), 'Turn the label to run along a vertical edge.'),
    );
    section(
      'Line',
      toneField('color', v('color'), set('color')),
      colorField('stroke', v('stroke'), set('stroke'), 'from color'),
      select('style', LINE_STYLES, lineStyle(e.props, 'style') ?? '', set('style')),
      numberField('width', v('stroke-width'), set('stroke-width'), 'theme'),
      flag('thick', e.props),
      numberField('opacity', v('opacity'), set('opacity'), '1'),
      flag('flow', e.props),
    );
    section(
      'Ends',
      select('head', heads, v('head'), set('head')),
      select('tail', heads, v('tail'), set('tail')),
      select('exit', sides, v('exit'), set('exit')),
      select('enter', sides, v('enter'), set('enter')),
    );
    section(
      'Route',
      select('curve', CURVES, v('curve'), set('curve')),
      flag('constraint', e.props),
      explained(numberField('length', v('length'), set('length'), '1'), 'How many ranks the edge spans, 1 to 12.'),
      select('merge', ['', ...ENUMS.merge], v('merge'), set('merge')),
      resetButton('Reset route', S.diagram.layout.edges[sel.id], () => delete S.diagram.layout.edges[sel.id]),
    );
    if (e.ref && S.diagram.edges.filter((x) => x.ref === e.ref).length > 1) {
      inspector.append(hint('Style applies to every edge on this line.'));
    }
  } else {
    const g = S.diagram.groups.get(sel.id)!;
    const v = (k: string) => g.props[k] ?? '';
    section(
      'Text',
      labelField,
      explained(textField('meta', v('meta'), set('meta')), 'Small muted text at the top right of the frame.'),
      ...textStyle(g.props),
      flag('caps', g.props),
    );
    section(
      'Color',
      toneField('color', v('color'), set('color')),
      colorField('fill', v('fill'), set('fill'), 'from color'),
      colorField('stroke', v('stroke'), set('stroke'), 'from color'),
      select('border', LINE_STYLES, lineStyle(g.props) ?? '', set('style')),
    );
    section(
      'Content',
      button('+ Node inside', () => app.addNodeAt({ group: sel.id })),
    );
    section(
      'Layout',
      ...arrange(g.props, {}, true),
      // only a top-level group can be a swimlane
      !g.parent &&
        explained(
          toggle(
            'lane',
            S.diagram.settings.lanes === 'true' ? g.props.lane !== 'false' : g.props.lane === 'true',
            (on) => set('lane')(on === (S.diagram.settings.lanes === 'true') ? '' : String(on)),
          ),
          'Draw this group as a swimlane: a band across the whole diagram.',
        ),
      // this group only; empty takes the parent group's value, then the diagram's
      shades(
        explained(
          numberField('gap', v('gap'), set('gap'), inheritedGap(g.parent)),
          "Space between this group's members and between its ranks, px. Only this group. Empty: the parent group's gap, else the diagram's node gap.",
        ),
        { kind: 'gap', group: sel.id },
      ),
      shades(
        explained(
          textField('padding', v('padding'), set('padding'), '18, or y x, or top right bottom left'),
          "Space inside this group's border, px, like CSS: all, y x, top x bottom, or top right bottom left. Only this group.",
        ),
        { kind: 'padding', group: sel.id },
      ),
    );
  }
}
