import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFixture, sessionWithCookie, VALID_COOKIE } from './fixture-app.mjs';

const RUN = new URL('./run.mjs', import.meta.url).pathname;
const ASSEMBLE = new URL('./assemble.mjs', import.meta.url).pathname;

const SCRIPT = {
  issue: 7,
  subject: 'Owner suggestions',
  mode: 'video',
  viewport: { width: 1280, height: 800 },
  context: { where: ['Owners', 'All rows'], input: 'Requested by', result: 'Owner' },
  change: {
    caption: 'Owner now suggests a match',
    why: 'For rows whose requester matches a user.',
    before: { input: 'jane.doe', cell: { css: '#row-sam select' }, note: 'Nobody offered' },
    now: { input: 'jane.doe', cell: { css: '#row-jane select' }, note: 'Not saved until you pick', chip: 'Suggested' },
  },
  cases: {
    why: 'Requesters are matched to user names.',
    tip: 'Suggestions show once the page has loaded.',
    rows: [
      { name: 'One match', input: 'jane.doe', cell: { css: '#row-jane select' }, note: 'Pre-selected', setup: 'A user named Jane Doe', expect: 'Jane Doe, pre-selected' },
      { name: 'No match', input: 'sam-lee', cell: { css: '#row-sam select' }, note: 'Pick by hand', setup: 'No user like Sam Lee', expect: 'Select user' },
      { name: 'Already set', input: 'ann.k', cell: { css: '#row-ann select' }, note: 'Unchanged', setup: 'Ann K as owner', expect: 'Ann K' },
    ],
  },
  regressions: [{ short: 'rows with an owner', text: 'Rows that already have an owner keep it.' }],
  omitted: [{ criterion: 'Saving', reason: 'the fixture saves nothing', how: 'pick an owner and Save', short: 'saving an owner' }],
  scenes: [
    {
      caption: 'One match is pre-selected',
      why: 'The `jane.doe` requester finds Jane Doe.',
      case: 'One match',
      start: '/owners',
      steps: [{ click: { css: '#row-jane .hint' } }],
      expect: [
        { visible: { text: 'jane.doe', exact: true }, label: 'Requested by' },
        { visible: { css: '#row-jane select' }, label: 'Suggested owner' },
        { text: 'Suggested' },
      ],
    },
    {
      caption: 'Pick an owner by hand',
      why: 'With no match the admin picks from the list.',
      case: 'No match',
      steps: [{ select: { css: '#row-sam select' }, value: 'Sam Lee' }],
      expect: [{ visible: { css: '#row-sam select' }, label: 'Picked owner' }],
    },
  ],
};

let app;
let work;

before(async () => {
  app = await startFixture();
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-qa-'));
});
after(() => app.close());

const node = (args) => new Promise((resolve) => {
  execFile(process.execPath, args, { timeout: 600000 }, (err, stdout, stderr) => resolve({ status: err ? err.code : 0, stdout, stderr }));
});

test('a QA script records and assembles into the full video', { timeout: 600000 }, async () => {
  const state = fs.mkdtempSync(path.join(work, 'state-'));
  fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ url: app.url, max_attachment_mb: 5 }));
  fs.writeFileSync(path.join(state, 'session.json'), JSON.stringify(sessionWithCookie(VALID_COOKIE)));
  const scriptFile = path.join(work, 'scenes.json');
  fs.writeFileSync(scriptFile, JSON.stringify(SCRIPT));
  const out = process.env.DEMO_PROOF_DIR || fs.mkdtempSync(path.join(work, 'out-'));

  const recorded = await node([RUN, 'record', scriptFile, state, out]);
  assert.equal(recorded.status, 0, recorded.stderr);
  const assembled = await node([ASSEMBLE, out, '--subject', SCRIPT.subject, '--branch', 'feat/owners', '--sha', 'abc1234',
    '--limit-mb', '5', '--state', state]);
  assert.equal(assembled.status, 0, assembled.stderr);

  const titles = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', path.join(out, 'demo.mp4')]).toString())
    .chapters.map((c) => c.tags.title);
  assert.deepEqual(titles, ['What changed', 'Step 1: One match is pre-selected', 'Step 2: Pick an owner by hand', 'Next: test it on staging']);
  const comment = fs.readFileSync(path.join(out, 'comment.txt'), 'utf8');
  assert.match(comment, /\| A\. One match \|/);
  assert.match(comment, /\| C\. Already set \| @ann\.k@ \| Ann K as owner \| Ann K \| not filmed \|/);
  assert.match(comment, /h3\. Check nothing else changed/);
  assert.ok(fs.existsSync(path.join(out, 'screens.png')));
  assert.ok(fs.existsSync(path.join(out, 'sheet.png')));
});
