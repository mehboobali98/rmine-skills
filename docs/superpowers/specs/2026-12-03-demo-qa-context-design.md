# `/demo`: a video QA can test from

Status: design, approved 3 Dec 2026 with every recommendation below. Branch
`feature/demo-qa-context`.
Builds on `2026-10-23-demo-design.md`. Line references are to `fb3c119`.

## Why

QA engineers said the `/demo` video is not ready to replace a live demo. In a
live demo the developer builds context first, and that context is what lets QA
test well. Today's video is plain footage with a one-line caption per scene
(`lib.mjs:120`). It proves the feature works, but it doesn't say what changed,
which cases to set up, where to look in each step, or what is left to test.

A prototype built outside this repo, on a real ticket, settled the target: two
opening screens, the demo steps with zoom marks, and a closing card, about 1:44
for six steps, plus a comment that carries the reference material. This design
makes the skill produce that.

## Who

The QA engineer at Ready for QA. They watch once before testing, then pause and
scrub while testing. PM still watches; the video is built for QA.

## Goals

1. Before the steps, the video shows what changed (Before and Now) and the
   cases to test, using real crops of the app.
2. In each step, zoom marks show where to look, and pointer cues show what the
   recorder is doing.
3. A closing card says what to do next: set up the cases, test what the video
   skips, check nothing else changed.
4. One comment carries the reference material: chapters, a staging table, a
   test-by-hand list and a regression list.
5. Everything stays readable in Redmine's inline player.

**Non-goals:** narration, recording against staging, Google Drive upload
(ROADMAP items 1 to 3).

**Anti-goals** (a failure even if it works):
- A mark or crop that shows something the run didn't check or capture. No
  drawn cells, no hand coordinates.
- Text that can't be read at 55 to 65% scale.
- Any product's name, colours, fonts or data in the plugin or its examples.

## Constraints

- Runtime stays Node 18, ffmpeg and Playwright's Chromium. The prototype's
  Python generator and system Chrome are not shipped.
- The Redmine attachment limit (5 MB by default) still applies.
- Scene scripts without the new fields keep working.

## Approaches

**Pointer cues.** Two ways:

1. **In the page.** `overlay.js` already draws the pointer and a click ripple
   in the page (`overlay.js:28-39`), so they are filmed. Add the halo there and
   restyle the ripple. Exact by construction, about 20 lines. A theme change
   would need a new take, but the cues use the fixed mark yellow, not theme
   colours.
2. **In post, from a pointer log** (locked decision 11 as written). The
   recorder writes positions from `glide` (`run.mjs:52`) and click times
   (`run.mjs:90`, `:94`; drags at `:68`, `:72`), shifted for the page-load
   cuts, and assemble overlays them. The prototype's overlay builds one nested
   `if` per position key (`build11.py:327-333`) and one ffmpeg input per click
   (`:353-354`); `glide` samples every 40 ms (`run.mjs:54`), so a 10 s scene
   needs about 250 keys.

Chosen: 1. The prototype drew cues in post only because it worked on footage
that was already recorded. This replaces locked decision 11: the recorder logs
no pointer positions.

**Stills, mark boxes and cell crops.** Taking them from the recorded video with
hand coordinates (the prototype) is ruled out by the anti-goals. The recorder
captures them from the page (below).

**Language.** The prototype's pipeline is ported to Node inside
`assemble.mjs`. Python would add a runtime the demo doesn't have.

## Design

### The video

1. **What changed** (optional, from `change`). The stage shows the location
   path in plain grey, the two column headings, and a Before row and a Now row,
   each `input -> cell` with a one-line note. Before shows first; Now joins
   with a cross-fade. Now's cell gets the yellow box and the chip. Red and green
   appear only on this screen.
2. **N cases to test** (optional, from `cases`). One row per case: a letter
   tag on a neutral chip, the input, the cell crop, a note of 4 words or fewer,
   and where it appears ("Steps 1 and 2", "Not in the video"), worked out from
   the scenes' `case`. One line accounts for steps with no case. More than 5
   cases page onto a second screen.
3. **The steps.** Live footage with pointer cues, then each zoom shot over the
   scene's still, then back out. The band reads "Step N of M", the caption, the
   `why` line (backticks render as mono) and the case tag.
4. **Closing card.** Three numbered rows: set up the cases, test what the video
   skips (from `omitted`), check nothing else changed (from `regressions`). A
   row with nothing behind it drops out. Then the reply hint.

Headings live in the caption band, never on the stage. The band is the dark
`frame` colour, with progress segments grouped and labelled What changed, Demo
and Next, and the ticket number. Cross-fade within a screen; between screens
and between steps the caption dips out and in (0.25 s) while the picture holds.
Chapters (FFMETADATA, `lib.mjs:167`): What changed, one per step, Next.

Each beat holds for its words at 3.5 words per second, with a floor. Stage text
is 22px or larger and band labels 16px or larger; the renderer checks computed
font sizes before each screenshot and fails on a smaller one, which also
catches a screen that rendered unstyled.

### Scene-script fields

All new fields are optional.

| Field | Shape | Feeds |
|---|---|---|
| `context` | `{ where: [..], input, result }`: the location path and the two column headings, in the app's words | both screens, the comment |
| `change` | `{ caption, why, before: { input, cell, note }, now: { input, cell, note, chip } }` | screen 1 |
| `cases` | `{ why, tip, rows: [{ name, input, cell?, note, setup, expect }] }` | screen 2, staging table |
| `regressions` | `[{ short, text }]` | closing row 3, comment |
| `omitted[].how`, `omitted[].short` | added to the existing list | closing row 2, test-by-hand list |
| `scenes[].why` | one line | the band's second line |
| `scenes[].case` | a `cases.rows[].name` | the band's tag, screen 2's "where" |
| `expect[].label` | on a `visible` check | a zoom mark |

