import { execFileSync } from 'node:child_process';
const LOCATOR_KEYS = ['role', 'label', 'text', 'placeholder', 'testId', 'css'];
const LOCATOR_STEPS = ['click', 'hover', 'fill', 'select', 'drag'];
const NEEDS_VALUE = ['fill', 'select'];
const EXPECT_KINDS = ['visible', 'hidden', 'text', 'url'];
const FLOOR_KBPS = 150;

export const REPLY_LINE = "Reply with a time and what's wrong, and I'll pick it up before QA.";

/**
 * Seconds as m:ss, or h:mm:ss from an hour, rounded down.
 * @param {number} seconds
 * @returns {string}
 */
export function formatTime(seconds) {
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * The Redmine comment body. A null start numbers the line instead of timing it.
 * @param {{subject: string, branch: string, sha: string, dirty: boolean,
 *   chapters: {start: number|null, caption: string, part?: number}[],
 *   omitted?: {criterion: string, reason: string}[]}} demo
 * @returns {string}
 */
export function renderComment({ subject, branch, sha, dirty, chapters, omitted = [] }) {
  const state = dirty ? `${sha} with uncommitted changes` : sha;
  const line = (c, i) => (c.start === null ? `${i + 1}. ${c.caption}` : `${formatTime(c.start)} ${c.caption}`);
  const parts = [...new Set(chapters.map((c) => c.part).filter(Boolean))];
  const blocks = parts.length
    ? parts.map((p) => [`Part ${p}`, ...chapters.filter((c) => c.part === p).map(line)].join('\n'))
    : [chapters.map(line).join('\n')];
  const notShown = omitted.map((o) => `Not shown: ${o.criterion} (${o.reason}).`).join('\n');
  return [`Demo of ${subject}, recorded on ${branch} at ${state}.`, ...blocks.filter(Boolean), notShown, REPLY_LINE].filter(Boolean)
    .join('\n\n') + '\n';
}

/**
 * The bitrate that fits the attachment limit with 10% headroom, or tooBig below 150 kbps.
 * @param {{durationSec: number, limitBytes: number}} input
 * @returns {{bitrateKbps: number} | {tooBig: true, neededKbps: number}}
 */
export function planEncode({ durationSec, limitBytes }) {
  const bitrateKbps = Math.floor((limitBytes * 8 * 0.9) / durationSec / 1000);
  return bitrateKbps < FLOOR_KBPS ? { tooBig: true, neededKbps: FLOOR_KBPS } : { bitrateKbps };
}

/**
 * Each wall-clock mark's time in the video, measured from the sync frame.
 * @param {{marks: number[], syncWallMs: number, syncVideoSec: number}} input
 * @returns {number[]} seconds from the start of the video
 */
export function syncTimes({ marks, syncWallMs, syncVideoSec }) {
  const times = marks.map((m) => Math.round((syncVideoSec + (m - syncWallMs) / 1000) * 100) / 100);
  if (times.length && times[0] < 0) {
    throw new Error('The recording started late and missed the start of scene 1. Run it again.');
  }
  return times;
}

/**
 * Seconds into the video where the warm-up switches from black to white.
 * @param {string} file
 * @returns {number}
 */
export function findSync(file) {
  const rate = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate',
    '-of', 'csv=p=0', file]).toString().trim().split('/').map(Number);
  const fps = rate[0] / (rate[1] || 1);
  const luma = execFileSync('ffmpeg', ['-v', 'error', '-t', '10', '-i', file, '-vf', 'crop=8:8:iw/2:ih/2,scale=1:1,format=gray',
    '-f', 'rawvideo', '-']);
  const dark = luma.findIndex((v) => v < 64);
  const light = dark < 0 ? -1 : luma.findIndex((v, i) => i > dark && v > 192);
  if (light < 0) throw new Error('No sync frame found in the recording. Run it again.');
  return Math.round((light / fps) * 100) / 100;
}

const FRAME = { pad: 40, caption: 124, radius: 14, barTop: 30, barHeight: 4, barGap: 6 };

export const PROGRESS = { track: '0xcbd5e1', fill: '0x334155' };

/**
 * The finished frame's size, and where the video sits inside it.
 * @param {{width: number, height: number}} viewport
 * @returns {{width: number, height: number, x: number, y: number}}
 */
export function frameSize({ width, height }) {
  return { width: width + FRAME.pad * 2, height: height + FRAME.pad + FRAME.caption, x: FRAME.pad, y: FRAME.pad };
}

