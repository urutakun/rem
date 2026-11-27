# REM — Browser Extension Specification

**Version:** 1.0 (proposed)  
**Status:** Ready for implementation  
**Target:** Chromium browsers (Chrome, Brave, Edge), Manifest V3

## 1. Product overview

REM is a lightweight, keyboard-first browser notepad and to-do manager. It lets users capture thoughts, track tasks, and return to their current webpage without opening a separate tab or application.

**Product principle:** Open → capture → close → continue.

### Goals
- Open and close with a configurable keyboard shortcut.
- Provide quick task capture and free-form notes.
- Preserve data across tabs, browser restarts, and extension updates.
- Work offline without accounts, servers, or telemetry.
- Maintain a compact, dark interface inspired by the supplied ReconPad screenshot.

### Non-goals for MVP
Cloud synchronization, collaboration, calendar integrations, notifications, AI features, rich-text editing, and project-management workflows.

## 2. User stories

- As a user, I can toggle REM from my current webpage using a shortcut.
- As a user, I can enter a task and press Enter to save it immediately.
- As a user, I can complete, edit, delete, prioritize, and reorder tasks.
- As a user, I can write and edit notes that save automatically.
- As a user, I can organize tasks and notes into named lists (workspaces).
- As a user, I can search my notes and tasks and export them as Markdown.
- As a user, I can optionally attach the current page URL to an entry.

## 3. Visual design

Use the supplied screenshot as a **color reference**, not as a requirement to reproduce ReconPad branding or its penetration-testing features. The dominant background, surface, input, tinted surface, border, and purple colors below were sampled from the image. Text and semantic colors are proposed supporting tokens.

| Token | Hex | Usage |
|---|---|---|
| `--rem-bg` | `#08080A` | Main panel |
| `--rem-surface` | `#101014` | Cards, selectors, buttons |
| `--rem-input` | `#131318` | Text fields and editor |
| `--rem-accent-surface` | `#1B1127` | Selected tabs, tinted controls |
| `--rem-border` | `#27272F` | Borders and dividers |
| `--rem-accent` | `#A855F7` | Primary button, checkbox, focus |
| `--rem-accent-hover` | `#B978FA` | Primary hover |
| `--rem-text` | `#F4F4F5` | Main text |
| `--rem-muted` | `#A1A1AA` | Secondary text |
| `--rem-on-accent` | `#08080A` | Text on primary button |
| `--rem-danger` | `#F87171` | Destructive actions, high priority |
| `--rem-warning` | `#FBBF24` | Medium priority |
| `--rem-success` | `#86EFAC` | Success feedback |

```css
:host {
  color-scheme: dark;
  --rem-bg: #08080A;
  --rem-surface: #101014;
  --rem-input: #131318;
  --rem-accent-surface: #1B1127;
  --rem-border: #27272F;
  --rem-accent: #A855F7;
  --rem-accent-hover: #B978FA;
  --rem-text: #F4F4F5;
  --rem-muted: #A1A1AA;
  --rem-on-accent: #08080A;
  --rem-danger: #F87171;
  --rem-warning: #FBBF24;
  --rem-success: #86EFAC;
}
```

### Layout and typography
- Default overlay: 420px wide, top-right, 16px from viewport edges; maximum width `calc(100vw - 32px)` and maximum height `calc(100dvh - 32px)`.
- Header and capture area remain visible; content scrolls independently.
- System sans-serif font; 20px bold brand, 14px body, 12px metadata.
- 8px spacing rhythm, 12px card radius, 8px control radius, 1px borders.
- Lucide icons, subtle shadow, no gradients or excessive animation.
- Opening transition 120–160ms; respect `prefers-reduced-motion`.
- Visible purple keyboard focus ring; accessible contrast (WCAG AA target).

### Wireframe

