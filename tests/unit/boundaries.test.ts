import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../..');

describe('product boundaries', () => {
  it('ships the minimum manifest', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.json'), 'utf8')) as {
      permissions: string[];
      host_permissions?: string[];
      action: { default_popup?: string; default_title: string };
      background: { service_worker: string; type: string };
      commands: { 'toggle-rem': { suggested_key: { default: string; mac: string } } };
    };
    expect(manifest.permissions.sort()).toEqual(['activeTab', 'scripting', 'storage']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.action.default_popup).toBeUndefined();
    expect(manifest.action.default_title).toBe('Toggle REM');
    expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' });
    expect(manifest.commands['toggle-rem'].suggested_key).toEqual({
      default: 'Ctrl+Shift+Period',
      mac: 'Command+Shift+Period',
    });
  });

  it('does not call the network from extension source', () => {
    const source = walk(join(root, 'src')).join('\n');
    expect(source).not.toMatch(/\bfetch\s*\(/);
    expect(source).not.toMatch(/XMLHttpRequest/);
    expect(source).not.toMatch(/WebSocket/);
    expect(source).not.toMatch(/https?:\/\//);
  });

  it('wires the toolbar and command to the same toggle', () => {
    const worker = readFileSync(join(root, 'src/background/service-worker.ts'), 'utf8');
    expect(worker).toMatch(/chrome\.action\.onClicked\.addListener/);
    expect(worker).toMatch(/chrome\.commands\.onCommand\.addListener/);
    expect(worker).toContain("command === 'toggle-rem'");
    expect(worker.match(/toggleActiveTab/g)?.length).toBeGreaterThan(2);
  });
});

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return walk(path);
    return path.endsWith('.ts') || path.endsWith('.tsx') || path.endsWith('.css') ? [readFileSync(path, 'utf8')] : [];
  });
}
