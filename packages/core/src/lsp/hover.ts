/** Hover: what a name, prop, setting, arrow or style span is. */
import { serializeProps, PANELS, KNOWN_SETTINGS, SETTING_HELP, PANEL_PROPS, THEME_KEYS } from '../index.ts';
import type { Hover, Position } from 'vscode-languageserver-types';
import { isThemeColorLine } from '../core/theme.ts';
import { SPAN_KEYS } from '../core/inline.ts';
import { arrowInfo } from '../core/lex.ts';
import { type Analysis, ALL_PROPS, declAbove, inThemeBlock, occAt, range, tokAt } from './analysis.ts';
import { COLOR_LINE_INFO, propInfo, settingValues, spanAt, statementKind } from './values.ts';

export function hover(analysis: Analysis, position: Position): Hover | null {
  const diagram = analysis.diagram;
  const md = (value: string, span?: { start: number; end: number }): Hover => ({
    contents: { kind: 'markdown', value },
    range: span ? range(position.line, span.start, span.end) : undefined,
  });
  const props = (values: Record<string, string>) => {
    const serialized = serializeProps(values);
    return serialized ? `\n\n\`[${serialized}]\`` : '';
  };
  const occurrence = occAt(analysis, position);
  if (occurrence) {
    const name = occurrence.key;
    const kind = analysis.kinds.get(name);
    if (kind === 'class') {
      return md(`**class** \`${name}\`${props(diagram.classes[name.slice(1)])}`, occurrence);
    }
    if (kind === 'node') {
      const node = diagram.nodes.get(name)!;
      const extra = [
        node.group && `in group \`${node.group}\``,
        node.classes.length && node.classes.map((cls) => `\`.${cls}\``).join(' '),
      ].filter(Boolean);
      const label = node.label !== node.id ? ` "${node.label.replace(/\n/g, '\\n')}"` : '';
      return md(
        `**node** \`${node.id}\`${label}${extra.length ? '\n\n' + extra.join(' · ') : ''}${props(node.props)}`,
        occurrence,
      );
    }
    if (kind === 'group') {
      const group = diagram.groups.get(name)!;
      const members = [...diagram.nodes.values()].filter((node) => node.group === group.id).length;
      return md(
        `**group** \`${group.id}\` "${group.label}"\n\n${members} node${members === 1 ? '' : 's'}${props(group.props)}`,
        occurrence,
      );
    }
    if (kind === 'panel') {
      const panel = diagram.panels.find((candidate) => candidate.id === name)!;
      const about = PANELS.get(panel.kind)?.description;
      return md(
        `**${panel.kind} panel** \`${panel.id}\`${panel.label ? ` "${panel.label}"` : ''}${about ? `\n\n${about}` : ''}${props(panel.props)}`,
        occurrence,
      );
    }
    return md(`**class** \`${name}\` is not defined`, occurrence);
  }
  const span = spanAt(analysis.lines[position.line] ?? '', position.character);
  if (span) {
    const parts = span.spec.split(',').map((part) => part.trim());
    const keys = Object.entries(SPAN_KEYS)
      .map(([key, { info }]) => `- \`${key}\`: ${info}`)
      .join('\n');
    return md(`**style span** \`${parts.join(', ')}\`\n\nstyles the text after \`|\`. Keys:\n\n${keys}`, {
      start: span.at,
      end: span.at + span.spec.length,
    });
  }
  const tok = tokAt(analysis, position);
  if (!tok) {
    return null;
  }
  if (tok.kind === 'class') {
    return md(`**class** \`.${tok.value}\` is not defined`, tok);
  }
  if (tok.kind === 'arrow') {
    const { start, end, line } = arrowInfo(tok.value);
    const heads =
      start && end ? 'heads at both ends' : end ? 'head at the end' : start ? 'head at the start' : 'no heads';
    return md(`**edge** \`${tok.value}\`: ${line} line, ${heads}`, tok);
  }
  const toks = analysis.toks[position.line];
  const panelKind = tok === toks[0] && tok.kind === 'ident' ? PANELS.get(tok.value) : undefined;
  if (panelKind && toks[toks.length - 1].value === '{') {
    const about = [panelKind.description, panelKind.syntax && `\`${panelKind.syntax}\``].filter(Boolean);
    return md(
      `**${panelKind.title ?? panelKind.name}** · \`${panelKind.name}\` panel${about.length ? '\n\n' + about.join('\n\n') : ''}\n\n\`yuhwa guide ${panelKind.name}\` prints it in full.`,
      tok,
    );
  }
  if (
    tok === toks[0] &&
    tok.kind === 'ident' &&
    toks[1]?.value === ':' &&
    analysis.depth[position.line] === 0 &&
    declAbove(analysis, position.line) < 0
  ) {
    const key = tok.value.toLowerCase();
    if (!KNOWN_SETTINGS.has(key)) {
      return null;
    }
    const values = settingValues(key, analysis.diagram);
    const help = SETTING_HELP[key] ? `\n\n${SETTING_HELP[key]}` : '';
    return md(
      `**setting** \`${key}\` · whole diagram${help}${values.length ? `\n\none of: ${values.join(', ')}` : ''}`,
      tok,
    );
  }
  if (tok.kind === 'ident' && inThemeBlock(analysis, position.line)) {
    // `color NAME: VALUE` and `key: value` in a theme body
    if (isThemeColorLine(toks) && (tok === toks[0] || tok === toks[1])) {
      return md(`**theme color** \`${toks[1].value}\`: ${COLOR_LINE_INFO}`, tok);
    }
    const info = tok === toks[0] && toks[1]?.value === ':' ? THEME_KEYS[tok.value.toLowerCase()]?.info : undefined;
    if (info) {
      return md(`**theme key** \`${tok.value}\`: ${info}`, tok);
    }
  }
  if (tok === toks[0] && tok.kind === 'ident' && toks[1]?.value === ':') {
    const key = tok.value.toLowerCase();
    return md(`**prop** \`${key}\`: ${propInfo(key, analysis.panelProps.get(position.line))}`, tok);
  }
  if (tok.kind === 'props') {
    // the `key` of the `key: value` pair under the cursor
    const inner = analysis.lines[position.line].slice(tok.start + 1, tok.end);
    let from = 0;
    for (const part of inner.split(/[,;]/)) {
      const at = tok.start + 1 + from;
      from += part.length + 1;
      if (position.character < at || position.character > at + part.length) {
        continue;
      }
      const key = part.split(':')[0].trim().toLowerCase();
      const start = at + part.indexOf(part.trim());
      const kind = statementKind(toks, tok);
      const panel = kind.startsWith('panel:') ? kind.slice(6) : undefined;
      const known = panel
        ? key in (PANELS.get(panel)?.options ?? {}) || PANEL_PROPS.includes(key)
        : ALL_PROPS.includes(key);
      return key && known
        ? md(`**prop** \`${key}\`: ${propInfo(key, panel)}`, { start, end: start + key.length })
        : null;
    }
  }
  return null;
}
