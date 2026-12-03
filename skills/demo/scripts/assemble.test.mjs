import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ASSEMBLE = new URL('./assemble.mjs', import.meta.url).pathname;
const IDENTITY = ['--subject', 'Items list', '--branch', 'feat/items', '--sha', 'abc1234'];
const VIEW = '1280x800';

const ffmpeg = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const colour = (dir, name, fill, size = VIEW) => ffmpeg(['-f', 'lavfi', '-i', `color=${fill}:size=${size}`, '-frames:v', '1', path.join(dir, name)]);

const CHAPTERS = [
  {
    scene: 1, caption: 'Open the list', why: 'The `jane.doe` row is suggested.', case: 'One match', criterion: '', start: 1.5, end: 6,
    expect: [], still: 'still-01.png', boxes: [{ label: 'Suggested owner', x: 600, y: 380, width: 220, height: 40 }],
  },
  { scene: 2, caption: 'Edit two rows', why: '', case: null, criterion: '', start: 7, end: 11.5, expect: [], still: 'still-02.png', boxes: [] },
];

const FULL_STORY = {
  issue: 7,
  subject: 'Items list',
  viewport: { width: 1280, height: 800 },
  context: { where: ['Items', 'Open'], input: 'Requested by', result: 'Owner' },
  change: {
    caption: 'Owner now suggests a match',
    why: 'For items with no owner yet.',
    before: { input: 'sam-lee', cell: 'cell-before.png', note: 'Nobody offered' },
    now: { input: 'jane.doe', cell: 'cell-now.png', note: 'Not saved yet', chip: 'Suggested' },
  },
  cases: {
    why: 'Names are matched loosely.',
    tip: null,
    rows: [{ letter: 'A', name: 'One match', input: 'jane.doe', cell: 'cell-case-1.png', note: 'Pre-selected', setup: 'Jane Doe', expect: 'Jane Doe', scenes: [1] }],
  },
  uncased: [2],
  regressions: [{ short: 'closed items', text: 'Closed items show no suggestion.' }],
  omitted: [{ criterion: 'Saving', reason: 'nothing is saved', how: 'pick an owner and Save', short: 'saving' }],
};

const EMPTY_STORY = {
  issue: 7, subject: 'Items list', viewport: { width: 1280, height: 800 }, context: null, change: null, cases: null, uncased: [], regressions: [], omitted: [],
};

function videoDir({ seconds = 12, chapters = CHAPTERS, story = FULL_STORY } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-assemble-'));
  ffmpeg(['-f', 'lavfi', '-i', `testsrc2=size=${VIEW}:rate=25:duration=${seconds}`, '-c:v', 'libvpx', '-b:v', '1M', path.join(dir, 'raw.webm')]);
  chapters.forEach((c, i) => colour(dir, c.still, ['gray', 'teal', 'olive'][i % 3]));
  ['cell-before.png', 'cell-now.png', 'cell-case-1.png'].forEach((name) => colour(dir, name, 'white', '200x34'));
  fs.writeFileSync(path.join(dir, 'chapters.json'), JSON.stringify(chapters));
  if (story) fs.writeFileSync(path.join(dir, 'story.json'), JSON.stringify(story));
  return dir;
}

function stateDir(settings) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-state-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ url: 'http://127.0.0.1:1', max_attachment_mb: 5, ...settings }));
  return dir;
}

function assemble(dir, extra) {
  return new Promise((resolve) => {
    execFile(process.execPath, [ASSEMBLE, dir, ...IDENTITY, ...extra], { timeout: 600000 }, (err, stdout, stderr) => {
      resolve({ status: err ? err.code : 0, stdout, stderr });
    });
  });
}

const duration = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const probeChapters = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', file]).toString())
  .chapters.map((c) => ({ start: Number(c.start_time), title: c.tags.title }));
