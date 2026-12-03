# Scene script

The JSON file `run.mjs` replays. Rehearsal writes it, recording replays it
unchanged, so what was rehearsed is what gets filmed.

```json
{
  "issue": 123,
  "subject": "Ticket subject",
  "mode": "video",
  "viewport": { "width": 1280, "height": 800 },
  "hide": [".dev-toolbar", "#chat-widget"],
  "omitted": [{ "criterion": "Bulk export", "reason": "needs the search index running" }],
  "scenes": [
    {
      "caption": "Filter the list by status",
      "criterion": "The acceptance criterion this scene proves",
      "start": "/items",
      "steps": [
        { "click": { "role": "button", "name": "Filters" } },
        { "select": { "label": "Status" }, "value": "Open" }
      ],
      "expect": [{ "visible": { "text": "3 results" } }, { "url": "status=open" }]
    },
    {
      "caption": "Clear the filter",
      "steps": [{ "click": { "role": "button", "name": "Clear" } }],
      "expect": [{ "visible": { "text": "12 results" } }]
    }
  ]
}
```

## Fields

| Field | Meaning |
|---|---|
| `mode` | `video`, or `screenshots` (one image per scene) |
| `viewport` | Page size in CSS pixels. 1280x800 keeps text readable when the video plays scaled down |
| `hide` | CSS selectors hidden while filming: dev toolbars, profilers, chat and help widgets. Only things unrelated to the feature |
| `omitted` | Criteria the take can't show, each with the reason, and `how` to test it by hand (see QA context). The comment lists them under Test by hand |
| `caption` | One line naming what to notice, in the app's own words, in about 60 characters. It shows in the band below the video, with the step and a progress bar, so it never covers the app |
| `why` | Optional second line under the caption: the rule the scene shows. Backticks set a value in mono (`` `jane.doe` finds Jane Doe ``) |
| `case` | Optional: the `cases.rows` name this scene shows. Its letter tag shows in the band |
| `criterion` | The acceptance criterion the scene proves; kept in the chapter file |
| `start` | A path on the saved URL. Required on scene 1. A later scene without it carries on from where the previous one ended |
| `steps` | What to do, in order |
| `expect` | Checks that must pass at the end of the scene. A failed check stops the take |

## Locators

Exactly one of `role` (with an optional `name`), `label`, `text`,
`placeholder`, `testId` or `css`, in that order of preference: `css` breaks
first when the markup changes. Names and text match as substrings; add
`"exact": true` when one name contains another ("1U" and "10U").

A control with no accessible name needs `css`. Playwright's selector
extensions work there: `:has-text('Half')`, `:text-is('16')`,
`button:left-of(:text('Save'))`, `>> nth=0`.

## Steps

| Step | Shape |
|---|---|
| `goto` | `{ "goto": "/path" }` |
| `click`, `hover` | `{ "click": <locator> }` |
| `fill`, `select` | `{ "fill": <locator>, "value": "text" }` |
| `drag` | `{ "drag": <locator>, "to": <locator> }`, for drag and drop and drawn connections |
| `press` | `{ "press": "Enter" }` |
| `wait` | `{ "wait": 1000 }`, only when nothing on screen can be waited for |

## Checks

`visible` and `hidden` take a locator; `text` is a substring anywhere on the
page; `url` is part of the address. A check proves the criterion: "the saved
row shows Open" is a check, "the Save button exists" is not.

A `visible` check can carry a `label`: after the scene the video zooms in on
that element with a yellow box and the label beside it, so QA sees where to
look. Label the input, the candidates and the result, in that order (the
labels are numbered when the boxes sit far apart). Use the app's own words,
a few each. The element must be on screen when the scene ends.

```json
{ "visible": { "css": "#row-jane select" }, "label": "Suggested owner" }
```

## QA context

Optional fields that turn the take into a video QA can test from. Each feeds
the opening screens, the closing card and the comment. Leave out what doesn't
apply: no `change` means no Before and Now screen.

