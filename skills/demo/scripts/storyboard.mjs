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

const CROSS_FADE = 0.5;
const CARD_DIP = { seconds: 0.8, join: 0.3 };
const CAPTION_DIP = { seconds: 0.6, join: 0.25 };
const CLOSING_CAPTION = 'Next: test it on staging';
const CLOSING_WHY = 'The ticket comment under this video has the details.';

const capitalised = (text) => text[0].toUpperCase() + text.slice(1);
const wordsOf = (...texts) => texts.reduce((sum, text) => sum + wordCount(text || ''), 0);

/**
 * The closing card's numbered rows; a row with nothing behind it drops out.
 * @param {object} story
 * @returns {{title: string, detail: string}[]}
 */
export function closingRows(story) {
  const rows = [];
  const count = story.cases?.rows.length || 0;
  if (count) {
    rows.push({
      title: count === 1 ? 'Set up the case' : `Set up the ${numberWord(count)} cases`,
      detail: 'The ticket comment has one row each',
    });
  }
  if (story.omitted.length) {
    rows.push({ title: 'Test what the video skips', detail: story.omitted.map((o) => o.short || o.criterion).join(', ') });
  }
  if (story.regressions.length) {
    rows.push({ title: 'Check nothing else changed', detail: story.regressions.map((r) => r.short).join(', ') });
  }
  return rows;
}

/**
 * The progress band's groups: one segment per opening screen, per step, and the closing card.
 * @param {{story: object, steps: number}} input
 * @returns {{name: string, count: number}[]}
 */
export function bandGroups({ story, steps }) {
  const opening = (story.change ? 1 : 0) + (story.cases ? casePages(story.cases.rows).length : 0);
  return [
    ...(opening ? [{ name: 'What changed', count: opening }] : []),
    { name: 'Demo', count: steps },
    { name: 'Next', count: 1 },
  ];
}

function sceneParts(chapter, shots, viewport) {
  const parts = [{ kind: 'footage', start: chapter.start, end: chapter.end }];
  const joins = [];
  let from = FULL(viewport);
  shots.forEach((shot, k) => {
    joins.push(k === 0 ? 0.1 : 0.3);
    parts.push({ kind: 'move', from, to: shot.window, seconds: k === 0 ? 0.8 : 0.7, padStart: k === 0 ? 0 : 0.3, padEnd: 0.35 });
    joins.push(0.35);
    parts.push({ kind: 'shot', shot: k, seconds: shotSeconds(wordsOf(...shot.marks.map((m) => m.label))) + 0.65 });
    from = shot.window;
  });
  if (shots.length) {
    joins.push(0.3);
    parts.push({ kind: 'move', from, to: FULL(viewport), seconds: 0.8, padStart: 0.3, padEnd: 0.2 });
  }
  return { parts, joins };
}

/**
 * A step's caption band: its number, caption, why line and case tag.
 * @param {{chapter: object, story: object, steps: number, group: number}} input
 * @returns {object}
 */
export function stepBand({ chapter, story, steps, group }) {
  const row = story.cases?.rows.find((r) => r.name === chapter.case);
  return {
    group,
    segment: chapter.scene - 1,
    caption: chapter.caption,
    why: chapter.why || '',
    step: `Step ${chapter.scene} of ${steps}`,
    tag: row ? { letter: row.letter, name: row.name } : null,
  };
}

/**
 * The video as an ordered list of beats, with the cross-fade before each one. Opening screens,
 * then each step (footage, then its zoom shots), then the closing card.
 * @param {{chapters: object[], story: object, viewport: {width: number, height: number}, steps?: number,
 *   opening?: boolean, closing?: boolean}} input chapters as run.mjs writes them, possibly one part's
 * @returns {{groups: {name: string, count: number}[], beats: object[], joins: number[]}}
 */
