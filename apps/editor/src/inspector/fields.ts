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

export function select(label: string, options: string[], value: string, onChange: (v: string) => void): HTMLElement {
  const s = document.createElement('select');
  for (const o of options) {
    s.append(new Option(o || 'default', o));
  }
  // keep a value the list does not know (from a newer syntax, or a typo) visible
  if (value && !options.includes(value)) {
    s.append(new Option(value, value));
  }
  s.value = value;
  s.onchange = () => onChange(s.value);
  return row(label, s, !value);
}
/** labels show newlines as `\n`, the way the source spells them */
const toField = (s: string) => s.replace(/\n/g, '\\n');
const fromField = (s: string) => s.replace(/\\n/g, '\n');

function input(value: string, onChange: (v: string) => void, type = 'text', placeholder = ''): HTMLInputElement {
  const el = document.createElement('input');
  el.type = type;
  el.value = type === 'text' ? toField(value) : value;
  el.placeholder = placeholder;
  el.spellcheck = false;
  if (type === 'number') {
    el.step = 'any';
  }
  el.onchange = () => onChange(type === 'text' ? fromField(el.value.trim()) : el.value);
  el.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      el.blur();
    } else if (e.key === 'Escape') {
      el.value = type === 'text' ? toField(value) : value;
      el.blur();
    }
  };
  return el;
}

/** what an empty group `gap` falls back to, and where it comes from */
export function inheritedGap(parent: string | undefined): string {
  const p = groupProp(S.diagram, parent, 'gap');
  return p ? `${p.value} from ${p.group}` : `${S.diagram.settings.gap ?? '36'} from diagram`;
}

/** under the inspector title: what the fields below apply to */
export function scope(text: string): HTMLElement {
  const p = document.createElement('p');
  p.className = 'scope';
  p.textContent = text;
  return p;
}

