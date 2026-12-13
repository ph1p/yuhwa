/**
 * `verifyPanel`: the checks every built-in panel kind passes, for a plugin's
 * own tests. Register the plugin with `use` first.
 */
import { render, renderText } from '../api.ts';
import { checkFit } from './fit.ts';
import { guideFor } from './guide.ts';
import { registry, type PanelKind } from './plugin.ts';

/**
 * What is wrong with a registered panel kind, in plain sentences; empty when
 * nothing is. Its `example` must exist, declare the kind, render without
 * diagnostics, fit its boxes (`checkFit`), show in `yuhwa guide <kind>`, and
 * draw as text and as plain ASCII.
 *
 *   use(myPlugin);
 *   assert.deepEqual(verifyPanel('pricing'), []);
 */
export function verifyPanel(kind: PanelKind | string): string[] {
  const panel = typeof kind === 'string' ? registry.panels.get(kind) : kind;
  if (!panel) {
    return [`"${kind}" is no registered panel kind`];
  }
  const { name, example } = panel;
  if (registry.panels.get(name) !== panel && typeof kind !== 'string') {
    return [`${name}: register the plugin with use() first`];
  }
  const problems: string[] = [];
  if (!panel.title || !panel.description) {
    problems.push(`${name}: give it a title and a description`);
  }
  if (!example) {
    problems.push(`${name}: give it an example`);
    return problems;
  }
  if (!guideFor(name)?.includes(example.trimEnd())) {
    problems.push(`${name}: \`yuhwa guide ${name}\` does not print the example`);
  }
  if (!new RegExp(`^${name}\\b`, 'm').test(example)) {
    problems.push(`${name}: the example declares no ${name} panel`);
  }
  const result = render(example);
  for (const diagnostic of [...result.diagnostics, ...checkFit(result.svg, result.diagram)]) {
    problems.push(`${name}: example line ${diagnostic.line}: ${diagnostic.message}`);
  }
  if (!panel.text || renderText(example).text.includes('no text form')) {
    problems.push(`${name}: give it a text form (text)`);
  } else if (!/^[\x20-\x7e\n]*$/.test(renderText(example, { ascii: true }).text)) {
    problems.push(`${name}: the ASCII text form holds other characters`);
  }
  return problems;
}
