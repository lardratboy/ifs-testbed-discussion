# The HUD button

Asked for on 2026-11-06: a button to show and hide the HUD, perhaps hidden by default. It's hidden by default.

## What it does

- A button at the top right of `stream-viewer.html`, and the `H` key, show and hide **both panels**: the numbers (`#hud`) and the controls (`#ctl`). The request said "HUD displays", and the controls cover more of the window than the numbers do. If you want the two apart, that's a small change.
- The crosshair, the edit bar and the build toast stay. They aren't readouts: edit mode and a long build need them.
- With the HUD off, the lower right corner shows the frame rate. It goes when the HUD comes back, because the numbers sit in that corner.
- `?hud=1` opens with the panels. The switch writes that parameter itself, so a reload keeps your choice and a link carries it.

## Decisions

1. **Top right.** It's the one corner neither panel grows into: the controls fill the left from the top, the numbers fill the right from the bottom. The test checks that the button is clear of both, at 800 × 600.
2. **Hidden in the markup.** `#ctl` and `#hud` start with the `hidden` attribute. Module scripts run late, so starting them visible would flash the panels on every load.
3. **Hiding doesn't stop the writing.** `hud()` still runs every 6th frame, because `__stream` is refreshed there and the tests read the HUD's text. It isn't a saving worth having: `#hud` is `display:none`, so writing it costs no layout.
4. **A click gives the focus back**, as `editToggle` does. Otherwise Space or Enter would press the button again.
5. **The lock.** Under pointer lock the controls and the button go, since there's no pointer to use them with, and the numbers stay if they were on. `showPanels` is the only place that sets these three, so the lock and the switch can't disagree.

6. **The fps corner counts frames over half a second**, and doesn't use `frameMs`. `frameMs` clamps each frame to 100 ms, which suits `move()` but would have the corner read 10 fps on a page doing 2. So below 10 fps the corner and the HUD's `frame` line disagree, and the corner is the right one. It measures how often the page gets a frame, so it can't go above the display's refresh rate, and it isn't GPU time (the HUD's `gpu` line is). A tab coming back restarts the count: rAF stops while a tab is hidden, and that isn't a slow frame.

## What opens the panels by itself

Anything you asked for that only answers in a panel would otherwise seem to do nothing with the panels hidden:

| Trigger | Why |
| --- | --- |
| `?bench`, `?editbench`, `?selftest` | their reports are in the HUD (`?bench` is how a real GPU's numbers reach the notes) |
| `streamBench()`, `editBench()` from the console | their progress and reports are in the HUD too |
| a file that won't open or write | the message is in `#fileInfo`, in the controls |
| a file whose colour is wrong or can't be made | the warning is in the HUD, and the picture alone won't tell you |

The warnings the HUD shows about the view itself (`capped`, `holes`, `heap full`, `tiny cache`) don't open it. They're for someone already reading the numbers, and they'd come back every time you closed it.

## Tests

- `stream.test.js`, "the HUD button": real keys and a real click. Default hidden, click, `H`, ctrl-`H` left alone, `H` over an input left alone, the link, `?hud=1`, both benches.
- `file.test.js`: each bad file and the stale colour, opened with the panels hidden, must open them.
- `edit.test.js`, the pointer lock: the three states under the lock and after it.

Mutants, each caught: the lock leaving the controls up; the button keeping the focus; `H` taking ctrl-`H`; the corner reading `1000 / frameMs`.

The fps check runs a page held to 200 ms a frame and needs a reading under 6, which `frameMs` can't reach.

`stream-shots.mjs` and `edit-shots.mjs` pass `hud=1`, so new shots stay comparable with the ones already in `docs/images`.

## The keys in a dialog (2026-11-13)

The keys and the link's options sat at the foot of the controls panel, one `white-space:pre` block. Its longest lines (the `?ray=…` options) are about 900 px, so they ran out of the 330 px panel and over the world.

They're a dialog now, `#helpModal`, built like the row picker (docs/world-picker.md): a dimmed backdrop, a panel `min(720px, 100vw − 32px)` wide and at most 86vh tall that scrolls, and four sections (the camera and the view, edit mode, a gamepad, the link). The text is `pre-wrap` with `overflow-wrap:anywhere`, so the indents stay and a link with no spaces still breaks inside the panel. The longest line was split at a space, so the wrap doesn't cut an option in two at this width.

- Open it with `keys (?)` in the top-right corner (it shows with the panels hidden) or with `?`.
- Close it with ×, Esc, `?`, or a press on the dimmed page around the panel. A press inside the panel leaves it open.
- While it's open, the page's keys are its own, as under the row picker, so nothing flies.

`picker.test.js` holds it with real keys and mouse: no box in the panel wider than its client box, the panel 16 px inside the window at 1000 and at 380 wide, W doesn't fly, and each way to close works. Then 7 mutants (`HELP_MUTANTS`, `mutant-help-<k>.html`), each caught: lines unwrapped, a fixed width, keys flying under it, `?` doing nothing, × doing nothing, a press around it doing nothing, and a press inside closing it. The fixed width needed the gutter check: a flex parent shrinks a 720 px panel to the window's width, so only the missing 16 px gives it away.