```text
┌────────────────────────────────────┐
│ ◈ REM                   ⚙     ×   │
│ Ctrl + Shift + . to toggle          │
│ [ Inbox                  ▾ ]  [+]  │
│ [ Tasks ] [ Notes ]          Search │
│                                    │
│ 2 of 4 completed                   │
│ ━━━━━━━━━━━━━───────────────────── │
│ [ + Add a task...             ] ↵  │
│ [ ] Fix API validation         ⋮   │
│ [ ] Review pull request        ⋮   │
│ [✓] Update migrations           ⋮   │
│ [✓] Test authentication        ⋮   │
│                                    │
│ All   Active   Completed           │
│ Copy as Markdown          Saved ✓  │
└────────────────────────────────────┘
```

## 4. Functional requirements

### FR-01 — Overlay lifecycle
- Global extension command toggles REM on supported HTTP/HTTPS pages.
- Toolbar icon provides the same toggle behavior.
- On open, focus the quick-capture field or restore the last active editor.
- Escape closes the panel, unless an inner dialog or menu is open (close that first).
- Restore focus to the previously focused webpage element when possible.
- Only one REM overlay per top-level document; do not inject into frames.
- No modal backdrop or forced scroll lock; the webpage remains usable.
- On empty built-in new-tab pages (`about:blank`, `chrome://newtab`, and equivalent), the toggle command does nothing.
- On other restricted pages (e.g., remaining `chrome://` URLs and extension stores), open a standalone extension page as fallback. Do not repeatedly open duplicate fallback tabs.

### FR-02 — Tasks
- Create non-empty tasks using Enter or the add button; trim whitespace.
- Toggle completion, edit inline, delete, and reorder by drag-and-drop or keyboard-accessible controls.
- Priority: none, low, medium, high; use text or icons in addition to color.
- Filters: All, Active, Completed; default All.
- Show completed count and progress; empty list displays 0 of 0 and zero progress.
- Keep completed tasks until explicitly deleted or cleared.
- Confirm bulk deletion; provide useful empty states.

### FR-03 — Notes
- Multiple notes per list, each with optional title and plain-text Markdown content.
- Create, edit, delete, and select notes.
- Autosave edits with a short debounce (300ms target); flush on explicit close or note switch and save during editing rather than relying on unload events.
- Display saving, saved, and error states truthfully.
- MVP stores Markdown source; rendered Markdown preview is optional and must sanitize output if implemented.

### FR-04 — Lists
- Initialize an Inbox list; support creating, renaming, and switching lists.
- Preserve the last selected list and tab across openings.
- Deleting a custom list requires confirmation and clearly states how many entries will be deleted; Inbox cannot be deleted.

### FR-05 — Search and page context
- Search current-list task titles and note titles/body, case-insensitively.
- Optional page attachment captures title and URL only after the user enables it for that entry; default off.
- Never collect page content, cookies, credentials, or browsing history.
- Reject unsafe URL protocols when opening saved links; show saved text as text, not HTML.

### FR-06 — Export and recovery
- Copy the selected list as Markdown, including task completion markers and notes.
- Provide a full JSON backup export and validated JSON import in settings.
- Import offers explicit merge or replace behavior; require confirmation for replace and reject malformed or unsupported data without modifying existing entries.
- If clipboard access fails, display selectable export text as fallback.

## 5. Keyboard interaction

| Shortcut | Scope | Action |
|---|---|---|
| `Ctrl + Shift + .` | Browser | Suggested toggle shortcut |
| `Esc` | REM | Close menu/dialog or overlay |
| `Enter` | Task input | Add task |
| `Ctrl + Enter` | Note editor | Save immediately |
| `Up / Down` | Focused task list | Navigate tasks |
| `Space` | Focused checkbox | Toggle task completion |
| `Alt + Up / Down` | Focused task | Reorder task |
| `Ctrl + Shift + 1` | REM | Tasks tab |
| `Ctrl + Shift + 2` | REM | Notes tab |
| `Ctrl + F` | REM only | Focus REM search |

