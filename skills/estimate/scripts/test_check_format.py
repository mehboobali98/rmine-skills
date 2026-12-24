#!/usr/bin/env python3
"""Tests for check_format.py.

The checker gates step 6 of /estimate and the validator agent reports its
output verbatim, so a checker that silently stops catching things is worse
than no checker. Run with: python3 test_check_format.py

Stdlib only, no test runner needed.
"""
import os
import sys
import tempfile
import textwrap

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check_format import check  # noqa: E402

GOOD = """\
Task: Allow exporting widgets from the listing screen
Redmine: https://redmine.example.com/issues/12345
Estimated by: A. Engineer
Date: 2026-03-04
Confidence: High — every line item priced from a matching anchor row
Mode: hand-written
Assumptions:
  The CSV exporter pattern is treated as shipped.
Breakdown:
Backend (2.5 hrs)
  Export service following the existing CSV exporter pattern (2 hr)
    Column selection from the list view preference
  Controller action, route, ability (0.5 hr)
Frontend (N/A)
Testing (0.5 hr)
Demo + PR Reviews (2 hrs)
Discussions + Additional cases: 3 hours
  Retention policy was never specified
Total (8 hrs ~ 2 points)
"""

# (name, mutation applied to GOOD, substring expected in some problem)
CASES = [
    ("clean", lambda s: s, None),
    ("bad points",
     lambda s: s.replace("~ 2 points", "~ 3 points"), "points should be"),
    ("section sum wrong",
     lambda s: s.replace("Backend (2.5 hrs)", "Backend (3 hrs)"), "line items sum to"),
    ("total wrong",
     lambda s: s.replace("Total (8 hrs", "Total (9 hrs"), "sections sum to"),
    ("trailing commentary",
     lambda s: s + "\nHappy to break this down further.\n", "nothing may follow the Total line"),
    ("assumptions below breakdown",
     lambda s: s.replace("Assumptions:\n  The CSV exporter pattern is treated as shipped.\n", "")
                .replace("Breakdown:", "Breakdown:\nAssumptions:"), "must sit above"),
    ("missing header",
     lambda s: s.replace("Date: 2026-03-04\n", ""), "missing `Date:`"),
    ("bare confidence",
     lambda s: s.replace("Confidence: High — every line item priced from a matching anchor row",
                         "Confidence: High"), "needs a reason"),
    ("bad confidence grade",
     lambda s: s.replace("Confidence: High —", "Confidence: Certain —"), "must be High, Medium or Low"),
    ("non-iso date",
     lambda s: s.replace("Date: 2026-03-04", "Date: 4 March 2026"), "ISO"),
    ("off-grid granularity",
     lambda s: s.replace("(2 hr)\n", "(2.1 hr)\n").replace("Backend (2.5 hrs)", "Backend (2.6 hrs)")
                .replace("Total (8 hrs", "Total (8.1 hrs"), "0.25 hr granularity"),
    ("priced sub-detail",
     lambda s: s.replace("    Column selection from the list view preference",
                         "    Column selection from the list view preference (1 hr)"),
     "don't carry their own"),
    ("unnamed discussion buffer",
     lambda s: s.replace("  Retention policy was never specified\n", ""), "they're padding"),
    ("missing frontend layer",
     lambda s: s.replace("Frontend (N/A)\n", ""), "no Frontend section"),
    ("N/A section with line items",
     lambda s: s.replace("Frontend (N/A)", "Frontend (N/A)\n  Something (1 hr)"), "N/A but has line items"),

    # The same ticket can price more than twice apart between the modes, so an
    # estimate that doesn't say which one it is can't be read at all.
    ("missing mode",
     lambda s: s.replace("Mode: hand-written\n", ""), "missing `Mode:`"),
    ("unknown mode",
     lambda s: s.replace("Mode: hand-written", "Mode: AI-assisted"), "agent-driven` or `hand-written"),
    ("agent-driven needs a range",
     lambda s: s.replace("Mode: hand-written", "Mode: agent-driven"), "need a `Range:`"),
    ("agent-driven with a range",
     lambda s: s.replace("Mode: hand-written", "Mode: agent-driven\nRange: 6–12 hrs"), None),
    ("range written with a hyphen",
     lambda s: s.replace("Mode: hand-written", "Mode: agent-driven\nRange: 6-12 hrs"), None),
    ("range must contain the total",
     lambda s: s.replace("Mode: hand-written", "Mode: agent-driven\nRange: 9–12 hrs"), "must contain the Total"),
    ("range ends reversed",
     lambda s: s.replace("Mode: hand-written", "Mode: agent-driven\nRange: 12–6 hrs"), "low end above its high end"),
    ("range off the grid",
     lambda s: s.replace("Mode: hand-written", "Mode: agent-driven\nRange: 6.1–12 hrs"), "0.25 hr granularity"),
    ("range that isn't two numbers",
     lambda s: s.replace("Mode: hand-written", "Mode: agent-driven\nRange: about a day"), "Range must read"),
    ("hand-written may carry a range",
     lambda s: s.replace("Mode: hand-written", "Mode: hand-written\nRange: 6–12 hrs"), None),

    # A file holding several estimates used to be checked only as far as the
    # last one — everything above it passed unread, and the file still printed
    # `ok`. references/format-examples.md is exactly that shape.
    ("second estimate in a multi-estimate file",
     lambda s: s + "\n" + s.replace("Total (8 hrs ~ 2 points)", "Total (9 hrs ~ 2 points)"),
     "sections sum to"),
    ("first estimate in a multi-estimate file",
     lambda s: s.replace("Backend (2.5 hrs)", "Backend (4 hrs)") + "\n" + s,
     "line items sum to"),
    ("two clean estimates in one file", lambda s: s + "\n" + s, None),
]