`cell` is a locator. Letters follow the order of `cases.rows`, and the caption
tag and the comment use the same letters. A `case` that names no row, or a
`label` on a check other than `visible`, fails validation.

The Before cell must be something the current app still shows (the branch runs
only the new code), such as a row the change doesn't affect. When nothing on
screen looks like before, leave `change` out.

### Captures during recording

Assemble already cuts the time between one scene's end mark and the next
scene's ready mark (`run.mjs:127`, `:220`; trimmed at `assemble.mjs:57`). The
recorder captures inside that gap, so nothing it does is filmed:

- **Before a scene's ready mark:** the cells of the cases this scene is the
  first to name, cropped from the locator's box with the pointer hidden. Cells
  of `change`, and of cases no scene names, are cropped before scene 1. The
  recorder never scrolls to crop; a cell off screen fails.
- **After a scene's end mark:** `still-NN.png` (the viewport, pointer hidden)
  and the box of each labelled check (`.first()`, as `run.mjs:102` checks it),
  written to `captures.json`.

Rehearse makes the same captures, so a missing or off-screen locator fails
there, naming the scene and field.

### Pointer cues

`overlay.js` adds a halo of about 40px (faint fill about 13%, 3px ring) that
follows the pointer, and replaces today's ripple with a 4px ring growing from
18 to 36px radius over 0.45 s. Both use the marks' yellow. The recorder hides
the halo once a scene's checks pass, so the hold, the still and the zooms have
none. Screenshots mode keeps hiding the pointer (`overlay.js:47`).

### Zoom marks

Each labelled check becomes a yellow box with its yellow label beside it. Boxes
group into shots in check order: a shot's window is half the stage wide, and a
box that doesn't fit the current window starts the next shot. Labels are
numbered only when box centres in a shot are more than a quarter of the window
apart, in check order (input, candidates, result). All labels appear together,
so a paused frame keeps the order.

### Theme

`theme` in `$STATE/settings.json`, keys `frame ink accent accent_ink soft
soft_line bar_on font mono font_css`. The plugin ships one neutral default:
frame `#1E2433`, ink `#151A26`, accent `#3B5BDB`, accent_ink `#2F4AC0`, soft
`#EEF2FF`, soft_line `#C7D2FE`, bar_on `#8DA2FB`, system font, no background
glow. Missing keys fall back to the default; an invalid value fails at the
start of assemble. `font_css` is an optional stylesheet URL loaded before
rendering.

### Comment

Sections, in order: the existing "Demo of ..." line; In the video (chapter
times); Try it on staging (the location path, then a table of Case, input,
setup, what the result should show, time in video; then `cases.tip`); Test by
hand (from `omitted`); Check nothing else changed (from `regressions`); the
reply line. The reply line replaces `REPLY_LINE` (`lib.mjs:8`) with "Something
wrong? Reply with the video time, for example ...", using a real chapter time.

Markup follows a `text_format` setting (`textile` or `markdown`), asked once in
step 1 next to the attachment limit. The file becomes `comment.txt`.

### Size

The prototype's 38.5 s of footage became 103.7 s of video and encoded to
4.58 MB at crf 31. The added screens and stills are mostly static and cost
little. The existing fit loop stays (`assemble.mjs:84-101`): at its 150 kbps
floor (`lib.mjs:6`), 5 MB holds about 4:10. Past that, `--parts 2` splits at a
step boundary (`assemble.mjs:103`); part 1 opens with the screens and part 2
ends with the closing card.

### Docs and checks

- `SKILL.md`: the description puts QA first; step 1 asks the text format; step
  2 drafts the new fields and the developer approves the case list with the
  scenes; step 5 reads `screens.png`, which tiles every rendered still
  (screens, every shot with its marks, the closing card), in full. Every frame
  is checked, not a sample.
- `scene-script.md`: the new fields, "words come from the app", the word budget.
- `README.md:18`, `ROADMAP.md:26-27` ("Plain footage is enough for PM and QA")
  and `CHANGELOG.md`.
- Tests with `node --test`: validation of the new fields, letters, shot
  grouping, numbering, durations, both comment formats, theme fallback, the
  legibility check; captures and the off-screen failure against
  `fixture-app.mjs` (extended with a page that has a cell per row if needed);
  chapters with and without `--parts 2`. Then one full record and assemble
  against the fixture app, every still checked by eye.
- Screenshots mode gets the new comment sections, not the screens. A script
  with none of the new fields gets the new band and a closing card holding only
  the reply hint.

## Left to the builder

Exact field and file names, the hold floor, label placement around a box, band
pixel layout, intermediate encode settings, and whether stills are captured at
device scale 2 for sharper zooms.

## Decisions taken on 3 Dec 2026

1. **Pointer cues are drawn in the page** (Approaches), replacing locked
   decision 11.
2. **The opening content comes from the fields above.** Two are new beyond the
   handoff: `regressions`, and `how` and `short` on the existing `omitted` list
   rather than a second "test by hand" list.
3. **Screen 1 is left out** when there is no before or nothing on screen shows
   it. The cases screen pages at 5 rows.
4. **Zoom marks come from `label` on `visible` checks**, with automatic shot
   grouping as above.
5. **Comment markup follows the `text_format` setting**, Textile by default.
6. **No new size mechanism:** the fit loop, then `--parts 2`.
