# REM implementation plan

Source of truth: `specs/REM-spec.md`.

REM is a Manifest V3 Chromium extension. Durable data lives in `chrome.storage.local`. The background service worker is the only writer. The overlay and the standalone page send typed messages and render the same React UI. There is no account, network API, or host permission.

## Decisions kept inside the spec

- Scoped CSS variables carry the specified palette. Tailwind is not installed.
- Markdown is stored and exported as source. There is no HTML preview.
- The protected Inbox is the list with the earliest `createdAt`. Renaming it does not make it deletable. The spec's `List` type has no separate flag.
- Note body length is capped at 1,000,000 characters so a bad import cannot freeze the page.
- Page links are stored only after the user attaches them, and only for `http:` and `https:` URLs without credentials.

## Milestones

### M1 — Scaffold

Vite builds three artifacts: an IIFE content script (`content.js`), an ES module service worker (`background.js`), and `standalone.html`. The manifest requests `storage`, `activeTab`, and `scripting`, with no default popup. The toolbar click and `toggle-rem` command call `toggleActiveTab`. Empty new-tab URLs are ignored; other non-HTTP tabs open or focus one standalone page.

### M2 — Overlay

The content script mounts React in an open shadow root on a `rem-notepad` host in the top frame only. Tokens, type scale, spacing, focus ring, and a 140ms enter animation live in `src/styles/theme.css`. Escape closes an inner menu or dialog before the overlay. Focus returns to the page control that was active before REM opened.

### M3 — Tasks

`StorageRepository` serializes read-modify-write against `rem.state`, migrates older shapes, and refuses newer schema versions. Task create, complete, edit, delete, filter, progress, and reorder go through revision-checked actions.

### M4 — Notes, lists, search, page attachment

Notes autosave after 300ms, flush on switch or close, and keep a dirty draft when another view writes the same note. Lists can be created and renamed. Inbox cannot be deleted. Search filters the current list. Attachment is explicit.

### M5 — Export, backup, settings, accessibility

Markdown export copies the current list, with a selectable fallback. JSON backup import validates before merge or confirmed replace. Settings reports the real command shortcut and tells the user how to assign one. Controls have names, focus, and keyboard equivalents for drag reorder.

### M6 — Verification

Unit tests cover the reducer, import/export, message trust, and shortcuts. Playwright loads the production build in Chromium. A milestone is complete only after those checks pass.

## Acceptance map

| Criteria | Check |
|---|---|
| AC-01, AC-02, AC-14 | Overlay toggle, shared toolbar/command function, page style and shortcut isolation |
| AC-03 | Restricted tab focuses one standalone page |
| AC-04, AC-05, AC-06 | Task capture, blank rejection, completion, reorder, progress |
| AC-07, AC-08 | Note flush and storage across a new browser context |
| AC-09, AC-10 | Two views, revision conflicts |
| AC-11 | Invalid import and quota failure leave existing data |
| AC-12, AC-13, AC-16 | Search, markdown, no page data until attach |
| AC-15, AC-18 | Keyboard intents and shortcut guidance |
| AC-17 | No network calls; offline capture |

## Verification limits

- Playwright runs headed Chromium. Its headless shell does not load extensions.
- The overlay test adds `http://127.0.0.1/*` on a temporary copy. The shipped manifest has no host permission.
- The browser test calls `toggleActiveTab`. It does not click the toolbar icon. The toolbar listener and the `toggle-rem` command both call that function.
- This Chromium build has no `chrome.commands.update`. The unassigned-shortcut test drops `suggested_key` on a temporary copy.