const pixel = (file, seconds, x, y) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1',
  '-vf', `crop=4:4:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];
const pngSize = (file) => {
  const buf = fs.readFileSync(file);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
};

test('video mode has an opening, the steps and a closing, with a chapter each', async () => {
  const dir = videoDir();
  const r = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(r.status, 0, r.stderr);
  const mp4 = path.join(dir, 'demo.mp4');
  const probed = probeChapters(mp4);
  assert.deepEqual(probed.map((c) => c.title), ['What changed', 'Step 1: Open the list', 'Step 2: Edit two rows', 'Next: test it on staging']);
  const chapters = JSON.parse(read(dir, 'demo-chapters.json'));
  chapters.forEach((c, i) => assert.ok(Math.abs(c.start - probed[i].start) < 0.05, `${c.title} ${c.start} vs ${probed[i].start}`));
  assert.ok(Math.abs(chapters[chapters.length - 1].end - duration(mp4)) < 0.1);
  assert.ok(fs.existsSync(path.join(dir, 'sheet.png')));
  const comment = read(dir, 'comment.txt');
  assert.match(comment, /\nh3\. In the video\n\n0:00 What changed\n/);
  assert.match(comment, /\| A\. One match \| @jane\.doe@ \| Jane Doe \| Jane Doe \| \d:\d\d \|/);
  assert.match(comment, /\nh3\. Test by hand \(not in the video\)\n\n\* Saving: pick an owner and Save\n/);
  assert.match(r.stdout, new RegExp(`^attach: ${mp4}$`, 'm'));
  assert.match(r.stdout, /^comment: .*comment\.txt$/m);
  assert.ok(!fs.existsSync(path.join(dir, '.render')) && !fs.existsSync(path.join(dir, '.clips')));
});

test('without QA fields the video is the steps and a closing card', async () => {
  const dir = videoDir({ story: EMPTY_STORY, chapters: CHAPTERS.map((c) => ({ ...c, boxes: [] })) });
  const r = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(r.status, 0, r.stderr);
  const chapters = JSON.parse(read(dir, 'demo-chapters.json'));
  assert.deepEqual(chapters.map((c) => c.title), ['Step 1: Open the list', 'Step 2: Edit two rows', 'Next: test it on staging']);
  assert.ok(Math.abs(chapters[1].start - (4.5 + 0.6 - 0.25 - 0.25)) < 0.05, `step 2 at ${chapters[1].start}`);
});

test('the band takes the theme colour from settings', async () => {
  const dir = videoDir({ story: EMPTY_STORY });
  const neutral = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(neutral.status, 0, neutral.stderr);
  const [r0, g0, b0] = pixel(path.join(dir, 'demo.mp4'), 1, 8, 980);
  assert.ok(Math.abs(r0 - 30) < 12 && Math.abs(g0 - 36) < 12 && Math.abs(b0 - 51) < 12, `neutral ${[r0, g0, b0]}`);
  const themed = await assemble(dir, ['--limit-mb', '5', '--state', stateDir({ theme: { frame: '#AA0000' } })]);
  assert.equal(themed.status, 0, themed.stderr);
  const [r, g, b] = pixel(path.join(dir, 'demo.mp4'), 1, 8, 980);
  assert.ok(r > 140 && g < 60 && b < 60, `themed ${[r, g, b]}`);
});

test('the comment follows text_format', async () => {
  const dir = videoDir({ story: EMPTY_STORY });
  const r = await assemble(dir, ['--limit-mb', '5', '--state', stateDir({ text_format: 'markdown' })]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(dir, 'comment.txt'), /\n### In the video\n/);
});

test('screens.png tiles every rendered still', async () => {
  const dir = videoDir();
  const r = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(r.status, 0, r.stderr);
  const [width] = pngSize(path.join(dir, 'screens.png'));
  assert.ok(width >= 3 * 640, `width ${width}`);
});

test('--parts 2 opens part 1 and closes part 2', async () => {
  const three = [
    ...CHAPTERS,
    { scene: 3, caption: 'Save the rows', why: '', case: null, criterion: '', start: 12, end: 16, expect: [], still: 'still-03.png', boxes: [] },
  ];
  const dir = videoDir({ seconds: 17, chapters: three });
  const r = await assemble(dir, ['--limit-mb', '5', '--parts', '2']);
  assert.equal(r.status, 0, r.stderr);
  const first = probeChapters(path.join(dir, 'demo-1.mp4')).map((c) => c.title);
  const second = probeChapters(path.join(dir, 'demo-2.mp4')).map((c) => c.title);
  assert.equal(first[0], 'What changed');
  assert.ok(!first.includes('Next: test it on staging'));
  assert.equal(second[second.length - 1], 'Next: test it on staging');
  assert.ok(!second.includes('What changed'));
  assert.match(read(dir, 'comment.txt'), /\n\nPart 1\n0:00 What changed\n/);
  assert.match(read(dir, 'comment.txt'), /\n\nPart 2\n0:00 Step /);
  assert.equal(r.stdout.match(/^attach: /gm).length, 2);
});

test('a video that cannot fit at a watchable quality exits 5 with no mp4', async () => {
  const dir = videoDir({ story: EMPTY_STORY });
  const r = await assemble(dir, ['--limit-mb', '0.05']);
  assert.equal(r.status, 5);
  assert.match(r.stderr, /150 kbps/);
  assert.ok(!fs.existsSync(path.join(dir, 'demo.mp4')));
});

test('an over-limit CRF encode is re-encoded at a fitting bitrate', async () => {
  const dir = videoDir({ story: EMPTY_STORY });
  const r = await assemble(dir, ['--limit-mb', '0.6']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Re-encoded at \d+ kbps to fit 0\.6 MB$/m);
  assert.ok(fs.statSync(path.join(dir, 'demo.mp4')).size <= 0.6 * 1024 * 1024);
});

test('a dirty tree is named in the comment', async () => {
  const dir = videoDir({ story: EMPTY_STORY });
  const r = await assemble(dir, ['--limit-mb', '5', '--dirty']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(dir, 'comment.txt'), /at abc1234 with uncommitted changes\./);
});

test('running twice gives the same chapters and leaves the inputs alone', async () => {
  const dir = videoDir({ story: EMPTY_STORY });
  await assemble(dir, ['--limit-mb', '5']);
  const first = read(dir, 'demo-chapters.json');
  const r = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(dir, 'demo-chapters.json'), first);
  assert.deepEqual(JSON.parse(read(dir, 'chapters.json')), CHAPTERS);
});

test('screenshots mode frames each image and encodes nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-assemble-'));
  ['scene-01.png', 'scene-02.png'].forEach((name) => colour(dir, name, 'gray'));
  fs.writeFileSync(path.join(dir, 'chapters.json'), JSON.stringify(CHAPTERS.map((c) => ({ ...c, start: null, end: null, still: null, boxes: [] }))));
  fs.writeFileSync(path.join(dir, 'story.json'), JSON.stringify(EMPTY_STORY));
  const r = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(r.status, 0, r.stderr);
  const shots = r.stdout.match(/^attach: (.*)$/gm).map((l) => l.slice(8));
  assert.deepEqual(shots.map((f) => path.basename(f)), ['demo-01.png', 'demo-02.png']);
  assert.deepEqual(pngSize(shots[0]), [1360, 1000]);
  assert.match(read(dir, 'comment.txt'), /\n\n1\. Open the list\n2\. Edit two rows\n\n/);
  assert.ok(!fs.existsSync(path.join(dir, 'demo.mp4')));
});

test('a missing story.json exits 2', async () => {
  const dir = videoDir({ story: null });
  const r = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /No story\.json in .*\. Record again with this version of run\.mjs\./);
});

test('a bad theme exits 2 and names it', async () => {
  const dir = videoDir({ story: EMPTY_STORY });
  const r = await assemble(dir, ['--limit-mb', '5', '--state', stateDir({ theme: { frame: 'red' } })]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /theme\.frame must be a #rrggbb colour/);
});

test('screenshots mode works with QA fields, which it does not crop cells for', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-assemble-'));
  ['scene-01.png', 'scene-02.png'].forEach((name) => colour(dir, name, 'gray'));
  fs.writeFileSync(path.join(dir, 'chapters.json'), JSON.stringify(CHAPTERS.map((c) => ({ ...c, start: null, end: null, still: null, boxes: [] }))));
  fs.writeFileSync(path.join(dir, 'story.json'), JSON.stringify(FULL_STORY));
  const r = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(dir, 'comment.txt'), /\| A\. One match \| @jane\.doe@ \| Jane Doe \| Jane Doe \| Step 1 \|/);
});

test('text too wide for its screen stops assembly with a way to fix it', async () => {
  const wide = CHAPTERS.map((c, i) => (i === 0 ? { ...c, caption: 'W'.repeat(60), boxes: [] } : c));
  const dir = videoDir({ story: EMPTY_STORY, chapters: wide });
  const r = await assemble(dir, ['--limit-mb', '5']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /"W{30}" overflows its box/);
  assert.match(r.stderr, /Shorten it in chapters\.json or story\.json, then assemble again\./);
  assert.doesNotMatch(r.stderr, /at renderStill|\.mjs:\d+/);
});
