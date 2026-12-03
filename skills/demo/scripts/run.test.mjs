import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFixture, sessionWithCookie, VALID_COOKIE } from './fixture-app.mjs';
import { storyOf } from './lib.mjs';
import { chromium } from 'playwright';

const RUN = new URL('./run.mjs', import.meta.url).pathname;

const SCRIPT = {
  issue: 1,
  subject: 'Items list',
  mode: 'video',
  viewport: { width: 1280, height: 800 },
  scenes: [
    {
      caption: 'Hide closed items',
      criterion: 'Closed items can be hidden',
      start: '/items',
      steps: [{ click: { role: 'button', name: 'Hide closed' } }],
      expect: [{ text: '8 shown' }, { hidden: { role: 'cell', name: 'Closed' } }],
    },
    {
      caption: 'Create an item',
      criterion: 'An item can be created',
      start: '/items',
      steps: [
        { click: { role: 'link', name: 'New item' } },
        { fill: { label: 'Name' }, value: 'Laptop' },
        { select: { label: 'Status' }, value: 'Closed' },
        { click: { role: 'button', name: 'Save' } },
      ],
      expect: [{ visible: { role: 'heading', name: 'Saved Laptop' } }, { url: '/items/new' }],
    },
  ],
};

let app;
let work;

before(async () => {
  app = await startFixture();
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-run-'));
});
after(() => app.close());

function stateDir(cookie) {
  const dir = fs.mkdtempSync(path.join(work, 'state-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ url: app.url, max_attachment_mb: 5 }));
  fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify(sessionWithCookie(cookie)));
  return dir;
}

function scriptFile(script) {
  const file = path.join(fs.mkdtempSync(path.join(work, 'script-')), 'scenes.json');
  fs.writeFileSync(file, JSON.stringify(script));
  return file;
}

function run(mode, script, { cookie = VALID_COOKIE, out = fs.mkdtempSync(path.join(work, 'out-')), extra = [] } = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [RUN, mode, scriptFile(script), stateDir(cookie), out, ...extra], (err, stdout, stderr) => {
      resolve({ status: err ? err.code : 0, stdout, stderr, out });
    });
  });
}

const exists = (out, name) => fs.existsSync(path.join(out, name));

test('rehearse passes each scene and leaves a look at the last page', async () => {
  const r = await run('rehearse', SCRIPT);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^PASS 1 Hide closed items$/m);
  assert.match(r.stdout, /^PASS 2 Create an item$/m);
  assert.ok(exists(r.out, 'look.png'));
  assert.match(fs.readFileSync(path.join(r.out, 'look.aria.txt'), 'utf8'), /heading "Saved Laptop"/);
});

test('rehearse can stop partway through a scene', async () => {
  const r = await run('rehearse', SCRIPT, { extra: ['--scene', '2', '--steps', '1'] });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^STOPPED 2 Create an item after step 1$/m);
  assert.doesNotMatch(r.stdout, /PASS 1/);
  assert.match(fs.readFileSync(path.join(r.out, 'look.aria.txt'), 'utf8'), /heading "New item"/);
});

let recorded;

test('record writes the video and a chapter per scene', async () => {
  recorded = await run('record', SCRIPT);
  assert.equal(recorded.status, 0, recorded.stderr);
  assert.ok(fs.statSync(path.join(recorded.out, 'raw.webm')).size > 0);
  const chapters = JSON.parse(fs.readFileSync(path.join(recorded.out, 'chapters.json'), 'utf8'));
  assert.deepEqual(chapters.map((c) => c.caption), ['Hide closed items', 'Create an item']);
  assert.deepEqual(chapters.map((c) => c.criterion), ['Closed items can be hidden', 'An item can be created']);
  assert.ok(chapters[0].start >= 0);
  assert.ok(chapters[0].end <= chapters[1].start);
  assert.ok(chapters[1].start < chapters[1].end);
});

