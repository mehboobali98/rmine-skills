import fs from 'node:fs';
import path from 'node:path';
import { frameSize } from './lib.mjs';
import { appearsIn, uncasedLine, casePages, closingRows } from './storyboard.mjs';

/** The plugin's only theme: no product's colours or fonts. A repo's own theme goes in its settings.json. */
export const NEUTRAL_THEME = {
  frame: '#1E2433',
  ink: '#151A26',
  accent: '#3B5BDB',
  accent_ink: '#2F4AC0',
  soft: '#EEF2FF',
  soft_line: '#C7D2FE',
  bar_on: '#8DA2FB',
  font: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  mono: 'ui-monospace, Menlo, monospace',
  font_css: '',
};

/** Thrown when a rendered screen has text under the floor, off the frame or overflowing its box. */
export class IllegibleError extends Error {}

/** Zoom marks, the Now chip and the pointer cues share this yellow. */
export const MARK = { fill: '#F8B437', ink: '#2B2105' };

const COLOUR_KEYS = ['frame', 'ink', 'accent', 'accent_ink', 'soft', 'soft_line', 'bar_on'];
const STAGE_FLOOR_PX = 22;
const BAND_FLOOR_PX = 16;
const WAIT_MS = 5000;
const BAND_GAP = 16;
const CAPTION_PX = 28;
const CAPTION_MIN_PX = 22;
// Fallback system fonts differ in width (a Linux runner's is wider than macOS's), so the caption
// steps down to fit its box, never below 22px; past that the legibility check reports it.
const FIT_SCRIPT = `<script>window.__layout = () => {
  const cap = document.querySelector('.cap');
  let size = ${CAPTION_PX};
  while (cap && cap.scrollWidth > cap.clientWidth && size > ${CAPTION_MIN_PX}) cap.style.fontSize = (size -= 1) + 'px';
};</script>`;
const ARROW = '<svg width="44" height="26" viewBox="0 0 44 26"><path d="M6 13h29m-9-8 9 8-9 8" fill="none" stroke="#8C8C8C"'
  + ' stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const withCode = (text) => escape(text).replace(/`([^`]+)`/g, '<code>$1</code>');

/**
 * The neutral theme with a repo's own values laid over it.
 * @param {object} [theme] settings.json's theme
 * @returns {{theme: object, errors: string[]}}
 */
