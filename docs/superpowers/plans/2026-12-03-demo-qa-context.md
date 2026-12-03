# `/demo` QA Context Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/demo` produces a video a QA engineer can test from: opening screens for what changed and the
cases, zoom marks and pointer cues in each step, a closing card, and a comment with a staging table, a
test-by-hand list and a regression list.

**Architecture:** `run.mjs` records as today and also captures, in the time assemble already cuts out,
a still per scene, the box of each labelled check and each cell crop; it writes `story.json` (the
script's QA fields) next to `chapters.json`. `assemble.mjs` now renders every overlay with Playwright
(it needs the final chapter times for the closing card), builds one clip per beat with ffmpeg, joins
them with cross-fades and fits the result to the size limit as before. Pure logic lives in new
modules: `storyboard.mjs` (beats, timing, shot grouping), `screens.mjs` (theme and HTML),
`comment.mjs` (Textile or Markdown), `clips.mjs` (ffmpeg primitives).

**Tech Stack:** Node 18+ ESM, Playwright 1.61.1 (Chromium), ffmpeg/ffprobe, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-03-demo-qa-context-design.md`

**Visual source:** the prototype generator `build11.py` and its output video, kept outside this repo
(the session handoff has the path). Port its CSS and ffmpeg filters; never copy its text or data.

## Global Constraints

- Public repo: no company, product, ticket, person or colour from a real product in any file, test,
  fixture or commit. Fixture names are generic (`jane.doe`, "Owner").
- No em dashes. Short sentences. Commit messages are imperative with no AI attribution.
- Runtime: Node 18+, ffmpeg, Playwright 1.61.1 Chromium. No Python, no system Chrome.
- Legibility floor, measured at full size: stage text 22px or larger, band text 16px or larger. No
  exemptions: the case letter and mark numbers are sized to meet it.
- Word budget 3.5 words per second; a case note is 4 words or fewer.
- Neutral theme: frame `#1E2433`, ink `#151A26`, accent `#3B5BDB`, accent_ink `#2F4AC0`, soft
  `#EEF2FF`, soft_line `#C7D2FE`, bar_on `#8DA2FB`, font `-apple-system, BlinkMacSystemFont, "Segoe
  UI", system-ui, sans-serif`, mono `ui-monospace, Menlo, monospace`, font_css `""`. No background glow.
- Marks and pointer cues: yellow `#F8B437`, mark ink `#2B2105`. Red `#B12424` and green `#1E7A4C`
  only on the Before and Now labels.
- Cases are lettered A, B, C... in `cases.rows` order, on neutral tags, the same letters in the band,
  the cases screen and the comment.
- The location path is plain grey (`#666666`), never link-styled.
- Timing (seconds): 30 fps; cross-fade within a screen 0.5; card to scene dip through a blank stage
  0.8 with joins of 0.3; step to step, caption out and in over a held picture 0.6 with joins of 0.25;
  every join at least 0.1 and on the frame grid, xfade offset minus 0.001.
- ffmpeg: holds of a zoom go inside the zoompan expression (`d = n + a + b`); `tpad` after `zoompan`
  does not pad.
- Never edit the installed plugin copies under `~/.claude*/plugins/`.

## Review Focus

1. A labelled locator that matches several elements: the mark must sit on the element the check saw
   (`.first()`, `run.mjs:102`). Test in Task 7.
2. Long text: a 60-character caption, a `why` that wraps, a long case name. Nothing may overflow its
   box. Test in Task 5.
3. HTML-special characters (`<`, `&`, `"`) in any caption, note or label. Test in Task 5.
4. Pipes and backticks inside comment table cells, in both formats. Test in Task 2.
5. A theme `font_css` URL that does not load: rendering must finish with the fallback font. Test in
   Task 5.

---

### Task 1: Scene-script QA fields

**Files:**
- Modify: `skills/demo/scripts/lib.mjs` (`expectError` :212, `validateScript` :225, add `storyOf`,
  `cellCaptures`)
- Test: `skills/demo/scripts/lib.test.mjs`

**Interfaces:**
- Produces:
  - `validateScript(script) -> string[]` accepting `context`, `change`, `cases`, `regressions`,
    `omitted[].how/short`, `scenes[].why/case`, `expect[].label`.
  - `storyOf(script) -> Story`:
    ```
    { issue, subject, viewport,
      context: { where: string[], input: string, result: string } | null,
      change: { caption, why, before: { input, cell: 'cell-before.png', note },
                now: { input, cell: 'cell-now.png', note, chip } } | null,
      cases: { why, tip: string|null,
               rows: [{ letter, name, input, cell: 'cell-case-<n>.png'|null, note, setup, expect, scenes: number[] }] } | null,
      uncased: number[],              // 1-based scenes with no case; [] when there are no cases
      regressions: [{ short, text }], // [] when absent
      omitted: [{ criterion, reason, how?, short? }] }
    ```
  - `cellCaptures(script) -> Map<number, { file, what, locator }[]>`, keyed by 0-based scene index.
    `what` names the field for errors: `change.before cell`, `change.now cell`, `cases row "<name>" cell`.

- [ ] **Step 1: Set up the clone and record the baseline**

Run: `npm install --no-audit --no-fund && npx playwright install chromium && node --test skills/demo/scripts/*.test.mjs 2>&1 | tail -n 8`
Expected: `# fail 0`. Note the pass count.

- [ ] **Step 2: Write the failing tests**

Add a `QA_SCRIPT` constant: `SCRIPT` plus `context { where: ['Items', 'Open'], input: 'Requested by',
result: 'Owner' }`, a full `change`, three `cases.rows` ("One match", "Two matches", "No match"), two
`regressions`, an `omitted` entry with `how` and `short`, four scenes where scene 1 and 2 have `case:
'One match'`, scene 3 `case: 'Two matches'`, scene 4 no case. Scene 1 has exactly two checks, the
first a `visible` check with a `label`.

```js
test('validateScript accepts a script with every QA field', () => {
  assert.deepEqual(validateScript(QA_SCRIPT), []);
});

test('validateScript names each QA field problem', () => {
  const broken = structuredClone(QA_SCRIPT);
  delete broken.context;
  broken.change.now.chip = '';
  broken.cases.rows[1].name = 'One match';
  broken.cases.rows[2].note = 'far more than four words';
  broken.regressions[0].text = '';
  delete broken.omitted[0].short;
  broken.scenes[3].case = 'Nobody';
  broken.scenes[0].expect.push({ text: 'x', label: 'Here' });
  assert.deepEqual(validateScript(broken), [
    'context is required with change or cases',
    'change.now needs a chip',
    'cases row 2: name is used twice',
    'cases row 3: note is 4 words or fewer',
    'regressions 1: short and text are both required',
    'omitted 1: how and short go together',
    'scene 1 expect 3: label goes on a visible check',
    'scene 4: case "Nobody" is not a cases row',
  ]);
});

test('storyOf letters the cases and lists the scenes that show them', () => {
  const story = storyOf(QA_SCRIPT);
  assert.deepEqual(story.cases.rows.map((r) => [r.letter, r.scenes, r.cell]),
    [['A', [1, 2], 'cell-case-1.png'], ['B', [3], 'cell-case-2.png'], ['C', [], 'cell-case-3.png']]);
  assert.deepEqual(story.uncased, [4]);
  assert.equal(story.change.before.cell, 'cell-before.png');
});

test('cellCaptures crops each cell before the first scene that shows it', () => {
  const plan = cellCaptures(QA_SCRIPT);
  assert.deepEqual([...plan.keys()], [0, 2]);
  assert.deepEqual(plan.get(0).map((c) => c.file), ['cell-before.png', 'cell-now.png', 'cell-case-1.png', 'cell-case-3.png']);
  assert.deepEqual(plan.get(2).map((c) => c.what), ['cases row "Two matches" cell']);
});
```

Also keep `validateScript accepts the documented sample` passing: every new field is optional.

- [ ] **Step 3: Run the tests to see them fail**

Run: `node --test skills/demo/scripts/lib.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: the four new tests fail (`storyOf` is not exported).

- [ ] **Step 4: Implement**

In `expectError`, ignore the `label` key when counting kinds, and reject a non-empty `label` on any
kind but `visible`. Other messages, used verbatim: `context needs where (a list of strings), input and
result`; `change needs caption, why, before and now`; `change.before needs input, cell and note`
(same for `change.now`); `cases needs why and at least one row`; `cases row N: name, input, note, setup
and expect are required`; a cell's locator problem is reported as `<what>: <locatorError>`. Word count
splits on whitespace.

- [ ] **Step 5: Run the tests to see them pass**

Run: `node --test skills/demo/scripts/lib.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add skills/demo/scripts/lib.mjs skills/demo/scripts/lib.test.mjs
git commit -m "Validate the scene script's QA fields and derive the story"
```

---

### Task 2: The comment, in Textile or Markdown

**Files:**
- Create: `skills/demo/scripts/comment.mjs`
- Modify: `skills/demo/scripts/lib.mjs` (delete `REPLY_LINE` :8 and `renderComment` :30)
- Test: `skills/demo/scripts/comment.test.mjs` (move the five `renderComment` tests out of
  `lib.test.mjs` and update them)

**Interfaces:**
- Consumes: `Story` (Task 1), `formatTime` from `lib.mjs`.
- Produces: `renderComment({ subject, branch, sha, dirty, chapters, story, format = 'textile' }) -> string`,
  where `chapters` is `{ start: number|null, title: string, scene?: number, part?: number }[]`.

- [ ] **Step 1: Write the failing tests**

```js
test('renderComment in Textile matches the frozen shape', () => {
  assert.equal(renderComment({ ...IDENTITY, chapters: CHAPTERS, story: STORY }), [
    'Demo of Owner suggestions, recorded on feat/x at abc1234.',
    '',
    'h3. In the video',
    '',
    '0:00 What changed\n0:15 Step 1: Owner is pre-selected\n0:40 Next: test it on staging',
    '',
    'h3. Try it on staging',
    '',
    'Items > Open.',
    '',
    '|_. Case |_. Requested by |_. Set up |_. Owner should show |_. In the video |',
    '| A. One match | @jane.doe@ | A user named Jane Doe | Jane Doe, pre-selected | 0:15 |',
    '| B. No match | @zed@ | Nothing | Select user | not filmed |',
    '',
    'Suggestions load a moment after the page opens.',
    '',
    'h3. Test by hand (not in the video)',
    '',
    '* Saving: pick a user and Save. The row keeps the owner.',
    '* Bulk edit (needs the search index)',
    '',
    'h3. Check nothing else changed',
    '',
    '* Closed items still show no suggestion.',
    '',
    'Something wrong? Reply with the video time, for example "at 0:15, step 1 looks wrong".',
    '',
  ].join('\n'));
});

test('renderComment in Markdown uses headings, a pipe table and backticks', () => {
  const body = renderComment({ ...IDENTITY, chapters: CHAPTERS, story: STORY, format: 'markdown' });
  assert.match(body, /\n### Try it on staging\n/);
  assert.match(body, /\n\| Case \| Requested by \| Set up \| Owner should show \| In the video \|\n\|---\|---\|---\|---\|---\|\n/);
  assert.match(body, /\| A\. One match \| `jane\.doe` \|/);
});

test('renderComment escapes pipes in table cells', () => {
  // setup 'A | B' -> Textile 'A &#124; B', Markdown 'A \| B'
});

test('renderComment times a case by its part when the video is split', () => {
  // case first shown in scene 3, chapter { scene: 3, part: 2, start: 12 } -> cell 'Part 2, 0:12'
});

test('renderComment without QA fields keeps the chapter list and the reply line', () => {
  // story with every field null or [] -> header, 'h3. In the video', chapter lines, reply line only
});
```

Keep and update the existing tests for a dirty tree, screenshots numbering (`1. First`, heading
`In the screenshots`, reply line `Something wrong? Reply with the step number and what you saw.`) and
parts (`Part 1` and `Part 2` blocks).

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test skills/demo/scripts/comment.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: fail, `comment.mjs` does not exist.

- [ ] **Step 3: Implement `renderComment` in `comment.mjs`**

Sections appear only when they have content. Test-by-hand lines are `<criterion>: <how>` or, without
`how`, `<criterion> (<reason>)`. A case's time column is its first scene's chapter start, prefixed
`Part P, ` when chapters carry parts; `not filmed` when it has no scene. The reply example names the
last step chapter. Update the imports in `lib.test.mjs`.

- [ ] **Step 4: Run the tests to see them pass**

Run: `node --test skills/demo/scripts/comment.test.mjs skills/demo/scripts/lib.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add skills/demo/scripts/comment.mjs skills/demo/scripts/comment.test.mjs skills/demo/scripts/lib.mjs skills/demo/scripts/lib.test.mjs
git commit -m "Write the demo comment for QA, in Textile or Markdown"
```

---

### Task 3: Storyboard: cases, reading time and zoom shots

**Files:**
- Create: `skills/demo/scripts/storyboard.mjs`
- Test: `skills/demo/scripts/storyboard.test.mjs`

**Interfaces:**
- Produces:
  - `numberWord(n) -> string`: `one`..`ten`, else digits.
  - `appearsIn(scenes: number[]) -> string`
  - `uncasedLine(scenes: number[]) -> string|null`
  - `wordCount(text) -> number`
  - `readSeconds(words) -> number`: `max(2.5, words / 3.5)`, rounded up to the 30 fps grid.
  - `shotSeconds(words) -> number`: `max(2.5, 1 + words / 3.5)`, same rounding (one extra second to
    find the boxes).
  - `casePages(rows) -> rows[][]`: 5 rows per page.
  - `groupShots(boxes, viewport) -> Shot[]`, `Shot = { window: { x, y, width, height }, marks: [{ label, x, y, width, height, n: number|null }] }`.
  - `FULL(viewport) -> { x: 0, y: 0, width, height }`

- [ ] **Step 1: Write the failing tests**

```js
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

test('reading time follows the word budget with a floor', () => {
  assert.equal(readSeconds(4), 2.5);
  assert.equal(readSeconds(33), Math.ceil((33 / 3.5) * 30) / 30);
  assert.equal(shotSeconds(8), Math.ceil((1 + 8 / 3.5) * 30) / 30);
});

const VIEW = { width: 1440, height: 900 };

test('boxes that fit half the stage share one shot', () => {
  const [shot] = groupShots([box(747, 632, 134, 34), box(1154, 622, 216, 54)], VIEW);
  assert.deepEqual([shot.window.width, shot.window.height], [720, 450]);
  assert.deepEqual(shot.marks.map((m) => m.n), [1, 2]); // centres 448px apart, more than 720 / 4
});

test('close boxes are not numbered', () => {
  const [shot] = groupShots([box(1160, 676, 216, 40), box(1160, 760, 216, 40)], VIEW);
  assert.deepEqual(shot.marks.map((m) => m.n), [null, null]);
});

test('a box that does not fit starts the next shot', () => {
  const shots = groupShots([box(747, 632, 134, 34), box(1154, 622, 216, 54), box(118, 630, 38, 38)], VIEW);
  assert.deepEqual(shots.map((s) => s.marks.length), [2, 1]);
});

test('a window stays inside the stage', () => {
  const [shot] = groupShots([box(1400, 860, 30, 30)], VIEW);
  assert.deepEqual([shot.window.x, shot.window.y], [720, 450]);
});

test('a box bigger than half the stage gets a window just big enough', () => {
  const [shot] = groupShots([box(100, 100, 900, 200)], VIEW);
  assert.ok(shot.window.width >= 948 && shot.window.width <= 1440);
  assert.equal(Math.round(shot.window.width / shot.window.height * 100), 160);
});
```

(`box(x, y, w, h)` returns `{ label: 'L', x, y, width: w, height: h }`.)

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test skills/demo/scripts/storyboard.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: fail, module missing.

- [ ] **Step 3: Implement**

`groupShots`: walk the boxes in check order. A box joins the current shot when the union of the
shot's boxes, plus a 24px margin on every side, fits a window of half the stage (same aspect as the
stage); otherwise it starts a new shot. Centre the window on the union and clamp it inside the stage. A
single box that cannot fit gets the smallest stage-shaped window holding it plus the margin, capped at
the full stage. Number a shot's marks 1..n in check order only when it has more than one mark and its
centres span more than a quarter of the window width.

- [ ] **Step 4: Run the tests to see them pass**

Run: `node --test skills/demo/scripts/storyboard.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add skills/demo/scripts/storyboard.mjs skills/demo/scripts/storyboard.test.mjs
git commit -m "Group zoom marks into shots and time each beat by its words"
```

---

### Task 4: Storyboard: the beats of the video

**Files:**
- Modify: `skills/demo/scripts/storyboard.mjs`, and move `splitPoint` from `assemble.mjs:103` here
  unchanged.
- Test: `skills/demo/scripts/storyboard.test.mjs`

**Interfaces:**
- Consumes: Task 1 `Story`; Task 3 helpers; scene chapters as `run.mjs` writes them (Task 7):
  `{ scene, caption, why, case, start, end, still, boxes }`.
- Produces:
  - `bandGroups({ story, steps }) -> { name, count }[]`: `What changed` (1 for `change`, 1 per cases
    page; omitted when 0), `Demo` (`steps`), `Next` (1).
  - `buildTimeline({ chapters, story, viewport, steps, opening = true, closing = true }) -> { groups, beats, joins }`.
    `joins.length === beats.length - 1`. Beats:
    ```
    { kind: 'screen', screen: 'change', showNow: boolean, band, seconds, chapter: 'What changed' }
    { kind: 'screen', screen: 'cases', page: number, band, seconds, chapter: 'What changed' }
    { kind: 'screen', screen: 'blank', band, seconds }
    { kind: 'held', scene: number, band, seconds }   // the previous scene's still, caption empty
    { kind: 'scene', scene: number, band, shots: Shot[], parts: Part[], joins: number[], chapter: 'Step <n>: <caption>' }
    { kind: 'screen', screen: 'closing', band, seconds, chapter: 'Next: test it on staging' }
    Part = { kind: 'footage', start, end }
         | { kind: 'move', from: Rect, to: Rect, seconds, padStart, padEnd }
         | { kind: 'shot', shot: number, seconds }
    Band = { group: number, segment: number, caption: string, why: string, step: string, tag: { letter, name } | null }
    ```
  - `placeBeats(durations: number[], joins: number[]) -> { starts: number[], total: number }`.

Pinned values:
- Change screen: before beat `readSeconds(words of change.caption + change.why + before.note)`, then a
  0.5 cross-fade to the both beat, `readSeconds(words of now.chip + now.note)`.
- Cases pages: `readSeconds(words of caption + cases.why + that page's notes)`, 0.5 between pages.
  Caption `"<Number word> cases to test"` (`"One case to test"` for one).
- Change to cases: a blank beat of 0.6 with joins of 0.25. Opening to step 1, and last step to
  closing: a blank beat of 0.8 carrying the next band, joins 0.3. Between steps: a `held` beat of 0.6
  with joins 0.25, band of the next step with an empty caption.
- Scene parts: footage; per shot k a move (0.8 for k = 0, else 0.7; `padStart` 0 for k = 0, else 0.3;
  `padEnd` 0.35; join before it 0.1 for k = 0, else 0.3), then the shot hold
  (`shotSeconds(label words) + 0.65`, join 0.35); then a move back to `FULL` (0.8, `padStart` 0.3,
  `padEnd` 0.2, join 0.3). No boxes: footage only.
- Step band: `step: "Step <n> of <steps>"`, `caption`, `why` (or `''`), `tag` from the case row.
  Closing band: caption `Next: test it on staging`, why `The ticket comment under this video has the
  details.`. Closing seconds `readSeconds(words of caption + why + the row titles)`.
- `opening: false` drops the screens and the blank before step 1; `closing: false` drops the closing.

- [ ] **Step 1: Write the failing tests**

```js
test('a full timeline orders opening, steps and closing', () => {
  const { beats, joins } = buildTimeline({ chapters: TWO_SCENES, story: FULL_STORY, viewport: VIEW, steps: 2 });
  assert.deepEqual(beats.map((b) => b.screen ? `${b.kind}:${b.screen}` : b.kind), [
    'screen:change', 'screen:change', 'screen:blank', 'screen:cases', 'screen:blank',
    'scene', 'held', 'scene', 'screen:blank', 'screen:closing']);
  assert.deepEqual(joins, [0.5, 0.25, 0.25, 0.3, 0.3, 0.25, 0.25, 0.3, 0.3]);
});

test('a scene with two shots zooms in, holds, moves, holds and zooms out', () => {
  const scene = buildTimeline({ chapters: TWO_SCENES, story: FULL_STORY, viewport: VIEW, steps: 2 })
    .beats.find((b) => b.kind === 'scene' && b.scene === 1);
  assert.deepEqual(scene.parts.map((p) => p.kind), ['footage', 'move', 'shot', 'move', 'shot', 'move']);
  assert.deepEqual(scene.joins, [0.1, 0.35, 0.3, 0.35, 0.3]);
});

test('without change or cases the video starts on step 1', () => {
  const { beats } = buildTimeline({ chapters: TWO_SCENES, story: EMPTY_STORY, viewport: VIEW, steps: 2 });
  assert.equal(beats[0].kind, 'scene');
});

test('six cases page onto two screens', () => { /* two 'screen:cases' beats, pages 0 and 1 */ });

test('bandGroups counts one segment per screen and per step', () => {
  assert.deepEqual(bandGroups({ story: SIX_CASES_STORY, steps: 3 }),
    [{ name: 'What changed', count: 3 }, { name: 'Demo', count: 3 }, { name: 'Next', count: 1 }]);
});

test('placeBeats overlaps each join', () => {
  assert.deepEqual(placeBeats([2, 3, 4], [0.5, 0.3]), { starts: [0, 1.5, 4.2], total: 8.2 });
});

test('parts keep the global step numbers', () => {
  // buildTimeline({ chapters: [scene 3 only], steps: 4, opening: false }) -> band.step 'Step 3 of 4'
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test skills/demo/scripts/storyboard.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: the new tests fail.

- [ ] **Step 3: Implement `bandGroups`, `buildTimeline`, `placeBeats` and move `splitPoint`**

- [ ] **Step 4: Run the tests to see them pass**

Run: `node --test skills/demo/scripts/storyboard.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add skills/demo/scripts/storyboard.mjs skills/demo/scripts/storyboard.test.mjs
git commit -m "Lay out the QA video as timed beats"
```

---

### Task 5: Theme and screens

**Files:**
- Create: `skills/demo/scripts/screens.mjs`
- Modify: `skills/demo/scripts/lib.mjs` (`FRAME.caption` 124 to 160 at :82; delete `PROGRESS`,
  `barGeometry`, `frameHtml` and their tests)
- Test: `skills/demo/scripts/screens.test.mjs`

**Interfaces:**
- Consumes: `Story`, `Band`, `Shot`, `groups`, `appearsIn`, `uncasedLine`, `casePages`, `frameSize`.
- Produces:
  - `NEUTRAL_THEME`, `MARK = { fill: '#F8B437', ink: '#2B2105' }`
  - `resolveTheme(theme = {}) -> { theme, errors: string[] }`
  - `bandHtml({ groups, band, issue }) -> string` (a fragment)
  - `changeHtml({ story, showNow, images }) -> string`, `casesHtml({ story, page, images }) -> string`,
    `closingHtml({ story, example: { time, step } | null }) -> string` (stage fragments; `images` maps a
    file name to a data URI)
  - `pageHtml({ theme, viewport, stage, band, groups, issue }) -> string`: a full frame, stage at
    (40, 40), band 18px below the stage; `stage: null` leaves a transparent hole for footage.
  - `shotHtml({ theme, viewport, still, shot }) -> string`: stage-sized, the still zoomed to
    `shot.window`, blurred and dimmed (`blur(3px) brightness(.42) saturate(.7)`) outside the boxes,
    a 3px yellow ring 8px outside each box, labels beside the boxes, all visible at once.
  - `renderStill(page, html, file, { width, height }) -> Promise<void>`: throws an Error listing
    `legibilityProblems` before any screenshot.
  - `legibilityProblems(page) -> Promise<string[]>`

- [ ] **Step 1: Write the failing tests**

```js
test('resolveTheme fills missing keys from the neutral theme', () => {
  const { theme, errors } = resolveTheme({ accent: '#AA3300' });
  assert.deepEqual(errors, []);
  assert.equal(theme.accent, '#AA3300');
  assert.equal(theme.frame, '#1E2433');
});

test('resolveTheme names each bad value', () => {
  assert.deepEqual(resolveTheme({ frame: 'blue', font_css: 'http://x', glow: '#000000' }).errors, [
    'theme.frame must be a #rrggbb colour', 'theme.font_css must be an https URL', 'theme.glow is not a theme key']);
});

test('renderStill refuses stage text under 22px and band text under 16px', async () => {
  // a stage <p style="font-size:18px">Small</p> -> rejects /"Small" is 18px; the stage needs 22px/
});

test('an unstyled page fails the legibility check', async () => {
  // '<div class="stage"><p>Plain</p></div>' with no stylesheet -> rejects /16px/
});

test('every screen renders at the frame size with the neutral theme', async () => {
  // render change (both states), a cases page, closing, a step band with a tag, and a shot with three
  // numbered marks; full frames are frameSize(viewport), the shot is the viewport size; none throws.
});

test('long captions, notes and case names stay inside their boxes', async () => {
  // a 60-character caption, a two-line why, a 30-character case name -> no problem reported;
  // legibilityProblems also reports any .cap, .why, .tag or .label whose scrollWidth > clientWidth.
});

test('text is escaped', () => {
  assert.match(bandHtml({ groups: G, band: { ...BAND, caption: '<b> & "q"' }, issue: 1 }), /&lt;b&gt; &amp; &quot;q&quot;/);
});

test('numbered marks show their number, unnumbered ones do not', () => {
  // count of 'class="num"' is 2 for a shot with n [1, 2], 0 for n [null]
});

test('a font stylesheet that will not load falls back and still renders', async () => {
  // theme.font_css 'https://127.0.0.1:9/fonts.css' -> renderStill resolves within 10 s
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test skills/demo/scripts/screens.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: fail, module missing.

- [ ] **Step 3: Implement**

Port `build11.py`'s `CSS` and `CSS_OPEN` rules for `.band`, `.groups`, `.cap`, `.why`, `.tag`,
`.where`, `.ra`/`.rb` rows, `.when`, `.mk` (the yellow box on Now's cell), `.chip`, `.say`, `.aside`,
`.next`, `.ask`, `.ring`, `.label`, `.num`, with theme tokens as CSS variables. Raise the sizes the floor forbids: band `.tag .lt` 16px, stage
`.tag.light .lt` 22px in a 30px box, `.num` 22px in a 34px circle, header rows 22px. Images are data
URIs (a `setContent` page cannot load `file://`). Wait for `document.fonts.ready` with a 5 s cap.
Label side is chosen in the page after layout: left of the box if it fits the stage, else right, else
above, else below. A `.say` note's grey second line on the cases screen is `appearsIn(row.scenes)`;
the line under the rows is `uncasedLine(story.uncased)`. Closing rows: `Set up the <number word>
cases` with `The ticket comment has one row each`; `Test what the video skips` with the `omitted`
shorts joined by `, `; `Check nothing else changed` with the `regressions` shorts; a row with nothing
behind it drops out and the rest renumber. Ask line: `Something wrong? Reply with the video time, for
example "at <time>, step <n> looks wrong".`

- [ ] **Step 4: Run the tests to see them pass**

Run: `node --test skills/demo/scripts/screens.test.mjs skills/demo/scripts/lib.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add skills/demo/scripts/screens.mjs skills/demo/scripts/screens.test.mjs skills/demo/scripts/lib.mjs skills/demo/scripts/lib.test.mjs
git commit -m "Render the QA screens, band and zoom shots from a theme"
```

---

### Task 6: Pointer cues in the page

**Files:**
- Modify: `skills/demo/scripts/overlay.js` (:28-39), `skills/demo/scripts/run.mjs` (`runScene` :120-149)
- Test: `skills/demo/scripts/run.test.mjs`

**Interfaces:**
- Produces: `window.__demo.hideHalo()`, `window.__demo.showHalo()`; elements `[data-demo-halo]` and
  `[data-demo-ripple]`; `state.haloHidden` so a page loaded mid-scene keeps the setting.

Values: halo 40px circle centred on the pointer tip, fill `rgba(248,180,55,.13)`, 3px ring
`rgba(248,180,55,.92)`. Ripple: 4px `#F8B437` ring whose radius grows from 18 to 36px over 0.45 s
while fading out, removed after 0.5 s. When filmed, `runScene` calls `showHalo` before the first step
and `hideHalo` once the checks pass, before the hold.

- [ ] **Step 1: Write the failing tests**

```js
test('a filmed scene shows the halo while it runs and hides it once its checks pass', async () => {
  const r = await run('record', { ...SCRIPT, scenes: [
    { caption: 'Click', start: '/items', steps: [{ click: { role: 'button', name: 'Hide closed' } }],
      expect: [{ visible: { css: '[data-demo-halo]' } }] },
    { caption: 'Hold', expect: [{ hidden: { css: '[data-demo-halo]' } }] },
  ] });
  assert.equal(r.status, 0, r.stderr);
});

test('a click draws a 4px yellow ring that starts at 18px radius', async () => {
  // chromium page with overlay.js as an init script, mouse.down() -> [data-demo-ripple] computed
  // border-top-width '4px', border colour rgb(248, 180, 55), width 72px with an initial scale of 0.5
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test --test-name-pattern="halo|ring" skills/demo/scripts/run.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: both fail.

- [ ] **Step 3: Implement the halo, the ripple and the two calls in `runScene`**

- [ ] **Step 4: Run the whole run suite**

Run: `node --test skills/demo/scripts/run.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: `# fail 0` (`a filmed click shows the cursor` still passes).

- [ ] **Step 5: Commit**

```bash
git add skills/demo/scripts/overlay.js skills/demo/scripts/run.mjs skills/demo/scripts/run.test.mjs
git commit -m "Draw a halo and a larger click ring around the filmed pointer"
```

---

### Task 7: Captures during recording

**Files:**
- Modify: `skills/demo/scripts/run.mjs` (`OUTPUTS` :16, `runScene` :120, `main` :163-268,
  `writeChapters` :303; delete `renderFrames` :288, `sceneTag` :276, `elapsedSeconds` if unused)
- Modify: `skills/demo/scripts/fixture-app.mjs` (add `/owners`)
- Test: `skills/demo/scripts/run.test.mjs`

**Interfaces:**
- Consumes: `storyOf`, `cellCaptures` (Task 1).
- Produces, in the out dir: `story.json` (`storyOf(script)`, every mode; replaces `omitted.json`),
  `still-NN.png` (viewport size), `cell-*.png`, and `chapters.json` entries
  `{ scene, caption, why, case, criterion, start, end, expect, still, boxes: [{ label, x, y, width, height }] }`
  (no `tag`, `time` or `frame`).

Capture rules: in `record` and `rehearse`, before a scene's `ctx.ready()` crop that scene's cells
(`page.screenshot({ clip })` of the locator's `.first()` box); after the scene's end mark (`run.mjs:220`)
write the still and the labelled boxes (`.first()`, rounded). Both screenshots pass `style:
'[data-demo-cursor],[data-demo-halo],[data-demo-ripple]{display:none!important}'`. Never scroll: a box
outside the viewport throws `SceneFailure(1, '<what> is off screen, so it can't be cropped')`, where a
box's `what` is `the box for label "<label>"`. `screenshots` mode makes no captures.

`/owners` page: a table with columns `Requested by` and `Owner`, rows `jane.doe` (a `<select>` showing
`Jane Doe` with a `Suggested` hint), `sam-lee` (`Select user`), `ann.k` (`Ann K`), and
`<p id="far" style="margin-top:2000px">Far</p>` below it.

- [ ] **Step 1: Write the failing tests**

```js
test('record captures a still and each labelled box after its scene', async () => {
  // scene 1 on /owners: expect [{ visible: { role: 'combobox' }, label: 'Owner' }]
  // -> chapters[0].still 'still-01.png' at 1280x800; boxes[0] is the FIRST combobox's box
  //    (y less than the second row's), label 'Owner'                      (Review Focus 1)
});

test('record crops each cell before the scene that first shows it', async () => {
  // change and cases cells on /owners -> cell-before.png, cell-now.png, cell-case-1.png exist and
  // each PNG's size equals its locator's box
});

test('a cell off screen fails the rehearsal and names it', async () => {
  // a cases row whose cell is { css: '#far' } -> status 1,
  // stderr /cases row "One match" cell is off screen, so it can't be cropped/
});

test('record writes the story for assembly', async () => {
  // story.json deepEquals storyOf(script); omitted.json is not written
});
```

Delete the tests whose subject moves to assemble or goes away: `record numbers each caption and shows
its chapter time`, `record renders a caption frame per scene around the viewport`, `the current step
fills its progress segment as the scene plays`, `screenshots number each caption`, and replace `record
passes the omitted criteria on to assembly` with the story test.

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test skills/demo/scripts/run.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: the four new tests fail.

- [ ] **Step 3: Implement the captures, `story.json`, the new chapter fields and `/owners`**

- [ ] **Step 4: Run the run and session suites**

Run: `node --test skills/demo/scripts/run.test.mjs skills/demo/scripts/session.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: `# fail 0`, including `chapter times line up with the video`.

- [ ] **Step 5: Commit**

```bash
git add skills/demo/scripts/run.mjs skills/demo/scripts/run.test.mjs skills/demo/scripts/fixture-app.mjs
git commit -m "Capture stills, mark boxes and cell crops between scenes"
```

---

### Task 8: Clips and assembly

**Files:**
- Create: `skills/demo/scripts/clips.mjs`
- Modify: `skills/demo/scripts/assemble.mjs` (delete `framePad`, `progressFills`, `joinSegments`,
  `contactSheet`; rewrite `encode`, `assembleVideo`, `main`)
- Test: `skills/demo/scripts/assemble.test.mjs` (rewrite the fixtures; keep the behaviours)

**Interfaces:**
- Consumes: Tasks 2 to 5.
- Produces:
  - `clips.mjs`: `FPS = 30`; `frameSeconds(file) -> number` (packet count / 30);
    `stillClip(png, seconds, out)`; `footageClip(raw, start, end, out)`;
    `moveClip(png, from, to, viewport, { seconds, padStart, padEnd }, out)` (scale x3 lanczos, then
    zoompan with smoothstep easing); `overlayBand(bandPng, stageClip, out)`;
    `xfadeChain(clips, joins, out) -> number`. Intermediates encode at crf 20, preset medium, yuv420p.
  - `assemble.mjs` CLI: `<out-dir> --subject --branch --sha --limit-mb [--dirty] [--parts 2] [--state <dir>]`.
    `--state` reads `theme` and `text_format` (`textile` default) from `settings.json`. Writes
    `demo.mp4` (or `demo-1.mp4`, `demo-2.mp4`), `demo-chapters.json` (`{ title, start, end, scene?, part? }[]`),
    `sheet.png` (each step's still under its band), `screens.png` (every rendered still: screens,
    shot holds, closing card; tiled 3 wide at 640px), `comment.txt`; prints `comment:` and `attach:`.

Flow per part: `buildTimeline`; render each beat's PNG with `renderStill` into `.render/`; build
each scene as stage parts joined by `xfadeChain` then `overlayBand`; build the other beats as still
clips; measure every clip with `frameSeconds`; `placeBeats` for chapter starts; render the closing
card last with the real example time; chain everything into `.clips/all.mp4`; then the existing fit
loop (`CRF` 28, then `planEncode` bitrates) encodes `all.mp4` with the FFMETADATA chapters. With
`--parts 2`, `splitPoint` picks the step boundary; part 1 has the opening and no closing, part 2 the
reverse. `screenshots` mode renders a `Demo`-only band per scene onto `scene-NN.png` as `demo-NN.png`.
A missing `story.json` exits 2: `No story.json in <dir>. Record again with this version of run.mjs.`
A theme with `resolveTheme` errors exits 2 and prints them, before any rendering.
`.render/` and `.clips/` are removed at the end.

- [ ] **Step 1: Write the failing tests**

Fixture `qaDir()`: `raw.webm` from `testsrc2` (640x400, 12 s), two scene chapters with `still-01.png`
and `still-02.png` (lavfi colour frames), one box on scene 1, a full `story.json` with cell PNGs.

```js
test('video mode has an opening, the steps and a closing, with a chapter each', async () => {
  // ffprobe chapter titles ['What changed', 'Step 1: Open the list', 'Step 2: Edit two rows',
  // 'Next: test it on staging']; demo-chapters.json starts within 0.05 s of ffprobe's
});

test('without QA fields the video is the steps and a closing card', async () => {
  // titles ['Step 1: Open the list', 'Step 2: Edit two rows', 'Next: test it on staging']
});

test('the band takes the theme colour from settings', async () => {
  // --state with settings { theme: { frame: '#AA0000' } } -> pixel at the band's left edge, 1 s in,
  // is red-dominant; without --state it is close to #1E2433
});

test('the comment follows text_format', async () => {
  // default -> comment.txt contains 'h3. In the video'; settings text_format 'markdown' -> '### In the video'
});

test('screens.png tiles every rendered still', async () => { /* exists, non-empty */ });

test('--parts 2 opens part 1 and closes part 2', async () => {
  // demo-1.mp4 chapters start with 'What changed' and do not end with 'Next...';
  // demo-2.mp4 ends with 'Next: test it on staging'; comment has 'Part 1' and 'Part 2'
});
```

Keep, adapted to the new fixture: exit 5 with no mp4 when it cannot fit, re-encode at a fitting
bitrate, a dirty tree in the comment, screenshots mode attaching each image and encoding nothing.

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test skills/demo/scripts/assemble.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: the new tests fail.

- [ ] **Step 3: Implement `clips.mjs` and the new `assemble.mjs` flow**

- [ ] **Step 4: Run the whole suite**

Run: `node --test skills/demo/scripts/*.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add skills/demo/scripts/clips.mjs skills/demo/scripts/assemble.mjs skills/demo/scripts/assemble.test.mjs
git commit -m "Assemble the QA video from rendered screens, zooms and footage"
```

---

### Task 9: End to end on the fixture app, and every frame by eye

**Files:**
- Create: `skills/demo/scripts/qa.test.mjs`
- Test: itself

- [ ] **Step 1: Write the end-to-end test**

```js
test('a QA script records and assembles into the full video', { timeout: 300000 }, async () => {
  // QA script on /owners: context, change (before: the sam-lee cell, now: the jane.doe cell),
  // cases A One match (jane.doe), B No match (sam-lee), C Already set (ann.k), two scenes with
  // case tags and labelled checks, one regression, one omitted with how and short.
  // record -> 0; assemble --state (neutral) -> 0;
  // ffprobe titles: 'What changed', two steps, 'Next: test it on staging';
  // comment.txt matches /\| A\. One match \|/ and /h3\. Check nothing else changed/;
  // screens.png exists.
  // The out dir is process.env.DEMO_PROOF_DIR when set, else a temp dir.
});
```

- [ ] **Step 2: Run it**

Run: `node --test skills/demo/scripts/qa.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 3: Make the proof video and check every frame**

Run: `DEMO_PROOF_DIR="$SCRATCH/proof" node --test skills/demo/scripts/qa.test.mjs`, then in that dir
`ffmpeg -v error -i demo.mp4 -vf "fps=1,scale=480:-1,tile=6x6" -frames:v 1 strip.png`, and one full
frame per chapter at its start plus 1 s. Read `screens.png` (every rendered still) and each chapter
frame. Also read an 8-frame strip during a pointer move (halo on the pointer in every frame) and one
across a click (ring grows and fades). Expected: every screen styled, no text cut off, marks on the
right elements, letters matching between band, cases screen and comment.

- [ ] **Step 4: Commit**

```bash
git add skills/demo/scripts/qa.test.mjs
git commit -m "Prove the QA video end to end on the fixture app"
```

---

### Task 10: Docs

**Files:**
- Modify: `skills/demo/SKILL.md`, `skills/demo/references/scene-script.md`, `README.md:18`,
  `ROADMAP.md:26-27`, `CHANGELOG.md`

- [ ] **Step 1: Update the docs**

- `SKILL.md`: description names QA at Ready for QA first. Step 1 also asks for Redmine's text
  formatting (Administration, Settings, General) and stores `text_format`; mentions an optional
  `theme` in `settings.json` (keys and neutral default in `scene-script.md`). Step 2 drafts `context`,
  `change`, `cases`, `regressions`, `omitted[].how/short`, each scene's `why` and `case`, and check
  `label`s, and the developer approves the case list with the scene list. Step 4 passes
  `--state "$STATE"`. Step 5 reads `screens.png` in full, then `sheet.png`, before the video. Step 6
  posts `--file "$OUT/comment.txt"`.
- `scene-script.md`: the new fields table, a generic example, "words come from the app", the word
  budget, labels on `visible` checks, the cell rule (on screen, first scene that shows the case), the
  theme keys.
- `README.md:18`: QA first; mentions the opening screens, zoom marks and the comment sections.
- `ROADMAP.md:26-27`: replace "Plain footage is enough for PM and QA" with a line saying the video now
  carries its own context screens and zoom marks, and a narrated cut is for people outside the
  conversation.
- `CHANGELOG.md`: an `## Unreleased` entry; the version bump is left to the release flow.

- [ ] **Step 2: Check the docs**

Run: `grep -rn "comment\.md\|PM or QA\|Plain footage" skills README.md ROADMAP.md | head; rg -l '\x{2014}' skills README.md ROADMAP.md CHANGELOG.md docs/superpowers/*/2026-12-03-* | head`
Expected: no lines from either command.

- [ ] **Step 3: Run the whole suite once more**

Run: `node --test skills/demo/scripts/*.test.mjs 2>&1 | grep -E "^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 4: Commit**

```bash
git add skills/demo/SKILL.md skills/demo/references/scene-script.md README.md ROADMAP.md CHANGELOG.md
git commit -m "Document the QA video: new script fields, theme and comment"
```

Then stop: ask before pushing the branch or opening the PR.