test('failed expect deletes the video, including an earlier take', async () => {
  const broken = structuredClone(SCRIPT);
  broken.scenes[1].expect = [{ text: 'Nothing like this' }];
  const r = await run('record', broken, { out: recorded.out });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /scene 2 \(Create an item\)/);
  assert.ok(exists(r.out, 'failure.png'));
  assert.ok(exists(r.out, 'failure.aria.txt'));
  assert.ok(!exists(r.out, 'raw.webm'));
  assert.ok(!exists(r.out, 'chapters.json'));
});

test('record stops on a password field', async () => {
  const r = await run('record', SCRIPT, { cookie: 'expired' });
  assert.equal(r.status, 4);
  assert.match(r.stderr, /sign/i);
  assert.ok(!exists(r.out, 'raw.webm'));
});

const CONTINUED = {
  ...SCRIPT,
  scenes: [
    { caption: 'Hide closed items', start: '/items', steps: [{ click: { role: 'button', name: 'Hide closed' } }], expect: [{ text: '8 shown' }] },
    { caption: 'Then open a new item', steps: [{ click: { role: 'link', name: 'New item' } }], expect: [{ url: '/items/new' }] },
  ],
};

test('a scene without a start carries on from the previous one', async () => {
  const kept = structuredClone(CONTINUED);
  kept.scenes[1] = { caption: 'The list keeps its filter', expect: [{ text: '8 shown' }] };
  const r = await run('rehearse', kept);
  assert.equal(r.status, 0, r.stderr);
});

test('rehearsing a continued scene runs the scenes it depends on first', async () => {
  const r = await run('rehearse', CONTINUED, { extra: ['--scene', '2'] });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^PASS 1 Hide closed items$/m);
  assert.match(r.stdout, /^PASS 2 Then open a new item$/m);
});

test('a filmed click shows the cursor', async () => {
  const marked = {
    ...SCRIPT,
    scenes: [{
      caption: 'Hide closed items',
      start: '/items',
      steps: [{ click: { role: 'button', name: 'Hide closed' } }],
      expect: [{ visible: { css: '[data-demo-cursor]' } }],
    }],
  };
  const r = await run('record', marked);
  assert.equal(r.status, 0, r.stderr);
});