export function resolveTheme(theme = {}) {
  if (theme === null || typeof theme !== 'object' || Array.isArray(theme)) {
    return { theme: NEUTRAL_THEME, errors: ['theme is an object of theme keys'] };
  }
  const errors = [];
  for (const [key, value] of Object.entries(theme)) {
    if (COLOUR_KEYS.includes(key)) {
      if (!/^#[0-9a-f]{6}$/i.test(value)) errors.push(`theme.${key} must be a #rrggbb colour`);
    } else if (key === 'font' || key === 'mono') {
      if (typeof value !== 'string' || !value.trim()) errors.push(`theme.${key} must be a font-family list`);
    } else if (key === 'font_css') {
      if (value !== '' && !/^https:\/\/\S+$/.test(value)) errors.push('theme.font_css must be an https URL');
    } else {
      errors.push(`theme.${key} is not a theme key`);
    }
  }
  return { theme: { ...NEUTRAL_THEME, ...(errors.length ? {} : theme) }, errors };
}

/**
 * Whether a font stylesheet answers in time. Assembly drops one that doesn't, so no frame waits on it.
 * @param {string} url
 * @param {number} [timeoutMs]
 * @returns {Promise<boolean>}
 */
export async function fontCssLoads(url, timeoutMs = WAIT_MS) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * A PNG as a data URI with its size; a page set with setContent cannot load file:// images.
 * @param {string} file
 * @returns {{uri: string, width: number, height: number}}
 */
export function imageOf(file) {
  const buf = fs.readFileSync(file);
  return { uri: `data:image/png;base64,${buf.toString('base64')}`, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function tagHtml({ letter, name }, light = false) {
  return `<span class="tag${light ? ' light' : ''}"><b class="lt">${escape(letter)}</b>${escape(name)}</span>`;
}

/**
 * The caption band under the stage: grouped progress, the step and caption, the why line, the
 * ticket and the case tag.
 * @param {{groups: {name: string, count: number}[], band: object, issue: number|string}} input
 * @returns {string} an HTML fragment
 */
export function bandHtml({ groups, band, issue }) {
  const segments = (g, gi) => Array.from({ length: g.count }, (_, si) => {
    if (gi < band.group || (gi === band.group && si < band.segment)) return '<i class="done"></i>';
    return gi === band.group && si === band.segment ? '<i class="now"></i>' : '<i></i>';
  }).join('');
  const bars = groups.map((g, gi) => `<div class="group${gi === band.group ? ' now' : ''}" style="flex:${g.count} 1 0">`
    + `<div class="segs">${segments(g, gi)}</div><span>${escape(g.name)}</span></div>`).join('');
  const step = band.step ? `<span class="step">${escape(band.step)}</span>` : '';
  const why = band.why ? `<div class="why">${withCode(band.why)}</div>` : '';
  const tag = band.tag ? tagHtml(band.tag) : '';
  return `<div class="band"><div class="groups">${bars}</div><div class="cap">${step}${escape(band.caption)}</div>${why}`
    + `<div class="right"><div class="ticket">Ticket #${escape(issue)}</div>${tag}</div></div>`;
}

function cellHtml(file, images, marked = false) {
  if (!file) return '<div></div>';
  const { uri, width } = images[file];
  const img = `<img class="cell" src="${uri}" style="width:${width * 2}px" alt="">`;
  return marked ? `<div class="mk">${img}</div>` : img;
}

function whereHtml(context) {
  return `<div class="where">${context.where.map(escape).join('<i>›</i>')}</div>`;
}

/**
 * Screen 1: Before and Now, each the input and a crop of the real cell.
 * @param {{story: object, showNow: boolean, images: object}} input images maps a cell file to imageOf()
 * @returns {string} a stage fragment
 */
export function changeHtml({ story, showNow, images }) {
  const { context, change } = story;
  const arrow = `<div class="arr">${ARROW}</div>`;
  return `<div class="scr"><div class="mid">${whereHtml(context)}`
    + `<div class="ra h"><div></div><div>${escape(context.input)}</div><div></div><div>${escape(context.result)}</div><div></div></div>`
    + `<div class="ra"><div class="when was"><i></i>Before</div><code class="u">${escape(change.before.input)}</code>${arrow}`
    + `${cellHtml(change.before.cell, images)}<div class="say">${escape(change.before.note)}</div></div>`
    + `<div class="ra${showNow ? '' : ' hide'}"><div class="when is"><i></i>Now</div><code class="u">${escape(change.now.input)}</code>${arrow}`
    + `${cellHtml(change.now.cell, images, true)}<div class="say"><span class="chip">${escape(change.now.chip)}</span>`
    + `<small>${escape(change.now.note)}</small></div></div></div></div>`;
}

/**
 * Screen 2: one row per case on this page, with where each shows in the video.
 * @param {{story: object, page: number, images: object}} input
 * @returns {string} a stage fragment
 */
export function casesHtml({ story, page, images }) {
  const { context, cases } = story;
  const pages = casePages(cases.rows);
  const rows = pages[page].map((row) => `<div class="rb">${tagHtml(row, true)}<code class="u">${escape(row.input)}</code>`
    + `<div class="arr">${row.cell ? ARROW : ''}</div>${cellHtml(row.cell, images)}`
    + `<div class="say">${escape(row.note)}<small>${escape(appearsIn(row.scenes))}</small></div></div>`).join('');
  const aside = page === pages.length - 1 && uncasedLine(story.uncased) ? `<div class="aside">${escape(uncasedLine(story.uncased))}</div>` : '';
  return `<div class="scr"><div class="mid"><div class="cases"><div class="rb h"><div>Case</div><div>${escape(context.input)}</div><div></div>`
    + `<div>${escape(context.result)} shows</div><div></div></div>${rows}</div>${aside}</div></div>`;
}

/**
 * The closing card: what QA does next, then how to reply.
 * @param {{story: object, example: {time: string, step: number}|null}} input
 * @returns {string} a stage fragment
 */
export function closingHtml({ story, example }) {
  const rows = closingRows(story).map((row, i) => `<li><b>${i + 1}</b><div>${escape(row.title)}<small>${escape(row.detail)}</small></div></li>`);
  const ask = example
    ? `Something wrong? Reply with the video time, for example “at ${escape(example.time)}, step ${example.step} looks wrong”.`
    : 'Something wrong? Reply with the video time and what you saw.';
  return `<div class="scr"><div class="mid">${rows.length ? `<ol class="next">${rows.join('')}</ol>` : ''}<div class="ask">${ask}</div></div></div>`;
}

/**
 * A scene's still, held while the caption changes between steps.
 * @param {{still: string}} input a data URI
 * @returns {string} a stage fragment
 */
export function heldHtml({ still }) {
  return `<img class="still" src="${still}" alt="">`;
}

function tokens(theme) {
  return [
    ...COLOUR_KEYS.map((key) => `--${key.replace('_', '-')}:${theme[key]}`),
    `--font:${theme.font}`, `--mono:${theme.mono}`, `--marker:${MARK.fill}`, `--marker-ink:${MARK.ink}`,
  ].join(';');
}

// A script after a pending stylesheet would hold up DOMContentLoaded, so any script goes first.
function head(theme, css, script = '') {
  const fonts = theme.font_css ? `<link rel="stylesheet" href="${escape(theme.font_css)}">` : '';
  return `<!doctype html><html><head><meta charset="utf-8">${script}${fonts}<style>:root{${tokens(theme)}}${css}</style></head>`;
}

const BASE_CSS = `*{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--font);color:#333;position:relative;overflow:hidden;-webkit-font-smoothing:antialiased}
code{font-family:var(--mono);font-size:.88em;background:#F2F2F2;color:#333;padding:2px 8px;border-radius:4px}`;

const SCREEN_CSS = `.hide{visibility:hidden}
.scr{position:relative;height:100%;padding:56px 80px;display:flex;flex-direction:column}
.mid{flex:1;display:flex;flex-direction:column;justify-content:center}
.where{display:flex;flex-wrap:wrap;gap:14px;font-size:22px;color:#666;margin-bottom:56px}
.where i{font-style:normal;color:#B3B3B3}
.ra,.rb{display:grid;align-items:center;border-top:1px solid #E6E6E6}
.ra{grid-template-columns:130px minmax(0,1fr) 72px minmax(0,1.3fr) minmax(0,1.1fr);padding:24px 0}
.cases{display:grid;grid-template-columns:max-content minmax(0,.8fr) 56px minmax(0,1.1fr) minmax(0,1fr);column-gap:16px}
.rb{grid-column:1/-1;grid-template-columns:subgrid;padding:14px 0}
.ra.h,.rb.h{border-top:0;padding:0 0 14px;font-size:22px;color:#727272}
.when{display:flex;align-items:center;gap:10px;font-size:26px;font-weight:700}
.when i{width:11px;height:11px;border-radius:50%;background:currentColor}
.when.was{color:#B12424}.when.is{color:#1E7A4C}
code.u{background:none;padding:0;font-size:26px;color:#333;overflow-wrap:anywhere}
.rb code.u{font-size:24px}
.arr{display:grid;place-items:center}
img.cell{display:block;max-width:100%;height:auto}
.mk{position:relative;justify-self:start;max-width:100%}
.mk::after{content:"";position:absolute;inset:-7px;border:3px solid var(--marker);border-radius:10px;box-shadow:0 0 0 6px rgba(248,180,55,.28)}
.say{padding-left:24px;font-size:24px;line-height:1.35;color:#4D4D4D}
.rb .say{padding-left:8px;font-size:22px;color:#333}
.say small{display:block;margin-top:6px;font-size:22px;color:#727272}
.chip{display:inline-block;background:var(--marker);color:var(--marker-ink);font-size:22px;font-weight:500;padding:6px 12px;border-radius:8px}
.aside{margin-top:22px;font-size:22px;color:#727272}
.next{list-style:none}
.next li{display:grid;grid-template-columns:64px 1fr;gap:22px;align-items:start;padding:26px 0;border-top:1px solid #E6E6E6;font-size:32px;font-weight:500;color:var(--ink)}
.next li:first-child{border-top:0}
.next li b{display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:var(--soft);color:var(--accent-ink);font-size:24px;font-weight:700}
.next li small{display:block;margin-top:6px;font-size:24px;font-weight:400;color:#666}
.ask{margin-top:34px;padding:22px 26px;background:#FFF4DC;border-radius:10px;font-size:24px;line-height:1.4;color:#333}
img.still{display:block;width:100%;height:100%}
.tag{display:inline-flex;align-items:center;border-radius:6px;padding:5px 12px;font-size:18px;font-weight:500;color:#fff;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.3);white-space:nowrap;line-height:1.3}
.tag .lt{display:inline-grid;place-items:center;flex:none;width:26px;height:26px;margin:0 10px 0 -4px;border-radius:5px;background:#fff;color:var(--ink);font-size:16px;font-weight:700}
.tag.light{justify-self:start;color:var(--ink);background:#EEF3F4;border-color:#CFDADD;font-size:22px;padding:6px 14px}
.tag.light .lt{width:30px;height:30px;font-size:22px;background:var(--ink);color:#fff}`;

function bandCss(viewport, size) {
  return `.band{position:absolute;left:${size.x + 2}px;right:${size.x + 2}px;top:${size.y + viewport.height + BAND_GAP}px;color:#fff}
.groups{display:flex;gap:14px}
.group{display:flex;flex-direction:column;gap:7px;min-width:max-content}
.segs{display:flex;gap:4px}
.segs i{flex:1;height:4px;border-radius:2px;background:rgba(255,255,255,.16)}
.segs i.done{background:var(--bar-on);opacity:.5}
.segs i.now{background:var(--bar-on)}
.group span{font-size:16px;color:rgba(255,255,255,.72);white-space:nowrap}
.group.now span{color:#fff;font-weight:500}
.cap{font-size:${CAPTION_PX}px;font-weight:700;margin-top:12px;min-height:36px;max-width:calc(100% - 380px);white-space:nowrap}
.cap .step{font-size:19px;font-weight:500;color:var(--bar-on);margin-right:14px}
.why{font-size:21px;line-height:1.3;color:rgba(255,255,255,.84);margin-top:6px;max-width:calc(100% - 380px)}
.band code{background:rgba(255,255,255,.15);color:#fff}
.right{position:absolute;right:0;top:36px;display:flex;flex-direction:column;align-items:flex-end;gap:8px;max-width:360px}
.right .tag{max-width:360px;overflow:hidden}
.ticket{font-size:16px;color:rgba(255,255,255,.72)}`;
}

function holePath(size, viewport, radius) {
  const { x, y } = size;
  const w = viewport.width;
  const h = viewport.height;
  const r = radius;
  return `M0 0H${size.width}V${size.height}H0Z M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}`
    + `V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}`
    + `A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

/**
 * A full frame: the stage at (40, 40) and the band below it. A null stage leaves a see-through
 * hole for footage to show through.
 * @param {{theme: object, viewport: {width: number, height: number}, stage: string|null, band: object,
 *   groups: {name: string, count: number}[], issue: number|string}} input
 * @returns {string}
 */
export function pageHtml({ theme, viewport, stage, band, groups, issue }) {
  const size = frameSize(viewport);
  const radius = 10;
  const css = `${BASE_CSS}
html,body{width:${size.width}px;height:${size.height}px;background:transparent}
.canvas{position:absolute;inset:0;background:var(--frame)${stage === null ? `;clip-path:path(evenodd,"${holePath(size, viewport, radius)}")` : ''}}
.stage{position:absolute;left:${size.x}px;top:${size.y}px;width:${viewport.width}px;height:${viewport.height}px;border-radius:${radius}px;background:#fff;overflow:hidden;box-shadow:0 30px 60px rgba(0,0,0,.35)}
${SCREEN_CSS}
${bandCss(viewport, size)}`;
  const stageHtml = stage === null ? '' : `<div class="stage">${stage}</div>`;
  return `${head(theme, css, FIT_SCRIPT)}<body><div class="canvas"></div>${stageHtml}${bandHtml({ groups, band, issue })}</body></html>`;
}

const LAYOUT_SCRIPT = `<script>window.__layout = () => {
  const gap = 18, edge = 8, W = innerWidth, H = innerHeight;
  const box = (el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
  const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const taken = [...document.querySelectorAll('.ring')].map(box);
  for (const label of document.querySelectorAll('.label')) {
    const r = box(document.getElementById(label.dataset.ring));
    const w = label.offsetWidth, h = label.offsetHeight, middle = r.y + r.h / 2 - h / 2;
    const sides = [[r.x - gap - w, middle], [r.x + r.w + gap, middle], [r.x, r.y - gap - h], [r.x, r.y + r.h + gap]]
      .map(([x, y]) => ({ x, y, w, h }));
    const inside = (c) => c.x >= edge && c.y >= edge && c.x + w <= W - edge && c.y + h <= H - edge;
    const spot = sides.find((c) => inside(c) && !taken.some((t) => hits(c, t))) || sides.find(inside) || sides[0];
    spot.x = Math.min(Math.max(spot.x, edge), W - edge - w);
    spot.y = Math.min(Math.max(spot.y, edge), H - edge - h);
    label.style.left = spot.x + 'px';
    label.style.top = spot.y + 'px';
    taken.push(spot);
  }
};</script>`;

/**
 * A zoom shot: the scene's still enlarged to the shot's window, dimmed outside the marked boxes,
 * a yellow ring and label for each box, all shown at once.
 * @param {{theme: object, viewport: {width: number, height: number}, still: string, shot: object}} input
 * @returns {string}
 */
export function shotHtml({ theme, viewport, still, shot }) {
  const { window: view, marks } = shot;
  const k = viewport.width / view.width;
  const blur = 8;
  const background = (offset) => `background-size:${(viewport.width * k).toFixed(1)}px ${(viewport.height * k).toFixed(1)}px;`
    + `background-position:${(-view.x * k + offset).toFixed(1)}px ${(-view.y * k + offset).toFixed(1)}px`;
  const boxes = marks.map((m) => ({
    ...m, zx: (m.x - view.x) * k - 8, zy: (m.y - view.y) * k - 8, zw: m.width * k + 16, zh: m.height * k + 16,
  }));
  const holes = boxes.map((b) => `M${b.zx.toFixed(1)} ${b.zy.toFixed(1)}h${b.zw.toFixed(1)}v${b.zh.toFixed(1)}h-${b.zw.toFixed(1)}Z`).join(' ');
  const rings = boxes.map((b, i) => `<div class="ring" id="ring-${i}" style="left:${b.zx.toFixed(1)}px;top:${b.zy.toFixed(1)}px;`
    + `width:${b.zw.toFixed(1)}px;height:${b.zh.toFixed(1)}px"></div>`).join('');
  const labels = boxes.map((b, i) => `<div class="label" data-ring="ring-${i}">${b.n ? `<b class="num">${b.n}</b>` : ''}${escape(b.label)}</div>`).join('');
  const css = `${BASE_CSS}
html,body{width:${viewport.width}px;height:${viewport.height}px;background:var(--ink)}
:root{--still:url("${still}")}
.z{position:absolute;inset:0;background-image:var(--still);background-repeat:no-repeat;${background(0)}}
.z.blur{inset:-${blur}px;filter:blur(3px) brightness(.42) saturate(.7);${background(blur)}}
.z.sharp{clip-path:path("${holes}")}
.ring{position:absolute;border:3px solid var(--marker);border-radius:8px;box-shadow:0 0 0 6px rgba(248,180,55,.28)}
.label{position:absolute;left:0;top:0;background:var(--marker);color:var(--marker-ink);font-size:24px;font-weight:500;padding:8px 14px;border-radius:8px;white-space:nowrap;box-shadow:0 6px 16px rgba(0,0,0,.35)}
.label .num{display:inline-grid;place-items:center;width:34px;height:34px;margin:-4px 10px -4px -4px;border-radius:50%;background:var(--ink);color:#fff;font-size:22px;font-weight:700;vertical-align:middle}`;
  return `${head(theme, css, LAYOUT_SCRIPT)}<body><div class="z blur"></div><div class="z sharp"></div>${rings}${labels}</body></html>`;
}

/**
 * Every piece of text under the legibility floor (22px on the stage, 16px in the band), off the
 * frame, or overflowing its box. An unstyled page fails on its 16px default.
 * @param {import('playwright').Page} page
 * @returns {Promise<string[]>}
 */
export async function legibilityProblems(page) {
  return page.evaluate(({ stageFloor, bandFloor }) => {
    const problems = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim();
      if (!own) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const text = own.slice(0, 30);
      const inBand = el.closest('.band') !== null;
      const floor = inBand ? bandFloor : stageFloor;
      const size = parseFloat(style.fontSize);
      if (size < floor) problems.push(`"${text}" is ${size}px; the ${inBand ? 'band' : 'stage'} needs ${floor}px`);
      const box = el.getBoundingClientRect();
      if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) {
        problems.push(`"${text}" runs off the frame`);
      }
      if (style.display !== 'inline' && el.scrollWidth > el.clientWidth + 1) problems.push(`"${text}" overflows its box`);
    }
    return problems;
  }, { stageFloor: STAGE_FLOOR_PX, bandFloor: BAND_FLOOR_PX });
}

/**
 * Renders a page to a PNG, after its fonts load or 5 s pass, and only if every piece of text is
 * legible.
 * @param {import('playwright').Page} page
 * @param {string} html
 * @param {string} file
 * @param {{width: number, height: number}} size
 */
export async function renderStill(page, html, file, { width, height }) {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('load', { timeout: WAIT_MS }).catch(() => {});
  await Promise.race([page.evaluate(() => document.fonts.ready.then(() => true)), page.waitForTimeout(WAIT_MS)]);
  await page.evaluate(() => window.__layout?.());
  const problems = await legibilityProblems(page);
  if (problems.length) throw new IllegibleError(`${path.basename(file)} is not legible:\n- ${problems.join('\n- ')}`);
  await page.screenshot({ path: file, omitBackground: true });
}
