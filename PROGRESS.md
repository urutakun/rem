# REM progress

Source of truth: [specs/REM-spec.md](specs/REM-spec.md). Plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

Checked on 2026-11-27 against the production `dist` build.

- `npx tsc --noEmit` passed.
- `npm test`: 25 unit tests passed (storage, export, messages, boundaries).
- `npx playwright test`: 11 Chromium tests passed, headed. Warm open on the second toggle was 27ms.

## Milestones

| Milestone | Status | Evidence |
|---|---|---|
| M1 Scaffold | Verified | `ships the minimum manifest`; `wires the toolbar and command to the same toggle`; `dist` loads in the Playwright Chromium context |
| M2 Overlay | Verified | `toggles on a page, restores focus, and leaves the page alone` |
| M3 Tasks | Verified | `creates, completes, reorders, and reports progress`; `captures, filters, and restores tasks`; `reaches primary actions from the keyboard` |
| M4 Notes and lists | Verified | `autosaves a note across reload`; `keeps note edits that were acknowledged and surfaces conflicts`; `searches only the current list`; `protects Inbox and deletes a custom list with its entries` |
| M5 Export and settings | Verified | `copies markdown or shows selectable text`; `rejects an invalid import and keeps the task`; `explains an unassigned shortcut` |
| M6 Tests and docs | Verified | Unit suite, browser suite, README install/shortcut/build/restricted-page notes |

## Acceptance criteria

| ID | Status | Evidence |
|---|---|---|
| AC-01 | Verified | Overlay test: open, Escape closes, page field regains focus, second toggle opens again. Warm open 27ms. |
| AC-02 | Verified with a limit | Toolbar `onClicked` and command `toggle-rem` both call `toggleActiveTab` (`wires the toolbar and command to the same toggle`). The browser test calls that function. It does not click the toolbar icon. Playwright cannot issue the gesture that grants `activeTab`, so the overlay test loads a temporary copy with `host_permissions: ["http://127.0.0.1/*"]`. `public/manifest.json` does not. |
| AC-03 | Verified | `opens one standalone page for a restricted tab` (`about:blank` toggled twice, one standalone tab). |
| AC-04 | Verified | `captures, filters, and restores tasks`: title saved, input cleared, focus stays on the field. |
| AC-05 | Verified | Same browser test submits whitespace and stays at `0 of 0 completed`. Unit: `rejects an empty task without changing state`. |
| AC-06 | Verified | Browser test completes a task, filters Active, reloads, and keeps `1 of 1 completed`. Keyboard test reorders with Alt+ArrowDown. Unit covers filtered reorder and progress. |
| AC-07 | Verified | `autosaves a note across reload`: Saved, then the body is still there after reload. |
| AC-08 | Verified | `keeps data after the browser context closes`. |
| AC-09 | Verified | `keeps edits from two tabs and surfaces a note conflict`: each tab sees the other's new task. |
| AC-10 | Verified | Same test: second tab keeps `Draft from second` and shows `Your draft is still here`. Unit: `keeps note edits that were acknowledged and surfaces conflicts`. |
| AC-11 | Verified | Browser test rejects a bad file and still shows `Keep me`. Unit: `rejects a bad import` and `keeps existing data when storage rejects a write`. |
| AC-12 | Verified | Note search finds `Migration` and shows `No matching notes.` Unit: `searches only the current list`. |
| AC-13 | Verified | `copies markdown or shows selectable text` includes `- [ ] Ship build` and `Plain note`. |
| AC-14 | Verified | Overlay test: page button color unchanged, `--rem-bg` is not in the page stylesheets, and Ctrl+K reaches the page while focus is on the page field. |
| AC-15 | Verified | `reaches primary actions from the keyboard`: Alt+Arrow reorder, Ctrl+F search, Ctrl+Shift+2 notes, Ctrl+Enter save, Ctrl+Shift+1 tasks. Unit: `maps REM shortcuts and uses the command key on macOS`. |
| AC-16 | Verified | `creates, completes, reorders, and reports progress` expects `page` to be absent. `rejects unsafe page links and accepts https`. |
| AC-17 | Verified | `works offline` creates `Offline task`. `does not call the network from extension source`. |
| AC-18 | Verified with a limit | `explains an unassigned shortcut` shows the settings sentence and `chrome://extensions/shortcuts`. This Chromium build has no `chrome.commands.update`, so the test removes `suggested_key` from a temporary manifest. The shipped manifest still suggests `Ctrl+Shift+Period`. |
