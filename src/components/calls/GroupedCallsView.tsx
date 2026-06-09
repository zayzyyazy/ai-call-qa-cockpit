import { useState } from 'react';
import type { CallReview } from '../../types/CallReview';
import type { EvidenceMoment } from '../../types/EvidenceMoment';
import type { CallGroup } from '../../utils/callGrouping';
import { groupStats } from '../../utils/callGrouping';
import { shortCallId } from '../../utils/text';
import { deriveMainIssue } from '../../utils/issueLabels';
import { CallerRequestTag } from './CallerRequestTag';
import { ResultPill } from './ResultPill';

function CompactCallCard({
  call,
  evidence,
  onOpen,
  onPin,
  onDelete,
  onReanalyze
}: {
  call: CallReview;
  evidence: EvidenceMoment[];
  onOpen: (c: CallReview) => void;
  onPin: (c: CallReview) => void;
  onDelete: (c: CallReview) => void;
  onReanalyze?: (c: CallReview) => void;
}) {
  const mainIssue = deriveMainIssue(call, evidence);
  return (
    <article className="compact-call-card">
      <div className="row between">
        <button type="button" className="link-button" onClick={() => onOpen(call)}>
          {shortCallId(call.call_id)}
        </button>
        <div className="row">
          {call.pinned && <span className="badge blue">pinned</span>}
          <span className="muted">{call.date}</span>
        </div>
      </div>
      <CallerRequestTag category={call.anliegen} />
      <ResultPill status={call.solved_status} />
      <span className="muted">Rating {call.overall_rating}/10</span>
      <p className="clamp-cell">{mainIssue}</p>
      <p className="muted clamp-cell">{call.call_summary || '—'}</p>
      <p className="meta">{evidence.length} evidence</p>
      <div className="btn-group">
        <button type="button" className="btn-sm primary-soft" onClick={() => onOpen(call)}>Open</button>
        <button type="button" className="btn-sm" onClick={() => onPin(call)}>{call.pinned ? 'Unpin' : 'Pin'}</button>
        {onReanalyze && (
          <button type="button" className="btn-sm" onClick={() => onReanalyze(call)}>Reanalyze</button>
        )}
        <button type="button" className="btn-sm btn-danger-soft" onClick={() => onDelete(call)}>Delete</button>
      </div>
    </article>
  );
}

export function GroupedCallsView({
  groups,
  allEvidence,
  onOpen,
  onPin,
  onDelete,
  onReanalyze
}: {
  groups: CallGroup[];
  allEvidence: EvidenceMoment[];
  onOpen: (c: CallReview) => void;
  onPin: (c: CallReview) => void;
  onDelete: (c: CallReview) => void;
  onReanalyze?: (c: CallReview) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (!groups.length) {
    return <p className="muted empty-filter">No calls match these filters.</p>;
  }

  return (
    <div className="grouped-calls">
      {groups.map(group => {
        const stats = groupStats(group.calls, allEvidence);
        const isCollapsed = collapsed[group.key] ?? false;
        return (
          <section className="call-group-card" key={group.key}>
            <button
              type="button"
              className="call-group-head"
              onClick={() => setCollapsed(c => ({ ...c, [group.key]: !isCollapsed }))}
            >
              <div>
                <h3>{group.title}</h3>
                <p className="meta">
                  {stats.count} calls · {stats.pinned} pinned · {stats.highSeverity} high severity ·
                  most common: {stats.topResult} · newest {stats.newest || '—'}
                </p>
              </div>
              <span className="muted">{isCollapsed ? 'Expand' : 'Collapse'}</span>
            </button>
            {!isCollapsed && (
              <div className="compact-card-grid">
                {group.calls.map(call => (
                  <CompactCallCard
                    key={call.id}
                    call={call}
                    evidence={allEvidence.filter(e => e.call_id === call.id)}
                    onOpen={onOpen}
                    onPin={onPin}
                    onDelete={onDelete}
                    onReanalyze={onReanalyze}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

export { CompactCallCard };
