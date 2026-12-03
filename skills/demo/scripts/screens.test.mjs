import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import {
  NEUTRAL_THEME, resolveTheme, bandHtml, changeHtml, casesHtml, closingHtml, heldHtml, pageHtml, shotHtml, imageOf,
  renderStill, fontCssLoads,
} from './screens.mjs';
import { frameSize } from './lib.mjs';
import { groupShots } from './storyboard.mjs';

const VIEW = { width: 1280, height: 800 };
const GROUPS = [{ name: 'What changed', count: 2 }, { name: 'Demo', count: 3 }, { name: 'Next', count: 1 }];
const BAND = { group: 1, segment: 0, caption: 'One match is pre-selected', why: '`jane.doe` finds Jane Doe.', step: 'Step 1 of 3', tag: { letter: 'A', name: 'One match' } };

const STORY = {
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
    rows: [
      { letter: 'A', name: 'One match', input: 'jane.doe', cell: 'cell-case-1.png', note: 'Pre-selected', setup: 's', expect: 'e', scenes: [1, 2] },
      { letter: 'B', name: 'No match', input: 'zed', cell: null, note: 'As before', setup: 's', expect: 'e', scenes: [] },
    ],
  },
  uncased: [3],
  regressions: [{ short: 'closed items', text: 'Closed items still show no suggestion.' }],
  omitted: [{ criterion: 'Saving', reason: 'r', how: 'h', short: 'saving an owner' }],
};

let browser;
let page;
let work;
let images;

