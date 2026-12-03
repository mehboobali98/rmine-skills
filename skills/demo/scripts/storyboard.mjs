const FPS = 30;
const WORDS_PER_SECOND = 3.5;
const FLOOR_SECONDS = 2.5;
const FIND_SECONDS = 1;
const CASES_PER_PAGE = 5;
const MARGIN = 24;
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

const onGrid = (seconds) => Math.ceil(seconds * FPS - 1e-9) / FPS;
const listed = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/**
 * @param {number} n
 * @returns {string} "one" to "ten", digits above
 */
export function numberWord(n) {
  return NUMBER_WORDS[n] || String(n);
}

/**
 * Where a case shows in the video, for the cases screen.
 * @param {number[]} scenes 1-based
 * @returns {string}
 */
export function appearsIn(scenes) {
  if (!scenes.length) return 'Not in the video';
  return scenes.length === 1 ? `Step ${scenes[0]}` : `Steps ${listed(scenes)}`;
}

/**
 * The line under the cases that accounts for steps showing no case.
 * @param {number[]} scenes 1-based
 * @returns {string|null}
 */
export function uncasedLine(scenes) {
  if (!scenes.length) return null;
  return `Not tied to a case: ${scenes.length === 1 ? 'step' : 'steps'} ${listed(scenes)}.`;
}

/**
 * @param {string} text
 * @returns {number}
 */
export function wordCount(text) {
  return text.replace(/`/g, '').split(/\s+/).filter(Boolean).length;
}

/**
 * How long a screen holds: its words at 3.5 a second, at least 2.5 s, on the 30 fps grid.
 * @param {number} words
 * @returns {number}
 */
export function readSeconds(words) {
  return onGrid(Math.max(FLOOR_SECONDS, words / WORDS_PER_SECOND));
}

/**
 * How long a zoom shot holds: one more second than its words need, to find the boxes.
 * @param {number} words
 * @returns {number}
 */
export function shotSeconds(words) {
  return onGrid(Math.max(FLOOR_SECONDS, FIND_SECONDS + words / WORDS_PER_SECOND));
}

/**
 * @template T
 * @param {T[]} rows
 * @returns {T[][]} five to a page
 */
export function casePages(rows) {
  const pages = [];
  for (let i = 0; i < rows.length; i += CASES_PER_PAGE) pages.push(rows.slice(i, i + CASES_PER_PAGE));
  return pages;
}

/**
 * @param {{width: number, height: number}} viewport
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function FULL({ width, height }) {
  return { x: 0, y: 0, width, height };
}

function union(boxes) {
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function windowFor(boxes, viewport) {
  const area = union(boxes);
  const aspect = viewport.width / viewport.height;
  const width = Math.min(viewport.width, Math.max(viewport.width / 2, area.width + MARGIN * 2, (area.height + MARGIN * 2) * aspect));
  const height = width / aspect;
  const clamp = (value, max) => Math.round(Math.min(Math.max(value, 0), max));
  return {
    x: clamp(area.x + area.width / 2 - width / 2, viewport.width - width),
    y: clamp(area.y + area.height / 2 - height / 2, viewport.height - height),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function fitsHalf(boxes, viewport) {
  const area = union(boxes);
  return area.width + MARGIN * 2 <= viewport.width / 2 && area.height + MARGIN * 2 <= viewport.height / 2;
}

/**
 * Groups labelled boxes into zoom shots, in check order. A shot's window is half the stage; a box
 * that would push the shot past it starts the next shot. Marks are numbered only when their
 * centres span more than a quarter of the window, so a paused frame keeps the order.
 * @param {{label: string, x: number, y: number, width: number, height: number}[]} boxes
 * @param {{width: number, height: number}} viewport
 * @returns {{window: {x: number, y: number, width: number, height: number},
 *   marks: {label: string, x: number, y: number, width: number, height: number, n: number|null}[]}[]}
 */
export function groupShots(boxes, viewport) {
  const groups = [];
  for (const b of boxes) {
    const current = groups[groups.length - 1];
    if (current && fitsHalf([...current, b], viewport)) current.push(b);
    else groups.push([b]);
  }
  return groups.map((group) => {
    const window = windowFor(group, viewport);
    const centres = group.map((b) => b.x + b.width / 2);
    const numbered = group.length > 1 && Math.max(...centres) - Math.min(...centres) > window.width / 4;
    return {
      window,
      marks: group.map((b, i) => ({
        label: b.label, x: b.x, y: b.y, width: b.width, height: b.height, n: numbered ? i + 1 : null,
      })),
    };
  });
}
