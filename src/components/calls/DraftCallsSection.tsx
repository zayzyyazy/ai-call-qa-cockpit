import { useState } from 'react';
import type { Database } from '../../services/storageService';
import type { DraftCall } from '../../types/DraftCall';
import { deriveMainIssue } from '../../utils/issueLabels';
import { CallerRequestTag } from './CallerRequestTag';
import { ResultPill } from './ResultPill';
import { DraftReviewModal } from './DraftReviewModal';

export function DraftCallsSection({
  db,
  setDb,
  drafts,
  onReprocess
}: {
  db: Database;
  setDb: (db: Database) => void;
  drafts: DraftCall[];
  onReprocess?: (draft: DraftCall) => void;
}) {
  const [reviewId, setReviewId] = useState<string | null>(null);
  const review = reviewId ? drafts.find(d => d.id === reviewId) : null;

  if (!drafts.length) return null;

  return (
    <section className="panel needs-review-section">
      <h2>Needs Review</h2>
      <p className="muted">Imported recordings awaiting your review before saving to the call library.</p>
      <div className="compact-card-grid">
        {drafts.map(d => {
          const call = d.call;
          const mainIssue = deriveMainIssue(call as any, d.evidence as any);
          return (
            <article className={`compact-call-card draft-card status-${d.status}`} key={d.id}>
              <div className="row between">
                <strong className="clamp-cell">{d.file_name}</strong>
                <span className={`badge ${d.status === 'ready' ? 'green' : d.status === 'failed' ? 'red' : 'blue'}`}>
                  {d.status === 'processing' ? d.processing_step || 'processing' : d.status.replace(/_/g, ' ')}
                </span>
              </div>
              {call.anliegen && <CallerRequestTag category={call.anliegen} />}
              {call.solved_status && <ResultPill status={call.solved_status} />}
              <p className="muted clamp-cell">{mainIssue}</p>
              <p className="meta">
                {d.transcript ? 'Transcript ready' : 'No transcript'}
                {d.evidence.length ? ` · ${d.evidence.length} evidence` : ''}
                {d.duplicate_warning ? ' · ⚠ duplicate?' : ''}
              </p>
              {d.error && <p className="error">{d.error}</p>}
              <div className="btn-group">
                <button
                  type="button"
                  className="btn-sm primary-soft"
                  disabled={d.status !== 'ready'}
                  onClick={() => setReviewId(d.id)}
                >
                  Review draft
                </button>
                {d.status === 'failed' && onReprocess && (
                  <button type="button" className="btn-sm" onClick={() => onReprocess(d)}>Reanalyze</button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {review && (
        <DraftReviewModal
          db={db}
          setDb={setDb}
          draft={review}
          onClose={() => setReviewId(null)}
        />
      )}
    </section>
  );
}
