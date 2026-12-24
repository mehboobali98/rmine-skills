# Format examples

Two worked estimates showing the house format. **The numbers are invented** —
they are here to demonstrate structure and specificity, not to calibrate
anything. Calibration lives in the anchor table in `rubric.md`.

Read these for seven things:

- **Shape.** The required header lines, where `Assumptions:` sits,
  `Total (...)` as the literal last line. The first entry is in the stage
  layout, the second in the layer layout, with `N/A` for a layer that was
  considered and not needed. Both entries below pass `scripts/check_format.py`; run it on
  anything you write.
- **Mode.** The first entry is `agent-driven`, the default: it carries a
  `Range:` around its Total, and its parts are small because they price the
  developer's time rather than the agent's. The second
  is `hand-written`, priced from the hand-written column with no range.
- **Stages.** Each is named by what it delivers and spans layers. Its hours
  cover steering, reviewing, refining and testing it, so no line prices code
  review again. Its parts put the hours first and sum to the stage. Final
  testing, PR reviews, the demo and QA fixes are priced once, after the stages.
- **Nesting.** A numbered outline — `1.` for sections, `a.` for line items,
  `i.` and deeper for sub-details. This is what a Google Doc produces, and the
  level a line sits at is what says whether it's a section, a priced item, or
  the justification for one. A plain two-space indent with no markers reads
  identically to the tooling; what must not happen is flattening, which throws
  the structure away.
- **Specificity.** Every line item names a real thing — a service, a table, a
  generator. `Export service following the existing CSV exporter pattern` is a
  line item; `Update the service` is a guess with a number attached.
- **Plan citations.** The first sub-detail of every part, or of every
  development line in the layer layout, names the plan entry it prices (`Plan 1.`), and a line that rests on an open item cites
  the plan's answer. The first entry's background job depends on an
  `unverified` answer, so `Assumptions:` names it as the top of the range.
- **Unpriced line items.** `2.b` in the second entry carries no hours. It
  describes what the section covers rather than claiming a slice of it, and its
  priced siblings still sum to the section — so nothing hides behind it.

In the second entry Testing stands alone at roughly 10–15% of dev hours, and its
review line is the hand-written flat default. The rules for both are in
`rubric.md`.

Note how `Confidence` differs between the two, and that neither is a bare
grade — the reason is the part a reader can act on.

Each entry carries a Redmine issue URL and a `Total (...)` line because
`/calibrate` keys on exactly those two things when it matches an estimate to
the hours logged against its ticket.

**Don't run `/calibrate` against this file.** Only the `/issues/<id>` part of a
URL is read, never the host, so the invented IDs below get looked up against
whatever Redmine profile is active — and if tickets with those numbers happen
to exist, you'll get real time entries for unrelated work.

---

**Task**: Allow exporting widgets from the listing screen
**Redmine**: https://redmine.example.com/issues/12345
**Estimated by**: A. Engineer
**Date**: 2026-03-04
**Confidence**: High — every line item priced from a matching anchor row against
  the existing CSV exporter pattern
**Mode**: agent-driven
**Range**: 5–9 hrs
**Assumptions**:
    The CSV exporter pattern is treated as shipped and reusable. Open item 2,
    whether the mail relay accepts a 10 MB attachment, is unverified; one large
    export on staging settles it. The background job depends on it and sets the
    top of the range: if the relay refuses, the job sends a download link, which
    takes extra review rounds.
**Breakdown**:
    1. Design (0.5 hr)
        a. Plan, technical decisions and stages (0.5 hr)
    2. Development (6 hrs)
        a. Stage 1: export from the listing screen (2.5 hrs)
            i. 0.5 hr: Export service following the existing CSV exporter pattern
                1. Plan 1. Open item 1: the exporter already streams rows (app/exporters/csv_exporter.rb:42)
                2. Column selection from the list view preference
            ii. 0.5 hr: Controller action, route, ability
                1. Plan 2.
            iii. 0.25 hr: Serializer changes for the export payload
                1. Plan 3.
                2. Anchor: Presenter or serializer changes
            iv. 0.5 hr: Rake task to backfill the export_enabled flag for existing tenants
                1. Plan 4.
                2. Anchor: Rake task to backfill existing tenants
            v. 0.5 hr: Export button and format dropdown in the listing toolbar
                1. Plan 5.
                2. Redux slice, action mapper, API method
            vi. 0.25 hr: Specs for the exporter and the backfill
        b. Stage 2: exports over 10k rows run in the background (1 hr)
            i. 0.5 hr: Background job that mails the file, depends on open item 2
                1. Plan 6.
            ii. 0.5 hr: Progress toast
                1. Plan 7.
        c. Final testing: a 10k+ row export on staging, from button to mail (1 hr)
        d. PR reviews and demo (1 hr)
        e. QA fixes and staging (0.5 hr)
    3. Total (6.5 hrs ~ 2 points)

**Task**: Track who changed a widget and when
**Redmine**: https://redmine.example.com/issues/12346
**Estimated by**: A. Engineer
**Date**: 2026-03-06
**Confidence**: Medium — the retention policy is unspecified and priced into
  Discussions rather than calibrated
**Mode**: hand-written
**Assumptions**:
    Hand-written at the requester's call. No frontend surface in scope — the
    history tab is ticket 12350 and is priced there, not here. Retention policy
    unspecified and priced into Discussions.
**Breakdown**:
    1. Backend (7 hrs)
        a. Schema change (0.5 hr)
            i. Plan 1.
            ii. New table: widget_events
            iii. Columns: widget_id, actor_id, event_type, payload
        b. Model, associations, validations (0.5 hr)
            i. Plan 2.
        c. Event recording in the widget update path (2 hr)
            i. Plan 3.
            ii. Verify every mutation route is covered, not just the controller
                1. WidgetsController, the bulk update path, and the importer
        d. Presenter and serializer for the history tab (1 hr)
            i. Plan 4.
        e. Filters on the existing pattern (1 hr)
            i. Plan 5.
        f. Ability and permission checks on the history endpoint (2 hr)
            i. Plan 6.
    2. Frontend (N/A)
    3. Testing (1 hr)
    4. Demo + PR Reviews (2 hrs)
    5. Discussions + Additional cases: 2 hours
        a. Retention policy for events was never specified
    6. Total (12 hrs ~ 3 points)