export function buildTimeline({ chapters, story, viewport, steps = chapters.length, opening = true, closing = true }) {
  const groups = bandGroups({ story, steps });
  const group = (name) => groups.findIndex((g) => g.name === name);
  const band = (fields) => ({ caption: '', why: '', step: '', tag: null, ...fields });
  const beats = [];
  const joins = [];
  const add = (join, beat) => {
    if (beats.length) joins.push(join);
    beats.push(beat);
  };
  const { change, cases } = story;

  if (opening && change) {
    const changeBand = band({ group: group('What changed'), segment: 0, caption: change.caption, why: change.why });
    add(null, {
      kind: 'screen', screen: 'change', showNow: false, band: changeBand, chapter: 'What changed',
      seconds: readSeconds(wordsOf(change.caption, change.why, change.before.note)),
    });
    add(CROSS_FADE, {
      kind: 'screen', screen: 'change', showNow: true, band: changeBand, seconds: readSeconds(wordsOf(change.now.chip, change.now.note)),
    });
  }
  if (opening && cases) {
    const first = change ? 1 : 0;
    const caption = cases.rows.length === 1 ? 'One case to test' : `${capitalised(numberWord(cases.rows.length))} cases to test`;
    casePages(cases.rows).forEach((rows, page) => {
      const pageBand = band({ group: group('What changed'), segment: first + page, caption, why: cases.why });
      if (page === 0 && change) {
        add(CAPTION_DIP.join, { kind: 'screen', screen: 'blank', band: { ...pageBand, caption: '', why: '' }, seconds: CAPTION_DIP.seconds });
      }
      add(page === 0 ? CAPTION_DIP.join : CROSS_FADE, {
        kind: 'screen', screen: 'cases', page, band: pageBand, ...(page === 0 && !change ? { chapter: 'What changed' } : {}),
        seconds: readSeconds(wordsOf(caption, cases.why, ...rows.map((r) => r.note))),
      });
    });
  }

  chapters.forEach((chapter, i) => {
    const sceneBand = stepBand({ chapter, story, steps, group: group('Demo') });
    if (i > 0) {
      const held = band({ group: group('Demo'), segment: chapter.scene - 1 });
      add(CAPTION_DIP.join, { kind: 'held', scene: chapters[i - 1].scene, band: held, seconds: CAPTION_DIP.seconds });
    } else if (beats.length) {
      add(CARD_DIP.join, { kind: 'screen', screen: 'blank', band: sceneBand, seconds: CARD_DIP.seconds });
    }
    const shots = groupShots(chapter.boxes || [], viewport);
    add(i > 0 ? CAPTION_DIP.join : CARD_DIP.join, {
      kind: 'scene', scene: chapter.scene, band: sceneBand, shots, ...sceneParts(chapter, shots, viewport),
      chapter: `Step ${chapter.scene}: ${chapter.caption}`,
    });
  });

  if (closing) {
    const closingBand = band({ group: group('Next'), segment: 0, caption: CLOSING_CAPTION, why: CLOSING_WHY });
    add(CARD_DIP.join, { kind: 'screen', screen: 'blank', band: closingBand, seconds: CARD_DIP.seconds });
    add(CARD_DIP.join, {
      kind: 'screen', screen: 'closing', band: closingBand, chapter: CLOSING_CAPTION,
      seconds: readSeconds(wordsOf(CLOSING_CAPTION, CLOSING_WHY, ...closingRows(story).map((r) => r.title))),
    });
  }
  return { groups, beats, joins };
}

/**
 * Where each beat starts once every join overlaps its neighbours.
 * @param {number[]} durations seconds, one per beat
 * @param {number[]} joins seconds, one fewer than durations
 * @returns {{starts: number[], total: number}}
 */
export function placeBeats(durations, joins) {
  const round = (seconds) => Math.round(seconds * 1000) / 1000;
  const starts = [0];
  for (let i = 1; i < durations.length; i += 1) starts.push(round(starts[i - 1] + durations[i - 1] - joins[i - 1]));
  return { starts, total: round(starts[starts.length - 1] + durations[durations.length - 1]) };
}

/**
 * The scene that starts the second part: the boundary nearest the middle of the take.
 * @param {{start: number, end: number}[]} chapters
 * @returns {number} index of the first chapter of part 2
 */
export function splitPoint(chapters) {
  const first = chapters[0].start;
  const middle = (first + chapters[chapters.length - 1].end) / 2;
  let best = 1;
  for (let k = 1; k < chapters.length; k += 1) {
    if (Math.abs(chapters[k].start - middle) < Math.abs(chapters[best].start - middle)) best = k;
  }
  return best;
}