# The corpus is written in Google Docs, which numbers every outline level and
# keeps the numbering in the exported text. An estimate in that shape used to
# parse as nothing at all: the Total was `6. Total (...)`, which matched no
# pattern, so the file failed the format contract and — worse — disappeared
# from /calibrate entirely.
NUMBERED = """\
**Task**: Allow exporting widgets from the listing screen
**Redmine**: https://redmine.example.com/issues/12345
**Estimated by**: A. Engineer
**Date**: 2026-03-04
**Confidence**: High — every line item priced from a matching anchor row
**Mode**: agent-driven
**Range**: 6–12 hrs
**Assumptions**:
    The CSV exporter pattern is treated as shipped.
**Breakdown**:
    1. Backend (2.5 hrs)
        a. Export service following the existing CSV exporter pattern (2 hr)
            i. Column selection from the list view preference
                1. Falls back to every visible column
        b. Controller action, route, ability (0.5 hr)
        c. Follows the existing exporter pattern throughout
    2. Frontend (N/A)
    3. Testing (0.5 hr)
    4. Demo + PR Reviews (2 hrs)
    5. Discussions + Additional cases: 3 hours
        a. Retention policy was never specified
    6. Total (8 hrs ~ 2 points)
"""

NUMBERED_CASES = [
    ("numbered outline, clean", lambda s: s, None),
    ("numbered total still parsed",
     lambda s: s.replace("6. Total (8 hrs", "6. Total (9 hrs"), "sections sum to"),
    ("numbered section arithmetic",
     lambda s: s.replace("1. Backend (2.5 hrs)", "1. Backend (3 hrs)"), "line items sum to"),
    ("numbered sub-detail may not carry hours",
     lambda s: s.replace("i. Column selection from the list view preference",
                         "i. Column selection from the list view preference (1 hr)"),
     "sub-details justify"),
    ("bold headers are read",
     lambda s: s.replace("**Date**: 2026-03-04\n", ""), "missing `Date:`"),
    ("bold range is read",
     lambda s: s.replace("**Range**: 6–12 hrs", "**Range**: 9–12 hrs"), "must contain the Total"),
    # 1.c carries no hours on purpose: descriptive, not a slice of the total.
    ("descriptive line item is allowed",
     lambda s: s.replace("        c. Follows the existing exporter pattern throughout\n", ""), None),
    # Flattening is the one thing that genuinely destroys the estimate.
    ("flattened outline is caught",
     lambda s: "\n".join(l.lstrip() for l in s.splitlines()) + "\n", "neither a section heading"),
]


# The stage layout, for agent-driven work: Design and Development, the two
# activities Redmine records, with one priced line per stage.
STAGED = """\
**Task**: Export widgets as CSV
**Redmine**: https://redmine.example.com/issues/12345
**Estimated by**: A. Engineer
**Date**: 2026-03-04
**Confidence**: Medium — two shared lines are judgment
**Mode**: agent-driven
**Range**: 6–12 hrs
**Assumptions**:
    The CSV exporter pattern is treated as shipped.
**Breakdown**:
    1. Design (1.5 hrs)
        a. Plan, technical decisions and stages (1 hr)
        b. Discussions and approval (0.5 hr)
            i. How long exported files are kept
    2. Development (6.5 hrs)
        a. Stage 1: export from the listing screen (2 hrs)
            i. 1.5 hr: Export service following the CSV exporter
                1. Plan 1.
                2. Anchor: Sync / integration logic against a third-party API
            ii. 0.5 hr: Export button in the toolbar
                1. Plan 2.
        b. Stage 2: scheduled exports (1.5 hrs)
            i. Plan 3.
        c. Final testing: export then import on staging (1 hr)
        d. PR reviews and demo (1.5 hrs)
        e. QA fixes and staging (0.5 hr)
    3. Total (8 hrs ~ 2 points)
"""

