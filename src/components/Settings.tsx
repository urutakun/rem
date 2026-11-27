import { useRef, useState } from 'react';
import { downloadText, toBackupJson } from '../services/export';
import { parseState } from '../services/storage';
import { sendToBackground } from '../services/messages';
import { formatShortcutHint, useToggleShortcut } from '../hooks/useKeyboard';
import { useUIStore } from '../stores/uiStore';

export function Settings() {
  const data = useUIStore((state) => state.data);
  const dispatch = useUIStore((state) => state.dispatch);
  const setDialog = useUIStore((state) => state.setDialog);
  const setView = useUIStore((state) => state.setView);
  const shortcut = useToggleShortcut();
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasFile, setHasFile] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function exportBackup() {
    if (!data) return;
    const json = toBackupJson(data);
    const downloaded = downloadText('rem-backup.json', json, 'application/json', document.querySelector('rem-notepad')?.shadowRoot ?? document.getElementById('root')?.shadowRoot);
    if (!downloaded) setDialog({ type: 'export-text', title: 'Backup JSON', text: json });
    else setMessage('Backup downloaded.');
  }

  async function importBackup() {
    const file = fileRef.current?.files?.[0];
    setError(null);
    setMessage(null);
    if (!file) {
      setError('Choose a JSON backup first.');
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      setError('Could not read that file. Existing data was not changed.');
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      setError('That file is not valid JSON. Existing data was not changed.');
      return;
    }
    const parsed = parseState(json);
    if (!parsed.ok) {
      setError(`${parsed.error} Existing data was not changed.`);
      return;
    }
    if (mode === 'replace') {
      setDialog({ type: 'replace-import', data: json });
      return;
    }
    const result = await dispatch({ type: 'import', mode: 'merge', data: json });
    if (!result.ok) setError(result.message);
    else setMessage('Backup merged.');
  }

  const assigned = shortcut.loaded && shortcut.shortcut !== '';

  return (
    <div className="settings">
      <section className="settings-section">
        <h2>Keyboard shortcut</h2>
        {shortcut.loaded && assigned && <p>Current shortcut: {formatShortcutHint(shortcut.shortcut)}.</p>}
        {shortcut.loaded && !assigned && (
          <p>No keyboard shortcut is assigned to Toggle REM. Open chrome://extensions/shortcuts and assign a shortcut to the Toggle REM command.</p>
        )}
        {shortcut.loaded && assigned && <p>Change it at chrome://extensions/shortcuts.</p>}
        <button
          type="button"
          onClick={() => {
            void sendToBackground({ type: 'openShortcuts' }).then((result) => {
              if (!result.ok) setError(result.message);
            });
          }}
        >
          Open shortcut settings
        </button>
      </section>
      <section className="settings-section">
        <h2>Backup</h2>
        <p>Export or import every list, task, and note as JSON. Nothing is uploaded.</p>
        <button type="button" onClick={() => void exportBackup()} disabled={!data}>
          Export JSON backup
        </button>
        <label className="choice">
          <input type="radio" name="import-mode" checked={mode === 'merge'} onChange={() => setMode('merge')} />
          Merge with existing data
        </label>
        <label className="choice">
          <input type="radio" name="import-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />
          Replace existing data
        </label>
        <input
          ref={fileRef}
          aria-label="Backup file"
          type="file"
          accept="application/json,.json"
          onChange={(event) => setHasFile(Boolean(event.target.files?.length))}
        />
        <button type="button" onClick={() => void importBackup()} disabled={!hasFile}>
          Import backup
        </button>
        {message && <p className="saved">{message}</p>}
        {error && <p className="error-text" role="alert">{error}</p>}
      </section>
      <section className="settings-section">
        <h2>Standalone page</h2>
        <p>Open REM in its own tab when a site blocks the overlay or you want a separate surface for notes.</p>
        <button type="button" onClick={() => void sendToBackground({ type: 'openStandalone' })}>
          Open REM in a tab
        </button>
      </section>
      <button type="button" onClick={() => setView('main')}>
        Back
      </button>
    </div>
  );
}
