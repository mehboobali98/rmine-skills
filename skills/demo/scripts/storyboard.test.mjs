import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  numberWord, appearsIn, uncasedLine, wordCount, readSeconds, shotSeconds, casePages, groupShots, FULL,
  bandGroups, buildTimeline, placeBeats, closingRows, splitPoint,
} from './storyboard.mjs';

const VIEW = { width: 1440, height: 900 };
const box = (x, y, width, height, label = 'L') => ({ label, x, y, width, height });
const grid = (seconds) => Math.ceil(seconds * 30 - 1e-9) / 30;

test('numberWord spells out small counts', () => {
  assert.deepEqual([1, 4, 10, 11].map(numberWord), ['one', 'four', 'ten', '11']);
});

test('appearsIn says which steps show a case', () => {
  assert.equal(appearsIn([]), 'Not in the video');
  assert.equal(appearsIn([3]), 'Step 3');
  assert.equal(appearsIn([1, 2]), 'Steps 1 and 2');
  assert.equal(appearsIn([1, 3, 4]), 'Steps 1, 3 and 4');
});

test('uncasedLine accounts for steps with no case', () => {
  assert.equal(uncasedLine([]), null);
  assert.equal(uncasedLine([5]), 'Not tied to a case: step 5.');
  assert.equal(uncasedLine([5, 7]), 'Not tied to a case: steps 5 and 7.');
});

test('wordCount ignores code marks and extra spaces', () => {
  assert.equal(wordCount('`jane.doe`  finds   Jane Doe.'), 4);
  assert.equal(wordCount(''), 0);
});

test('reading time follows the word budget with a floor', () => {
  assert.equal(readSeconds(4), 2.5);
  assert.equal(readSeconds(33), grid(33 / 3.5));
  assert.equal(shotSeconds(3), 2.5);
  assert.equal(shotSeconds(8), grid(1 + 8 / 3.5));
});

test('casePages puts five cases on a screen', () => {
  assert.deepEqual(casePages([1, 2, 3, 4, 5, 6]), [[1, 2, 3, 4, 5], [6]]);
  assert.deepEqual(casePages([1, 2]), [[1, 2]]);
});

test('FULL is the whole stage', () => {
  assert.deepEqual(FULL(VIEW), { x: 0, y: 0, width: 1440, height: 900 });
});

test('boxes that fit half the stage share one shot', () => {
  const [shot, ...rest] = groupShots([box(747, 632, 134, 34), box(1154, 622, 216, 54)], VIEW);
  assert.equal(rest.length, 0);
  assert.deepEqual([shot.window.width, shot.window.height], [720, 450]);
  assert.deepEqual(shot.marks.map((m) => m.n), [1, 2]);
  assert.deepEqual(shot.marks[0], { label: 'L', x: 747, y: 632, width: 134, height: 34, n: 1 });
});

test('close boxes are not numbered', () => {
  const [shot] = groupShots([box(1160, 676, 216, 40), box(1160, 760, 216, 40)], VIEW);
  assert.deepEqual(shot.marks.map((m) => m.n), [null, null]);
});

test('a single box is not numbered', () => {
  const [shot] = groupShots([box(118, 630, 38, 38)], VIEW);
  assert.deepEqual(shot.marks.map((m) => m.n), [null]);
});

test('a box that does not fit starts the next shot', () => {
  const shots = groupShots([box(747, 632, 134, 34), box(1154, 622, 216, 54), box(118, 630, 38, 38)], VIEW);
  assert.deepEqual(shots.map((s) => s.marks.length), [2, 1]);
});

test('a window is centred on its boxes and stays inside the stage', () => {
  const [centred] = groupShots([box(700, 400, 40, 100)], VIEW);
  assert.deepEqual(centred.window, { x: 360, y: 225, width: 720, height: 450 });
  const [corner] = groupShots([box(1400, 860, 30, 30)], VIEW);
  assert.deepEqual([corner.window.x, corner.window.y], [720, 450]);
});

test('a box bigger than half the stage gets a window just big enough', () => {
  const [shot] = groupShots([box(100, 100, 900, 200)], VIEW);
  assert.ok(shot.window.width >= 948 && shot.window.width <= 1440, `width ${shot.window.width}`);
  assert.equal(Math.round((shot.window.width / shot.window.height) * 100), 160);
  const [whole] = groupShots([box(0, 0, 1440, 900)], VIEW);
  assert.deepEqual(whole.window, { x: 0, y: 0, width: 1440, height: 900 });
});

test('no boxes means no shots', () => {
  assert.deepEqual(groupShots([], VIEW), []);
});

const row = (letter, name, scenes, note = 'Pre-selected') => ({
  letter, name, input: name.toLowerCase(), cell: null, note, setup: 'x', expect: 'y', scenes,
});