const png = (name, size, colour = 'white') => {
  const file = path.join(work, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${colour}:size=${size}`, '-frames:v', '1', file]);
  return file;
};
const pngSize = (file) => {
  const buf = fs.readFileSync(file);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
};
const frame = (stage, band = BAND, theme = NEUTRAL_THEME) => pageHtml({ theme, viewport: VIEW, stage, band, groups: GROUPS, issue: 7 });
const render = async (html, name, size = frameSize(VIEW)) => {
  const file = path.join(work, name);
  await renderStill(page, html, file, size);
  return file;
};

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-screens-'));
  images = Object.fromEntries(['cell-before.png', 'cell-now.png', 'cell-case-1.png'].map((name) => [name, imageOf(png(name, '200x36'))]));
  browser = await chromium.launch();
  page = await browser.newPage();
});
after(() => browser.close());

test('resolveTheme fills missing keys from the neutral theme', () => {
  const { theme, errors } = resolveTheme({ accent: '#AA3300' });
  assert.deepEqual(errors, []);
  assert.equal(theme.accent, '#AA3300');
  assert.equal(theme.frame, '#1E2433');
  assert.deepEqual(resolveTheme(undefined), { theme: NEUTRAL_THEME, errors: [] });
});

test('the neutral theme is the documented one', () => {
  assert.deepEqual(NEUTRAL_THEME, {
    frame: '#1E2433', ink: '#151A26', accent: '#3B5BDB', accent_ink: '#2F4AC0', soft: '#EEF2FF', soft_line: '#C7D2FE', bar_on: '#8DA2FB',
    font: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif', mono: 'ui-monospace, Menlo, monospace', font_css: '',
  });
});

test('resolveTheme names each bad value', () => {
  assert.deepEqual(resolveTheme({ frame: 'blue', font_css: 'http://x', glow: '#000000', font: '' }).errors, [
    'theme.frame must be a #rrggbb colour', 'theme.font_css must be an https URL', 'theme.glow is not a theme key',
    'theme.font must be a font-family list']);
  assert.deepEqual(resolveTheme('dark').errors, ['theme is an object of theme keys']);
});

test('renderStill refuses stage text under 22px and band text under 16px', async () => {
  const html = '<style>body{margin:0}</style><div class="stage"><p style="font-size:18px">Small</p></div>'
    + '<div class="band"><span style="font-size:14px;display:block">Tiny</span></div>';
  await assert.rejects(render(html, 'small.png', VIEW), (err) => {
    assert.match(err.message, /"Small" is 18px; the stage needs 22px/);
    assert.match(err.message, /"Tiny" is 14px; the band needs 16px/);
    return true;
  });
});

test('an unstyled page fails the legibility check', async () => {
  await assert.rejects(render('<div class="stage"><p>Plain</p></div>', 'plain.png', VIEW), /"Plain" is 16px/);
});

test('every screen renders at its size with the neutral theme', async () => {
  const still = imageOf(png('still.png', '1280x800', 'gray'));
  const files = [
    await render(frame(changeHtml({ story: STORY, showNow: false, images }), { ...BAND, group: 0, step: '', tag: null }), 'change-before.png'),
    await render(frame(changeHtml({ story: STORY, showNow: true, images }), { ...BAND, group: 0, step: '', tag: null }), 'change-both.png'),
    await render(frame(casesHtml({ story: STORY, page: 0, images }), { ...BAND, group: 0, segment: 1 }), 'cases.png'),
    await render(frame(closingHtml({ story: STORY, example: { time: '0:15', step: 1 } }), { ...BAND, group: 2 }), 'closing.png'),
    await render(frame(heldHtml({ still: still.uri }), { ...BAND, caption: '', why: '', step: '', tag: null }), 'held.png'),
    await render(frame(''), 'blank.png'),
    await render(frame(null), 'band.png'),
  ];
  for (const file of files) assert.deepEqual(pngSize(file), [1360, 1000], file);
  const [shot] = groupShots([
    { label: 'Requested by', x: 300, y: 300, width: 120, height: 30 },
    { label: 'Suggested owner', x: 560, y: 296, width: 200, height: 40 },
    { label: 'Tick box', x: 640, y: 380, width: 30, height: 30 },
  ], VIEW);
  const shotFile = await render(shotHtml({ theme: NEUTRAL_THEME, viewport: VIEW, still: still.uri, shot }), 'shot.png', VIEW);
  assert.deepEqual(pngSize(shotFile), [1280, 800]);
});

test('the band leaves the stage see-through when there is no stage', async () => {
  const file = await render(frame(null), 'hole.png');
  const alpha = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'crop=1:1:640:400,format=rgba', '-f', 'rawvideo', '-'])[3];
  assert.equal(alpha, 0);
});

test('long captions, notes and case names stay inside their boxes', async () => {
  const long = {
    ...BAND,
    caption: 'A sixty character caption that names exactly what to notice',
    why: 'A why line long enough to wrap onto a second line in the band, because it explains the rule the step shows in plain words.',
    tag: { letter: 'A', name: 'A thirty character case name!' },
  };
  await render(frame(null, long), 'long.png');
  const story = structuredClone(STORY);
  story.cases.rows[0].name = 'A thirty character case name!';
  await render(frame(casesHtml({ story, page: 0, images }), { ...BAND, group: 0, segment: 1 }), 'long-cases.png');
});

test('text is escaped', () => {
  const html = bandHtml({ groups: GROUPS, band: { ...BAND, caption: '<b> & "q"' }, issue: 7 });
  assert.match(html, /&lt;b&gt; &amp; &quot;q&quot;/);
  assert.doesNotMatch(html, /<b> &/);
  const story = structuredClone(STORY);
  story.cases.rows[0].note = '<i>x</i>';
  assert.match(casesHtml({ story, page: 0, images }), /&lt;i&gt;x&lt;\/i&gt;/);
});

test('the band shows the step, the case letter and the ticket number', () => {
  const html = bandHtml({ groups: GROUPS, band: BAND, issue: 7 });
  assert.match(html, /<span class="step">Step 1 of 3<\/span>One match is pre-selected/);
  assert.match(html, /<b class="lt">A<\/b>One match/);
  assert.match(html, /Ticket #7/);
  assert.match(html, /<code>jane\.doe<\/code> finds Jane Doe\./);
  assert.equal((html.match(/<i class="done"><\/i>/g) || []).length, 2);
  assert.equal((html.match(/<i class="now"><\/i>/g) || []).length, 1);
});

test('the cases screen says where each case shows and which steps have none', () => {
  const html = casesHtml({ story: STORY, page: 0, images });
  assert.match(html, /Pre-selected<small>Steps 1 and 2<\/small>/);
  assert.match(html, /As before<small>Not in the video<\/small>/);
  assert.match(html, /Not tied to a case: step 3\./);
  assert.match(html, /Requested by/);
});

test('the change screen hides Now until its beat', () => {
  assert.match(changeHtml({ story: STORY, showNow: false, images }), /class="ra hide"/);
  assert.doesNotMatch(changeHtml({ story: STORY, showNow: true, images }), /class="ra hide"/);
  assert.match(changeHtml({ story: STORY, showNow: true, images }), /Items<i>›<\/i>Open/);
});

test('the closing card numbers what is left and asks for a time', () => {
  const html = closingHtml({ story: STORY, example: { time: '0:15', step: 1 } });
  assert.deepEqual([...html.matchAll(/<b>(\d)<\/b><div>([^<]+)/g)].map((m) => [m[1], m[2]]),
    [['1', 'Set up the two cases'], ['2', 'Test what the video skips'], ['3', 'Check nothing else changed']]);
  assert.match(html, /for example “at 0:15, step 1 looks wrong”/);
  const bare = closingHtml({ story: { ...STORY, cases: null, omitted: [], regressions: [] }, example: null });
  assert.doesNotMatch(bare, /<li>/);
  assert.match(bare, /Something wrong\? Reply with the video time and what you saw\./);
});

test('numbered marks show their number, unnumbered ones do not', () => {
  const still = 'data:image/png;base64,AA==';
  const numbered = { window: { x: 0, y: 0, width: 640, height: 400 }, marks: [{ label: 'One', x: 10, y: 10, width: 10, height: 10, n: 1 }, { label: 'Two', x: 400, y: 10, width: 10, height: 10, n: 2 }] };
  const plain = { window: numbered.window, marks: [{ ...numbered.marks[0], n: null }] };
  assert.equal((shotHtml({ theme: NEUTRAL_THEME, viewport: VIEW, still, shot: numbered }).match(/class="num"/g) || []).length, 2);
  assert.equal((shotHtml({ theme: NEUTRAL_THEME, viewport: VIEW, still, shot: plain }).match(/class="num"/g) || []).length, 0);
});

test('a font stylesheet that will not load falls back and still renders', async () => {
  const theme = { ...NEUTRAL_THEME, font_css: 'https://127.0.0.1:9/fonts.css' };
  const began = Date.now();
  await render(frame(null, BAND, theme), 'font.png');
  assert.ok(Date.now() - began < 10000);
});

const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('zoom labels sit inside the stage without covering a box or another label', async () => {
  const still = imageOf(png('still-labels.png', '1280x800', 'gray')).uri;
  const shot = {
    window: { x: 0, y: 200, width: 640, height: 400 },
    marks: [
      { label: 'Requested by', x: 65, y: 380, width: 120, height: 45, n: null },
      { label: 'Suggested owner', x: 215, y: 380, width: 130, height: 45, n: null },
    ],
  };
  await render(shotHtml({ theme: NEUTRAL_THEME, viewport: VIEW, still, shot }), 'labels.png', VIEW);
  const { rings, labels } = await page.evaluate(() => {
    const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    return { rings: [...document.querySelectorAll('.ring')].map(rect), labels: [...document.querySelectorAll('.label')].map(rect) };
  });
  for (const label of labels) {
    assert.ok(label.left >= 0 && label.top >= 0 && label.right <= 1280 && label.bottom <= 800, JSON.stringify(label));
    for (const ring of rings) assert.ok(!overlaps(label, ring), `label ${JSON.stringify(label)} covers ring ${JSON.stringify(ring)}`);
  }
  assert.ok(!overlaps(labels[0], labels[1]), 'labels overlap');
});

test('the cases screen lines its columns up across rows', async () => {
  const story = structuredClone(STORY);
  story.cases.rows[1].name = 'A much longer case name';
  await render(frame(casesHtml({ story, page: 0, images }), { ...BAND, group: 0, segment: 1 }), 'columns.png');
  const lefts = await page.evaluate(() => [...document.querySelectorAll('.rb')].map((row) => row.children[1].getBoundingClientRect().left));
  assert.equal(new Set(lefts.map(Math.round)).size, 1, `input column lefts ${lefts}`);
});

async function hangingServer() {
  const server = http.createServer(() => {});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/fonts.css`, close: () => { server.closeAllConnections(); server.close(); } };
}

