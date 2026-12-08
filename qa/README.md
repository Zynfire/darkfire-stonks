# Tests (run before shipping changes to the Moves logic or the layout)

- `node qa/moves.test.mjs` — full day against a fake Torn account: the daily job writes the plan, then the dashboard is loaded fresh, after half the sells, after all sells and half the buys, after everything (3 refreshes), after prices drift, and after going past the targets. Moves must match the plan minus what's done, never flash other moves while loading, never buy or sell back.
- `node qa/drag.test.mjs` — public page: drag cards (mouse and real touch) and panels by their handle (touch), order kept after reload, a quick swipe still scrolls, the page does not jump.
- `node qa/drag-dash.test.mjs` — dashboard Fund-tab cards on a fake account with synced settings: slow mouse drag and real touch drag, every card saved with its own key, order kept through a sync check and two refreshes.

Both need Playwright (Chromium) and the tornsy price files in /home/claude/research/fresh2.
- `node qa/preview.test.mjs` — tonight's moves preview: the preview job after prices move, the dashboard panel (below Moves, Steady after 3+ hours, share counts, new-cash split), making the moves early empties the preview, tonight's real moves then have nothing left (nothing done twice), and if you wait, tonight's real moves equal the preview.
- `node qa/record.test.mjs` — Record deposits: a pasted Torn log line (including "NAME traded $X to you [view]") is read straight away, a known player goes to 39th with their shell, sent/traded-out lines read as deposit/withdrawal, and a screenshot dropped anywhere on the panel is taken.
