import { describe, expect, it } from 'vitest';
import { createInitialState, applyAction, type Clock } from '../../src/services/storage';
import { listToMarkdown, toBackupJson } from '../../src/services/export';
import { parseState } from '../../src/services/storage';
import type { REMState } from '../../src/types';

function clock(): Clock {
  let ticks = 0;
  let ids = 0;
  return {
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, ticks++)).toISOString(),
    uuid: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  };
}

describe('export', () => {
  it('includes task markers, priorities, safe links, and note content', () => {
    const time = clock();
    let current = createInitialState(time);
    const listId = current.lists[0]!.id;
    current = must(applyAction(current, { type: 'createTask', listId, title: 'Write spec' }, time));
    const open = current.tasks[0]!;
    current = must(applyAction(current, { type: 'updateTask', id: open.id, expectedRevision: open.revision, patch: { completed: true, priority: 'high', page: { title: 'Spec', url: 'https://example.com/spec' } } }, time));
    current = must(applyAction(current, { type: 'createTask', listId, title: 'Ship build' }, time));
    current = must(applyAction(current, { type: 'createNote', listId, title: 'Hello', content: 'Body text' }, time));
    const markdown = listToMarkdown(current, listId);
    expect(markdown).toContain('- [x] Write spec (high)');
    expect(markdown).toContain('https://example.com/spec');
    expect(markdown).toContain('- [ ] Ship build');
    expect(markdown).toContain('### Hello');
    expect(markdown).toContain('Body text');
    expect(markdown).not.toContain('<script>');
  });

  it('round-trips a JSON backup and rejects malformed JSON objects', () => {
    const time = clock();
    const current = createInitialState(time);
    const json = toBackupJson(current, '2026-01-01T00:00:00.000Z');
    const parsed = parseState(JSON.parse(json));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.state.lists[0]?.name).toBe('To Do');
    expect(parseState({ kind: 'other' }).ok).toBe(false);
    expect(parseState({ schemaVersion: 1 }).ok).toBe(false);
  });
});

function must(result: { ok: boolean; state?: REMState }): REMState {
  if (!result.ok || !result.state) throw new Error('expected success');
  return result.state;
}