Use Meta equivalents for local shortcuts on macOS where appropriate. Browser toggle is configurable through the browser extension shortcut settings (e.g., `chrome://extensions/shortcuts`). The proposed binding may conflict or be unsupported by a browser; detect an unassigned command and provide setup guidance. Never intercept webpage shortcuts when REM is closed. Do not hijack text-editing shortcuts, IME composition, or unrelated arrow-key events. Provide accessible labels and visible shortcut hints.

## 6. Technical architecture

### Proposed stack
- React + TypeScript, Vite, Manifest V3.
- CSS variables and scoped CSS (Tailwind optional if compiled into the shadow root).
- Zustand for UI state; Chrome Storage API for durable data.
- Lucide for icons; Vitest for unit tests; Playwright for Chromium integration tests.

### Components
1. **Background service worker:** listens to toolbar and command events, toggles/injects the overlay, handles fallback page and serializes storage mutations.
2. **Content script:** mounts a React root inside a Shadow DOM host; manages overlay visibility and focus restoration.
3. **Standalone extension page:** reuses REM UI for restricted pages and settings access.
4. **Storage repository:** validates records, applies migrations, handles CRUD, exports, and errors.
5. **UI:** tasks, note editor, list selector, search, settings and feedback.

```mermaid
flowchart TD
    A[Shortcut or toolbar click] --> B[Background worker]
    B --> C{Supported tab?}
    C -->|Yes| D[Inject or toggle content script]
    C -->|No| E[Standalone extension page]
    D --> F[React REM interface in Shadow DOM]
    E --> G[React REM interface]
    F --> H[Typed message API]
    G --> H
    H --> B
    B --> I[(chrome.storage.local)]
```

### Permissions and manifest
Use minimum privileges: `storage`, `activeTab`, and `scripting`. Inject on explicit invocation rather than requesting access to every website. No permanent host permissions or remote scripts are required for the MVP.

```json
{
  "manifest_version": 3,
  "name": "REM",
  "version": "0.1.0",
  "description": "A keyboard-first notepad and to-do manager.",
  "permissions": ["storage", "activeTab", "scripting"],
  "background": { "service_worker": "background.js", "type": "module" },
  "action": { "default_title": "Toggle REM" },
  "commands": {
    "toggle-rem": {
      "suggested_key": { "default": "Ctrl+Shift+Period", "mac": "Command+Shift+Period" },
      "description": "Toggle REM"
    }
  }
}
```

This is a proposed manifest; validate generated paths and shortcut syntax against each target browser during implementation. Do not configure a default popup because the toolbar action should toggle the overlay.

## 7. Data model

```ts
type Priority = 'none' | 'low' | 'medium' | 'high';
interface PageContext { title: string; url: string }
interface List {
  id: string; name: string; createdAt: string; updatedAt: string;
}
interface EntryBase {
  id: string; listId: string; createdAt: string; updatedAt: string;
  page?: PageContext; revision: number;
}
interface Task extends EntryBase {
  title: string; completed: boolean; completedAt: string | null;
  priority: Priority; order: number;
}
interface Note extends EntryBase { title: string; content: string }
interface REMState {
  schemaVersion: number;
  lists: List[]; tasks: Task[]; notes: Note[];
  preferences: { activeListId: string; activeTab: 'tasks' | 'notes' };
}
```

- UUID identifiers generated with `crypto.randomUUID()`; UTC ISO timestamps.
- Use a versioned storage key (e.g., `rem.state`) and migrate older schema versions without dropping records.
- Background worker is the single writer: serialize read-modify-write operations, acknowledge only after persistence succeeds, and use revision checks to avoid silent stale edits.
- Subscribe to `chrome.storage.onChanged` to refresh open views across tabs; preserve unsaved drafts and surface conflicts rather than silently replacing them.
- Handle storage quota errors and never falsely show Saved.
- No secrets or encryption claims; local storage is not a password vault.

## 8. Project structure

