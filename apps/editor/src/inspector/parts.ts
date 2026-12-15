/** The inspector's list of a panel's parts (cards, days, rows): open one to edit it in place. */
import { bool, editPart, optionKind, type PanelPart, type PartEdit } from 'yuhwa';
import { status } from '../dom.ts';
import { type EditHome } from '../edit-home.ts';
import { colorField, dateField, numberField, palette, select, swatch, textField, toggle } from './fields.ts';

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
  const controls: HTMLElement[] = part.color === false ? [] : [palette(part.tone ?? '', set('color'))];
  const values = part.values ?? {};
  const fields = Object.entries(part.fields ?? {}).map(([key, optionSpec]) => {
    const option = optionKind(optionSpec);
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
    controls.push(rows);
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
    controls.push(bar);
  }
  return controls;
}

/** one row per part: click to open its palette, fields and moves */
export function partsList(home: EditHome, parts: PanelPart[], adds?: string): HTMLElement {
  const panelId = home.target.id;
  const list = document.createElement('div');
  list.className = 'parts';
  /** apply one edit; `keep` leaves the edited part (wherever it is now) open */
  const apply = (edit: PartEdit, keep = true) => {
    const result = editPart(home.source, panelId, edit, home.diagram);
    if (result.source === home.source) {
      return status('this part cannot be changed here');
    }
    openPart = keep && result.id ? `${panelId}:${result.id}` : null;
    home.commit(result.source);
  };
  /** whether an edit would change the source (a dry run) */
  const can = (edit: PartEdit) => editPart(home.source, panelId, edit, home.diagram).source !== home.source;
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
