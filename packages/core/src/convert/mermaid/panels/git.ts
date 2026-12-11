/** Mermaid gitGraph to a yuhwa git panel. */
import { type Converter, type Ctx, type Line, panel, panelId, pv } from '../util.ts';
import { gitText } from '../../../plugins/git/parse.ts';
import { attrs, readStatements, type TitleState, withOptions } from './common.ts';

const COMMIT_RE = /^commit\b(.*)$/;
const BRANCH_RE = /^branch\s+("[^"]*"|\S+)(.*)$/;
const CHECKOUT_RE = /^(checkout|switch)\s+(.+)$/;
const MERGE_RE = /^merge\s+("[^"]*"|\S+)(.*)$/;
const CHERRY_PICK_RE = /^cherry-pick\b(.*)$/;
const gitName = (name: string) =>
  name
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_./-]/gu, '_')
    .replace(/^[^\p{L}\p{N}_]+/u, '');

/** the id, tag and type options shared by commits and merges */
function commitOptions(attributes: Record<string, string>): string[] {
  const options: string[] = [];
  if (attributes.id) {
    options.push(`id: ${pv(gitName(attributes.id))}`);
  }
  if (attributes.tag) {
    options.push(`tag: ${pv(attributes.tag)}`);
  }
  const type = attributes.type?.toUpperCase();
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

  const readCherryPick = (statement: Line, attributes: Record<string, string>) => {
    if (attributes.parent) {
      ctx.warnOnce('parent', statement.line, 'cherry-pick "parent" is skipped');
    }
    if (attributes.tag) {
      ctx.warnOnce('cptag', statement.line, 'cherry-pick "tag" is skipped');
    }
    if (!attributes.id) {
      ctx.warn(statement.line, 'cherry-pick needs an id');
    } else {
      body.push(`cherry-pick ${gitName(attributes.id)}`);
    }
  };

  readStatements(lines, ctx, state, (statement) => {
    const text = statement.text;
    let match: RegExpMatchArray | null;
    if ((match = text.match(COMMIT_RE))) {
      const attributes = attrs(match[1]);
      body.push(
        withOptions(attributes.msg ? `commit ${gitText(attributes.msg)}` : 'commit', commitOptions(attributes)),
      );
    } else if ((match = text.match(BRANCH_RE))) {
      const order = attrs(match[2]).order;
      body.push(withOptions(`branch ${gitName(match[1])}`, order ? [`order: ${order}`] : []));
    } else if ((match = text.match(CHECKOUT_RE))) {
      body.push(`${match[1]} ${gitName(match[2])}`);
    } else if ((match = text.match(MERGE_RE))) {
      body.push(withOptions(`merge ${gitName(match[1])}`, commitOptions(attrs(match[2]))));
    } else if ((match = text.match(CHERRY_PICK_RE))) {
      readCherryPick(statement, attrs(match[1]));
    } else {
      return false;
    }
    return true;
  });
  return panel('git', panelId(state.title, 'history'), state.title, props, body);
};
