/** Hover: what a name, prop, setting, arrow or style span is. */
import { serializeProps, PANELS, KNOWN_SETTINGS, SETTING_HELP, PANEL_PROPS, THEME_KEYS } from '../index.ts';
import type { Hover, Position } from 'vscode-languageserver-types';
import { isThemeColorLine } from '../core/theme.ts';
import { SPAN_KEYS } from '../core/inline.ts';
import { arrowInfo } from '../core/lex.ts';
import { type Analysis, ALL_PROPS, declAbove, inThemeBlock, occAt, range, tokAt } from './analysis.ts';
import { COLOR_LINE_INFO, propInfo, settingValues, spanAt, statementKind } from './values.ts';

export function hover(a: Analysis, p: Position): Hover | null {
  const d = a.diagram;
  const md = (value: string, t?: { start: number; end: number }): Hover => ({
    contents: { kind: 'markdown', value },
    range: t ? range(p.line, t.start, t.end) : undefined,
  });
  const props = (x: Record<string, string>) => {
    const s = serializeProps(x);
    return s ? `\n\n\`[${s}]\`` : '';
  };
  const o = occAt(a, p);
  if (o) {
    const name = o.key;
    const kind = a.kinds.get(name);
    if (kind === 'class') {
      return md(`**class** \`${name}\`${props(d.classes[name.slice(1)])}`, o);
    }
    if (kind === 'node') {
      const n = d.nodes.get(name)!;
      const extra = [
        n.group && `in group \`${n.group}\``,
        n.classes.length && n.classes.map((c) => `\`.${c}\``).join(' '),
      ].filter(Boolean);
      const lbl = n.label !== n.id ? ` "${n.label.replace(/\n/g, '\\n')}"` : '';
      return md(`**node** \`${n.id}\`${lbl}${extra.length ? '\n\n' + extra.join(' · ') : ''}${props(n.props)}`, o);
    }
    if (kind === 'group') {
      const g = d.groups.get(name)!;
      const members = [...d.nodes.values()].filter((n) => n.group === g.id).length;
      return md(`**group** \`${g.id}\` "${g.label}"\n\n${members} node${members === 1 ? '' : 's'}${props(g.props)}`, o);
    }
    if (kind === 'panel') {
      const x = d.panels.find((q) => q.id === name)!;
      return md(`**${x.kind} panel** \`${x.id}\`${x.label ? ` "${x.label}"` : ''}${props(x.props)}`, o);
    }
    return md(`**class** \`${name}\` is not defined`, o);
  }
  const span = spanAt(a.lines[p.line] ?? '', p.character);
  if (span) {
    const parts = span.spec.split(',').map((part) => part.trim());
    const keys = Object.entries(SPAN_KEYS)
      .map(([k, { info }]) => `- \`${k}\`: ${info}`)
      .join('\n');
    return md(`**style span** \`${parts.join(', ')}\`\n\nstyles the text after \`|\`. Keys:\n\n${keys}`, {
      start: span.at,
      end: span.at + span.spec.length,
    });
  }
  const t = tokAt(a, p);
  if (!t) {
    return null;
  }
  if (t.kind === 'class') {
    return md(`**class** \`.${t.value}\` is not defined`, t);
  }
  if (t.kind === 'arrow') {
    const { start, end, line } = arrowInfo(t.value);
    const heads =
      start && end ? 'heads at both ends' : end ? 'head at the end' : start ? 'head at the start' : 'no heads';
    return md(`**edge** \`${t.value}\`: ${line} line, ${heads}`, t);
  }
  const toks = a.toks[p.line];
  if (
    t === toks[0] &&
    t.kind === 'ident' &&
    toks[1]?.value === ':' &&
    a.depth[p.line] === 0 &&
    declAbove(a, p.line) < 0
  ) {
    const key = t.value.toLowerCase();
    if (!KNOWN_SETTINGS.has(key)) {
      return null;
    }
    const vs = settingValues(key, a.diagram);
    const help = SETTING_HELP[key] ? `\n\n${SETTING_HELP[key]}` : '';
    return md(`**setting** \`${key}\` · whole diagram${help}${vs.length ? `\n\none of: ${vs.join(', ')}` : ''}`, t);
  }
  if (t.kind === 'ident' && inThemeBlock(a, p.line)) {
    // `color NAME: VALUE` and `key: value` in a theme body
    if (isThemeColorLine(toks) && (t === toks[0] || t === toks[1])) {
      return md(`**theme color** \`${toks[1].value}\`: ${COLOR_LINE_INFO}`, t);
    }
    const info = t === toks[0] && toks[1]?.value === ':' ? THEME_KEYS[t.value.toLowerCase()]?.info : undefined;
    if (info) {
      return md(`**theme key** \`${t.value}\`: ${info}`, t);
    }
  }
  if (t === toks[0] && t.kind === 'ident' && toks[1]?.value === ':') {
    const key = t.value.toLowerCase();
    return md(`**prop** \`${key}\`: ${propInfo(key, a.panelProps.get(p.line))}`, t);
  }
  if (t.kind === 'props') {
    // the `key` of the `key: value` pair under the cursor
    const inner = a.lines[p.line].slice(t.start + 1, t.end);
    let from = 0;
    for (const part of inner.split(/[,;]/)) {
      const at = t.start + 1 + from;
      from += part.length + 1;
      if (p.character < at || p.character > at + part.length) {
        continue;
      }
      const key = part.split(':')[0].trim().toLowerCase();
      const start = at + part.indexOf(part.trim());
      const kind = statementKind(toks, t);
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
