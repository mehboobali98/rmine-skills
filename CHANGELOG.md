# Changelog

Rubric changes move every estimate the team produces, so they are called out
here explicitly. Anchor changes should link the `/calibrate` evidence behind
them.

## Unreleased

### Changed

- **Agent-driven estimates are laid out by stage, not by backend and frontend.**
  An agent writes the code in both layers, so the split no longer said where a
  developer's time goes. The breakdown is now `Design` and `Development`, the
  two activities Redmine records. Development has one line per stage, named by
  what it delivers and covering steering, review, refining and testing, then
  final testing, PR reviews and demo, and QA fixes, each priced once for the
  ticket. The backend and frontend checklists still apply, inside each stage.
  Hand-written estimates keep the layer layout, and older estimates stay valid
  as they are.
- **Rubric: figures for the lines around the stages.** No anchor row moved.
  Design, PR reviews and QA fixes are shares of the stage hours, taken from the
  logged time of 36 deployed features. Final testing and discussions are priced
  by flow and by question, and those figures are still judgment. Careful
  reads of a diff are no longer priced on their own, because the anchors
  already include them.
- **`check_format.py` checks the stage layout.** A stage's parts must sum to it,
  it must say what it delivers, a separate code review line is reported as
  double-counting, and a missing shared line is reported.
- **`/postmortem` reads a stage's parts as the lines to compare**, so each keeps
  its own anchor row.

## 0.14.0

### Changed

- **`/demo` makes a video QA can test from, not plain footage.** QA said the
  video couldn't replace a live demo yet, because a demo builds context first.
  The video now opens on what changed (Before and Now, cropped from the real
  app) and the cases to set up, lettered A, B, C; zooms in after each step
  with yellow boxes on the elements its labelled checks name; draws a halo
  and a click ring around the pointer; and closes on what to test next. The
  comment, now `comment.txt` in Textile or Markdown (`text_format` in
  settings.json), adds a staging table, a test-by-hand list and a regression
  list. A repo can set its own `theme`; the plugin ships only a neutral one.
  New optional scene-script fields: `context`, `change`, `cases`,
  `regressions`, `omitted[].how` and `short`, each scene's `why` and `case`,
  and a check's `label`. Assembly needs the `story.json` that recording now
  writes, so record again after updating.

## 0.13.2

### Fixed

- **`/demo screenshots` now prints `PASS` for each scene, as rehearse and
  record do.** It wrote one image per scene but printed nothing for a scene
  that passed, so the run's output couldn't be read the way step 3 of the
  skill describes.

## 0.13.1

### Fixed