test('screenshots writes one image per scene', async () => {
  const r = await run('screenshots', { ...SCRIPT, mode: 'screenshots' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^PASS 1 Hide closed items$/m);
  assert.match(r.stdout, /^PASS 2 Create an item$/m);
  assert.ok(exists(r.out, 'scene-01.png'));
  assert.ok(exists(r.out, 'scene-02.png'));
  const chapters = JSON.parse(fs.readFileSync(path.join(r.out, 'chapters.json'), 'utf8'));
  assert.deepEqual(chapters.map((c) => c.start), [null, null]);
});

test('drag moves HTML5 draggables and pointer handles', async () => {
  const board = structuredClone(SCRIPT);
  board.scenes = [{
    caption: 'Drag a card and wire a socket',
    start: '/board',
    steps: [
      { drag: { css: '#card' }, to: { text: 'Drop zone' } },
      { drag: { css: '#handle' }, to: { css: '#socket' } },
    ],
    expect: [{ text: 'Dropped card' }, { text: 'Wired' }],
  }];
  for (const mode of ['rehearse', 'record']) {
    const r = await run(mode, board);
    assert.equal(r.status, 0, `${mode}: ${r.stderr}`);
  }
});

test('exact matches a whole name only', async () => {
  const items = structuredClone(SCRIPT);
  items.scenes = [{
    caption: 'Pick Item 1, not Item 10',
    start: '/items',
    steps: [{ click: { role: 'cell', name: 'Item 1', exact: true } }],
    expect: [{ visible: { role: 'cell', name: 'Item 1', exact: true } }],
  }];
  const r = await run('rehearse', items);
  assert.equal(r.status, 0, r.stderr);
});

test('hide keeps unrelated overlays out of the take', async () => {
  const hidden = { ...CONTINUED, hide: ['#count'], scenes: [{ caption: 'List without its counter', start: '/items', expect: [{ hidden: { css: '#count' } }] }] };
  const r = await run('rehearse', hidden);
  assert.equal(r.status, 0, r.stderr);
});

function pixelAt(file, seconds) {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1',
    '-vf', 'crop=8:8:iw/2:ih/2-100,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return [...out];
}

test('chapter times line up with the video', async () => {
  const colours = {
    ...SCRIPT,
    scenes: [
      { caption: 'Red', start: '/color/ff0000', expect: [{ url: 'ff0000' }] },
      { caption: 'Blue', start: '/color/0000ff', expect: [{ url: '0000ff' }] },
    ],
  };
  const r = await run('record', colours);
  assert.equal(r.status, 0, r.stderr);
  const [red, blue] = JSON.parse(fs.readFileSync(path.join(r.out, 'chapters.json'), 'utf8'));
  const raw = path.join(r.out, 'raw.webm');
  const endOfRed = pixelAt(raw, red.end - 0.3);
  const startOfBlue = pixelAt(raw, blue.start + 0.15);
  assert.ok(endOfRed[0] > 200 && endOfRed[2] < 60, `end of scene 1: ${endOfRed}`);
  assert.ok(startOfBlue[2] > 200 && startOfBlue[0] < 60, `start of scene 2: ${startOfBlue}`);
  assert.ok(red.start >= 0);
});

test('a scene starts once its page has finished loading its data', async () => {
  const late = { ...SCRIPT, scenes: [{ caption: 'Late page', start: '/late-color/00ff00', expect: [{ url: 'late-color' }] }] };
  const r = await run('record', late);
  assert.equal(r.status, 0, r.stderr);
  const [chapter] = JSON.parse(fs.readFileSync(path.join(r.out, 'chapters.json'), 'utf8'));
  const first = pixelAt(path.join(r.out, 'raw.webm'), chapter.start + 0.15);
  assert.ok(first[1] > 200 && first[0] < 60, `first frame of the scene: ${first}`);
});

test('a drag keeps its pace on a page that is slow to handle mouse moves', async () => {
  const heavy = {
    ...SCRIPT,
    scenes: [{
      caption: 'Wire a socket on a slow page',
      start: '/board?heavy=1',
      steps: [{ drag: { css: '#handle' }, to: { css: '#socket' } }],
      expect: [{ text: 'Wired' }],
    }],
  };
  const r = await run('record', heavy);
  assert.equal(r.status, 0, r.stderr);
  const [chapter] = JSON.parse(fs.readFileSync(path.join(r.out, 'chapters.json'), 'utf8'));
  assert.ok(chapter.end - chapter.start < 10, `scene took ${chapter.end - chapter.start}s`);
});

test('a url check does not wait for slow assets', async () => {
  const slow = structuredClone(SCRIPT);
  slow.scenes = [{ caption: 'Slow page', start: '/items?slow=1', expect: [{ url: '/items' }] }];
  const r = await run('rehearse', slow);
  assert.equal(r.status, 0, r.stderr);
});

test('--scene is for rehearsal only, and must name a scene', async () => {
  const recorded = await run('record', SCRIPT, { extra: ['--scene', '1'] });
  assert.equal(recorded.status, 2);
  assert.match(recorded.stderr, /rehearse/);
  const missing = await run('rehearse', SCRIPT, { extra: ['--scene', '3'] });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /scene 3/);
});

test('an invalid script exits 2 before opening a browser', async () => {
  const r = await run('record', { ...SCRIPT, scenes: [] });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no scenes/);
  assert.deepEqual(fs.readdirSync(r.out), []);
});

test('a filmed scene shows the halo while it runs and hides it once its checks pass', async () => {
  const r = await run('record', {
    ...SCRIPT,
    scenes: [
      {
        caption: 'Click',
        start: '/items',
        steps: [{ click: { role: 'button', name: 'Hide closed' } }],
        expect: [{ visible: { css: '[data-demo-halo]' } }],
      },
      { caption: 'Hold', expect: [{ hidden: { css: '[data-demo-halo]' } }] },
    ],
  });
  assert.equal(r.status, 0, r.stderr);
});

