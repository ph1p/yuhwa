/** Mermaid gitGraph to a yuhwa git panel. */
import { type Converter, type Ctx, type Line, panel, panelId, pv } from '../util.ts';
import { gitText } from '../../../plugins/git/parse.ts';
import { attrs, readStatements, type TitleState, withOptions } from './common.ts';

// ---------------------------------------------------------------- gitGraph

const COMMIT_RE = /^commit\b(.*)$/;
const BRANCH_RE = /^branch\s+("[^"]*"|\S+)(.*)$/;
const CHECKOUT_RE = /^(checkout|switch)\s+(.+)$/;
const MERGE_RE = /^merge\s+("[^"]*"|\S+)(.*)$/;
const CHERRY_PICK_RE = /^cherry-pick\b(.*)$/;
const gitName = (s: string): string =>
  s
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_./-]/gu, '_')
    .replace(/^[^\p{L}\p{N}_]+/u, '');

/** the id, tag and type options shared by commits and merges */
function commitOptions(a: Record<string, string>): string[] {
  const options: string[] = [];
  if (a.id) {
    options.push(`id: ${pv(gitName(a.id))}`);
  }
  if (a.tag) {
    options.push(`tag: ${pv(a.tag)}`);
  }
  const type = a.type?.toUpperCase();
  if (type === 'HIGHLIGHT') {
    options.push('highlight');
  } else if (type === 'REVERSE') {
    options.push('reverse');
  }
  return options;
}

/** panel props for the `LR`/`TB`/`BT` header word */
function gitDirection(lines: Line[], ctx: Ctx): string[] {
  const direction = ctx.header.match(/^\s*(LR|TB|BT)\s*:?/)?.[1];
  if (direction === 'BT') {
    ctx.warn(lines[0]?.line ?? 1, 'bottom-to-top git graphs are drawn top to bottom');
  }
  return direction === 'TB' || direction === 'BT' ? ['direction: down'] : [];
}

export const git: Converter = (lines, ctx) => {
  const state: TitleState = { title: ctx.title };
  const props = gitDirection(lines, ctx);
  const body: string[] = [];

  const readCherryPick = (l: Line, a: Record<string, string>): void => {
    if (a.parent) {
      ctx.warnOnce('parent', l.line, 'cherry-pick "parent" is skipped');
    }
    if (a.tag) {
      ctx.warnOnce('cptag', l.line, 'cherry-pick "tag" is skipped');
    }
    if (!a.id) {
      ctx.warn(l.line, 'cherry-pick needs an id');
    } else {
      body.push(`cherry-pick ${gitName(a.id)}`);
    }
  };

  readStatements(lines, ctx, state, (l) => {
    const t = l.text;
    let m: RegExpMatchArray | null;
    if ((m = t.match(COMMIT_RE))) {
      const a = attrs(m[1]);
      body.push(withOptions(a.msg ? `commit ${gitText(a.msg)}` : 'commit', commitOptions(a)));
    } else if ((m = t.match(BRANCH_RE))) {
      const order = attrs(m[2]).order;
      body.push(withOptions(`branch ${gitName(m[1])}`, order ? [`order: ${order}`] : []));
    } else if ((m = t.match(CHECKOUT_RE))) {
      body.push(`${m[1]} ${gitName(m[2])}`);
    } else if ((m = t.match(MERGE_RE))) {
      body.push(withOptions(`merge ${gitName(m[1])}`, commitOptions(attrs(m[2]))));
    } else if ((m = t.match(CHERRY_PICK_RE))) {
      readCherryPick(l, attrs(m[1]));
    } else {
      return false;
    }
    return true;
  });
  return panel('git', panelId(state.title, 'history'), state.title, props, body);
};