STAGED_CASES = [
    ("stage layout, clean", lambda s: s, None),
    ("stage parts must sum to the stage",
     lambda s: s.replace("i. 1.5 hr: Export service", "i. 1 hr: Export service"), "its parts sum to 1.5"),
    ("stage parts keep the 0.25 grid",
     lambda s: s.replace("i. 1.5 hr: Export service", "i. 1.4 hr: Export service")
                .replace("ii. 0.5 hr: Export button", "ii. 0.6 hr: Export button"), "0.25 hr granularity"),
    ("half-priced parts are caught",
     lambda s: s.replace("ii. 0.5 hr: Export button", "ii. Export button"), "its parts sum to 1.5"),
    ("a stage names what it delivers",
     lambda s: s.replace("Stage 2: scheduled exports (1.5 hrs)", "Stage 2 (1.5 hrs)"), "name what the stage delivers"),
    ("a stage carries hours",
     lambda s: s.replace("Stage 2: scheduled exports (1.5 hrs)", "Stage 2: scheduled exports"), "a stage carries its own hours"),
    ("no stages at all",
     lambda s: s.replace("Stage 1: export", "Export").replace("Stage 2: scheduled", "Scheduled"), "no `Stage N:` line"),
    ("design may be N/A",
     lambda s: s.replace("""    1. Design (1.5 hrs)
        a. Plan, technical decisions and stages (1 hr)
        b. Discussions and approval (0.5 hr)
            i. How long exported files are kept
""", "    1. Design (N/A)\n").replace("Total (8 hrs", "Total (6.5 hrs"), None),
    ("design may not be left out",
     lambda s: s.replace("""    1. Design (1.5 hrs)
        a. Plan, technical decisions and stages (1 hr)
        b. Discussions and approval (0.5 hr)
            i. How long exported files are kept
""", "").replace("Total (8 hrs", "Total (6.5 hrs"), "no Design section"),
    ("unnamed discussions are padding",
     lambda s: s.replace("            i. How long exported files are kept\n", ""), "they're padding"),
    ("review is not priced twice",
     lambda s: s.replace("c. Final testing: export then import on staging (1 hr)",
                         "c. Final testing (0.5 hr)\n        f. Code review of each stage (0.5 hr)"), "already inside each stage"),
    ("careful read is not priced twice",
     lambda s: s.replace("c. Final testing: export then import on staging (1 hr)",
                         "c. Final testing (0.5 hr)\n        f. Careful read of the exporter (0.5 hr)"), "already inside each stage"),
    ("QA fixes can't be forgotten",
     lambda s: s.replace("        e. QA fixes and staging (0.5 hr)\n", "").replace("(6.5 hrs)", "(6 hrs)")
                .replace("Total (8 hrs", "Total (7.5 hrs"), "no line for QA fixes"),
    ("shared lines may be merged on a small ticket",
     lambda s: s.replace("""        c. Final testing: export then import on staging (1 hr)
        d. PR reviews and demo (1.5 hrs)
        e. QA fixes and staging (0.5 hr)
""", "        c. Final testing, PR reviews, demo and QA fixes (3 hrs)\n"), None),
    ("a shared line may say N/A",
     lambda s: s.replace("e. QA fixes and staging (0.5 hr)", "e. QA fixes and staging: N/A, no QA on this ticket")
                .replace("(6.5 hrs)", "(6 hrs)").replace("Total (8 hrs", "Total (7.5 hrs"), None),
    ("the two layouts don't mix",
     lambda s: s.replace("    3. Total (8 hrs", "    3. Testing (1 hr)\n    4. Total (9 hrs"), "don't mix"),
]


def run():
    failures = []
    for name, mutate, expected, sample in (
        [(n, m, e, GOOD) for n, m, e in CASES]
        + [(n, m, e, NUMBERED) for n, m, e in NUMBERED_CASES]
        + [(n, m, e, STAGED) for n, m, e in STAGED_CASES]
    ):
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as f:
            f.write(mutate(sample))
            path = f.name
        try:
            problems = check(path)
        finally:
            os.unlink(path)

        if expected is None:
            if problems:
                failures.append(f"{name}: expected no problems, got {problems}")
        elif not any(expected in p for p in problems):
            failures.append(f"{name}: expected a problem containing {expected!r}, got {problems or 'none'}")

    for failure in failures:
        print("FAIL " + failure)
    total = len(CASES) + len(NUMBERED_CASES) + len(STAGED_CASES)
    print(f"\n{total - len(failures)}/{total} passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(run())