- **`/demo` recordings on Linux often failed with "No sync frame found".**
  ([#20](https://github.com/mehboobali98/rmine-skills/issues/20)) Chapter
  times are measured from the moment a black warm-up page turns white. The
  page was static, so the browser painted it once, and Playwright records a
  frame only when the browser sends one after a paint. On Linux that first
  paint often came before the frames started flowing, so the video opened on
  white and the switch was never seen. In the Playwright Linux image, 1 to 7
  of the 23 recording tests failed on every run. The warm-up page now repaints
  one corner pixel on every animation frame, so the black is recorded from the
  moment frames start. Five runs in the same image pass 23 of 23.

## 0.13.0

### Added

- **`/demo <issue>` records a feature demo and posts it to the ticket.** A
  finished feature waited for a demo meeting before QA got it. `/demo` drives
  the developer's locally running app through the ticket's acceptance
  criteria, one scene each, rehearsed first and then recorded in one take with
  a caption and a visible pointer. It posts the video, or one screenshot per
  scene for a small feature, as one comment with a chapter list, so feedback
  can point at a time. Scenes run as one continuous take with page loads cut
  out, each caption carries its scene number and time, and the MP4 has chapter
  markers. A failing scene check stops the run and nothing is
  posted. The comment goes up only after an explicit yes, as with
  `/spec-interview`.

  This is the plugin's first Node dependency: Playwright 1.61.1, the last
  release that runs on Node 18, installed into the plugin folder on first use.
  `ffmpeg` encodes the video to fit Redmine's attachment limit, which is a
  per-user setting. The saved session and every recording live outside the
  product repo, under `~/.local/state/rmine-skills/demo/<repo>/`.

## 0.12.0

### Fixed

- **`/estimate` priced the spec's open items without answering them, and
  never read a second repo.** ([#17](https://github.com/mehboobali98/rmine-skills/issues/17))
  Items a spec leaves to the developer ("dev to confirm", "TBA") passed the
  auditor as gaps and reached the estimator unanswered. The estimator read
  only the repo it ran in, so work in a fork or sibling app was priced as a
  black box. One line was priced as a feasibility risk for a command that
  already existed in the fork, and one design came from a comment in the main
  repo instead of the code it described. Both came out too high.

  A new step 3, **Feasibility and plan**, runs between the auditor and the
  estimator. It lists the open items and every repo the work lands in,
  cloning a repo read-only into the scratch directory when it isn't checked
  out. It answers each item with a `file:line`, or marks it `unverified` with
  the test that would settle it. Then it writes `plan.md` next to the spec:
  one entry per spec item, with the files touched, the approach and the
  pattern it follows. Later steps are renumbered.

  `spec-auditor` lists the open items as their own `OPEN ITEMS` group, so the
  step has a checklist. `effort-estimator` prices one line item per plan
  entry, cites the plan's answers in sub-details, and searches every repo the
  plan names. `estimate-validator` takes the plan's path with the spec and the
  estimate. A priced line with no plan entry, a plan entry with no line, and
  an `unverified` answer a line depends on that is in neither the `Range:`
  nor `Discussions` are all findings. The format examples show the plan
  citations. The estimate format and `check_format.py` are unchanged.

## 0.11.0

### Added

- **`/postmortem` measures work split across branches, or cut from a
  non-standard base.** ([#10](https://github.com/mehboobali98/rmine-skills/issues/10))
  `attribute.py` read one branch, measured against the first of develop, main
  or master it found. A ticket built on a backend branch and a frontend branch
  needed a wrapper script, and a branch cut from a release branch counted the
  release branch's own commits as the ticket's work.

  `--branch` is now repeatable, and the commits of every branch named are
  attributed together in time order. A branch stacked on another reaches the
  other's commits too, so a commit two branches share counts once. `--base`
  names what to measure against, overriding the develop/main/master search.
  The JSON output reports `branches` and the base each was measured against
  (`bases`), in place of the single `branch` and `base`.

## 0.10.0

### Fixed

- **`/calibrate` read a steady overestimate as noise.**
  ([#9](https://github.com/mehboobali98/rmine-skills/issues/9)) Its headline
  count was tickets within ±25% of 1.0, and any ticket under half its estimate
  was flagged as suspect under-logging. A team whose estimates ran a steady 2x
  high had every ticket flagged and none counted, so the one drift calibration
  exists to find could never clear the bar. The ticket behind #8 sat at 0.41
  with every hour logged.

  The script now asks two questions separately. `consistent` counts tickets
  within ±25% of their own median: is there a pattern at all? `accurate`
  counts tickets within ±25% of 1.0: were the estimates right? A ticket is
  flagged only when it sits under half the median, well below the rest, and
  the skill asks the developer about it rather than setting it aside. Each
  mode (`agent-driven`, `hand-written`, and `unstated` for estimates from
  before 0.9.0) gets its own numbers and its own `bar` line, since each prices
  from a different rubric column. `/sprint-plan` applies a mode's drift only to
  estimates priced in that mode.

### Added

- **`/postmortem`'s `scripts/rollup.py` — one view per anchor row, across
  every postmortem.** One postmortem never moves a row, and gathering the same
  row from several meant reopening every write-up. The roll-up reads each
  postmortem's `Anchor rows`, groups the actual hours by row and by the mode
  the work used, and sets them against that mode's column in the rubric as it
  stands. Three or more postmortems outside a range on the same side make the
  row a candidate for a rubric PR, with the lines to cite. `PARTIAL`
  postmortems are never counted, ones with no `Mode:` line are listed without
  a verdict, and rows the rubric doesn't have are listed rather than dropped.
  It is how the Agent-driven column's *judgment* rows get replaced with
  measurements.

## 0.9.0

**Rubric change: estimates are priced as agent-driven work by default.** This
lowers most estimates the team produces, sharply for build-heavy tickets.
([#8](https://github.com/mehboobali98/rmine-skills/issues/8))

### Changed

- **The AI switch could only nudge a line inside a range written for code
  typed by hand.** High rows went to the bottom, Medium to the middle, Low and
  single-value rows stayed put, and unanchored lines had no rule at all. On the
  team this rubric serves, an agent writes about 90% of the code and the
  developer plans, steers, reviews, tests and demos. On the ticket behind #8 the
  switch could discount 8.5 of an estimate's 60.25 hrs; the work took 25.

  The switch is replaced by a **work mode** in a new `Mode:` header.
  `agent-driven`, the default, prices a line as the developer's time to
  describe it to the agent, review the diff and check that it works, for novel
  work as much as routine: ten canvas lines with mostly no in-repo pattern came
  in at about a third of their estimate, so novelty didn't hold their size.
  `hand-written` prices from the original anchors, unchanged.

- **The anchor table has an Agent-driven column**, next to the hand-written
  hours, with a Basis for each figure: *measured* from the #8 postmortem,
  *held* inside its hand-written range there, or *judgment*. It went in before
  `/calibrate`'s bar could be met, and says so: a provisional figure beats one
  known to run as much as two and a half times high. A new row covers canvas
  work with no in-repo pattern, which the ticket had ten lines of and the table
  had nothing for.

- **`Demo + PR Reviews` is priced per screen, flow and backend area** in
  agent-driven mode, not as a flat 2 hrs. With the code written by an agent,
  checking it is where the hours go: on #8 review, demo and discussions were 8
  of 25 hrs, the only part that ran over.

- **The estimator and validator are told their own instinct is the risk.**
  Both are models whose sense of effort was learned from human-typed code, so
  any line priced from instinct, which is every unanchored line, came out
  human-sized whatever the rubric said. The estimator now asks of each line how
  long the developer spends describing, reviewing and checking it, and needs a
  named reason to price above its agent-driven row. The validator's AI check
  ran one way only, catching compression that went too far; it now catches
  lines priced in the wrong mode in both directions, and no longer reads a low
  agent-driven number as a finding by itself.

- **Agent-driven estimates carry a `Range:`** around the Total: low if every
  line goes as described, high if the lines named in `Assumptions:` need extra
  review rounds. It stays until postmortems have measured the column.

- **`check_format.py` requires `Mode:`**, and a `Range:` containing the Total
  in agent-driven mode. Estimates written before 0.9.0 have no `Mode:` line and
  now fail the check; `/calibrate` still reads them, since it needs only the
  `Redmine:` header and the Total.

- **`/postmortem` records the mode the work actually used** and reads anchor
  rows in that column, so each finished agent-driven ticket becomes evidence for
  the column it was priced from.

## 0.8.0

### Added

- **`/postmortem` — the per-ticket evidence `/calibrate` asks rubric PRs to
  cite.** `/calibrate` can only report whole-ticket ratios, yet tells you to
  fix the specific anchor row rather than apply a blanket multiplier. This
  skill supplies the row-level view for one finished ticket.

  Redmine logs time per ticket per day, so `scripts/attribute.py`
  reconstructs the per-line split: it parses the estimate's priced lines and
  `Anchor:` rows with `/estimate`'s own outline parser, takes the ticket
  branch's first-parent commits, keeps those by the people who logged time and
  made after the estimate's date (on the first real ticket that dropped 21
  unrelated commits the merge-base let through), matches changed files to the
  lines that name them, and splits the logged Development hours by commit
  activity with `/log`'s exact-sum split. Renamed code is common
  (`PcbRecordMerger` shipped as `UkRecordConsolidator`), so unmatched files go
  to the developer, who assigns them with `--assign` and confirms the table.

  Every number is marked measured or judged, anchor rows are read against
  their range rather than the line's estimate, one ticket is never presented
  as enough to change a row, and in-flight tickets are refused unless the
  write-up is marked `PARTIAL`. Output goes to `postmortems/`, never
  `estimates/`, which `/calibrate` would read as a second estimate.

## 0.7.0

### Added

- **`/sprint-plan` — the capacity planning `/calibrate` names as its
  consumer.** Takes a Redmine target version (a sprint or a monthly bucket)
  and sets each assignee's remaining estimated work against the hours they
  have in the period: working days, minus holidays and each person's leave,
  times hours per day. Per person first, because a healthy team total hides
  overbooked people: on its first run, the September 2026 bucket's last three
  working days sat at 74% of team capacity while 7 of the 32 people on it
  were over 150%.

  `scripts/plan.py` takes a ticket's `/estimate` Total over Redmine's
  Estimated time, flags the two when they differ by more than 25%, and
  subtracts time already logged using `/calibrate`'s own parser and
  leave-excluding totals, so the two skills read the corpus the same way.
  Tickets with no estimate make a person's load `unknown` rather than
  guessed; overruns and unassigned work are listed.

  Drift is applied only when `/calibrate`'s bar is met, only to the load that
  came from `/estimate` files (the drift says nothing about Redmine's field),
  and only as one adjusted line, never a per-ticket rewrite. Read-only.

## 0.6.0

### Added

- **`/log` — the input `/calibrate` has been missing.** `/calibrate` names
  unlogged hours as the biggest source of false optimism in its analysis, and
  then calls logging discipline "not something this skill can fix". It is
  fixable: git already records which tickets were worked on and when.

  `scripts/activity.py` replays each worktree's reflog to attribute every
  commit, checkout, rebase and reset to the branch it happened on, groups the
  day by the ticket in the branch or folder name, resolves PR review worktrees
  to their PR's ticket with `gh`, and drops events that hit several worktrees
  within seconds as tool activity. Git can't say how long anyone worked, so
  the user gives the day's total and the script splits it by each ticket's
  share of the day's sessions, in 0.5h steps that always sum to the total.

  Work git never saw is asked about once, already-logged tickets are kept out
  of the split, every entry is previewed with `rmine time log --dry-run`, and
  nothing is logged without the same explicit approval `/spec-interview`
  requires. Needs rmine v0.9.0.

## 0.5.1

### Fixed

- **`/spec-interview` posts the comment the user approved, byte for byte.** It
  passed the draft to `rmine issue comment` as a quoted argument, and a drafted
  comment is multi-line Markdown with backticks, `$` and quotes in it, all of
  which the shell rewrites first. The approval gate in §6 approves exact text,
  so the text has to survive the trip. The draft is now written to a file,
  shown from that file, and posted with `rmine issue comment --file`, which
  needs rmine v0.7.0; preflight checks for it before any drafting starts.

## 0.5.0

### Added

- **`/spec-interview` — the skill `/estimate` has been pointing at since 0.3.0
  without it existing.** An `INCOMPLETE` verdict told you to go fix the spec
  "if the user has a grilling or spec-interview skill installed", which nobody
  did, so the only actionable path left was to override the gate — dropping
  `Confidence` to `Low` and feeding the corpus exactly the estimates it least
  wants. The gate now has somewhere to send you.

  It runs the same `spec-auditor`, then **routes each gap to whoever can
  actually close it**: anything the codebase settles is settled by reading code,
  anything the person at the terminal knows is asked with AskUserQuestion, and
  only what genuinely needs the requester goes to the ticket. That routing is
  the substance of it — an interview that forwards every question to whoever
  typed the command is a slower way of guessing.

  Questions posted to the ticket carry the assumption that stands if nobody
  replies, so silence still produces a documented decision rather than a silent
  one. Same reasoning as the `Q:`/`A:` pairs added in 0.3.0: a question with a
  recommendation attached asks someone to correct you, which is far cheaper to
  answer than a question that asks them to think.

### Changed

- **`/spec-interview` is the first skill in this plugin that writes to
  Redmine, and it never does so without explicit approval.** One comment, on a
  ticket you name, shown in full and approved as that exact text before it
  posts — no status, no fields, no assignee. A general "interview 54039 and post
  the questions" authorises the run, not text that did not exist when it was
  said; a yes carries to no other ticket, no second comment, and no reworded
  draft; and where a prompt cannot reach a person, the draft is printed and
  nothing is posted. A Redmine comment notifies every watcher and cannot be
  unsent, so the gate is unconditional rather than a default. `/estimate` and
  `/calibrate` still write nothing.
  The README said "Nothing is written back to Redmine" as a flat property of the
  plugin; it now says which skills that holds for and what the exception does.
- **`estimate/SKILL.md`** points at `/spec-interview <id>` by name on an
  `INCOMPLETE` verdict, rather than at a hypothetical installed skill.

## 0.4.0

**The house format is a numbered outline, and the tooling now reads one.** This
is a format change, so it moves what every estimate must look like.

### Fixed

- **An estimate written in the real house format was invisible to
  `/calibrate`.** Estimates are written in Google Docs, which numbers every
  outline level and keeps the numbering in the exported text — so the last line
  arrives as `6. Total (16 hrs ~ 4 points)`. `parse_total` matched on `^Total`
  and saw nothing, `parse_estimates` returned an empty list, and the ticket
  simply never entered the corpus. No error, no row, no `no time logged` line:
  the estimate did not exist as far as the analysis was concerned. Both scripts
  now strip an outline marker before matching, and tolerate the `**bold**` the
  header keys carry out of a rich-text doc.
- **`check_format.py` rejected the same estimates**, for the same reason plus
  hard-coded indent widths of 0 and 2 — a Google Docs outline indents by
  whatever Word decided. Nesting is now ranked from the distinct indent widths
  in the file, so a four-level outline and a hand-written two-space indent read
  identically, and `Total` stays level 0 whether or not the outline numbered it.
- **`/calibrate` credited an estimate's hours to a linked ticket instead of the
  one being estimated.** `actuals.py` bound each `Total` to the last
  `/issues/<id>` URL it had seen, wherever it appeared — and `/estimate` tells
  estimators to name the linked tickets they treated as shipped foundations or
  dependencies in `Assumptions:`, where the natural way to write one is a link.
  When that happened the estimated ticket reported `no time logged` and dropped
  out of the corpus, while the linked ticket was scored against an estimate
  never made for it, putting a fabricated ratio straight into the weighted
  aggregate. The `Redmine:` header now claims the `Total` and nothing can take
  it; a bare URL still works for estimates written before that header existed.
- **`check_format.py` printed `ok` for files it had only partly read.** In a
  file holding several estimates it validated the last one and skipped the
  rest, which is the worst possible failure for a checker whose job is stopping
  estimates from silently dropping out of the corpus. It now splits on the
  `Total` line and checks every estimate, reporting problems against the real
  line numbers. Content after the final `Total` is named as trailing content
  rather than reported as a malformed estimate.
- **`estimate-validator`'s checklist started at item 4** and told the agent to
  work through "4-10" while item 11 sat below it — items 1-3 had been replaced
  by `check_format.py` in 0.3.0 without renumbering. Renumbered 1-8, with the
  confidence check inside the range the agent is pointed at.

### Changed

- **A line item without hours is legal, and descriptive.** Real estimates use
  them constantly — `New KPIs handling in:` names what a section covers without
  claiming a slice of it — and the checker used to fail every one as "line item
  carries no hours". Priced siblings still have to sum to the section, so this
  hides nothing.
- **`rubric.md` documents the outline** as the output format, states that
  nesting rather than marker style is what carries meaning, and says plainly
  that flattening an estimate destroys it. Marker style and bold header keys
  are both optional; depth is not.
- **`format-examples.md` is rewritten as two numbered outlines**, and no longer
  contradicts the rubric it illustrates. Unpriced descriptive line items are a
  fourth reading added to what the entries teach. The first entry totals 8.5
  hrs, so Testing now collapses into `Demo + PR Reviews + Testing` as
  `rubric.md` requires under ~10 hrs; the second grew the ability line item it
  was missing from the backend checklist, which puts it over that threshold and
  brings Testing to 14% of dev hours rather than 20%. A note says why the two
  entries differ, since the file is the canonical shape reference and was
  teaching the exception as the norm.
- **`effort-estimator`** is told to emit the outline and when to use an unpriced
  line item.

## 0.3.1

### Fixed

- **`/calibrate` under-counted logged time on every ticket with more than 25
  time entries.** `actuals.py` called `rmine time list` without `--all`, and
  that command returns 25 entries by default — so a ticket with 30 hours across
  30 entries reported 25. The ratio then read low and the row was flagged
  `suspect under-logging`, manufacturing the exact artifact this skill tells
  you is the biggest source of false optimism in the analysis. The bias was not
  even: tickets with the most entries are the largest ones, which dominate the
  weighted ratio. Any calibration run before this fix understated actual hours,
  so re-run it before trusting an earlier result.
- **`test_actuals.py`** now covers the script, including a regression guard on
  `--all`, the non-work split, logger counting, and every `Total` line shape.

## 0.3.0

### Added

- **`scripts/check_format.py`** — a deterministic checker for the house format:
  section and total arithmetic, `points = round(hours / 4)` half-up, 0.25
  granularity, the required header lines, `Assumptions:` above `Breakdown:`,
  `Total` as the literal last line, `N/A` rather than an omitted layer, and a
  `Discussions` buffer whose gaps are actually named. `/estimate` runs it before
  reporting done, and `estimate-validator` runs it first so it can spend its
  attention on the judgment checks instead of re-deriving arithmetic.
  `test_check_format.py` covers it, 15 cases.
- **Provenance and confidence on every estimate.** New required header lines:
  `Estimated by`, `Date` (ISO), and `Confidence: High|Medium|Low` with the
  reason next to it. Confidence is graded on how much of the estimate came from
  the anchor table rather than on how the estimator feels, so a point number
  can't be read as more certain than the spec behind it. `Estimated by` and
  `Date` also give `/calibrate` per-person drift and make a stale estimate
  visible.

### Changed

- **`spec-auditor` now attaches a recommended answer to every `WORTH ASKING`
  question** (`Q:` / `A:` pairs), and `/estimate` puts it first in
  AskUserQuestion as `(Recommended)`. A bare question asks the reader to do the
  thinking; a question with a recommendation asks them to correct it, which is
  cheaper to answer and likelier to get a reply. Unanswered questions now carry
  their recommendation into `Assumptions:` instead of vanishing. Borrowed from
  the `grilling` skill in mattpocock/skills.
- An `INCOMPLETE` verdict now points at fixing the spec — a grilling or
  spec-interview skill — rather than just stopping. Overriding it drops
  `Confidence` to `Low`.

## 0.2.0

Prepared the plugin for team-wide use. **The estimate pipeline no longer reads a
private samples file.**

### Changed

- **Calibration now comes from `skills/estimate/references/rubric.md` alone.**
  Previously the anchor table was a fallback and a gitignored
  `samples.local.md` was the primary signal — which meant it was absent on
  every fresh install, and each person's calibration drifted independently.
  The rubric ships with the plugin, so everyone estimates against the same
  numbers from their first run. The anchors were derived from those samples, so
  their influence is preserved; it is now shared, reviewable and versioned.
- `samples.example.md` → `format-examples.md`, reframed as a format and
  specificity reference. Its numbers are invented and the estimator is told not
  to anchor to them.
- The AI-assistance section of the rubric is now an explicit switch the caller
  sets, defaulting to on. Which way it ran must appear in `Assumptions:`.
- Estimates are written to `./estimates/estimate-<id>.md` in the product repo
  and are meant to be committed. That directory is the team's estimate corpus
  and the only input `/calibrate` has.
- `/calibrate`'s recommendation list dropped "annotate the samples" — the
  mechanism it relied on is gone — and now leads with adjusting individual
  anchor rows via PR, with the evidence named.

### Added

- A preflight step in `/estimate`: `rmine whoami` covers a missing binary, an
  unconfigured profile and bad credentials in one call, and the skill points at
  the fix instead of failing halfway through the run.
- A scope header on the rubric naming the codebase it was calibrated against,
  and an ownership note stating that changes go through a PR.
- README prerequisites now list Google Drive and `python3` alongside `rmine`.

### Fixed

- `estimate-validator` was told to check pricing "against the closest
  comparable past estimate", but is deliberately given only the spec and the
  estimate — it never had the samples. It now checks against the rubric's
  anchor table and flags line items that borrow a row that doesn't fit.

## 0.1.0

Initial release: `/estimate` and `/calibrate`, with the `spec-auditor`,
`effort-estimator` and `estimate-validator` agents.
