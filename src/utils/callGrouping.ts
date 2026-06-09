import type { CallReview, SolvedStatus } from '../types/CallReview';
import type { EvidenceMoment } from '../types/EvidenceMoment';
import type { MainIssueLabel } from '../types/CallReview';
import { callerRequestLabels } from './anliegen';
import { deriveMainIssue, normalizeMainIssueLabel } from './issueLabels';
import { normalizeCallerRequest, normalizeResult } from './filterNormalize';

export type CallGroupKey = string;

export interface CallGroup {
  key: CallGroupKey;
  title: string;
  kind: 'issue' | 'request' | 'result';
  calls: CallReview[];
}

const RESULT_TITLES: Record<SolvedStatus, string> = {
  yes: 'Completed (yes)',
  partially: 'Partial / escalated',
  no: 'Unresolved (no)'
};

export function getCallGroupTitle(call: CallReview, evidence: EvidenceMoment[]): string {
  const mainIssue = deriveMainIssue(call, evidence);
  if (mainIssue !== 'No major issue') return mainIssue;
  const req = normalizeCallerRequest(call.anliegen);
  if (req !== 'other') return callerRequestLabels[req];
  return RESULT_TITLES[normalizeResult(call.solved_status)];
}

export function getCallGroupKey(call: CallReview, evidence: EvidenceMoment[]): CallGroupKey {
  const mainIssue = deriveMainIssue(call, evidence);
  if (mainIssue !== 'No major issue') return `issue:${mainIssue}`;
  const req = normalizeCallerRequest(call.anliegen);
  if (req !== 'other') return `request:${req}`;
  return `result:${normalizeResult(call.solved_status)}`;
}

export function groupCalls(calls: CallReview[], allEvidence: EvidenceMoment[]): CallGroup[] {
  const byKey = new Map<CallGroupKey, CallReview[]>();

  for (const call of calls) {
    const ev = allEvidence.filter(e => e.call_id === call.id);
    const key = getCallGroupKey(call, ev);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(call);
  }

  const groups: CallGroup[] = [];
  for (const [key, groupCalls] of byKey) {
    const sample = groupCalls[0];
    const ev = allEvidence.filter(e => e.call_id === sample.id);
    const title = getCallGroupTitle(sample, ev);
    const kind = key.startsWith('issue:') ? 'issue' : key.startsWith('request:') ? 'request' : 'result';
    groups.push({ key, title, kind, calls: groupCalls });
  }

  const issueOrder: MainIssueLabel[] = [
    'Authentication failure',
    'Repeated authentication',
    'Missing alternative verification',
    'Caller interrupted / cut off',
    'Long pause / dead air',
    'Missing integration',
    'Wrong intent / wrong workflow',
    'Escalated to human',
    'Product availability issue',
    'Knowledge gap',
    'No major issue'
  ];

  return groups.sort((a, b) => {
    const aIssue = normalizeMainIssueLabel(a.title);
    const bIssue = normalizeMainIssueLabel(b.title);
    const ai = aIssue ? issueOrder.indexOf(aIssue) : 99;
    const bi = bIssue ? issueOrder.indexOf(bIssue) : 99;
    if (ai !== bi) return ai - bi;
    const newestA = Math.max(...a.calls.map(c => Date.parse(c.date) || 0));
    const newestB = Math.max(...b.calls.map(c => Date.parse(c.date) || 0));
    return newestB - newestA;
  });
}

export function groupStats(calls: CallReview[], allEvidence: EvidenceMoment[]) {
  let pinned = 0;
  let highSeverity = 0;
  const results: Record<SolvedStatus, number> = { yes: 0, partially: 0, no: 0 };

  for (const call of calls) {
    if (call.pinned) pinned++;
    const ev = allEvidence.filter(e => e.call_id === call.id);
    if (ev.some(e => e.severity === 'high') || call.critical) highSeverity++;
    results[normalizeResult(call.solved_status)]++;
  }

  const topResult = (Object.entries(results).sort((a, b) => b[1] - a[1])[0]?.[0] || 'no') as SolvedStatus;
  const newest = calls.reduce((best, c) => (String(c.date) > String(best) ? c.date : best), '');

  return { pinned, highSeverity, topResult, newest, count: calls.length };
}
