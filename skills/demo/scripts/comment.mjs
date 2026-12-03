import { formatTime } from './lib.mjs';

const MARKUP = {
  textile: {
    heading: (text) => `h3. ${text}`,
    header: (cells) => `|_. ${cells.join(' |_. ')} |`,
    rule: null,
    pipe: '&#124;',
    code: (text) => (/[@|]/.test(text) ? text : `@${text}@`),
  },
  markdown: {
    heading: (text) => `### ${text}`,
    header: (cells) => `| ${cells.join(' | ')} |`,
    rule: (count) => `|${'---|'.repeat(count)}`,
    pipe: '\\|',
    code: (text) => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``),
  },
};

function chapterLines(chapters) {
  const line = (c, i) => (c.start === null ? `${i + 1}. ${c.title}` : `${formatTime(c.start)} ${c.title}`);
  const parts = [...new Set(chapters.map((c) => c.part).filter(Boolean))];
  return parts.length
    ? parts.map((p) => [`Part ${p}`, ...chapters.filter((c) => c.part === p).map(line)].join('\n'))
    : [chapters.map(line).join('\n')];
}

function timeOf(chapter) {
  const prefix = chapter.part ? `Part ${chapter.part}, ` : '';
  return `${prefix}${formatTime(chapter.start)}`;
}

function caseTable(story, chapters, markup) {
  const { context, cases } = story;
  const cell = (text) => text.replace(/\|/g, markup.pipe);
  const when = (row) => {
    const chapter = chapters.find((c) => c.scene === row.scenes[0]);
    if (!row.scenes.length || !chapter) return 'not filmed';
    return chapter.start === null ? `Step ${chapter.scene}` : timeOf(chapter);
  };
  const headings = ['Case', context.input, 'Set up', `${context.result} should show`, 'In the video'].map(cell);
  const rows = cases.rows.map((row) => `| ${[
    `${row.letter}. ${row.name}`, markup.code(row.input), row.setup, row.expect, when(row),
  ].map(cell).join(' | ')} |`);
  return [markup.header(headings), markup.rule?.(headings.length), ...rows].filter(Boolean).join('\n');
}

function replyLine(chapters, screenshots) {
  if (screenshots) return 'Something wrong? Reply with the step number and what you saw.';
  const last = [...chapters].reverse().find((c) => c.scene !== undefined);
  if (!last) return 'Something wrong? Reply with the video time and what you saw.';
  const at = last.part ? `Part ${last.part}, at` : 'at';
  return `Something wrong? Reply with the video time, for example "${at} ${formatTime(last.start)}, step ${last.scene} looks wrong".`;
}

/**
 * The Redmine comment body: chapters, then what QA needs to set up, test by hand and re-check.
 * A null start numbers the chapter lines instead of timing them (screenshots mode).
 * @param {{subject: string, branch: string, sha: string, dirty: boolean,
 *   chapters: {start: number|null, title: string, scene?: number, part?: number}[],
 *   story?: object, format?: 'textile'|'markdown'}} demo
 * @returns {string}
 */
export function renderComment({ subject, branch, sha, dirty, chapters, story = {}, format = 'textile' }) {
  const markup = MARKUP[format];
  const screenshots = chapters.some((c) => c.start === null);
  const medium = screenshots ? 'screenshots' : 'video';
  const omitted = story.omitted || [];
  const regressions = story.regressions || [];
  const sections = [
    `Demo of ${subject}, recorded on ${branch} at ${dirty ? `${sha} with uncommitted changes` : sha}.`,
    markup.heading(`In the ${medium}`),
    ...chapterLines(chapters).filter(Boolean),
  ];
  if (story.cases) {
    sections.push(markup.heading('Try it on staging'), `${story.context.where.join(' > ')}.`, caseTable(story, chapters, markup));
    if (story.cases.tip) sections.push(story.cases.tip);
  }
  if (omitted.length) {
    sections.push(markup.heading(`Test by hand (not in the ${medium})`),
      omitted.map((o) => `* ${o.how ? `${o.criterion}: ${o.how}` : `${o.criterion} (${o.reason})`}`).join('\n'));
  }
  if (regressions.length) {
    sections.push(markup.heading('Check nothing else changed'), regressions.map((r) => `* ${r.text}`).join('\n'));
  }
  sections.push(replyLine(chapters, screenshots));
  return `${sections.join('\n\n')}\n`;
}
