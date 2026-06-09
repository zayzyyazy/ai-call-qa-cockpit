import { useEffect, useMemo, useState } from 'react';
import type { Database } from '../services/storageService';
import type { CallReview } from '../types/CallReview';
import {
  callMatchesSearch,
  loadSavedFilters,
  matchesCallerRequestFilter,
  matchesEvidenceTypeFilter,
  matchesMainIssueFilter,
  matchesResultFilter,
  matchesTriageFilter,
  saveCallFilters,
  sortCallsForReview,
  type CallTriageFilter
} from '../utils/filterNormalize';
import { groupCalls } from '../utils/callGrouping';
import { toggleCallFlag } from '../services/callTriageService';
import { deleteCall } from '../services/callsService';
import { ConfirmDeleteModal } from '../components/ui/ConfirmDeleteModal';
import { buildDuplicateIndex } from '../services/duplicateService';
import { applyRecalculatedResultLabels } from '../services/openaiService';
import { CallDetailView } from '../components/calls/CallDetailView';
import { CallFiltersBar } from '../components/calls/CallFiltersBar';
import { PinnedCallsStrip } from '../components/calls/PinnedCallsStrip';
import { DraftCallsSection } from '../components/calls/DraftCallsSection';
import { GroupedCallsView } from '../components/calls/GroupedCallsView';
import { CallsTableView } from '../components/calls/CallsTableView';
import { ImportRecordingsPanel } from '../components/calls/ImportRecordingsPanel';
import { AddCallModal } from '../components/calls/AddCallModal';
import { BatchTranscribe } from '../components/batch/BatchTranscribe';