const FULL_STORY = {
  issue: 7,
  subject: 'Owner suggestions',
  viewport: VIEW,
  context: { where: ['Items', 'Open'], input: 'Requested by', result: 'Owner' },
  change: {
    caption: 'Owner now suggests a match',
    why: 'For items with no owner yet.',
    before: { input: 'jane.doe', cell: 'cell-before.png', note: 'Nobody offered' },
    now: { input: 'jane.doe', cell: 'cell-now.png', note: 'Not saved until you confirm', chip: 'Suggested' },
  },
  cases: {
    why: 'Names are matched with dots and dashes removed.',
    tip: null,
    rows: [row('A', 'One match', [1]), row('B', 'Two matches', [2]), row('C', 'Already set', []), row('D', 'No match', [])],
  },
  uncased: [],
  regressions: [{ short: 'closed items', text: 'Closed items still show no suggestion.' }],
  omitted: [{ criterion: 'Saving', reason: 'r', how: 'h', short: 'saving an owner' }],
};

const EMPTY_STORY = {
  issue: 7, subject: 's', viewport: VIEW, context: null, change: null, cases: null, uncased: [], regressions: [], omitted: [],
};

const SIX_CASES_STORY = {
  ...FULL_STORY,
  cases: { ...FULL_STORY.cases, rows: ['A', 'B', 'C', 'D', 'E', 'F'].map((l) => row(l, `Case ${l}`, [])) },
};

const TWO_SCENES = [
  {
    scene: 1, caption: 'Open the list', why: '`jane.doe` finds Jane Doe.', case: 'One match', start: 1.5, end: 6,
    still: 'still-01.png', boxes: [box(747, 632, 134, 34, 'Device name'), box(118, 630, 38, 38, 'Tick box stays empty')],
  },
  { scene: 2, caption: 'Edit two rows', why: '', case: null, start: 6, end: 11.5, still: 'still-02.png', boxes: [] },
];

const shape = (beats) => beats.map((b) => (b.screen ? `${b.kind}:${b.screen}` : b.kind));

test('a full timeline orders opening, steps and closing', () => {
  const { beats, joins } = buildTimeline({ chapters: TWO_SCENES, story: FULL_STORY, viewport: VIEW, steps: 2 });
  assert.deepEqual(shape(beats), [
    'screen:change', 'screen:change', 'screen:blank', 'screen:cases', 'screen:blank',
    'scene', 'held', 'scene', 'screen:blank', 'screen:closing']);
  assert.deepEqual(joins, [0.5, 0.25, 0.25, 0.3, 0.3, 0.25, 0.25, 0.3, 0.3]);
  assert.deepEqual(beats.map((b) => b.chapter).filter(Boolean),
    ['What changed', 'Step 1: Open the list', 'Step 2: Edit two rows', 'Next: test it on staging']);
});

test('the opening screens hold for their words', () => {
  const { beats } = buildTimeline({ chapters: TWO_SCENES, story: FULL_STORY, viewport: VIEW, steps: 2 });
  assert.equal(beats[0].showNow, false);
  assert.equal(beats[0].seconds, readSeconds(13));
  assert.equal(beats[1].showNow, true);
  assert.equal(beats[1].seconds, readSeconds(6));
  assert.equal(beats[2].seconds, 0.6);
  assert.equal(beats[3].band.caption, 'Four cases to test');
  assert.equal(beats[3].seconds, readSeconds(4 + 8 + 4));
  assert.equal(beats[4].seconds, 0.8);
});

test('bands carry the step, the caption, the why and the case tag', () => {
  const { groups, beats } = buildTimeline({ chapters: TWO_SCENES, story: FULL_STORY, viewport: VIEW, steps: 2 });
  assert.deepEqual(groups, [{ name: 'What changed', count: 2 }, { name: 'Demo', count: 2 }, { name: 'Next', count: 1 }]);
  assert.deepEqual(beats[0].band, {
    group: 0, segment: 0, caption: 'Owner now suggests a match', why: 'For items with no owner yet.', step: '', tag: null,
  });
  assert.deepEqual(beats[5].band, {
    group: 1, segment: 0, caption: 'Open the list', why: '`jane.doe` finds Jane Doe.', step: 'Step 1 of 2', tag: { letter: 'A', name: 'One match' },
  });
  assert.deepEqual(beats[6].band, { group: 1, segment: 1, caption: '', why: '', step: '', tag: null });
  assert.equal(beats[6].scene, 1);
  assert.deepEqual(beats[9].band, {
    group: 2, segment: 0, caption: 'Next: test it on staging', why: 'The ticket comment under this video has the details.', step: '', tag: null,
  });
});

