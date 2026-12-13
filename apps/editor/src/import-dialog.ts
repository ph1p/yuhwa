/** The import dialog: paste or drop a file (Mermaid, JSON, CSV, TypeScript, …) and turn it into a diagram. */
import { TABLE_KINDS, type TableKind } from 'yuhwa';
import { $, status } from './dom.ts';
import { commit } from './edits.ts';
import { addFile, fileName } from './files.ts';
import { importFiles, importText } from './importers.ts';
import { host } from './session.ts';

const importDlg = $<HTMLDialogElement>('#import-dlg');
const importArea = $<HTMLTextAreaElement>('#import-text');
const importMsg = $<HTMLDivElement>('#import-msg');
const importNew = $<HTMLInputElement>('#import-new');
const importAs = $<HTMLSelectElement>('#import-as');
importAs.append(...TABLE_KINDS.map((kind) => new Option(kind, kind)));
let importName = 'imported.yu';
/** the name of the file the text came from: a .csv or .ts name says how to read it */
let importSource = '';

function openImport(text = '', name = 'imported.yu', sourceName = '') {
  importArea.value = text;
  importName = name;
  importSource = sourceName;
  importMsg.textContent = '';
  importMsg.className = '';
  importNew.checked = !host.onDisk;
  importNew.disabled = host.onDisk;
  importDlg.showModal();
  importArea.focus();
}
$('#import').onclick = () => openImport();

const IMPORT_EXTENSIONS = /\.(mmd|mermaid|json|txt|md|csv|tsv|sql|log|ts|tsx|mts|cts)$/;

/** one file opens in the dialog as it is; several (.ts files, package.json files) open converted */
async function readFiles(fileList: FileList) {
  const files = await Promise.all(
    [...fileList].map(async (file) => ({ name: file.webkitRelativePath || file.name, text: await file.text() })),
  );
  if (!files.length) {
    return;
  }
  const first = files[0];
  const name = fileName(first.name.split('/').pop()!.replace(IMPORT_EXTENSIONS, ''));
  if (files.length === 1) {
    return openImport(first.text, name, first.name);
  }
  const imported = importFiles(files);
  openImport(imported.source, name);
  if (imported.errors.length) {
    importMsg.className = 'error';
    importMsg.textContent = imported.errors.join('\n');
  }
}
$<HTMLInputElement>('#import-file').onchange = async (event) => {
  const input = event.target as HTMLInputElement;
  if (input.files) {
    await readFiles(input.files);
  }
  input.value = '';
};

/** a markdown file: take the first diagram block */
const fromMarkdown = (text: string) => text.match(/```(?:yuhwa|mermaid|json)[^\n]*\n([\s\S]*?)```/)?.[1] ?? text;

$('#import-go').onclick = (event) => {
  event.preventDefault();
  const raw = fromMarkdown(importArea.value);
  if (!raw.trim()) {
    return importDlg.close();
  }
  const imported = importText(raw, importSource, (importAs.value || undefined) as TableKind | undefined);
  if (imported.errors.length) {
    importMsg.className = 'error';
    importMsg.textContent = imported.errors.join('\n');
    return;
  }
  if (importNew.checked) {
    addFile(importName, imported.source);
  } else {
    commit(imported.source);
  }
  importDlg.close();
  const warnings = imported.warnings;
  status(`imported ${imported.what}${warnings ? ` (${warnings} warning${warnings > 1 ? 's' : ''})` : ''}`);
};

// drop a file anywhere to import it
addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types.includes('Files')) {
    event.preventDefault();
  }
});
addEventListener('drop', (event) => {
  const files = event.dataTransfer?.files;
  if (!files?.length) {
    return;
  }
  event.preventDefault();
  void readFiles(files);
});
