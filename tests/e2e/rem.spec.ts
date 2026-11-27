import { expect, test, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const fixtureHtml = readFileSync(new URL('./fixtures/page.html', import.meta.url), 'utf8');

const extensionPath = path.resolve('dist');

async function launchExtension(userDataDir?: string, unpackedPath = extensionPath) {
  const directory = userDataDir ?? (await mkdtemp(path.join(tmpdir(), 'rem-')));
  const context = await chromium.launchPersistentContext(directory, {
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${unpackedPath}`, `--load-extension=${unpackedPath}`],
    ignoreDefaultArgs: ['--disable-extensions'],
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
  const extensionId = new URL(worker.url()).host;
  return { context, worker, extensionId, directory };
}

async function openStandalone(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/standalone.html`);
  await page.getByRole('main', { name: 'REM' }).waitFor();
  return page;
}

async function resetStandalone(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await openStandalone(context, extensionId);
  await page.evaluate(async () => {
    await chrome.storage.local.clear();
  });
  await page.reload();
  await page.getByRole('main', { name: 'REM' }).waitFor();
  return page;
}

test.describe('REM', () => {
  let context: BrowserContext;
  let worker: Worker;
  let extensionId: string;

  test.beforeAll(async () => {
    const launched = await launchExtension();
    context = launched.context;
    worker = launched.worker;
    extensionId = launched.extensionId;
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('captures, filters, and restores tasks', async () => {
    const page = await resetStandalone(context, extensionId);
    const input = page.getByLabel('Add a task');
    await input.fill('   ');
    await input.press('Enter');
    await expect(page.getByText('0 of 0 completed')).toBeVisible();
    await input.fill('Fix API validation');
    await input.press('Enter');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Fix API validation', exact: true })).toBeVisible();
    await expect(page.getByText('0 of 1 completed')).toBeVisible();
    await page.getByLabel('Mark complete: Fix API validation').check();
    await expect(page.getByText('1 of 1 completed')).toBeVisible();
    await page.getByRole('radio', { name: 'Active' }).click();
    await expect(page.getByRole('button', { name: 'Fix API validation', exact: true })).toHaveCount(0);
    await page.getByRole('radio', { name: 'All' }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Fix API validation', exact: true })).toBeVisible();
    await expect(page.getByText('1 of 1 completed')).toBeVisible();
    await page.close();
  });

  test('reaches primary actions from the keyboard', async () => {
    const page = await resetStandalone(context, extensionId);
    const input = page.getByLabel('Add a task');
    await input.fill('Second');
    await input.press('Enter');
    await input.fill('First');
    await input.press('Enter');
    await page.getByRole('button', { name: 'First', exact: true }).focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(() => page.locator('[data-task-focus]').evaluateAll((nodes) => nodes.map((node) => node.textContent))).toEqual([
      'Second',
      'First',
    ]);
    await page.keyboard.press('Control+f');
    await expect(page.getByLabel('Search')).toBeFocused();
    await page.keyboard.press('Control+Shift+Digit2');
    await expect(page.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'New note' }).focus();
    await page.keyboard.press('Enter');
    await page.getByLabel('Note body').fill('Keyboard note');
    await page.getByLabel('Note body').press('Control+Enter');
    await expect(page.getByText('Saved')).toBeVisible();
    await page.keyboard.press('Control+Shift+Digit1');
    await expect(page.getByRole('tab', { name: 'Tasks' })).toHaveAttribute('aria-selected', 'true');
    await page.close();
  });

  test('autosaves a note across reload', async () => {
    const page = await resetStandalone(context, extensionId);
    await page.getByRole('tab', { name: 'Notes' }).click();
    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByLabel('Note title').fill('Migration');
    await page.getByLabel('Note body').fill('Remember the migration');
    await expect(page.getByText('Saved')).toBeVisible({ timeout: 5_000 });
    await page.reload();
    await expect(page.getByLabel('Note body')).toHaveValue('Remember the migration');
    await page.getByLabel('Search').fill('migration');
    await expect(page.getByRole('option', { name: 'Migration' })).toBeVisible();
    await page.getByLabel('Search').fill('zzzz-no-match');
    await expect(page.getByText('No matching notes.')).toBeVisible();
    await page.close();
  });

  test('copies markdown or shows selectable text', async () => {
    const page = await resetStandalone(context, extensionId);
    await page.getByLabel('Add a task').fill('Ship build');
    await page.getByLabel('Add a task').press('Enter');
    await page.getByRole('tab', { name: 'Notes' }).click();
    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByLabel('Note body').fill('Plain note');
    await expect(page.getByText('Saved')).toBeVisible({ timeout: 5_000 });
    await page.getByRole('button', { name: 'Copy as Markdown' }).click();
    const dialog = page.getByRole('dialog', { name: 'Markdown export' });
    if (await dialog.count()) {
      await expect(dialog.getByLabel('Export text')).toHaveValue(/- \[ \] Ship build/);
      await expect(dialog.getByLabel('Export text')).toHaveValue(/Plain note/);
    } else {
      const text = await page.evaluate(() => navigator.clipboard.readText());
      expect(text).toContain('- [ ] Ship build');
      expect(text).toContain('Plain note');
    }
    await page.close();
  });

  test('rejects an invalid import and keeps the task', async () => {
    const page = await resetStandalone(context, extensionId);
    await page.getByLabel('Add a task').fill('Keep me');
    await page.getByLabel('Add a task').press('Enter');
    await page.getByLabel('Settings').click();
    await page.getByLabel('Backup file').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"kind":"nope"}'),
    });
    await page.getByRole('button', { name: 'Import backup' }).click();
    await expect(page.getByRole('alert')).toContainText('Existing data was not changed');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Keep me', exact: true })).toBeVisible();
    await page.close();
  });

  test('keeps edits from two tabs and surfaces a note conflict', async () => {
    const first = await resetStandalone(context, extensionId);
    await first.getByLabel('Add a task').fill('From first tab');
    await first.getByLabel('Add a task').press('Enter');
    const second = await openStandalone(context, extensionId);
    await expect(second.getByRole('button', { name: 'From first tab', exact: true })).toBeVisible();
    await second.getByLabel('Add a task').fill('From second tab');
    await second.getByLabel('Add a task').press('Enter');
    await expect(first.getByRole('button', { name: 'From second tab', exact: true })).toBeVisible();

    await first.getByRole('tab', { name: 'Notes' }).click();
    await first.getByRole('button', { name: 'New note' }).click();
    await first.getByLabel('Note body').fill('Base');
    await expect(first.getByText('Saved')).toBeVisible({ timeout: 5_000 });
    await second.getByRole('tab', { name: 'Notes' }).click();
    await expect(second.getByLabel('Note body')).toHaveValue('Base', { timeout: 5_000 });
    await second.getByLabel('Note body').fill('Draft from second');
    const note = await first.evaluate(async () => {
      const stored = await chrome.storage.local.get('rem.state');
      const saved = stored['rem.state'] as { notes: Array<{ id: string; revision: number }> };
      return saved.notes[0];
    });
    await first.evaluate(async (current) => {
      await chrome.runtime.sendMessage({
        target: 'background',
        message: {
          type: 'dispatch',
          action: { type: 'updateNote', id: current.id, expectedRevision: current.revision, patch: { content: 'Saved from first' } },
        },
      });
    }, note);
    await expect(second.getByText('Your draft is still here')).toBeVisible();
    await expect(second.getByLabel('Note body')).toHaveValue('Draft from second');
    await first.close();
    await second.close();
  });

  test('works offline', async () => {
    const page = await resetStandalone(context, extensionId);
    await context.setOffline(true);
    await page.getByLabel('Add a task').fill('Offline task');
    await page.getByLabel('Add a task').press('Enter');
    await expect(page.getByRole('button', { name: 'Offline task', exact: true })).toBeVisible();
    await context.setOffline(false);
    await page.close();
  });

  test('explains an unassigned shortcut', async () => {
    const unpacked = await mkdtemp(path.join(tmpdir(), 'rem-unpacked-'));
    cpSync(extensionPath, unpacked, { recursive: true });
    const manifestPath = path.join(unpacked, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      commands: { 'toggle-rem': { suggested_key?: unknown } };
    };
    delete manifest.commands['toggle-rem'].suggested_key;
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const launched = await launchExtension(undefined, unpacked);
    const page = await openStandalone(launched.context, launched.extensionId);
    await page.getByLabel('Settings').click();
    await expect(page.getByText('No keyboard shortcut is assigned to Toggle REM.')).toBeVisible();
    await expect(page.getByText('chrome://extensions/shortcuts')).toBeVisible();
    await launched.context.close();
  });

  test('toggles on a page, restores focus, and leaves the page alone', async () => {
    // Playwright cannot click the toolbar, so activeTab is never granted.
    // This copy adds a localhost host permission so scripting can inject.
    // public/manifest.json stays limited to storage, activeTab, and scripting.
    const unpacked = await mkdtemp(path.join(tmpdir(), 'rem-overlay-'));
    cpSync(extensionPath, unpacked, { recursive: true });
    const manifestPath = path.join(unpacked, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { host_permissions?: string[] };
    manifest.host_permissions = ['http://127.0.0.1/*'];
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const launched = await launchExtension(undefined, unpacked);
    const page = await launched.context.newPage();
    await launched.context.route('http://127.0.0.1:4173/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: fixtureHtml }),
    );
    await page.goto('http://127.0.0.1:4173/');
    await page.bringToFront();
    const before = await page.locator('#page-button').evaluate((element: HTMLElement) => getComputedStyle(element).color);
    await page.locator('#page-input').focus();
    const opened = await launched.worker.evaluate(async () => {
      const toggle = (globalThis as { __remToggleActiveTab?: (tab?: chrome.tabs.Tab) => Promise<void> }).__remToggleActiveTab;
      if (!toggle) return 'missing-toggle';
      const tabs = await chrome.tabs.query({});
      const target = tabs.find((tab) => tab.url?.startsWith('http://127.0.0.1:4173/'));
      if (!target) return `no-tab:${tabs.map((tab) => tab.url ?? '').join(',')}`;
      try {
        await toggle(target);
        return 'ok';
      } catch (error) {
        return error instanceof Error ? error.message : 'toggle-failed';
      }
    });
    expect(opened).toBe('ok');
    const panel = page.getByRole('dialog', { name: 'REM' });
    await panel.waitFor({ timeout: 8_000 });
    await expect(page.getByLabel('Add a task')).toBeFocused();
    await page.getByLabel('Add a task').press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.locator('#page-input')).toBeFocused();
    const started = Date.now();
    await launched.worker.evaluate(async () => {
      const toggle = (globalThis as { __remToggleActiveTab?: (tab?: chrome.tabs.Tab) => Promise<void> }).__remToggleActiveTab;
      const tabs = await chrome.tabs.query({});
      const target = tabs.find((tab) => tab.url?.startsWith('http://127.0.0.1:4173/'));
      await toggle?.(target);
    });
    await panel.waitFor();
    const warm = Date.now() - started;
    test.info().annotations.push({ type: 'warm-open-ms', description: String(warm) });
    await expect(page.getByLabel('Add a task')).toBeFocused();
    await page.locator('#page-button').click();
    await expect.poll(() => page.evaluate(() => document.body.dataset.clicked)).toBe('1');
    await page.locator('#page-input').focus();
    await page.keyboard.press('Control+k');
    await expect.poll(() => page.evaluate(() => document.body.dataset.ctrlk)).toBe('1');
    const after = await page.locator('#page-button').evaluate((element: HTMLElement) => getComputedStyle(element).color);
    expect(after).toBe(before);
    const leaked = await page.evaluate(() =>
      [...document.styleSheets].some((sheet) => {
        try {
          return [...sheet.cssRules].some((rule) => rule.cssText.includes('--rem-bg'));
        } catch {
          return false;
        }
      }),
    );
    expect(leaked).toBe(false);
    await launched.context.close();
  });

  test('ignores toggle on an empty new tab', async () => {
    const blank = await context.newPage();
    await blank.goto('about:blank');
    await blank.bringToFront();
    await worker.evaluate(async () => {
      await (globalThis as { __remToggleActiveTab?: () => Promise<void> }).__remToggleActiveTab?.();
    });
    await expect.poll(() => context.pages().filter((item) => item.url().includes('standalone.html')).length).toBe(0);
    await blank.close();
  });

  test('opens one standalone page for a restricted tab', async () => {
    const restricted = await context.newPage();
    await restricted.goto('data:text/html,<p>restricted</p>');
    await restricted.bringToFront();
    await worker.evaluate(async () => {
      await (globalThis as { __remToggleActiveTab?: () => Promise<void> }).__remToggleActiveTab?.();
    });
    await worker.evaluate(async () => {
      await (globalThis as { __remToggleActiveTab?: () => Promise<void> }).__remToggleActiveTab?.();
    });
    await expect.poll(() => context.pages().filter((item) => item.url().includes('standalone.html')).length).toBe(1);
    await restricted.close();
  });
});

test('keeps data after the browser context closes', async () => {
  const first = await launchExtension();
  const page = await openStandalone(first.context, first.extensionId);
  await page.evaluate(async () => chrome.storage.local.clear());
  await page.reload();
  await page.getByLabel('Add a task').fill('After restart');
  await page.getByLabel('Add a task').press('Enter');
  await expect(page.getByRole('button', { name: 'After restart', exact: true })).toBeVisible();
  await first.context.close();
  const second = await launchExtension(first.directory);
  const reopened = await openStandalone(second.context, second.extensionId);
  await expect(reopened.getByRole('button', { name: 'After restart', exact: true })).toBeVisible();
  await second.context.close();
});
