import type { Database } from './storageService';
import type { DraftCall } from '../types/DraftCall';
import type { CallReview } from '../types/CallReview';
import type { EvidenceMoment } from '../types/EvidenceMoment';
import { nowIso } from '../utils/dates';
import { id } from '../utils/text';
import { upsertCall } from './callsService';
import { replaceEvidenceForCall } from './evidenceService';
import { finalizeDatabaseState } from './issuePatternService';

export function upsertDraft(db: Database, draft: Partial<DraftCall>): Database {
  const now = nowIso();
  const full: DraftCall = {
    status: 'queued',
    file_name: 'recording',
    call: {},
    evidence: [],
    created_at: now,
    ...draft,
    id: draft.id || id('draft'),
    updated_at: now
  };
  const i = (db.drafts || []).findIndex(d => d.id === full.id);
  const drafts = i >= 0 ? db.drafts!.map(d => (d.id === full.id ? full : d)) : [full, ...(db.drafts || [])];
  return { ...db, drafts };
}

export function removeDraft(db: Database, draftId: string): Database {
  return { ...db, drafts: (db.drafts || []).filter(d => d.id !== draftId) };
}

export function updateDraft(db: Database, draftId: string, patch: Partial<DraftCall>): Database {
  const existing = (db.drafts || []).find(d => d.id === draftId);
  if (!existing) return db;
  return upsertDraft(db, { ...existing, ...patch, id: draftId });
}

export function saveDraftAsCall(
  db: Database,
  draft: DraftCall,
  callPatch?: Partial<CallReview>,
  evidencePatch?: Partial<EvidenceMoment>[]
): Database {
  const now = nowIso();
  const call = {
    ...draft.call,
    ...callPatch,
    id: draft.call.id || id('call'),
    updated_at: now,
    created_at: draft.call.created_at || now,
    needs_review: false
  } as CallReview;

  const evidence = (evidencePatch || draft.evidence).map(e => ({
    ...e,
    call_id: call.id,
    id: e.id || id('ev')
  })) as EvidenceMoment[];

  let next = upsertCall(db, call);
  if (evidence.length) next = replaceEvidenceForCall(next, call.id, evidence);
  next = finalizeDatabaseState(next);
  return removeDraft(next, draft.id);
}
