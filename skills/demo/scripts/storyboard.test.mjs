import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  numberWord, appearsIn, uncasedLine, wordCount, readSeconds, shotSeconds, casePages, groupShots, FULL,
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
