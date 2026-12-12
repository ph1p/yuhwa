/** The inspector's building blocks: rows, inputs, color and font fields, panel parts. */
import {
  setLabel,
  editPart,
  colorNames,
  resolveColor,
  fontStack,
  fontFamilies,
  getTheme,
  SETTING_HELP,
  groupProp,
  bool,
  optionKind,
  type PanelPart,
  type PartEdit,
  type Target,
  type Theme,
} from 'yuhwa';
import { FONT_SUGGESTIONS, available, shownFont } from '../fonts.ts';
import { type Spacing } from '../spacing.ts';
import { inspector, status, svgEl } from '../dom.ts';
import { app, panelDecl, S } from '../state.ts';
import { drawOverlay } from '../overlay.ts';

/** a labelled row in the sidebar: name on the left, control on the right */
function row(label: string, control: HTMLElement, unset = false, cls = ''): HTMLElement {
  const wrap = document.createElement('label');
  wrap.className = `field ${cls}`.trim();
  wrap.classList.toggle('unset', unset);
  const name = document.createElement('span');
  name.textContent = label;
  wrap.append(name, control);
  return wrap;
}

export function select(
  label: string,
  options: string[],
  value: string,
  onChange: (value: string) => void,
  fallback?: string,
): HTMLElement {
  const menu = document.createElement('select');
  // the empty choice names what the diagram draws without the prop
  const unset = fallback ? `default (${fallback})` : 'default';
  for (const option of options) {
    menu.append(new Option(option || unset, option));
  }
  // keep a value the list does not know (from a newer syntax, or a typo) visible
  if (value && !options.includes(value)) {
    menu.append(new Option(value, value));
  }
  menu.value = value;
  menu.onchange = () => onChange(menu.value);
  return row(label, menu, !value);
}
/** labels show newlines as `\n`, the way the source spells them */
const toField = (text: string) => text.replace(/\n/g, '\\n');
const fromField = (text: string) => text.replace(/\\n/g, '\n');

function input(value: string, onChange: (value: string) => void, type = 'text', placeholder = '') {
  const field = document.createElement('input');
  field.type = type;
  field.value = type === 'text' ? toField(value) : value;
  field.placeholder = placeholder;
  field.spellcheck = false;
  if (type === 'number') {
    field.step = 'any';
  }
  field.onchange = () => onChange(type === 'text' ? fromField(field.value.trim()) : field.value);
  field.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      field.blur();
    } else if (event.key === 'Escape') {
      field.value = type === 'text' ? toField(value) : value;
      field.blur();
    }
  };
  return field;
}

/** what an empty group `gap` falls back to, and where it comes from */
export function inheritedGap(parent: string | undefined): string {
  const inherited = groupProp(S.diagram, parent, 'gap');
  return inherited ? `${inherited.value} from ${inherited.group}` : `${S.diagram.settings.gap ?? '36'} from diagram`;
}

/** under the inspector title: what the fields below apply to */
export function scope(text: string): HTMLElement {
  const paragraph = document.createElement('p');
  paragraph.className = 'scope';
  paragraph.textContent = text;
  return paragraph;
}

/** shade the spaces a field controls on the canvas while it is hovered or focused */
export function shades(field: HTMLElement, spacing: Spacing): HTMLElement {
  const show = (on: boolean) => {
    S.spacing = on ? spacing : null;
    const svg = svgEl();
    if (svg) {
      svg.querySelector(':scope > .overlay')?.remove();
      drawOverlay(svg);
    }
  };
  field.addEventListener('mouseenter', () => show(true));
  field.addEventListener('mouseleave', () => show(field.contains(document.activeElement)));
  field.addEventListener('focusin', () => show(true));
  field.addEventListener('focusout', () => show(false));
  return field;
}

