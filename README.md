# REM

REM is a keyboard-first notepad and to-do list for Chromium browsers (Chrome, Brave, Edge). It opens over the current page, stores everything in the browser, and does not use an account or a server.

## Install the unpacked extension

1. `npm install`
2. `npm run build`
3. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select the `dist` folder.

The toolbar icon toggles REM. The suggested shortcut is `Ctrl+Shift+.` (`Command+Shift+.` on macOS). Browsers can leave that command empty when the binding is taken or unsupported. REM's settings screen shows the assigned shortcut, or tells you to set **Toggle REM** at `chrome://extensions/shortcuts`.

On a normal website, the shortcut toggles the overlay in the focused browser window. After switching workspaces or windows, click the browser once so Chromium treats that window as focused. On pages where injection is blocked (for example `chrome://` settings), REM opens a standalone tab in the same window only; it does not jump to a standalone tab in another window. You can always use **Open REM in a tab** in settings.

## Commands

- `npm run build` — production extension in `dist`
- `npm test` — unit tests
- `npm run typecheck` — TypeScript
- `npm run test:e2e` — headed Chromium integration tests against `dist`. The headless shell does not load extensions.
- `npm run test:all` — unit tests, typecheck, build, and end-to-end tests

The overlay test copies `dist` and adds a host permission for `http://127.0.0.1/*`. Playwright cannot click the toolbar, and `activeTab` is granted only after that click. The shipped manifest stays `storage`, `activeTab`, and `scripting`. That test calls `toggleActiveTab`, the same function the toolbar and the command use. The unassigned-shortcut test removes `suggested_key` from its copy because this Chromium build has no `chrome.commands.update`.

## Data

Tasks, notes, and lists are stored under the `rem.state` key in `chrome.storage.local`. Export a JSON backup from settings before you clear extension data. Import can merge, or replace after confirmation. Malformed files are rejected and do not change saved entries.

## Limits

- The default **To Do** list is the oldest list. It can be renamed and cannot be deleted.
- Notes are plain Markdown source. A note body is limited to 1,000,000 characters.
- Page title and URL are stored only when you choose **Attach page** on that task. Only `http` and `https` links are kept.
