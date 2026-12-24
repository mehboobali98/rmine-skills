# rmine-skills

Workflow skills for [Claude Code](https://claude.com/claude-code), built on
[rmine](https://github.com/mehboobali98/rmine) — a Redmine CLI.

`rmine` teaches an assistant how to *drive* Redmine. These skills are the layer
above: multi-step workflows that read a ticket and do something useful with it.

## Skills

| Skill | What it does |
|---|---|
| `/estimate <issue>` | Turns a Redmine ticket into an effort breakdown in hours and points, by stage of work — gated on spec completeness, priced against the actual codebase, then independently reviewed. Priced by default as agent-driven work: the developer's time to describe, review and check what an agent writes. |
| `/calibrate <paths>` | Compares past estimates against hours actually logged, to find out whether the rubric is systematically off, separately for agent-driven and hand-written estimates. Reports drift *and* whether the data is good enough to act on. |
| `/log [day]` | Drafts a day's Redmine time entries from git activity: which ticket branches and review worktrees you touched, and for how long relative to each other. You give the day's total, it splits the hours, and nothing is logged until you approve the table. |
| `/postmortem <issue>` | For one finished ticket, lines its estimate up against where the time went: git proposes which lines the development hours went into, the developer confirms, and each anchor row is checked against its range. Writes `postmortems/postmortem-<id>.md`, the per-ticket evidence a rubric PR has to cite, and rolls every postmortem up into one view per anchor row. |
| `/sprint-plan <version>` | Sets a sprint's or monthly bucket's remaining estimated work against each assignee's capacity for the period, so an overbooked person shows up even when the team total looks fine. Lists unestimated tickets instead of guessing them, and applies `/calibrate` drift only when its bar is met. Read-only. |
| `/demo <issue>` | Records a video QA can test from, in place of a demo meeting: opening screens for what changed and the cases to set up, your locally running app driven through the ticket's acceptance criteria with zoom marks on where to look, and a closing card on what to test next. Posts it, or screenshots for a small feature, as one comment with chapter times, a staging table, a test-by-hand list and a regression list, so QA can reply against a time. Stops and posts nothing if a scene's check fails. |
| `/spec-interview <issue>` | Audits a spec, routes each gap to whoever can actually close it — code, you, or the requester — and posts the questions that are left back to the ticket, each with the assumption that stands if nobody replies. |

`/estimate` runs three subagents that ship with the plugin, each carrying its own
instructions rather than being briefed by the caller:

| Agent | Role |
|---|---|
| `spec-auditor` | Judges whether the spec can be estimated. Blocks only on gaps that move the hours, and never produces hours itself. |
| `effort-estimator` | Prices the change plan, one line item per entry, against the real services and tables it found in every repo the plan names. |
| `estimate-validator` | Reviews the finished estimate without seeing how it was derived, so it isn't anchored to the estimator's reasoning. |

None of the three can write or edit files.

I wrote up why each one is restricted the way it is in
[Three agents that don't trust each other](https://mehboob.dev/blog/three-agents-that-dont-trust-each-other).

## Install

```sh
/plugin marketplace add mehboobali98/rmine-skills
/plugin install rmine-skills
```

Prerequisites, all of which `/estimate` checks before it starts:

1. **`rmine` v0.7.0 or later on your `PATH`, with a configured profile**
   (v0.9.0 or later for `/log`, which previews with `--dry-run`).

   ```sh
   go install github.com/mehboobali98/rmine/cmd/rmine@latest
   rmine config init
   rmine whoami          # should print your Redmine user
   ```

2. **Google Drive connected**, if your specs live in Google Docs — which is the
   most common case. Without it the skill asks you to paste the spec text
   instead of guessing from the ticket subject.

3. **`python3`**, for the `.docx` spec extractor and the `/calibrate` and
   `/log`, `/sprint-plan` and `/postmortem` scripts.
   Stdlib only; nothing to install.

4. **For `/demo` only: Node 18 or later and `ffmpeg`.** `/demo` is the one skill
   with a dependency. On its first run it installs Playwright and Chromium into
   the plugin's own folder. Your app has to be running locally; `/demo` never
   starts it. You sign in by hand once, and the session is saved under
   `~/.local/state/rmine-skills/demo/`, outside your repo, along with every
   video it records.

That's the whole setup. There is no calibration file to populate — the rubric
ships with the plugin, so everyone estimates against the same numbers from
their first run.

## Calibration

`/estimate` prices against `skills/estimate/references/rubric.md` — the house
output formats, backend and frontend checklists, and a table of hour anchors for
recurring work, derived from real estimates against this team's Rails + React
product.

**The rubric is shared policy, not personal preference.** It ships with the
plugin, so a teammate's estimate and yours are calibrated identically. Changing
an anchor moves everyone's numbers, so changes go through a PR with the
reasoning stated — ideally backed by a `/calibrate` run.

Two things the rubric is deliberately honest about, and which anyone quoting a
number to a customer should know:

- The anchors were derived from **estimates, not outcomes**. They reproduce how
  those estimates were made, systematic error included.
- Estimates are **agent-driven by default**: an agent writes the code, and a
  line is priced as the developer's time to describe, review and check it. The
  rubric's Agent-driven column rests on one postmortem and judgment, so those
  estimates carry a `Range:` until more postmortems confirm it. `hand-written`
  mode prices code typed by hand, from the original anchors.

`/calibrate` is what closes that loop. See below.

`skills/estimate/references/format-examples.md` sits alongside the rubric with
two worked estimates, one per layout, showing the required shape and the level of specificity
expected in a line item. Its numbers are invented on purpose — it teaches
format, never pricing.

## Running it

Run `/estimate <issue>` **from inside the repo the work will land in** — the
estimator greps for the real services and tables a change touches before pricing
anything, which is most of the difference between an estimate and a guess.

Between the auditor and the estimator, `/estimate` answers the items the spec
leaves to the developer ("dev to confirm", "TBA") from code, with a `file:line`
or as `unverified` with the test that would settle it. It reads every repo the
work lands in, cloning a fork or sibling app read-only if it isn't checked out.
Then it writes a change plan, one entry per spec item, to a scratch directory.
The estimator prices that plan and the validator checks every entry got a line.

Every estimate carries who produced it, when, and a `Confidence` grade with the
reason next to it — graded on how much of the number came from the rubric's
anchor table rather than from judgment, so a point estimate can't be read as
more certain than the spec it came from.

The format is a contract, not a convention: `scripts/check_format.py` checks
arithmetic, the points formula, the required headers and the last-line rule,
and `/estimate` runs it before it reports done. You can run it yourself over
the whole corpus:

```sh
python3 skills/estimate/scripts/check_format.py estimates/
```

Estimates are written to `./estimates/estimate-<id>.md` in that repo. **Commit
them.** That directory is the team's estimate corpus and the only input
`/calibrate` has:

```sh
/calibrate estimates/
```

`/calibrate` matches each estimate to the hours actually logged against its
ticket and reports drift for each mode — but it needs 20+ finished tickets
before it will recommend touching an anchor, and it is written to say "the data
is too noisy to act on" rather than hand you a confident multiplier built from
four tickets. A steady overestimate is not noise, though: it judges whether
tickets agree with each other before asking whether they agree with the
estimate. An uncommitted estimate on one laptop never counts toward that.

For one anchor row at a time, `/postmortem`'s roll-up lists the row's actual
hours across every committed postmortem; that is the evidence a rubric PR
cites.

`/estimate` and `/calibrate` write nothing back to Redmine. `/spec-interview`
and `/demo` do. Each posts one comment, on a ticket you name, and only after
showing you the exact text (and for `/demo`, the video) and getting a yes.
Neither touches anything else: no status, no fields, no assignee.

## What's next

`ROADMAP.md` lists the planned skills and tooling work, with the reasoning for
each — most of them exist because something here already promises a capability
it doesn't yet have.

## License

MIT