```text
rem/
├── specs/REM-spec.md
├── public/manifest.json
├── public/icons/
├── src/
│   ├── background/service-worker.ts
│   ├── content/inject.tsx
│   ├── standalone/main.tsx
│   ├── components/
│   │   ├── RemPanel.tsx
│   │   ├── TaskList.tsx
│   │   ├── TaskItem.tsx
│   │   ├── NoteEditor.tsx
│   │   ├── ListSelector.tsx
│   │   └── Settings.tsx
│   ├── hooks/useKeyboard.ts
│   ├── stores/uiStore.ts
│   ├── services/storage.ts
│   ├── services/messages.ts
│   ├── services/export.ts
│   ├── types/index.ts
│   └── styles/theme.css
├── tests/unit/
├── tests/e2e/
├── standalone.html
├── vite.config.ts
└── package.json
```

Bundle the injected script as a self-contained classic script and the background worker as an ES module. Ensure manifest paths match build output; no dev server dependency in production.

## 9. Non-functional requirements

- Target warm-open latency under 200ms on a typical desktop; measure rather than assume.
- Support at least 1,000 typical text entries without noticeable UI lag; test storage usage and large notes separately.
- No external network requests in production MVP.
- No unsafe HTML injection; validate message shapes and import schema; restrict privileged message handling to the extension's own contexts.
- Shadow DOM isolates styles, not security; hostile pages may still remove or interfere with an injected host. Offer the standalone page for sensitive notes or incompatible sites.
- Screen reader labels, logical tab order, visible focus, keyboard alternatives for drag operations, accessible status announcements.

## 10. Acceptance criteria

| ID | Given / when | Expected result |
|---|---|---|
| AC-01 | Supported webpage; toggle command invoked twice | One overlay opens then closes; focus restores |
| AC-02 | Toolbar icon clicked | Same behavior as shortcut |
| AC-03 | Restricted page; toggle invoked | Standalone REM page opens or focuses |
| AC-04 | Valid task typed and Enter pressed | Task saved, input cleared, focus retained |
| AC-05 | Empty or whitespace task submitted | No entry created |
| AC-06 | Task completed or reordered | State and progress update and persist |
| AC-07 | Note edited then REM closed | Acknowledged edit survives reopening |
| AC-08 | Browser restarted | Persisted tasks, notes and lists remain |
| AC-09 | Two tabs mutate different tasks | Neither mutation is lost; views refresh |
| AC-10 | Concurrent edits to same note | Conflict is surfaced, no silent overwrite |
| AC-11 | Invalid import or storage error | Existing data retained; error displayed |
| AC-12 | Search query entered | Matching current-list entries displayed |
| AC-13 | Markdown export requested | Correct task markers and note content copied or selectable |
| AC-14 | REM closed | Host page shortcuts and styling unaffected |
| AC-15 | User navigates entirely by keyboard | All primary actions remain usable |
| AC-16 | Page attachment disabled | No URL or page title stored |
| AC-17 | Network disconnected | Core functionality still works |
| AC-18 | Browser shortcut unassigned | Settings provides shortcut configuration guidance |

## 11. Implementation milestones

- [ ] M1: Scaffold extension, build pipeline, manifest, toolbar action, command and fallback page.
- [ ] M2: Shadow DOM overlay, design tokens, keyboard focus, layout.
- [ ] M3: Versioned storage, message API, task CRUD, filters, progress and reorder.
- [ ] M4: Notes, autosave, list management, search and page attachment.
- [ ] M5: Markdown export, JSON backup/import, settings, error handling and accessibility.
- [ ] M6: Unit/integration tests, browser compatibility checks, build and installation documentation.

## 12. Definition of done

All acceptance criteria pass; production build loads unpacked in target Chromium browsers; no placeholder features or mock persistence remain; no unnecessary permissions; no unhandled storage errors; README documents installation, shortcuts, build/test commands and known restricted-page limitations.

## 13. Implementation guidance for coding agents

Treat this specification as the source of truth. Implement milestones incrementally, keep tests alongside changes, and verify each milestone before marking it complete. Do not introduce backend services, accounts, new permissions, or unrelated features without approval. Document deviations and unresolved compatibility issues. Never claim a browser integration test passed unless it was actually executed.