/** a diagram setting's field: an ⓘ note on what it does */
export function help(key: string, field: HTMLElement): HTMLElement {
  return explained(field, SETTING_HELP[key]?.replace(/`/g, ''));
}

export function textField(
  label: string,
  value: string,
  onChange: (value: string) => void,
  placeholder = '',
): HTMLElement {
  return row(label, input(value, onChange, 'text', placeholder), !value, 'text');
}

/** the id of the `<datalist>` font inputs suggest from: installed suggestions and loaded web fonts */
function fontList() {
  const id = 'font-list';
  if (document.getElementById(id)) {
    return id;
  }
  const list = Object.assign(document.createElement('datalist'), { id });
  const fill = () => {
    const web = [...document.fonts].flatMap((face) => fontFamilies(face.family));
    const names = new Set([...FONT_SUGGESTIONS.filter((name, index) => index < 3 || available(name)), ...web]);
    list.replaceChildren(...[...names].map((name) => Object.assign(document.createElement('option'), { value: name })));
  };
  fill();
  // a font the diagram imports joins the list once it has loaded
  document.fonts.addEventListener('loadingdone', fill);
  document.body.append(list);
  return id;
}

/**
 * A font field, with suggestions and a note on the font the editor really
 * shows. `own`: an element's font, noted only when set (unset: the diagram's).
 */
export function fontField(value: string, onChange: (value: string) => void, own = false): HTMLElement[] {
  const field = textField('font', value, onChange, own ? 'diagram font' : 'theme font');
  field.querySelector('input')!.setAttribute('list', fontList());
  if (own && !value) {
    return [field];
  }
  const stack = value ? fontStack(value).font : getTheme(S.diagram.settings.theme, S.diagram.themes).font;
  const { shown, missing } = shownFont(stack);
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent =
    value && missing.length
      ? `${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not on this computer, so the editor shows ${shown}. A viewer without the font sees the next one in the list.`
      : `Shown as ${shown}.`;
  return [field, note];
}
/**
 * A date picker. A value it cannot show (`2026-Q2`) stays in the source and
 * shows as the field's tooltip; `now: true` adds a button that writes `now`.
 * A date picked from the calendar is written at once; typed digits only on
 * Enter or when the field loses focus, as every complete date fires `change`
 * and the re-render would end the typing.
 */
export function dateField(
  label: string,
  value: string,
  onChange: (value: string) => void,
  opts: { now?: boolean } = {},
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'date';
  const picker = document.createElement('input');
  picker.type = 'date';
  picker.value = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  picker.title = value && !picker.value ? value : '';
  picker.disabled = value === 'now';
  const shown = picker.value;
  let typing = false;
  const commit = () => {
    typing = false;
    if (picker.value !== shown) {
      onChange(picker.value);
    }
  };
  picker.onchange = () => !typing && commit();
  picker.onblur = () => typing && commit();
  picker.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      picker.blur();
    } else if (event.key === 'Escape') {
      typing = false;
      picker.value = shown;
      picker.blur();
    } else if (event.key !== 'Tab') {
      typing = true;
    }
  };
  wrap.append(picker);
  if (opts.now) {
    const nowButton = document.createElement('button');
    nowButton.type = 'button';
    nowButton.textContent = 'now';
    nowButton.title = value === 'now' ? 'set a fixed date instead' : 'always the current date';
    nowButton.setAttribute('aria-pressed', String(value === 'now'));
    nowButton.onclick = (event) => {
      // the row is a <label>: keep the click from opening the picker
      event.preventDefault();
      onChange(value === 'now' ? '' : 'now');
    };
    wrap.append(nowButton);
  }
  return row(label, wrap, !value, 'text');
}

export function numberField(
  label: string,
  value: string,
  onChange: (value: string) => void,
  placeholder = '',
): HTMLElement {
  return row(label, input(value, onChange, 'number', placeholder), !value, 'text');
}

export function toggle(label: string, on: boolean, onChange: (on: boolean) => void): HTMLElement {
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = on;
  box.onchange = () => onChange(box.checked);
  return row(label, box, !on, 'toggle');
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/** what a color value paints: a tone name (optionally `-200`), a #hex or any CSS color */
function cssColor(value: string, level: 400 | 500 = 400, palette = themeColors()) {
  // a color name (the theme's own ones too) resolves to a shade; anything else must be CSS the browser draws
  const color = resolveColor(value, { palette }, level);
  return color && color !== value ? color : value && CSS.supports('color', value) ? value : undefined;
}

/** the colors the diagram's theme names itself, with `color NAME: VALUE` */
function themeColors(): NonNullable<Theme['palette']> {
  return getTheme(S.diagram.settings.theme, S.diagram.themes).palette ?? {};
}
/** `<input type=color>` only takes #rrggbb */
const hex6 = (color: string | undefined) => {
  if (!color || !HEX.test(color)) {
    return '#888888';
  }
  return color.length === 4
    ? `#${color
        .slice(1)
        .split('')
        .map((digit) => digit + digit)
        .join('')}`
    : color.toLowerCase();
};

function swatch(color: string) {
  const icon = document.createElement('i');
  icon.className = color ? 'swatch' : 'swatch none';
  if (color) {
    icon.style.setProperty('--sw', cssColor(color) ?? 'transparent');
  }
  return icon;
}

/** every palette color as a dot, "default", and a custom color that writes #hex */
function palette(value: string, onChange: (value: string) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'palette';
  const palette = themeColors();
  const dot = (color: string, title: string) => {
    const dotButton = document.createElement('button');
    dotButton.type = 'button';
    dotButton.className = `dot${color ? '' : ' none'}${color === value ? ' on' : ''}`;
    dotButton.title = title;
    dotButton.setAttribute('aria-label', title);
    if (color) {
      dotButton.style.setProperty('--sw', cssColor(color, 400, palette) ?? 'transparent');
    }
    dotButton.onclick = () => onChange(color);
    return dotButton;
  };
  const names = colorNames(Object.keys(palette));
  box.append(dot('', 'default'), ...names.map((name) => dot(name, name)));
  const custom = document.createElement('label');
  const own = !!value && !names.includes(value);
  custom.className = `dot custom${own ? ' on' : ''}`;
  custom.title = 'custom color';
  if (own) {
    custom.style.setProperty('--sw', cssColor(value) ?? 'transparent');
  }
  const pick = document.createElement('input');
  pick.type = 'color';
  pick.value = hex6(cssColor(value, 500));
  pick.onchange = () => onChange(pick.value);
  custom.append(pick);
  box.append(custom);
  return box;
}

/** a color: the full palette under a heading that names the current one */
export function toneField(
  label: string,
  value: string,
  onChange: (value: string) => void,
  inherited = '',
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'color-field';
  const head = document.createElement('div');
  head.className = 'color-head';
  const name = document.createElement('span');
  name.textContent = label;
  const current = document.createElement('code');
  current.textContent = value || (inherited ? `${inherited} (class)` : 'default');
  head.append(name, current);
  // the palette, plus a text box for any CSS color: #hex, rgb(), hsl(), names
  const text = input(value, onChange, 'text', inherited || '#hex, rgb(), hsl(), tomato');
  text.classList.add('color-text');
  wrap.append(head, palette(value, onChange), text);
  return wrap;
}

/** any other color: a picker dot, the value as text (palette names work too) and a clear button */
export function colorField(
  label: string,
  value: string,
  onChange: (value: string) => void,
  placeholder = '',
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'field color';
  wrap.classList.toggle('unset', !value);
  const name = document.createElement('span');
  name.textContent = label;
  const dot = document.createElement('label');
  dot.className = `dot${value ? '' : ' none'}`;
  dot.style.setProperty('--sw', cssColor(value, 500) ?? 'transparent');
  dot.title = 'pick a color';
  const pick = document.createElement('input');
  pick.type = 'color';
  pick.value = hex6(cssColor(value, 500));
  pick.onchange = () => onChange(pick.value);
  dot.append(pick);
  const text = input(value, onChange, 'text', placeholder || 'none');
  wrap.append(name, dot, text);
  if (value) {
    wrap.append(button('×', () => onChange(''), 'clear'));
  }
  return wrap;
}

/** the label of a target, or null when the source can't take a new one (imported, generated) */
export function labelOf(target: Target): string | null {
  const decl =
    target.kind === 'node'
      ? S.diagram.nodes.get(target.id)
      : target.kind === 'group'
        ? S.diagram.groups.get(target.id)
        : target.kind === 'panel'
          ? panelDecl(target)
          : S.diagram.edges.find((edge) => edge.key === target.id);
  if (!decl) {
    return null;
  }
  const editable = decl.labelRef ? !decl.labelRef.generated : target.kind === 'node' && !decl.ref;
  return editable ? (decl.label ?? '') : null;
}

export function commitLabel(target: Target, text: string): void {
  if (text !== labelOf(target)) {
    app.commit(setLabel(S.source, target, text, S.diagram));
  }
}

/** Edit a label in place: an input over the element, Enter saves, Esc cancels. */
export function editLabelInline(target: Target, element: Element): void {
  const current = labelOf(target);
  if (current === null) {
    return;
  }
  // groups and panels: sit on the title (or where it would go), not the middle
  const title = target.kind === 'group' || target.kind === 'panel' ? element.querySelector(':scope > text') : null;
  const rect = (title ?? element).getBoundingClientRect();
  const width = Math.max(rect.width + 24, 140);
  const input = document.createElement('input');
  input.className = 'label-edit';
  input.value = toField(current);
  input.spellcheck = false;
  const centred = title || (target.kind !== 'group' && target.kind !== 'panel');
  const top = centred ? rect.top + rect.height / 2 - 15 : rect.top + 6;
  const left = centred ? rect.left + rect.width / 2 - width / 2 : rect.left + 6;
  Object.assign(input.style, { top: `${top}px`, left: `${Math.max(4, left)}px`, width: `${width}px` });
  document.body.append(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) {
      return;
    }
    done = true;
    input.remove();
    if (save) {
      commitLabel(target, fromField(input.value));
    }
  };
  input.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      finish(true);
    } else if (event.key === 'Escape') {
      finish(false);
    }
  };
  input.onblur = () => finish(true);
}

export function button(text: string, onClick: () => void, cls = ''): HTMLElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  if (cls) {
    element.className = cls;
  }
  element.onclick = onClick;
  return element;
}

/** A button that drops one layout override, shown only while it is set. */
export function resetButton(label: string, isSet: unknown, drop: () => void): HTMLElement | null {
  return isSet
    ? button(label, () => {
        drop();
        app.commitLayout();
      })
    : null;
}

/** the section titles folded shut, kept across reloads */
const folded = new Set<string>(
  (() => {
    try {
      return JSON.parse(localStorage.getItem('yuhwa-folded') ?? '[]') as string[];
    } catch {
      return [];
    }
  })(),
);

/** a titled block in the sidebar that folds shut on a click; empty ones are left out */
export function section(title: string, ...items: (HTMLElement | null | false | undefined)[]): void {
  const kids = items.filter((item): item is HTMLElement => !!item);
  if (!kids.length) {
    return;
  }
  const block = document.createElement('section');
  block.classList.toggle('folded', folded.has(title));
  const heading = document.createElement('h3');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = title;
  toggle.setAttribute('aria-expanded', String(!folded.has(title)));
  toggle.onclick = () => {
    const shut = block.classList.toggle('folded');
    toggle.setAttribute('aria-expanded', String(!shut));
    if (shut) {
      folded.add(title);
    } else {
      folded.delete(title);
    }
    try {
      localStorage.setItem('yuhwa-folded', JSON.stringify([...folded]));
    } catch {}
  };
  heading.append(toggle);
  const body = document.createElement('div');
  body.className = 'rows';
  body.append(...kids);
  block.append(heading, body);
  inspector.append(block);
}

/** `field` with an ⓘ after its name that shows what it does on hover or focus */
export function explained(field: HTMLElement, help: string | undefined): HTMLElement {
  if (!help) {
    return field;
  }
  const info = document.createElement('i');
  info.className = 'info';
  info.tabIndex = 0;
  info.textContent = 'i';
  info.setAttribute('aria-label', help);
  info.dataset.tip = help;
  // reading the tip should not open the control
  info.onclick = (event) => event.preventDefault();
  field.querySelector(':scope > span')?.append(info);
  return field;
}

export function hint(html: string): HTMLElement {
  const paragraph = document.createElement('p');
  paragraph.className = 'hint';
  paragraph.innerHTML = html;
  return paragraph;
}

/** the panel part whose palette is open, kept across re-renders */
let openPart: string | null = null;

const ACTION_ICON = { up: '↑', down: '↓', remove: '✕' } as const;

/** an open part row: its palette, fields and moves */
function partEditor(
  part: PanelPart,
  apply: (edit: PartEdit) => void,
  can: (edit: PartEdit) => boolean = () => true,
): HTMLElement[] {
  const set = (key: string) => (value: string) => apply({ op: 'set', id: part.id, key, value: value || null });
  const out: HTMLElement[] = part.color === false ? [] : [palette(part.tone ?? '', set('color'))];
  const values = part.values ?? {};
  const fields = Object.entries(part.fields ?? {}).map(([key, opt]) => {
    const option = optionKind(opt);
    const value = values[key] ?? '';
    switch (option.kind) {
      case 'select':
        // older plugins: an empty list is a text field, `['', 'true']` a switch
        if (!option.values.length) {
          return textField(key, value, set(key));
        }
        return option.values.length === 2 && option.values[0] === '' && option.values[1] === 'true'
          ? toggle(key, bool(values[key] || undefined, false), (on) => set(key)(on ? 'true' : ''))
          : select(key, [...option.values], value, set(key));
      case 'flag':
        return toggle(key, bool(values[key] || undefined, false), (on) => set(key)(on ? 'true' : ''));
      case 'text':
        return textField(key, value, set(key));
      case 'date':
        return dateField(key, value, set(key));
      case 'number':
        return numberField(key, value, set(key));
      case 'color':
        return colorField(key, value, set(key));
      default:
        return option satisfies never;
    }
  });
  if (fields.length) {
    const rows = document.createElement('div');
    rows.className = 'rows';
    rows.append(...fields);
    out.push(rows);
  }
  if (part.actions?.length) {
    const bar = document.createElement('div');
    bar.className = 'part-actions';
    for (const op of part.actions) {
      const actionButton = document.createElement('button');
      actionButton.type = 'button';
      actionButton.textContent = op === 'add' ? `+ ${part.adds ?? 'add'}` : ACTION_ICON[op];
      actionButton.title = op === 'add' ? `add to ${part.label}` : `${op} ${part.id}`;
      actionButton.onclick = () => apply({ op, id: part.id });
      // a move past the end of its list changes nothing: show it, greyed out
      actionButton.disabled = !can({ op, id: part.id });
      bar.append(actionButton);
    }
    out.push(bar);
  }
  return out;
}

/** one row per part: click to open its palette, fields and moves */
export function partsList(panelId: string, parts: PanelPart[], adds?: string): HTMLElement {
  const list = document.createElement('div');
  list.className = 'parts';
  /** apply one edit; `keep` leaves the edited part (wherever it is now) open */
  const apply = (edit: PartEdit, keep = true) => {
    const result = editPart(S.source, panelId, edit, S.diagram);
    if (result.source === S.source) {
      return status('this part cannot be changed here');
    }
    openPart = keep && result.id ? `${panelId}:${result.id}` : null;
    app.commit(result.source);
  };
  /** whether an edit would change the source (a dry run) */
  const can = (edit: PartEdit) => editPart(S.source, panelId, edit, S.diagram).source !== S.source;
  let kind = '';
  for (const part of parts) {
    if (part.kind !== kind) {
      kind = part.kind;
      const heading = document.createElement('div');
      heading.className = 'parts-kind';
      heading.textContent = kind;
      list.append(heading);
    }
    const key = `${panelId}:${part.id}`;
    const item = document.createElement('div');
    item.className = 'part';
    // tree-shaped parts (files entries) are indented by how deep they nest
    if (part.depth) {
      item.style.marginLeft = `${Math.min(part.depth, 8) * 12}px`;
    }
    const head = document.createElement('button');
    head.type = 'button';
    head.title = `edit ${part.id}`;
    const label = document.createElement('span');
    label.textContent = part.label;
    const id = document.createElement('code');
    id.textContent = part.tone ?? '';
    head.append(...(part.color === false ? [] : [swatch(part.tone ?? '')]), label, id);
    // open in place: only this row's palette, fields and moves get built
    const open = (on: boolean) => {
      item.classList.toggle('open', on);
      item.replaceChildren(head, ...(on ? partEditor(part, apply, can) : []));
    };
    head.onclick = () => {
      const on = openPart !== key;
      list.querySelector<HTMLElement>('.part.open')?.dispatchEvent(new Event('close'));
      openPart = on ? key : null;
      open(on);
    };
    item.addEventListener('close', () => open(false));
    open(openPart === key);
    list.append(item);
  }
  if (adds) {
    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'part-add';
    addButton.textContent = `+ ${adds}`;
    addButton.onclick = () => apply({ op: 'add' });
    addButton.disabled = !can({ op: 'add' });
    list.append(addButton);
  }
  return list;
}