test('a font stylesheet that never answers does not hold up a zoom shot', { timeout: 20000 }, async () => {
  const hang = await hangingServer();
  try {
    const shot = { window: { x: 0, y: 0, width: 640, height: 400 }, marks: [{ label: 'One', x: 100, y: 100, width: 50, height: 30, n: null }] };
    const began = Date.now();
    await render(shotHtml({ theme: { ...NEUTRAL_THEME, font_css: hang.url }, viewport: VIEW, still: imageOf(png('still-font.png', '1280x800', 'gray')).uri, shot }), 'font-shot.png', VIEW);
    assert.ok(Date.now() - began < 10000, `took ${Date.now() - began} ms`);
    const placed = await page.evaluate(() => document.querySelector('.label').style.left);
    assert.notEqual(placed, '', 'the label was placed');
  } finally {
    hang.close();
  }
});

test('fontCssLoads says whether a font stylesheet answers in time', async () => {
  const hang = await hangingServer();
  try {
    assert.equal(await fontCssLoads(hang.url, 500), false);
  } finally {
    hang.close();
  }
  const ok = http.createServer((req, res) => res.end('body{}'));
  await new Promise((resolve) => ok.listen(0, '127.0.0.1', resolve));
  try {
    assert.equal(await fontCssLoads(`http://127.0.0.1:${ok.address().port}/fonts.css`, 500), true);
  } finally {
    ok.close();
  }
});

test('a case tag too long for the band is reported, not drawn over the caption', async () => {
  const band = { ...BAND, caption: 'A sixty character caption that names exactly what to notice', tag: { letter: 'A', name: 'A forty-nine character case name that runs long!!' } };
  await assert.rejects(render(frame(null, band), 'long-tag.png'), /overflows its box/);
});

test('a caption in a wide font shrinks to fit its box, not below 22px', async () => {
  const theme = { ...NEUTRAL_THEME, font: 'Verdana, "DejaVu Sans", sans-serif' };
  const band = { ...BAND, caption: 'A sixty character caption that names exactly what to notice' };
  await render(frame(null, band, theme), 'wide-font.png');
  const size = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cap')).fontSize));
  assert.ok(size >= 22 && size < 28, `caption at ${size}px`);
});