export function CallsPage({
  db,
  setDb,
  selectedCallId,
  selectedEvidenceId
}: {
  db: Database;
  setDb: (db: Database) => void;
  selectedCallId?: string;
  selectedEvidenceId?: string;
}) {
  const saved = loadSavedFilters();
  const [q, setQ] = useState(saved.q || '');
  const [detail, setDetail] = useState<CallReview | null>(() =>
    selectedCallId ? db.calls.find(c => c.id === selectedCallId) || null : null
  );
  const [add, setAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [batch, setBatch] = useState(false);
  const [requestFilter, setRequestFilter] = useState<CallReview['anliegen'] | 'all'>(saved.requestFilter || 'all');
  const [resultFilter, setResultFilter] = useState<CallReview['solved_status'] | 'all'>(saved.resultFilter || 'all');
  const [mainIssueFilter, setMainIssueFilter] = useState(saved.mainIssueFilter || 'all');
  const [triageFilter, setTriageFilter] = useState<CallTriageFilter>(saved.triageFilter || 'all');
  const [evidenceTypeFilter, setEvidenceTypeFilter] = useState(saved.evidenceTypeFilter || 'all');
  const [viewMode, setViewMode] = useState<'grouped' | 'table'>(saved.viewMode || 'grouped');
  const [deleteCallId, setDeleteCallId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedCallId) setDetail(db.calls.find(c => c.id === selectedCallId) || null);
  }, [selectedCallId, db.calls]);

  useEffect(() => {
    saveCallFilters({
      q,
      requestFilter,
      resultFilter,
      mainIssueFilter,
      triageFilter,
      evidenceTypeFilter,
      viewMode
    });
  }, [q, requestFilter, resultFilter, mainIssueFilter, triageFilter, evidenceTypeFilter, viewMode]);

  const duplicateIndex = useMemo(() => buildDuplicateIndex(db.calls), [db.calls]);

  const filteredCalls = useMemo(() => {
    return db.calls.filter(c => {
      const ev = db.evidence.filter(e => e.call_id === c.id);
      return (
        callMatchesSearch(c, ev, q) &&
        matchesCallerRequestFilter(c, requestFilter) &&
        matchesResultFilter(c, resultFilter) &&
        matchesMainIssueFilter(c, ev, mainIssueFilter) &&
        matchesTriageFilter(c, ev, triageFilter) &&
        matchesEvidenceTypeFilter(ev, evidenceTypeFilter)
      );
    });
  }, [db.calls, db.evidence, q, requestFilter, resultFilter, mainIssueFilter, triageFilter, evidenceTypeFilter]);

  const rows = useMemo(() => [...filteredCalls].sort(sortCallsForReview), [filteredCalls]);
  const groups = useMemo(() => groupCalls(rows, db.evidence), [rows, db.evidence]);

  const drafts = useMemo(() => {
    const all = db.drafts || [];
    if (triageFilter !== 'all' && triageFilter !== 'needs_review') return [];
    return all;
  }, [db.drafts, triageFilter]);

  const showPinnedStrip = triageFilter === 'all' || triageFilter === 'pinned' || triageFilter === 'critical';

  return (
    <main className="page calls-cockpit">
      <div className="page-head">
        <div>
          <h1>Call Reviews</h1>
          <p className="muted">Grouped review cockpit — import, triage, and open calls quickly.</p>
        </div>
        <div className="row wrap">
          <button type="button" onClick={() => setBatch(!batch)}>Batch transcribe</button>
          <button type="button" className="primary" onClick={() => setShowImport(v => !v)}>
            Import new recordings
          </button>
          <button type="button" onClick={() => setDb(applyRecalculatedResultLabels(db))}>Recalculate labels</button>
          <button type="button" onClick={() => setAdd(true)}>Add call</button>
        </div>
      </div>

      {showImport && <ImportRecordingsPanel db={db} setDb={setDb} onClose={() => setShowImport(false)} />}
      {batch && <BatchTranscribe db={db} setDb={setDb} />}

      <DraftCallsSection db={db} setDb={setDb} drafts={drafts} />

      {showPinnedStrip && (
        <PinnedCallsStrip
          calls={rows}
          evidence={db.evidence}
          onOpen={setDetail}
        />
      )}

      <section className="panel">
        <CallFiltersBar
          q={q}
          setQ={setQ}
          requestFilter={requestFilter}
          setRequestFilter={setRequestFilter}
          resultFilter={resultFilter}
          setResultFilter={setResultFilter}
          mainIssueFilter={mainIssueFilter}
          setMainIssueFilter={setMainIssueFilter}
          triageFilter={triageFilter}
          setTriageFilter={setTriageFilter}
          evidenceTypeFilter={evidenceTypeFilter}
          setEvidenceTypeFilter={setEvidenceTypeFilter}
          viewMode={viewMode}
          setViewMode={setViewMode}
          resultCount={rows.length}
        />

        {viewMode === 'grouped' ? (
          <GroupedCallsView
            groups={groups}
            allEvidence={db.evidence}
            onOpen={setDetail}
            onPin={c => setDb(toggleCallFlag(db, c.id, 'pinned'))}
            onDelete={c => setDeleteCallId(c.id)}
          />
        ) : (
          <CallsTableView
            rows={rows}
            evidence={db.evidence}
            duplicateIndex={duplicateIndex}
            onOpen={setDetail}
            onPin={c => setDb(toggleCallFlag(db, c.id, 'pinned'))}
            onDelete={setDeleteCallId}
          />
        )}
      </section>

      {detail && (
        <CallDetailView
          call={detail}
          db={db}
          setDb={setDb}
          initialEvidenceId={selectedEvidenceId}
          onClose={() => setDetail(null)}
        />
      )}
      {add && <AddCallModal db={db} setDb={setDb} onClose={() => setAdd(false)} />}
      {deleteCallId && (
        <ConfirmDeleteModal
          title="Delete call review?"
          description="Permanently removes this call and all evidence from local storage."
          onCancel={() => setDeleteCallId(null)}
          onConfirm={() => {
            setDb(deleteCall(db, deleteCallId));
            if (detail?.id === deleteCallId) setDetail(null);
            setDeleteCallId(null);
          }}
        />
      )}
    </main>
  );
}
