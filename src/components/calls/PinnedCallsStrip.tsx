import type { CallReview } from '../../types/CallReview';
import type { EvidenceMoment } from '../../types/EvidenceMoment';
import { shortCallId } from '../../utils/text';
import { deriveMainIssue } from '../../utils/issueLabels';
import { ResultPill } from './ResultPill';

export function PinnedCallsStrip({
  calls,
  evidence,
  onOpen
}: {
  calls: CallReview[];
  evidence: EvidenceMoment[];
  onOpen: (call: CallReview) => void;
}) {
  const pinned = calls.filter(c => c.pinned || c.critical);
  if (!pinned.length) return null;

  return (
    <section className="panel pinned-strip">
      <h2>Pinned / Critical Calls</h2>
      <div className="compact-card-grid">
        {pinned.map(c => {
          const ev = evidence.filter(e => e.call_id === c.id);
          const mainIssue = deriveMainIssue(c, ev);
          return (
            <article className="compact-call-card pinned-card" key={c.id}>
              <div className="row between">
                <strong>{shortCallId(c.call_id)}</strong>
                {c.critical && <span className="badge red">critical</span>}
              </div>
              <p className="clamp-cell">{mainIssue}</p>
              <ResultPill status={c.solved_status} />
              {(c.reviewer_notes || c.reviewer_call_notes) && (
                <p className="muted clamp-cell">{c.reviewer_call_notes || c.reviewer_notes}</p>
              )}
              <button type="button" className="btn-sm primary-soft" onClick={() => onOpen(c)}>Open</button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
