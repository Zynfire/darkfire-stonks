# Tests (run before shipping changes to the Moves logic or the layout)

- `node qa/moves.test.mjs` — full day against a fake Torn account: the daily job writes the plan, then the dashboard is loaded fresh, after half the sells, after all sells and half the buys, after everything (3 refreshes), after prices drift, and after going past the targets. Moves must match the plan minus what's done, never flash other moves while loading, never buy or sell back.
- `node qa/drag.test.mjs` — drag to reorder cards (mouse and touch) and panels (touch), order kept after reload, a quick swipe still scrolls.

Both need Playwright (Chromium) and the tornsy price files in /home/claude/research/fresh2.
