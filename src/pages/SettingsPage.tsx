import { useEffect, useState } from 'react';
import type { Database } from '../services/storageService';
import type { AnalysisStrictness, EvidenceSensitivity } from '../services/storageService';
import { clearDb, resetDemoDb } from '../services/storageService';
import { exportData, importData } from '../services/importExportService';
import { testKey } from '../services/openaiService';
import { getAudioStorageDirectory, isTauriApp } from '../services/audioStorageService';
import { ConfirmDeleteModal } from '../components/ui/ConfirmDeleteModal';

export function SettingsPage({ db, setDb }: { db: Database; setDb: (db: Database) => void }) {
  const [msg, setMsg] = useState('');
  const [storagePath, setStoragePath] = useState('');
  const [clearOpen, setClearOpen] = useState(false);
  const settings = db.settings;

  useEffect(() => {
    if (isTauriApp()) {
      getAudioStorageDirectory().then(p => setStoragePath(p || 'Unavailable'));
    } else {
      setStoragePath('Browser mode — audio in localStorage (dev only)');
    }
  }, []);

  function patch(p: Partial<typeof settings>) {
    setDb({ ...db, settings: { ...settings, ...p } });
  }

  async function test() {
    try {
      await testKey(settings);
      setMsg('OpenAI key works.');
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'Test failed');
    }
  }

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">API, analysis behavior, local storage, and data management.</p>
        </div>
      </div>

      <section className="panel form-grid">
        <h2>OpenAI</h2>
        <label className="field">
          <span>API key</span>
          <input
            type="password"
            value={settings.openaiApiKey}
            onChange={e => patch({ openaiApiKey: e.target.value })}
            placeholder="sk-…"
          />
        </label>
        <label className="field">
          <span>Text analysis model</span>
          <input value={settings.textModel} onChange={e => patch({ textModel: e.target.value })} />
        </label>
        <label className="field">
          <span>Transcription model</span>
          <input value={settings.transcriptionModel} onChange={e => patch({ transcriptionModel: e.target.value })} />
        </label>
        <button type="button" onClick={test}>
          Test key
        </button>
        {msg && <p className="muted">{msg}</p>}
      </section>

      <section className="panel form-grid">
        <h2>Analysis</h2>
        <label className="field">
          <span>Strictness</span>
          <select
            value={settings.analysisStrictness || 'strict'}
            onChange={e => patch({ analysisStrictness: e.target.value as AnalysisStrictness })}
          >
            <option value="strict">Strict — fewer false evidence flags</option>
            <option value="standard">Standard</option>
            <option value="lenient">Lenient — more AI freedom</option>
          </select>
        </label>
        <label className="field">
          <span>Evidence sensitivity</span>
          <select
            value={settings.evidenceSensitivity || 'low'}
            onChange={e => patch({ evidenceSensitivity: e.target.value as EvidenceSensitivity })}
          >
            <option value="low">Low — max ~2 moments per call</option>
            <option value="medium">Medium — max ~3</option>
            <option value="high">High — max ~4</option>
          </select>
        </label>
        <p className="muted privacy">
          Re-analyze or recalculate calls after changing analysis settings.
        </p>
      </section>

      <section className="panel form-grid">
        <h2>Local storage</h2>
        <label className="field">
          <span>Recording directory (app-managed)</span>
          <input value={storagePath} readOnly />
        </label>
        <p className="muted privacy">
          All imported audio is copied here (Tauri) so playback survives if the original file is moved or deleted.
          Call data lives in localStorage key <code>ai-call-qa-cockpit-db-v1</code>.
        </p>
      </section>

      <section className="panel form-grid">
        <h2>Auto-ingest folder</h2>
        <label className="field">
          <span>Folder path</span>
          <input
            placeholder="Coming next: watch folder for new recordings"
            value={settings.autoIngestFolder}
            onChange={e => patch({ autoIngestFolder: e.target.value })}
            disabled
          />
        </label>
        <span className="badge neutral">Coming next</span>
      </section>

      <section className="panel">
        <h2>Data</h2>
        <div className="row wrap">
          <button type="button" onClick={() => navigator.clipboard.writeText(exportData(db))}>
            Export JSON
          </button>
          <label className="buttonlike">
            Import JSON
            <input
              hidden
              type="file"
              accept="application/json"
              onChange={async e => {
                const f = e.target.files?.[0];
                if (f) setDb(importData(await f.text()));
              }}
            />
          </label>
          <button type="button" className="btn-danger-soft" onClick={() => setClearOpen(true)}>
            Clear all data
          </button>
          <button type="button" onClick={() => setDb(resetDemoDb())}>
            Reload demo data
          </button>
        </div>
      </section>

      {clearOpen && (
        <ConfirmDeleteModal
          title="Clear all local data?"
          description="Removes all calls, evidence, issues, and experiments. Settings are kept."
          confirmLabel="Clear everything"
          onCancel={() => setClearOpen(false)}
          onConfirm={() => setDb(clearDb())}
        />
      )}
    </main>
  );
}
