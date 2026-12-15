/** The sidebar: the diagram's settings, or the selected element's props. */
import {
  editingFor,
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
  bool,
  isLane,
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
  resetButton,
  scope,
  section,
  select,
  shades,
  textField,
  toggle,
  toneField,
} from './inspector/fields.ts';
import { partsList } from './inspector/parts.ts';
import { panelHome, setPanelProps } from './panel-home.ts';

const LINE_STYLES = ['', ...ENUMS.style];
const CURVES = ['', ...SETTING_VALUES.curve];

const SETTING_HINT =
  "Click a box, edge, group or panel to style it · <kbd>Shift</kbd>-click nodes to select and group them · double-click to edit text · drag to move · drag an edge to bend it · drag a panel's dots to adjust it · double-click a bend or dot to reset it · hold <kbd>Alt</kbd> to bypass snapping · <kbd>←</kbd><kbd>→</kbd> nudge";

/**
 * The window chrome around a card: `frame: browser shop.example.com`. A kind
 * picks the chrome, the text after it is the url, title or path it shows.
 */
function frameFields(value: string, inherited: string | undefined, write: (value: string) => void) {
  const [kind = '', ...rest] = value.trim().split(/\s+/).filter(Boolean);
  const text = rest.join(' ');
  const [inheritedKind] = (inherited ?? '').split(/\s+/);
  const join = (frameKind: string, label: string) =>
    frameKind ? [frameKind, label.trim()].filter(Boolean).join(' ') : '';
  const placeholders: Record<string, string> = { browser: 'url', window: 'title', terminal: 'path' };
  return [
    explained(
      select('frame', ['', ...registry.frames.keys()], kind, (picked) => write(join(picked, text))),
      inheritedKind
        ? `Window chrome around the card. From its class: ${inheritedKind}.`
        : 'Window chrome around the card: a browser, window or terminal.',
    ),
    !!kind &&
      textField(
        `${kind} ${placeholders[kind] ?? 'text'}`,
        text,
        (typed) => write(join(kind, typed)),
        placeholders[kind],
      ),
  ];
}