/**
 * Where step n's segment of the progress bar sits in the frame.
 * @param {{width: number, height: number}} viewport
 * @param {number} total
 * @param {number} n
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function barGeometry(viewport, total, n) {
  const { x, y } = frameSize(viewport);
  const left = x + 2;
  const segment = (viewport.width - 4 - FRAME.barGap * (total - 1)) / total;
  return {
    x: Math.round(left + (segment + FRAME.barGap) * (n - 1)),
    y: y + viewport.height + FRAME.barTop,
    width: Math.round(segment),
    height: FRAME.barHeight,
  };
}

/**
 * HTML for one scene's frame: a light canvas with a transparent rounded window for the video, and the caption below.
 * @param {{n: number, total: number, time: string|null, length: string|null, caption: string, subject: string,
 *   viewport: {width: number, height: number}}} frame
 * @returns {string}
 */
export function frameHtml({ n, total, time, length, caption, subject, viewport }) {
  const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const size = frameSize(viewport);
  const { x, y } = size;
  const w = viewport.width;
  const h = viewport.height;
  const r = FRAME.radius;
  const hole = `M0 0H${size.width}V${size.height}H0Z M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}`
    + `V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}`
    + `A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
  const bar = barGeometry(viewport, total, n);
  const end = bar.height / 2;
  const open = time
    ? ` M${bar.x + end} ${bar.y}H${bar.x + bar.width - end}A${end} ${end} 0 0 1 ${bar.x + bar.width - end} ${bar.y + bar.height}`
      + `H${bar.x + end}A${end} ${end} 0 0 1 ${bar.x + end} ${bar.y}Z`
    : '';
  const bars = Array.from({ length: total }, (_, i) => {
    if (i < n - 1) return '<i class="done"></i>';
    return i === n - 1 ? '<i class="now"></i>' : '<i class=""></i>';
  }).join('');
  return `<!doctype html><html><head><style>
html,body{margin:0;width:${size.width}px;height:${size.height}px;background:transparent;overflow:hidden;
font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.canvas{position:absolute;inset:0;clip-path:path(evenodd,"${hole}${open}");
background:radial-gradient(120% 90% at 50% 0%,#ffffff 0%,#f3f5f9 55%,#edf1f6 100%)}
.window{position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${r}px;
box-shadow:0 0 0 1px rgba(15,23,42,.08),0 24px 60px -12px rgba(15,23,42,.28),0 8px 18px -8px rgba(15,23,42,.18)}
.bars{position:absolute;left:${x + 2}px;right:${x + 2}px;top:${bar.y}px;display:flex;gap:${FRAME.barGap}px}
.bars i{flex:1;height:${FRAME.barHeight}px;border-radius:${FRAME.barHeight / 2}px;background:#cbd5e1}.bars i.done{background:#334155}
.bars i.now{background:${time ? 'transparent' : '#334155'}}
.cap{position:absolute;left:${x + 2}px;right:${x + 2}px;top:${y + h + 46}px;display:flex;align-items:flex-end;gap:32px}
.left{flex:1;min-width:0}
.step{font-size:12px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:#64748b;margin-bottom:6px}
.text{font-size:30px;font-weight:650;letter-spacing:-.01em;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.right{text-align:right;color:#64748b;font-size:14px;font-weight:500;line-height:1.6;white-space:nowrap}
.time{font-variant-numeric:tabular-nums;color:#0f172a;font-weight:600}
</style></head><body><div class="canvas"></div><div class="window"></div><div class="bars">${bars}</div>
<div class="cap"><div class="left"><div class="step">Step ${n} of ${total}</div><div class="text">${escape(caption)}</div></div>
<div class="right"><div>${escape(subject)}</div>${time ? `<div class="time">${time} / ${length}</div>` : ''}</div></div>
</body></html>`;
}

/**
 * An ffmpeg FFMETADATA file with one chapter per scene, so players list the chapters.
 * @param {{start: number, end: number, caption: string}[]} chapters
 * @returns {string}
 */
export function ffmetadata(chapters) {
  const escape = (text) => text.replace(/[=;#\\\n]/g, (c) => `\\${c}`);
  const blocks = chapters.map((c) => [
    '[CHAPTER]', 'TIMEBASE=1/1000', `START=${Math.round(c.start * 1000)}`, `END=${Math.round(c.end * 1000)}`, `title=${escape(c.caption)}`,
  ].join('\n'));
  return `;FFMETADATA1\n\n${blocks.join('\n\n')}\n`;
}

/**
 * The frame for a scene's contact-sheet image: inside the closing hold, after its check passed.
 * @param {{start: number, end: number}} chapter
 * @returns {number}
 */
export function sheetTime({ start, end }) {
  return Math.max((start + end) / 2, end - 0.75);
}

function locatorError(loc) {
  if (!loc || typeof loc !== 'object') return 'needs a locator';
  const keys = Object.keys(loc).filter((k) => k !== 'name' && k !== 'exact');
  if (keys.length !== 1 || !LOCATOR_KEYS.includes(keys[0])) {
    return `locator must use exactly one of ${LOCATOR_KEYS.join(', ')}`;
  }
  if ('name' in loc && keys[0] !== 'role') return 'name only goes with role';
  if ('exact' in loc && typeof loc.exact !== 'boolean') return 'exact is true or false';
  return null;
}

function stepError(step) {
  const verbs = Object.keys(step).filter((k) => k !== 'value' && k !== 'to');
  if (verbs.length !== 1) return 'a step has exactly one action';
  const [verb] = verbs;
  if (LOCATOR_STEPS.includes(verb)) {
    const err = locatorError(step[verb]);
    if (err) return err;
    if (NEEDS_VALUE.includes(verb) && typeof step.value !== 'string') return `${verb} needs a string value`;
    if (verb === 'drag') return step.to ? locatorError(step.to) : 'drag needs a to locator';
    return null;
  }
  if (verb === 'goto') return typeof step.goto === 'string' && step.goto.startsWith('/') ? null : 'goto takes a path starting with /';
  if (verb === 'press') return typeof step.press === 'string' ? null : 'press takes a key name';
  if (verb === 'wait') return Number.isInteger(step.wait) && step.wait > 0 ? null : 'wait takes milliseconds';
  return `unknown step "${verb}"`;
}

function expectError(item) {
  const kinds = Object.keys(item).filter((k) => k !== 'label');
  if (kinds.length !== 1 || !EXPECT_KINDS.includes(kinds[0])) return `unknown check, use one of ${EXPECT_KINDS.join(', ')}`;
  const [kind] = kinds;
  const err = kind === 'visible' || kind === 'hidden'
    ? locatorError(item[kind])
    : (typeof item[kind] === 'string' && item[kind] ? null : `${kind} takes a string`);
  if (err || !('label' in item)) return err;
  if (kind !== 'visible') return 'label goes on a visible check';
  return isText(item.label) ? null : 'label is a line of text';
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const wordsIn = (text) => text.trim().split(/\s+/).filter(Boolean).length;
const CASE_FIELDS = ['name', 'input', 'note', 'setup', 'expect'];

function contextErrors(script) {
  const { context } = script;
  if (context === undefined) {
    return script.change !== undefined || script.cases !== undefined ? ['context is required with change or cases'] : [];
  }
  const where = Array.isArray(context?.where) && context.where.length > 0 && context.where.every(isText);
  return where && isText(context.input) && isText(context.result)
    ? [] : ['context needs where (a list of strings), input and result'];
}

function changeErrors(change) {
  if (change === undefined) return [];
  if (!change || !isText(change.caption) || !isText(change.why) || !change.before || !change.now) {
    return ['change needs caption, why, before and now'];
  }
  const errors = [];
  for (const side of ['before', 'now']) {
    const row = change[side];
    if (!isText(row.input) || !row.cell || !isText(row.note)) {
      errors.push(`change.${side} needs input, cell and note`);
    } else {
      const err = locatorError(row.cell);
      if (err) errors.push(`change.${side} cell: ${err}`);
    }
  }
  if (!isText(change.now.chip)) errors.push('change.now needs a chip');
  return errors;
}

function casesErrors(cases) {
  if (cases === undefined) return [];
  if (!cases || !isText(cases.why) || !Array.isArray(cases.rows) || cases.rows.length === 0) {
    return ['cases needs why and at least one row'];
  }
  const errors = [];
  const seen = new Set();
  cases.rows.forEach((row, i) => {
    const at = `cases row ${i + 1}`;
    if (!CASE_FIELDS.every((field) => isText(row[field]))) {
      errors.push(`${at}: name, input, note, setup and expect are required`);
      return;
    }
    if (wordsIn(row.note) > 4) errors.push(`${at}: note is 4 words or fewer`);
    if (seen.has(row.name)) errors.push(`${at}: name is used twice`);
    seen.add(row.name);
    if (row.cell !== undefined) {
      const err = locatorError(row.cell);
      if (err) errors.push(`cases row "${row.name}" cell: ${err}`);
    }
  });
  return errors;
}

function regressionErrors(regressions) {
  if (regressions === undefined) return [];
  if (!Array.isArray(regressions)) return ['regressions is a list of { short, text }'];
  return regressions.flatMap((r, i) => (isText(r?.short) && isText(r?.text) ? [] : [`regressions ${i + 1}: short and text are both required`]));
}

/**
 * Every problem with a scene script. Empty means valid.
 * @param {object} script
 * @returns {string[]}
 */
export function validateScript(script) {
  const errors = [];
  if (!['video', 'screenshots'].includes(script.mode)) errors.push('mode must be "video" or "screenshots"');
  const vp = script.viewport;
  if (!vp || !Number.isInteger(vp.width) || !Number.isInteger(vp.height)) errors.push('viewport needs integer width and height');
  if (script.hide !== undefined && !(Array.isArray(script.hide) && script.hide.every((h) => typeof h === 'string' && h))) {
    errors.push('hide is a list of CSS selectors');
  }
  errors.push(...contextErrors(script), ...changeErrors(script.change), ...casesErrors(script.cases),
    ...regressionErrors(script.regressions));
  (script.omitted || []).forEach((o, i) => {
    if (typeof o.criterion !== 'string' || !o.criterion || typeof o.reason !== 'string' || !o.reason) {
      errors.push(`omitted ${i + 1}: criterion and reason are both required`);
    }
    if ((o.how !== undefined || o.short !== undefined) && !(isText(o.how) && isText(o.short))) {
      errors.push(`omitted ${i + 1}: how and short go together`);
    }
  });
  if (!Array.isArray(script.scenes) || script.scenes.length === 0) {
    errors.push('no scenes');
    return errors;
  }
  const caseNames = new Set(Array.isArray(script.cases?.rows) ? script.cases.rows.map((row) => row.name) : []);
  script.scenes.forEach((scene, i) => {
    const at = `scene ${i + 1}`;
    if (typeof scene.caption !== 'string' || !scene.caption.trim()) errors.push(`${at}: caption is required`);
    const continues = i > 0 && scene.start === undefined;
    if (!continues && (typeof scene.start !== 'string' || !scene.start.startsWith('/'))) {
      errors.push(`${at}: start must be a path starting with /`);
    }
    (scene.steps || []).forEach((step, j) => {
      const err = stepError(step);
      if (err) errors.push(`${at} step ${j + 1}: ${err}`);
    });
    if (!Array.isArray(scene.expect) || scene.expect.length === 0) {
      errors.push(`${at}: expect needs at least one check, or the scene proves nothing`);
    } else {
      scene.expect.forEach((item, j) => {
        const err = expectError(item);
        if (err) errors.push(`${at} expect ${j + 1}: ${err}`);
      });
    }
    if (scene.why !== undefined && !isText(scene.why)) errors.push(`${at}: why is a line of text`);
    if (scene.case !== undefined && !caseNames.has(scene.case)) errors.push(`${at}: case "${scene.case}" is not a cases row`);
  });
  return errors;
}

/**
 * The script's QA fields as assembly reads them from story.json: cases lettered and tied to the
 * scenes that show them, and each cell locator replaced by the file its crop is saved to.
 * @param {object} script a valid scene script
 * @returns {object}
 */
export function storyOf(script) {
  const scenesShowing = (name) => script.scenes.flatMap((scene, i) => (scene.case === name ? [i + 1] : []));
  const { change, cases } = script;
  return {
    issue: script.issue,
    subject: script.subject,
    viewport: script.viewport,
    context: script.context || null,
    change: change ? {
      caption: change.caption,
      why: change.why,
      before: { input: change.before.input, cell: 'cell-before.png', note: change.before.note },
      now: { input: change.now.input, cell: 'cell-now.png', note: change.now.note, chip: change.now.chip },
    } : null,
    cases: cases ? {
      why: cases.why,
      tip: cases.tip || null,
      rows: cases.rows.map((row, i) => ({
        letter: String.fromCharCode(65 + i),
        name: row.name,
        input: row.input,
        cell: row.cell ? `cell-case-${i + 1}.png` : null,
        note: row.note,
        setup: row.setup,
        expect: row.expect,
        scenes: scenesShowing(row.name),
      })),
    } : null,
    uncased: cases ? script.scenes.flatMap((scene, i) => (scene.case === undefined ? [i + 1] : [])) : [],
    regressions: script.regressions || [],
    omitted: script.omitted || [],
  };
}

/**
 * Which cells to crop before which scene: each before the first scene that shows its case. Cells of
 * change, and of cases no scene shows, are cropped before scene 1.
 * @param {object} script a valid scene script
 * @returns {Map<number, {file: string, what: string, locator: object}[]>} keyed by 0-based scene index
 */
export function cellCaptures(script) {
  const plan = new Map();
  const add = (index, capture) => plan.set(index, [...(plan.get(index) || []), capture]);
  if (script.change) {
    add(0, { file: 'cell-before.png', what: 'change.before cell', locator: script.change.before.cell });
    add(0, { file: 'cell-now.png', what: 'change.now cell', locator: script.change.now.cell });
  }
  (script.cases?.rows || []).forEach((row, i) => {
    if (!row.cell) return;
    const first = script.scenes.findIndex((scene) => scene.case === row.name);
    add(Math.max(first, 0), { file: `cell-case-${i + 1}.png`, what: `cases row "${row.name}" cell`, locator: row.cell });
  });
  return plan;
}

/**
 * True when the page shows a password field: the generic sign of a sign-in page.
 * @param {import('playwright').Page} page
 */
export async function isPasswordVisible(page) {
  return (await page.locator('input[type=password]').filter({ visible: true }).count()) > 0;
}
