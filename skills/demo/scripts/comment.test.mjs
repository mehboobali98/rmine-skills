import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderComment } from './comment.mjs';

const IDENTITY = { subject: 'Owner suggestions', branch: 'feat/x', sha: 'abc1234', dirty: false };

const CHAPTERS = [
  { start: 0, title: 'What changed' },
  { start: 15, title: 'Step 1: Owner is pre-selected', scene: 1 },
  { start: 40, title: 'Next: test it on staging' },
];

const STORY = {
  context: { where: ['Items', 'Open'], input: 'Requested by', result: 'Owner' },
  change: null,
  cases: {
    why: 'Names are matched with dots and dashes removed.',
    tip: 'Suggestions load a moment after the page opens.',
    rows: [
      {
        letter: 'A', name: 'One match', input: 'jane.doe', cell: null, note: 'Pre-selected',
        setup: 'A user named Jane Doe', expect: 'Jane Doe, pre-selected', scenes: [1],
      },
      { letter: 'B', name: 'No match', input: 'zed', cell: null, note: 'As before', setup: 'Nothing', expect: 'Select user', scenes: [] },
    ],
  },
  uncased: [],
  regressions: [{ short: 'closed items', text: 'Closed items still show no suggestion.' }],
  omitted: [
    { criterion: 'Saving', reason: 'the demo saves nothing', how: 'pick a user and Save. The row keeps the owner.', short: 'saving' },
    { criterion: 'Bulk edit', reason: 'needs the search index' },
  ],
};

const withRow = (change) => {
  const story = structuredClone(STORY);
  change(story.cases.rows[0]);
  return story;
};

test('renderComment in Textile matches the frozen shape', () => {
  assert.equal(renderComment({ ...IDENTITY, chapters: CHAPTERS, story: STORY }), [
    'Demo of Owner suggestions, recorded on feat/x at abc1234.',
    '',
    'h3. In the video',
    '',
    '0:00 What changed\n0:15 Step 1: Owner is pre-selected\n0:40 Next: test it on staging',
    '',
    'h3. Try it on staging',
    '',
    'Items > Open.',
    '',
    '|_. Case |_. Requested by |_. Set up |_. Owner should show |_. In the video |',
    '| A. One match | @jane.doe@ | A user named Jane Doe | Jane Doe, pre-selected | 0:15 |',
    '| B. No match | @zed@ | Nothing | Select user | not filmed |',
    '',
    'Suggestions load a moment after the page opens.',
    '',
    'h3. Test by hand (not in the video)',
    '',
    '* Saving: pick a user and Save. The row keeps the owner.',
    '* Bulk edit (needs the search index)',
    '',
    'h3. Check nothing else changed',
    '',
    '* Closed items still show no suggestion.',
    '',
    'Something wrong? Reply with the video time, for example "at 0:15, step 1 looks wrong".',
    '',
  ].join('\n'));
});

test('renderComment in Markdown uses headings, a pipe table and backticks', () => {
  const body = renderComment({ ...IDENTITY, chapters: CHAPTERS, story: STORY, format: 'markdown' });
  assert.match(body, /\n### In the video\n/);
  assert.match(body, /\n### Try it on staging\n/);
  assert.match(body, /\n\| Case \| Requested by \| Set up \| Owner should show \| In the video \|\n\|---\|---\|---\|---\|---\|\n/);
  assert.match(body, /\n\| A\. One match \| `jane\.doe` \| A user named Jane Doe \| Jane Doe, pre-selected \| 0:15 \|\n/);
  assert.doesNotMatch(body, /h3\.|\|_\./);
});

test('renderComment escapes pipes in table cells', () => {
  const story = withRow((row) => { row.setup = 'A | B'; row.input = 'a|b'; });
  assert.match(renderComment({ ...IDENTITY, chapters: CHAPTERS, story }), /\| A\. One match \| a&#124;b \| A &#124; B \|/);
  assert.match(renderComment({ ...IDENTITY, chapters: CHAPTERS, story, format: 'markdown' }), /\| A\. One match \| `a\\\|b` \| A \\\| B \|/);
});

test('renderComment keeps backticks and at signs from breaking code', () => {
  const story = withRow((row) => { row.input = 'x`y@z'; });
  assert.match(renderComment({ ...IDENTITY, chapters: CHAPTERS, story }), /\| A\. One match \| x`y@z \|/);
  assert.match(renderComment({ ...IDENTITY, chapters: CHAPTERS, story, format: 'markdown' }), /\| A\. One match \| `` x`y@z `` \|/);
});

test('renderComment times a case by its part when the video is split', () => {
  const story = withRow((row) => { row.scenes = [3]; });
  const chapters = [
    { start: 0, title: 'Step 1: One', scene: 1, part: 1 },
    { start: 12, title: 'Step 3: Three', scene: 3, part: 2 },
  ];
  const body = renderComment({ ...IDENTITY, chapters, story });
  assert.match(body, /\| Jane Doe, pre-selected \| Part 2, 0:12 \|/);
  assert.match(body, /for example "Part 2, at 0:12, step 3 looks wrong"\.\n$/);
});

test('renderComment without QA fields keeps the chapter list and the reply line', () => {
  assert.equal(
    renderComment({ ...IDENTITY, chapters: [{ start: 0, title: 'One', scene: 1 }], story: {} }),
    'Demo of Owner suggestions, recorded on feat/x at abc1234.\n\nh3. In the video\n\n0:00 One\n\n'
      + 'Something wrong? Reply with the video time, for example "at 0:00, step 1 looks wrong".\n',
  );
});

test('renderComment marks a dirty tree', () => {
  assert.match(
    renderComment({ subject: 's', branch: 'b', sha: 'abc1234', dirty: true, chapters: [] }),
    /^Demo of s, recorded on b at abc1234 with uncommitted changes\.\n/,
  );
});

test('renderComment lists what the demo leaves out without a how', () => {
  const body = renderComment({
    subject: 's', branch: 'b', sha: 'abc1234', dirty: false,
    chapters: [{ start: 0, title: 'One', scene: 1 }],
    story: { omitted: [{ criterion: 'Preview cards', reason: 'the search index was not running' }] },
  });
  assert.match(body, /\n\nh3\. Test by hand \(not in the video\)\n\n\* Preview cards \(the search index was not running\)\n\nSomething wrong/);
});

test('renderComment screenshots mode numbers the scenes and asks for a step', () => {
  const body = renderComment({
    subject: 's', branch: 'b', sha: 'abc1234', dirty: false,
    chapters: [{ start: null, title: 'First', scene: 1 }, { start: null, title: 'Second', scene: 2 }],
    story: STORY,
  });
  assert.match(body, /\n\nh3\. In the screenshots\n\n1\. First\n2\. Second\n\n/);
  assert.match(body, /\| A\. One match \| @jane\.doe@ \| A user named Jane Doe \| Jane Doe, pre-selected \| Step 1 \|/);
  assert.match(body, /\nh3\. Test by hand \(not in the screenshots\)\n/);
  assert.match(body, /\nSomething wrong\? Reply with the step number and what you saw\.\n$/);
});

test('renderComment splits chapters into parts', () => {
  const body = renderComment({
    subject: 's', branch: 'b', sha: 'abc1234', dirty: false,
    chapters: [
      { start: 0, title: 'One', scene: 1, part: 1 }, { start: 30, title: 'Two', scene: 2, part: 1 },
      { start: 0, title: 'Three', scene: 3, part: 2 },
    ],
  });
  assert.match(body, /\n\nPart 1\n0:00 One\n0:30 Two\n\nPart 2\n0:00 Three\n\n/);
});