test('a click draws a 4px yellow ring that starts at 18px radius', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript({ path: new URL('./overlay.js', import.meta.url).pathname });
    await page.goto('data:text/html,<body style="height:400px"></body>');
    const ring = await page.evaluate(() => {
      document.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 120, bubbles: true }));
      const el = document.querySelector('[data-demo-ripple]');
      const style = getComputedStyle(el);
      return {
        width: style.width, border: style.borderTopWidth, colour: style.borderTopColor, start: el.style.transform,
        left: el.style.left, top: el.style.top,
      };
    });
    assert.deepEqual(ring, { width: '72px', border: '4px', colour: 'rgb(248, 180, 55)', start: 'scale(0.5)', left: '64px', top: '84px' });
  } finally {
    await browser.close();
  }
});

function pngSize(file) {
  const buf = fs.readFileSync(file);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

const OWNERS = {
  ...SCRIPT,
  scenes: [{
    caption: 'Owner is suggested',
    start: '/owners',
    expect: [
      { visible: { role: 'combobox' }, label: 'Owner' },
      { visible: { css: '#row-sam select' }, label: 'No suggestion' },
      { text: 'Suggested' },
    ],
  }],
};

const OWNER_QA = {
  ...OWNERS,
  context: { where: ['Owners'], input: 'Requested by', result: 'Owner' },
  change: {
    caption: 'Owner now suggests a match',
    why: 'For items with no owner yet.',
    before: { input: 'sam-lee', cell: { css: '#row-sam select' }, note: 'Nobody offered' },
    now: { input: 'jane.doe', cell: { css: '#row-jane select' }, note: 'Not saved yet', chip: 'Suggested' },
  },
  cases: {
    why: 'Names are matched loosely.',
    rows: [{ name: 'One match', input: 'jane.doe', cell: { css: '#row-jane select' }, note: 'Pre-selected', setup: 'Jane Doe', expect: 'Jane Doe' }],
  },
  omitted: [{ criterion: 'Saving', reason: 'nothing is saved', how: 'pick an owner and Save', short: 'saving' }],
  scenes: [{ ...OWNERS.scenes[0], case: 'One match', why: 'The `jane.doe` row is suggested.' }],
};

test('record captures a still and each labelled box after its scene', async () => {
  const r = await run('record', OWNERS);
  assert.equal(r.status, 0, r.stderr);
  const [chapter] = JSON.parse(fs.readFileSync(path.join(r.out, 'chapters.json'), 'utf8'));
  assert.equal(chapter.still, 'still-01.png');
  assert.deepEqual(pngSize(path.join(r.out, 'still-01.png')), [1280, 800]);
  assert.deepEqual(chapter.boxes.map((b) => [b.label, b.width, b.height]), [['Owner', 220, 34], ['No suggestion', 220, 34]]);
  assert.ok(chapter.boxes[0].y < chapter.boxes[1].y, 'the first combobox is the one the check saw');
  assert.deepEqual(Object.keys(chapter).filter((k) => ['tag', 'time', 'frame'].includes(k)), []);
});

test('record crops each cell before the scene that first shows it', async () => {
  const r = await run('record', OWNER_QA);
  assert.equal(r.status, 0, r.stderr);
  for (const name of ['cell-before.png', 'cell-now.png', 'cell-case-1.png']) {
    assert.deepEqual(pngSize(path.join(r.out, name)), [220, 34], name);
  }
});

test('a cell off screen fails the rehearsal and names it', async () => {
  const far = structuredClone(OWNER_QA);
  far.cases.rows[0].cell = { css: '#far' };
  const r = await run('rehearse', far);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /cases row "One match" cell is off screen, so it can't be cropped/);
});

test('a cell that is not on the page fails the rehearsal and names it', async () => {
  const missing = structuredClone(OWNER_QA);
  missing.change.before.cell = { css: '#nowhere' };
  const r = await run('rehearse', missing);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /change\.before cell was not found on the page/);
});

test('record writes the story for assembly', async () => {
  const r = await run('record', OWNER_QA);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r.out, 'story.json'), 'utf8')), storyOf(OWNER_QA));
  assert.ok(!exists(r.out, 'omitted.json'));
});