/** shade the spaces a field controls on the canvas while it is hovered or focused */
export function shades(field: HTMLElement, s: Spacing): HTMLElement {
  const show = (on: boolean) => {
    S.spacing = on ? s : null;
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
export function help(key: string, el: HTMLElement): HTMLElement {
  return explained(el, SETTING_HELP[key]?.replace(/`/g, ''));
}

export function textField(label: string, value: string, onChange: (v: string) => void, placeholder = ''): HTMLElement {
  return row(label, input(value, onChange, 'text', placeholder), !value, 'text');
}

/**
 * A font field, with suggestions and a note on the font the editor really
 * shows. `own`: an element's font, noted only when set (unset: the diagram's).
 */
/** the id of the `<datalist>` font inputs suggest from: installed suggestions and loaded web fonts */
function fontList(): string {
  const id = 'font-list';
  if (document.getElementById(id)) {
    return id;
  }
  const list = Object.assign(document.createElement('datalist'), { id });
  const fill = () => {
    const web = [...document.fonts].flatMap((f) => fontFamilies(f.family));
    const names = new Set([...FONT_SUGGESTIONS.filter((f, i) => i < 3 || available(f)), ...web]);
    list.replaceChildren(...[...names].map((f) => Object.assign(document.createElement('option'), { value: f })));
  };
  fill();
  // a font the diagram imports joins the list once it has loaded
  document.fonts.addEventListener('loadingdone', fill);
  document.body.append(list);
  return id;
}

export function fontField(value: string, onChange: (v: string) => void, own = false): HTMLElement[] {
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
  onChange: (v: string) => void,
  opts: { now?: boolean } = {},
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'date';
  const el = document.createElement('input');
  el.type = 'date';
  el.value = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  el.title = value && !el.value ? value : '';
  el.disabled = value === 'now';
  const shown = el.value;
  let typing = false;
  const commit = () => {
    typing = false;
    if (el.value !== shown) {
      onChange(el.value);
    }
  };
  el.onchange = () => !typing && commit();
  el.onblur = () => typing && commit();
  el.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      el.blur();
    } else if (e.key === 'Escape') {
      typing = false;
      el.value = shown;
      el.blur();
    } else if (e.key !== 'Tab') {
      typing = true;
    }
  };
  wrap.append(el);
  if (opts.now) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'now';
    b.title = value === 'now' ? 'set a fixed date instead' : 'always the current date';
    b.setAttribute('aria-pressed', String(value === 'now'));
    b.onclick = (e) => {
      // the row is a <label>: keep the click from opening the picker
      e.preventDefault();
      onChange(value === 'now' ? '' : 'now');
    };
    wrap.append(b);
  }
  return row(label, wrap, !value, 'text');
}

export function numberField(
  label: string,
  value: string,
  onChange: (v: string) => void,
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
function cssColor(v: string, level: 400 | 500 = 400, palette = themeColors()): string | undefined {
  // a color name (the theme's own ones too) resolves to a shade; anything else must be CSS the browser draws
  const color = resolveColor(v, { palette }, level);
  return color && color !== v ? color : v && CSS.supports('color', v) ? v : undefined;
}

/** the colors the diagram's theme names itself, with `color NAME: VALUE` */
function themeColors(): NonNullable<Theme['palette']> {
  return getTheme(S.diagram.settings.theme, S.diagram.themes).palette ?? {};
}
/** `<input type=color>` only takes #rrggbb */
const hex6 = (c: string | undefined) => {
  if (!c || !HEX.test(c)) {
    return '#888888';
  }
  return c.length === 4
    ? `#${c
        .slice(1)
        .split('')
        .map((x) => x + x)
        .join('')}`
    : c.toLowerCase();
};

function swatch(v: string): HTMLElement {
  const i = document.createElement('i');
  i.className = v ? 'swatch' : 'swatch none';
  if (v) {
    i.style.setProperty('--sw', cssColor(v) ?? 'transparent');
  }
  return i;
}

/** every palette color as a dot, "default", and a custom color that writes #hex */
function palette(value: string, onChange: (v: string) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'palette';
  const palette = themeColors();
  const dot = (v: string, title: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dot${v ? '' : ' none'}${v === value ? ' on' : ''}`;
    b.title = title;
    b.setAttribute('aria-label', title);
    if (v) {
      b.style.setProperty('--sw', cssColor(v, 400, palette) ?? 'transparent');
    }
    b.onclick = () => onChange(v);
    return b;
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
export function toneField(label: string, value: string, onChange: (v: string) => void, inherited = ''): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'color-field';
  const head = document.createElement('div');
  head.className = 'color-head';
  const name = document.createElement('span');
  name.textContent = label;
  const cur = document.createElement('code');
  cur.textContent = value || (inherited ? `${inherited} (class)` : 'default');
  head.append(name, cur);
  // the palette, plus a text box for any CSS color: #hex, rgb(), hsl(), names
  const text = input(value, onChange, 'text', inherited || '#hex, rgb(), hsl(), tomato');
  text.classList.add('color-text');
  wrap.append(head, palette(value, onChange), text);
  return wrap;
}

/** any other color: a picker dot, the value as text (palette names work too) and a clear button */
export function colorField(label: string, value: string, onChange: (v: string) => void, placeholder = ''): HTMLElement {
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
export function labelOf(t: Target): string | null {
  const d =
    t.kind === 'node'
      ? S.diagram.nodes.get(t.id)
      : t.kind === 'group'
        ? S.diagram.groups.get(t.id)
        : t.kind === 'panel'
          ? panelDecl(t)
          : S.diagram.edges.find((e) => e.key === t.id);
  if (!d) {
    return null;
  }
  const editable = d.labelRef ? !d.labelRef.generated : t.kind === 'node' && !d.ref;
  return editable ? (d.label ?? '') : null;
}

export function commitLabel(t: Target, text: string): void {
  if (text !== labelOf(t)) {
    app.commit(setLabel(S.source, t, text, S.diagram));
  }
}

/** Edit a label in place: an input over the element, Enter saves, Esc cancels. */
export function editLabelInline(t: Target, el: Element): void {
  const current = labelOf(t);
  if (current === null) {
    return;
  }
  // groups and panels: sit on the title (or where it would go), not the middle
  const title = t.kind === 'group' || t.kind === 'panel' ? el.querySelector(':scope > text') : null;
  const r = (title ?? el).getBoundingClientRect();
  const w = Math.max(r.width + 24, 140);
  const input = document.createElement('input');
  input.className = 'label-edit';
  input.value = toField(current);
  input.spellcheck = false;
  const centred = title || (t.kind !== 'group' && t.kind !== 'panel');
  const top = centred ? r.top + r.height / 2 - 15 : r.top + 6;
  const left = centred ? r.left + r.width / 2 - w / 2 : r.left + 6;
  Object.assign(input.style, { top: `${top}px`, left: `${Math.max(4, left)}px`, width: `${w}px` });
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
      commitLabel(t, fromField(input.value));
    }
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      finish(true);
    } else if (e.key === 'Escape') {
      finish(false);
    }
  };
  input.onblur = () => finish(true);
}

export function button(text: string, onClick: () => void, cls = ''): HTMLElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (cls) {
    b.className = cls;
  }
  b.onclick = onClick;
  return b;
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
  const kids = items.filter((x): x is HTMLElement => !!x);
  if (!kids.length) {
    return;
  }
  const s = document.createElement('section');
  s.classList.toggle('folded', folded.has(title));
  const h = document.createElement('h3');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = title;
  toggle.setAttribute('aria-expanded', String(!folded.has(title)));
  toggle.onclick = () => {
    const shut = s.classList.toggle('folded');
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
  h.append(toggle);
  const body = document.createElement('div');
  body.className = 'rows';
  body.append(...kids);
  s.append(h, body);
  inspector.append(s);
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
  info.onclick = (e) => e.preventDefault();
  field.querySelector(':scope > span')?.append(info);
  return field;
}

export function hint(html: string): HTMLElement {
  const p = document.createElement('p');
  p.className = 'hint';
  p.innerHTML = html;
  return p;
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
  const set = (k: string) => (v: string) => apply({ op: 'set', id: part.id, key: k, value: v || null });
  const out: HTMLElement[] = part.color === false ? [] : [palette(part.tone ?? '', set('color'))];
  const v = part.values ?? {};
  const fields = Object.entries(part.fields ?? {}).map(([k, opt]) => {
    const o = optionKind(opt);
    const val = v[k] ?? '';
    switch (o.kind) {
      case 'select':
        // older plugins: an empty list is a text field, `['', 'true']` a switch
        if (!o.values.length) {
          return textField(k, val, set(k));
        }
        return o.values.length === 2 && o.values[0] === '' && o.values[1] === 'true'
          ? toggle(k, val === 'true', (on) => set(k)(on ? 'true' : ''))
          : select(k, [...o.values], val, set(k));
      case 'flag':
        return toggle(k, val === 'true', (on) => set(k)(on ? 'true' : ''));
      case 'text':
        return textField(k, val, set(k));
      case 'date':
        return dateField(k, val, set(k));
      case 'number':
        return numberField(k, val, set(k));
      case 'color':
        return colorField(k, val, set(k));
      default:
        return o satisfies never;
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
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = op === 'add' ? `+ ${part.adds ?? 'add'}` : ACTION_ICON[op];
      b.title = op === 'add' ? `add to ${part.label}` : `${op} ${part.id}`;
      b.onclick = () => apply({ op, id: part.id });
      // a move past the end of its list changes nothing: show it, greyed out
      b.disabled = !can({ op, id: part.id });
      bar.append(b);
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
    const r = editPart(S.source, panelId, edit, S.diagram);
    if (r.source === S.source) {
      return status('this part cannot be changed here');
    }
    openPart = keep && r.id ? `${panelId}:${r.id}` : null;
    app.commit(r.source);
  };
  /** whether an edit would change the source (a dry run) */
  const can = (edit: PartEdit) => editPart(S.source, panelId, edit, S.diagram).source !== S.source;
  let kind = '';
  for (const part of parts) {
    if (part.kind !== kind) {
      kind = part.kind;
      const h = document.createElement('div');
      h.className = 'parts-kind';
      h.textContent = kind;
      list.append(h);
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
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'part-add';
    b.textContent = `+ ${adds}`;
    b.onclick = () => apply({ op: 'add' });
    b.disabled = !can({ op: 'add' });
    list.append(b);
  }
  return list;
}
