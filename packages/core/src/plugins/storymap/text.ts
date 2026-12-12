import { plainText } from '../../plugin.ts';
import type { Card } from '../board.ts';
import { rowOf } from './model.ts';
import type { StoryMap } from './model.ts';

export const storyLine = (story: Card) => {
  const chips = story.chips.length ? ` [${story.chips.map((chip) => chip.text).join(', ')}]` : '';
  const details = story.details.length ? ` (${story.details.map(plainText).join('; ')})` : '';
  return `${plainText(story.text)}${chips}${details}`;
};

/** persona and goal, the backbone, then each row's stories grouped by step */
export function storyMapText(map: StoryMap, opts: { ascii: boolean }): string[] {
  const arrow = opts.ascii ? '>' : '›';
  const lines: string[] = [];
  if (map.persona) {
    lines.push(`Persona: ${map.persona}`);
  }
  if (map.goal) {
    lines.push(`Goal: ${map.goal}`);
  }
  if (lines.length) {
    lines.push('');
  }
  for (const activity of map.activities) {
    const steps = activity.steps.map((step) => plainText(step.text)).join(', ');
    lines.push(`${plainText(activity.text)}${steps ? ` ${arrow} ${steps}` : ''}`);
  }
  const sections = [
    ...map.rows.map((row) => ({
      title: plainText(row.text) + (row.notes.length ? ` (${row.notes.map(plainText).join('; ')})` : ''),
      owns: (story: Card) => rowOf(map, story) === row,
    })),
    { title: 'Backlog', owns: (story: Card) => !rowOf(map, story) },
  ];
  for (const section of sections) {
    const steps = map.activities.flatMap((activity) => activity.steps);
    const grouped = steps.flatMap((step) => {
      const stories = step.stories.filter(section.owns);
      return stories.length ? [`  ${plainText(step.text)}: ${stories.map(storyLine).join('; ')}`] : [];
    });
    if (grouped.length || section.title !== 'Backlog') {
      lines.push('', section.title, ...grouped);
    }
  }
  if (map.ideas.length) {
    lines.push('', 'Ideas', ...map.ideas.map((idea) => `  ${storyLine(idea)}`));
  }
  return lines;
}