```json
{
  "context": { "where": ["Items", "Open"], "input": "Requested by", "result": "Owner" },
  "change": {
    "caption": "Owner now suggests a match",
    "why": "For items with no owner yet.",
    "before": { "input": "jane.doe", "cell": { "css": "#row-sam select" }, "note": "Nobody offered" },
    "now": { "input": "jane.doe", "cell": { "css": "#row-jane select" }, "note": "Not saved until you pick", "chip": "Suggested" }
  },
  "cases": {
    "why": "Requesters are matched to user names.",
    "tip": "Suggestions show once the page has loaded.",
    "rows": [
      { "name": "One match", "input": "jane.doe", "cell": { "css": "#row-jane select" }, "note": "Pre-selected", "setup": "A user named Jane Doe", "expect": "Jane Doe, pre-selected" },
      { "name": "No match", "input": "zed", "note": "As before", "setup": "No user like zed", "expect": "Select user" }
    ]
  },
  "regressions": [{ "short": "rows with an owner", "text": "Rows that already have an owner keep it." }],
  "omitted": [{ "criterion": "Saving", "reason": "the demo saves nothing", "how": "pick an owner and Save", "short": "saving an owner" }]
}
```

| Field | Meaning |
|---|---|
| `context` | Required with `change` or `cases`. `where`: the location path, as the app's menus name it. `input` and `result`: the column headings, as the app labels them |
| `change` | Screen 1, Before and Now. `caption` and `why` go in the band. Each row is the input, a `cell` locator for the crop, and a one-line `note`; Now also has a short `chip` |
| `cases` | Screen 2, one row per case, lettered A, B, C in this order. `note` is 4 words or fewer. `setup` (what the account needs) and `expect` (what the result should show) go in the comment's staging table. `tip` is a line under that table |
| `regressions` | What else to re-check. `short` goes on the closing card, `text` in the comment |
| `omitted[].how`, `omitted[].short` | How to test by hand what the take can't show, and a few words for the closing card. They go together |

A `cell` is cropped from the real app, never drawn: before the first scene
that names its case (before scene 1 for `change` and for a case no scene
shows). It must be on screen then; the recorder never scrolls to crop. The
branch runs only the new code, so the Before cell is something that still
looks the old way, such as a row the change doesn't affect. When nothing on
screen does, leave `change` out.

Write every word for a reader pausing a video: about 3.5 words a second on
screen, in the app's own terms ("Last sync source: Agent", not a paraphrase).

## Theme

`$STATE/settings.json` can hold a `theme` for the repo's own look. Every key is
optional and falls back to the neutral default: `frame`, `ink`, `accent`,
`accent_ink`, `soft`, `soft_line` and `bar_on` (each `#rrggbb`), `font` and
`mono` (CSS font-family lists), and `font_css` (an https stylesheet that loads
the fonts).

## A take worth watching

Watchers give the video a minute between other work. Every second should show
the feature.

- **Order by evidence in the ticket.** Priority the spec states (P0 before P1,
  must before should) first, then what the customer asked for before what was
  added internally, then the spec's own order. Risk breaks ties within a level:
  a fixed crash or a new multi-step flow before a small change. A scene moves
  out of that order only when it needs another scene's result. Give each
  scene's reason in the scene list, so the developer can overrule it.

- **One story, one take.** Order the scenes so each builds on the last, and
  leave `start` off every scene after the first that stays on the same page.
  Each `start` is a reload the viewer sits through.
- **Start where the criterion happens.** Open the page itself, not a menu that
  leads to it.
- **Clear what the last scene left open.** A selection or panel from one scene
  can cover the next scene's target. Click something that resets it, such as
  another element on the canvas.
- **Show the change, then hold.** Each scene ends on its checked state, held
  long enough to read. The contact sheet shows that frame per scene; if a frame
  doesn't make the criterion obvious, the scene needs a better ending.
- **Captions name the outcome**, in the app's words, short enough for one line.
- **Leave data as you found it.** Scenes change things on screen without
  saving, unless saving is the criterion.

A visible password field stops the run, because that is how a sign-in page is
recognised. A criterion whose own screen has one (a change-password form)
goes in `omitted`.