/** with nothing selected: the diagram's own settings */
function renderSettings() {
  const settings = S.diagram.settings;
  const set = (key: string) => (value: string) => app.commit(setSetting(S.source, key, value || null));
  const vertical = settings.direction === 'down' || settings.direction === 'up';
  const head = document.createElement('div');
  head.className = 'title';
  head.innerHTML = '<small>diagram</small>settings';
  inspector.append(
    head,
    scope('Whole diagram. Groups, nodes and edges can override some of these with their own props.'),
  );
  section(
    'Text',
    textField('title', settings.title ?? '', set('title')),
    textField('subtitle', settings.subtitle ?? '', set('subtitle')),
    ...fontField(settings.font ?? '', set('font')),
    numberField('font size', settings['font-size'] ?? '', set('font-size'), '14'),
  );
  section(
    'Style',
    select('theme', ['', ...themeNames(S.diagram.themes)], settings.theme ?? '', set('theme'), 'paper'),
    colorField('accent', settings.accent ?? '', set('accent'), 'theme'),
    colorField('background', settings.background ?? '', set('background'), 'theme'),
    numberField('radius', settings.radius ?? '', set('radius'), 'theme'),
    numberField('stroke', settings['stroke-width'] ?? '', set('stroke-width'), 'theme'),
    colorField('edge color', settings['edge-color'] ?? '', set('edge-color'), 'theme'),
    numberField('edge width', settings['edge-width'] ?? '', set('edge-width'), 'theme'),
    toggle('shadow', bool(settings.shadow, false), (on) => set('shadow')(on ? 'true' : '')),
    select('shape', ['', ...SHAPES], settings.shape ?? '', set('shape'), 'rounded'),
    help('look', select('look', ['', ...SETTING_VALUES.look], settings.look ?? '', set('look'), 'clean')),
  );
  section(
    'Extras',
    explained(
      textField('footer', settings.footer ?? '', set('footer'), 'a | b | c'),
      'A strip under the diagram. Items split at |.',
    ),
    explained(
      textField('legend', settings.legend ?? '', set('legend'), '.class Label | #hex Label | --> Label'),
      'A key under the diagram. Items split at |: a class, a color or an arrow, then its label.',
    ),
  );
  section(
    'Layout',
    select('direction', ['', ...SETTING_VALUES.direction], settings.direction ?? '', set('direction'), 'right'),
    select('curve', CURVES, settings.curve ?? '', set('curve'), 'smooth'),
    select('merge', ['', ...SETTING_VALUES.merge], settings.merge ?? '', set('merge'), 'none'),
    shades(help('gap', numberField('node gap', settings.gap ?? '', set('gap'), '36')), { kind: 'gap' }),
    // a rank is a column when the flow runs sideways, a row when it runs down or up
    shades(
      help(
        'rank-gap',
        numberField(vertical ? 'row gap' : 'column gap', settings['rank-gap'] ?? '', set('rank-gap'), 'auto'),
      ),
      { kind: 'rank-gap' },
    ),
    shades(help('padding', numberField('padding', settings.padding ?? '', set('padding'), '24')), { kind: 'padding' }),
    help('wrap', numberField('wrap', settings.wrap ?? '', set('wrap'), 'off')),
    help('panels', select('panels', ['', ...SETTING_VALUES.panels], settings.panels ?? '', set('panels'), 'row')),
    shades(help('panel-gap', numberField('panel gap', settings['panel-gap'] ?? '', set('panel-gap'), '48')), {
      kind: 'panel-gap',
    }),
    toggle('grid', bool(settings.grid, false), (on) => set('grid')(on ? 'true' : '')),
    help(
      'lanes',
      toggle('lanes', bool(settings.lanes, false), (on) => set('lanes')(on ? 'true' : '')),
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
  const selection = S.selection;
  const title = document.createElement('div');
  title.className = 'title';
  const kind = document.createElement('small');
  kind.textContent = selection.kind;
  const name = document.createElement('span');
  name.textContent = selection.id;
  const del = button('Delete', app.deleteSelection, 'delete');
  del.title = `delete this ${selection.kind} (Delete)`;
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
    scope(`Only this ${selection.kind}. Empty fields fall back to its classes, then the diagram settings.`),
  );
  const target = { kind: selection.kind, id: selection.id };
  // a panel is edited where it is written, which may be the file it is imported from
  const set = (key: string) => (value: string) =>
    selection.kind === 'panel'
      ? setPanelProps(selection, { [key]: value || null })
      : app.commit(setProp(S.source, target, key, value || null));
  const flag = (key: string, props: Record<string, string>) =>
    toggle(key, bool(props[key], false), (on) => set(key)(on ? 'true' : ''));
  // the text props every element shares: color, font, size, weight, italic
  const textStyle = (props: Record<string, string>, size = 'auto', fromClass: Record<string, string> = {}) => [
    colorField('text', props['text-color'] ?? '', set('text-color'), fromClass['text-color']),
    ...fontField(props.font ?? '', set('font'), true),
    numberField('font size', props['font-size'] ?? '', set('font-size'), fromClass['font-size'] ?? size),
    numberField('font weight', props['font-weight'] ?? '', set('font-weight'), fromClass['font-weight'] ?? 'auto'),
    flag('italic', props),
  ];
  // how a node or group lines up and joins its edges; class values show as placeholders.
  // `align: [side] [id]` is split into a side and the id to line up with: on a
  // group, a side without an id lines up the group's own members
  const arrange = (props: Record<string, string>, fromClass: Record<string, string>, group: boolean) => {
    const words = (props.align ?? '').trim().split(/\s+/).filter(Boolean);
    const side = (ALIGN_SIDES as string[]).includes(words[0]) ? words[0] : '';
    const id = words.slice(side ? 1 : 0).join(' ');
    const write = (alignSide: string, alignId: string) =>
      set('align')([alignSide, alignId.trim()].filter(Boolean).join(' '));
    return [
      select('merge', ['', ...ENUMS.merge], props.merge ?? '', set('merge')),
      select(group && !id ? 'align members' : 'align', ['', ...ALIGN_SIDES], side, (picked) => write(picked, id)),
      textField(
        'align with',
        id,
        (typed) => write(side, typed),
        fromClass.align ?? (group ? 'id, or empty for the members' : 'id'),
      ),
    ];
  };
  const label = labelOf(target);
  const labelField =
    label !== null &&
    textField(selection.kind === 'panel' ? 'title' : 'label', label, (text) => commitLabel(target, text));
  if (selection.kind === 'panel') {
    const panel = panelDecl(selection)!;
    const panelKind = registry.panels.get(panel.kind);
    const editing = editingFor(panel.kind);
    kind.textContent = panel.kind;
    const opts = panelKind?.options ?? {};
    const home = panelHome(selection);
    const editable = !!home.decl?.ref && !home.decl.ref.generated;
    section('Text', labelField, ...(editable ? textStyle(panel.props, 'theme') : []));
    if (editable) {
      section(
        'Options',
        ...Object.entries(opts).map(([key, opt]) => {
          const option = optionKind(opt);
          const value = panel.props[key] ?? '';
          const field = (() => {
            switch (option.kind) {
              case 'select':
                return select(key, ['', ...option.values], value, set(key), option.values[0]);
              case 'flag':
                return flag(key, panel.props);
              case 'color':
                return colorField(key, value, set(key), 'default');
              case 'number':
                return numberField(key, value, set(key));
              case 'text':
                return textField(key, value, set(key));
              case 'date':
                return dateField(key, value, set(key), { now: true });
              default:
                return option satisfies never;
            }
          })();
          return explained(field, panelKind?.help?.[key]);
        }),
      );
      section(
        'Size',
        explained(numberField('width', panel.props.width ?? '', set('width'), 'auto'), PANEL_PROP_HELP.width),
        explained(numberField('height', panel.props.height ?? '', set('height'), 'auto'), PANEL_PROP_HELP.height),
        hint('Or drag the square at the frame’s corner on the canvas.'),
      );
      // every panel has a frame and can take a color
      section(
        'Style',
        toneField('color', panel.props.color ?? '', set('color')),
        select('theme', ['', ...themeNames(S.diagram.themes)], panel.props.theme ?? '', set('theme')),
        colorField('background', panel.props.background ?? panel.props.fill ?? '', set('background'), 'theme'),
        colorField('border', panel.props.stroke ?? '', set('stroke'), 'theme'),
        select('border style', LINE_STYLES, lineStyle(panel.props) ?? '', set('style'), 'solid'),
        numberField('border width', panel.props['stroke-width'] ?? '', set('stroke-width'), '1'),
        colorField('edge color', panel.props['edge-color'] ?? '', set('edge-color'), 'theme'),
        numberField('edge width', panel.props['edge-width'] ?? '', set('edge-width'), 'theme'),
        numberField('radius', panel.props.radius ?? '', set('radius'), '10'),
        flag('shadow', panel.props),
        toggle('frame', bool(panel.props.frame, true), (on) => set('frame')(on ? '' : 'false')),
      );
    }
    const parts = (!panel.failed && editing?.parts?.(panel.data as never)) || [];
    const canStyle = editable && !!editing?.editPart && home.decl?.bodyAt !== undefined;
    if (parts.length) {
      section(
        'Parts',
        canStyle
          ? partsList(home, parts, editing?.adds)
          : hint('Write the panel body on its own lines to color its parts here.'),
      );
    }
    const entry = S.diagram.layout.panels?.[selection.id];
    section(
      'Layout',
      resetButton('Unpin', entry?.at, () => delete entry!.at),
      resetButton('Reset layout', entry?.parts, () => delete entry!.parts),
    );
    return;
  }
  if (selection.kind === 'node') {
    const node = S.diagram.nodes.get(selection.id)!;
    // values from classes show as placeholders
    const fromClass: Record<string, string> = Object.assign(
      {},
      ...node.classes.map((name) => S.diagram.classes[name] ?? {}),
    );
    const prop = (key: string) => node.props[key] ?? '';
    section(
      'Text',
      labelField,
      textField('sub', prop('sub'), set('sub'), fromClass.sub),
      colorField('sub color', prop('sub-color'), set('sub-color'), fromClass['sub-color'] ?? 'muted'),
      explained(
        textField('meta', prop('meta'), set('meta'), fromClass.meta),
        'Small muted text at the top right of the card.',
      ),
      ...textStyle(node.props, 'auto', fromClass),
      flag('bold', node.props),
      flag('mono', node.props),
      explained(flag('caps', node.props), 'Small-caps header.'),
      numberField('body size', prop('body-size'), set('body-size'), fromClass['body-size'] ?? 'auto'),
      numberField('body weight', prop('body-weight'), set('body-weight'), fromClass['body-weight'] ?? 'auto'),
      colorField('body color', prop('body-color'), set('body-color'), fromClass['body-color'] ?? 'from text'),
      explained(
        numberField('line height', prop('line-height'), set('line-height'), fromClass['line-height'] ?? '1'),
        'Body row height, as a multiple of the default.',
      ),
      textField('icon', prop('icon'), set('icon'), fromClass.icon),
      textField('link', prop('link'), set('link'), fromClass.link),
      textField('tooltip', prop('tooltip'), set('tooltip'), fromClass.tooltip),
    );
    section(
      'Color',
      toneField('color', prop('color'), set('color'), fromClass.color),
      colorField('fill', prop('fill'), set('fill'), fromClass.fill ?? 'from color'),
      colorField('stroke', prop('stroke'), set('stroke'), fromClass.stroke ?? 'from color'),
    );
    section(
      'Shape',
      select('shape', ['', ...SHAPES], prop('shape'), set('shape')),
      select('border', LINE_STYLES, lineStyle(node.props) ?? '', set('style'), 'solid'),
      numberField('border width', prop('stroke-width'), set('stroke-width'), fromClass['stroke-width'] ?? 'theme'),
      numberField('radius', prop('radius'), set('radius'), fromClass.radius ?? 'theme'),
      numberField('opacity', prop('opacity'), set('opacity'), '1'),
      flag('shadow', node.props),
      ...frameFields(prop('frame'), fromClass.frame, set('frame')),
    );
    const others = [...S.diagram.nodes.keys()].filter((id) => id !== selection.id);
    section(
      'Connect',
      button('+ Connected node', () => app.addNodeAt({ from: selection.id, group: node.group })),
      others.length > 0 &&
        select(
          'connect to',
          ['', ...others],
          '',
          (to) => to && app.commit(addEdge(S.source, { from: selection.id, to }, S.diagram)),
        ),
    );
    section(
      'Size',
      numberField('width', prop('width'), set('width'), 'auto'),
      numberField('height', prop('height'), set('height'), 'auto'),
      numberField('max width', prop('max-width'), set('max-width'), 'auto'),
    );
    section(
      'Layout',
      ...arrange(node.props, fromClass, false),
      resetButton('Unpin', S.diagram.layout.nodes[selection.id], () => delete S.diagram.layout.nodes[selection.id]),
    );
    if (fromClass.shape && !node.props.shape) {
      title.title = `shape ${fromClass.shape} from class`;
    }
  } else if (selection.kind === 'edge') {
    const edge = S.diagram.edges.find((candidate) => candidate.key === selection.id)!;
    const prop = (key: string) => edge.props[key] ?? '';
    const heads = ['', 'arrow', 'open', 'dot', 'diamond', 'bar', 'none'];
    const sides = ['', 'top', 'right', 'bottom', 'left', 'auto'];
    section(
      'Text',
      labelField,
      explained(textField('caption', prop('caption'), set('caption')), 'Small muted text under the label.'),
      ...textStyle(edge.props),
      colorField('label fill', prop('label-fill'), set('label-fill')),
      explained(flag('rotate', edge.props), 'Turn the label to run along a vertical edge.'),
    );
    section(
      'Line',
      toneField('color', prop('color'), set('color')),
      colorField('stroke', prop('stroke'), set('stroke'), 'from color'),
      select('style', LINE_STYLES, lineStyle(edge.props, 'style') ?? '', set('style')),
      numberField('width', prop('stroke-width'), set('stroke-width'), 'theme'),
      flag('thick', edge.props),
      numberField('opacity', prop('opacity'), set('opacity'), '1'),
      flag('flow', edge.props),
    );
    section(
      'Ends',
      select('head', heads, prop('head'), set('head')),
      select('tail', heads, prop('tail'), set('tail')),
      select('exit', sides, prop('exit'), set('exit'), 'auto'),
      select('enter', sides, prop('enter'), set('enter'), 'auto'),
    );
    section(
      'Route',
      select('curve', CURVES, prop('curve'), set('curve'), S.diagram.settings.curve || 'smooth'),
      flag('constraint', edge.props),
      explained(numberField('length', prop('length'), set('length'), '1'), 'How many ranks the edge spans, 1 to 12.'),
      select('merge', ['', ...ENUMS.merge], prop('merge'), set('merge')),
      resetButton(
        'Reset route',
        S.diagram.layout.edges[selection.id],
        () => delete S.diagram.layout.edges[selection.id],
      ),
    );
    if (edge.ref && S.diagram.edges.filter((other) => other.ref === edge.ref).length > 1) {
      inspector.append(hint('Style applies to every edge on this line.'));
    }
  } else {
    const group = S.diagram.groups.get(selection.id)!;
    const prop = (key: string) => group.props[key] ?? '';
    section(
      'Text',
      labelField,
      explained(textField('meta', prop('meta'), set('meta')), 'Small muted text at the top right of the frame.'),
      ...textStyle(group.props),
      flag('caps', group.props),
    );
    section(
      'Color',
      toneField('color', prop('color'), set('color')),
      colorField('fill', prop('fill'), set('fill'), 'from color'),
      colorField('stroke', prop('stroke'), set('stroke'), 'from color'),
      select('border', LINE_STYLES, lineStyle(group.props) ?? '', set('style')),
    );
    section(
      'Content',
      button('+ Node inside', () => app.addNodeAt({ group: selection.id })),
    );
    section(
      'Layout',
      ...arrange(group.props, {}, true),
      // only a top-level group can be a swimlane
      !group.parent &&
        explained(
          toggle('lane', isLane(S.diagram, group), (on) =>
            set('lane')(on === bool(S.diagram.settings.lanes, false) ? '' : String(on)),
          ),
          'Draw this group as a swimlane: a band across the whole diagram.',
        ),
      // this group only; empty takes the parent group's value, then the diagram's
      shades(
        explained(
          numberField('gap', prop('gap'), set('gap'), inheritedGap(group.parent)),
          "Space between this group's members and between its ranks, px. Only this group. Empty: the parent group's gap, else the diagram's node gap.",
        ),
        { kind: 'gap', group: selection.id },
      ),
      shades(
        explained(
          textField('padding', prop('padding'), set('padding'), '18, or y x, or top right bottom left'),
          "Space inside this group's border, px, like CSS: all, y x, top x bottom, or top right bottom left. Only this group.",
        ),
        { kind: 'padding', group: selection.id },
      ),
    );
  }
}
