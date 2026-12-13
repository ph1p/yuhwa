/** The Add menu: snippets, panel kinds and imports of the other files. */
import { panelExample, panelTitle, registry } from 'yuhwa';
import { insertSel, status, ta } from './dom.ts';
import { commit, freeId } from './edits.ts';
import { importPath } from './session.ts';
import { S } from './state.ts';
import { SNIPPETS } from './snippets.ts';

export function fillInsert(): void {
  // length = 1 drops options but keeps their (now empty) optgroups
  insertSel.replaceChildren(insertSel.options[0]);
  const groups = new Map<string, HTMLOptGroupElement>();
  const addOption = (group: string, label: string, value: string) => {
    let optgroup = groups.get(group);
    if (!optgroup) {
      optgroup = document.createElement('optgroup');
      optgroup.label = group;
      groups.set(group, optgroup);
      insertSel.append(optgroup);
    }
    optgroup.append(new Option(label, value));
  };
  SNIPPETS.forEach((snippet, index) => addOption(snippet.group, snippet.label, `s${index}`));
  // panel kinds without a snippet here, such as a plugin's: their own title and example
  for (const kind of registry.panels.values()) {
    if (!SNIPPETS.some((snippet) => snippet.text.startsWith(kind.name + ' '))) {
      addOption('Panels', panelTitle(kind), `k${kind.name}`);
    }
  }
  for (const file of Object.keys(S.files)) {
    if (file !== S.current) {
      addOption('Import a file', `import "${importPath(file)}"`, `f${file}`);
    }
  }
}

function insertBlock(text: string, top = false) {
  // panels and nodes go before the layout block the editor writes at the end
  const layoutAt = S.source.search(/^layout\s*\{/m);
  const at = top ? 0 : layoutAt >= 0 ? layoutAt : S.source.length;
  const before = S.source.slice(0, at).replace(/\s*$/, '');
  const after = S.source.slice(at);
  const separator = before ? (top ? '' : '\n\n') : '';
  const next = top ? `${text}\n${S.source}` : `${before}${separator}${text}\n${after ? '\n' + after : ''}`;
  commit(next);
  const start = top ? 0 : before.length + separator.length;
  ta.focus();
  ta.setSelectionRange(start, start + text.length);
  // scroll the selection into view
  const line = next.slice(0, start).split('\n').length;
  ta.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(ta).lineHeight || '20'));
}

insertSel.onchange = () => {
  const value = insertSel.value;
  insertSel.value = '';
  if (value.startsWith('s')) {
    const snippet = SNIPPETS[Number(value.slice(1))];
    const id = freeId(snippet.id);
    insertBlock(snippet.text.replaceAll('{id}', id));
    status(`${snippet.label.toLowerCase()} added`);
  } else if (value.startsWith('k')) {
    const panelKind = registry.panels.get(value.slice(1))!;
    const id = freeId(panelKind.name);
    const title = panelTitle(panelKind);
    insertBlock(
      panelExample(panelKind, id) ?? `${panelKind.name} ${id} "${title}" {\n  // ${panelKind.syntax ?? ''}\n}`,
    );
    status(`${title.toLowerCase()} added`);
  } else if (value.startsWith('f')) {
    const line = `import "${importPath(value.slice(1))}"`;
    if (S.source.includes(line)) {
      return status('already imported');
    }
    insertBlock(line, true);
  }
};
