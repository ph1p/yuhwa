/** The language server in the source box, and the diagnostics list under it. */
import { diagBox, status, summaryEl, ta } from './dom.ts';
import { switchTo } from './files.ts';
import { commit } from './edits.ts';
import { attachLsp, type Lsp } from './lsp.ts';
import { S } from './state.ts';

export const lsp: Lsp = attachLsp({
  ta,
  files: () => ({ ...S.files, [S.current]: ta.value }),
  current: () => S.current,
  commit,
  open: switchTo,
  status,
  onDiagnostics: (file) => {
    if (file === S.current) {
      showDiagnostics();
    }
  },
});

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function showDiagnostics(): void {
  diagBox.innerHTML = '';
  const diagnostics = lsp.diagnostics(S.current);
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 1).length;
  const warnings = diagnostics.length - errors;
  summaryEl.textContent = `${plural(S.diagram.nodes.size, 'node')} · ${plural(S.diagram.edges.length, 'edge')}`;
  if (errors || warnings) {
    const bad = document.createElement('span');
    bad.className = 'bad';
    bad.textContent = ` · ${errors ? plural(errors, 'error') : plural(warnings, 'warning')}`;
    summaryEl.append(bad);
  }
  for (const diagnostic of diagnostics) {
    const entry = document.createElement('div');
    entry.className = diagnostic.severity === 1 ? 'error' : 'warning';
    const message = typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value;
    entry.textContent = `${diagnostic.range.start.line + 1}: ${message}`;
    entry.onclick = () => lsp.reveal(diagnostic.range);
    // the server offers a quick fix for every "did you mean" hint
    const hint = message.match(/did you mean "([^"\n]+)"/);
    if (hint) {
      const fix = document.createElement('button');
      fix.className = 'fix';
      fix.textContent = `use ${hint[1]}`;
      fix.onclick = (event) => {
        event.stopPropagation();
        void lsp.fix(diagnostic);
      };
      entry.append(fix);
    }
    diagBox.append(entry);
  }
}