test('a scene with two shots zooms in, holds, moves, holds and zooms out', () => {
  const scene = buildTimeline({ chapters: TWO_SCENES, story: FULL_STORY, viewport: VIEW, steps: 2 })
    .beats.find((b) => b.kind === 'scene' && b.scene === 1);
  assert.equal(scene.shots.length, 2);
  assert.deepEqual(scene.parts.map((p) => p.kind), ['footage', 'move', 'shot', 'move', 'shot', 'move']);
  assert.deepEqual(scene.joins, [0.1, 0.35, 0.3, 0.35, 0.3]);
  assert.deepEqual(scene.parts[0], { kind: 'footage', start: 1.5, end: 6 });
  assert.deepEqual(scene.parts[1], { kind: 'move', from: FULL(VIEW), to: scene.shots[0].window, seconds: 0.8, padStart: 0, padEnd: 0.35 });
  assert.deepEqual(scene.parts[2], { kind: 'shot', shot: 0, seconds: shotSeconds(2) + 0.65 });
  assert.deepEqual(scene.parts[3], { kind: 'move', from: scene.shots[0].window, to: scene.shots[1].window, seconds: 0.7, padStart: 0.3, padEnd: 0.35 });
  assert.deepEqual(scene.parts[5], { kind: 'move', from: scene.shots[1].window, to: FULL(VIEW), seconds: 0.8, padStart: 0.3, padEnd: 0.2 });
});

test('a scene without labelled checks is footage only', () => {
  const scene = buildTimeline({ chapters: TWO_SCENES, story: FULL_STORY, viewport: VIEW, steps: 2 })
    .beats.find((b) => b.kind === 'scene' && b.scene === 2);
  assert.deepEqual(scene.parts.map((p) => p.kind), ['footage']);
  assert.deepEqual(scene.joins, []);
});

test('without change or cases the video starts on step 1', () => {
  const { groups, beats, joins } = buildTimeline({ chapters: TWO_SCENES, story: EMPTY_STORY, viewport: VIEW, steps: 2 });
  assert.deepEqual(shape(beats), ['scene', 'held', 'scene', 'screen:blank', 'screen:closing']);
  assert.deepEqual(joins, [0.25, 0.25, 0.3, 0.3]);
  assert.deepEqual(groups, [{ name: 'Demo', count: 2 }, { name: 'Next', count: 1 }]);
  assert.equal(beats[0].band.group, 0);
});

test('six cases page onto two screens', () => {
  const { beats, joins } = buildTimeline({ chapters: TWO_SCENES, story: SIX_CASES_STORY, viewport: VIEW, steps: 2 });
  const pages = beats.filter((b) => b.screen === 'cases');
  assert.deepEqual(pages.map((b) => [b.page, b.band.segment, b.band.caption]), [[0, 1, 'Six cases to test'], [1, 2, 'Six cases to test']]);
  assert.equal(joins[beats.indexOf(pages[1]) - 1], 0.5);
});

test('bandGroups counts one segment per screen and per step', () => {
  assert.deepEqual(bandGroups({ story: SIX_CASES_STORY, steps: 3 }),
    [{ name: 'What changed', count: 3 }, { name: 'Demo', count: 3 }, { name: 'Next', count: 1 }]);
});

test('parts keep the global step numbers and drop what the other part shows', () => {
  const first = buildTimeline({ chapters: [TWO_SCENES[0]], story: FULL_STORY, viewport: VIEW, steps: 2, closing: false });
  assert.equal(shape(first.beats).includes('screen:closing'), false);
  const second = buildTimeline({ chapters: [{ ...TWO_SCENES[1], scene: 3 }], story: FULL_STORY, viewport: VIEW, steps: 4, opening: false });
  assert.deepEqual(shape(second.beats), ['scene', 'screen:blank', 'screen:closing']);
  assert.deepEqual([second.beats[0].band.step, second.beats[0].band.segment], ['Step 3 of 4', 2]);
});

test('closingRows names what is left, dropping empty rows', () => {
  assert.deepEqual(closingRows(FULL_STORY), [
    { title: 'Set up the four cases', detail: 'The ticket comment has one row each' },
    { title: 'Test what the video skips', detail: 'saving an owner' },
    { title: 'Check nothing else changed', detail: 'closed items' },
  ]);
  assert.deepEqual(closingRows(EMPTY_STORY), []);
  const one = { ...EMPTY_STORY, cases: { why: 'w', tip: null, rows: [row('A', 'Only', [])] }, omitted: [{ criterion: 'Bulk edit', reason: 'r' }] };
  assert.deepEqual(closingRows(one).map((r) => [r.title, r.detail]),
    [['Set up the case', 'The ticket comment has one row each'], ['Test what the video skips', 'Bulk edit']]);
});

test('the closing card holds for its caption and row titles', () => {
  const { beats } = buildTimeline({ chapters: TWO_SCENES, story: FULL_STORY, viewport: VIEW, steps: 2 });
  const words = 5 + 9 + 5 + 5 + 4;
  assert.equal(beats[beats.length - 1].seconds, readSeconds(words));
});

test('placeBeats overlaps each join', () => {
  assert.deepEqual(placeBeats([2, 3, 4], [0.5, 0.3]), { starts: [0, 1.5, 4.2], total: 8.2 });
  assert.deepEqual(placeBeats([5], []), { starts: [0], total: 5 });
});

test('splitPoint picks the scene boundary nearest the middle', () => {
  const chapters = [{ start: 0, end: 10 }, { start: 10, end: 14 }, { start: 14, end: 30 }];
  assert.equal(splitPoint(chapters), 2);
});
