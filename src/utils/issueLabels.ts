import type { CallReview, MainIssueLabel } from '../types/CallReview';
import type { EvidenceMoment, EvidenceMomentType } from '../types/EvidenceMoment';
import { normalizeMomentType } from './transcriptHeuristics';

export const MAIN_ISSUE_LABELS: MainIssueLabel[] = [
  'Authentication failure',
  'Repeated authentication',
  'Missing alternative verification',
  'Caller interrupted / cut off',
  'Long pause / dead air',
  'Wrong intent / wrong workflow',
  'Missing integration',
  'Knowledge gap',
  'Product availability issue',
  'Escalated to human',
  'No major issue'
];

const MAIN_ISSUE_SET = new Set<string>(MAIN_ISSUE_LABELS);

const momentToMain: Partial<Record<EvidenceMomentType, MainIssueLabel>> = {
  repeated_authentication: 'Repeated authentication',
  missing_alternative_verification: 'Missing alternative verification',
  caller_cut_off: 'Caller interrupted / cut off',
  long_pause: 'Long pause / dead air',
  wrong_workflow: 'Wrong intent / wrong workflow',
  missing_integration: 'Missing integration',
  unresolved_request: 'Knowledge gap',
  escalation: 'Escalated to human',
  product_availability: 'Product availability issue',
  authentication_friction: 'Repeated authentication',
  repeated_question: 'Repeated authentication'
};

const priority: EvidenceMomentType[] = [
  'missing_alternative_verification',
  'repeated_authentication',
  'authentication_friction',
  'caller_cut_off',
  'long_pause',
  'wrong_workflow',
  'missing_integration',
  'product_availability',
  'unresolved_request',
  'escalation'
];

const AI_MAIN_ALIASES: Record<string, MainIssueLabel> = {
  'auth issue': 'Repeated authentication',
  'authentication issue': 'Authentication failure',
  'authentication failure': 'Authentication failure',
  'repeated authentication': 'Repeated authentication',
  'interruption': 'Caller interrupted / cut off',
  'long pause': 'Long pause / dead air',
  'workflow issue': 'Wrong intent / wrong workflow',
  'escalation': 'Escalated to human',
  'needs review': 'No major issue'
};

export function normalizeMainIssueLabel(value: string): MainIssueLabel | null {
  const trimmed = value.trim();
  if (MAIN_ISSUE_SET.has(trimmed)) return trimmed as MainIssueLabel;
  const key = trimmed.toLowerCase();
  if (AI_MAIN_ALIASES[key]) return AI_MAIN_ALIASES[key];
  for (const label of MAIN_ISSUE_LABELS) {
    if (label.toLowerCase() === key) return label;
  }
  return null;
}

export function deriveMainIssue(call: Partial<CallReview>, evidence: EvidenceMoment[]): MainIssueLabel {
  if (call.solved_status === 'yes' && evidence.length === 0) return 'No major issue';

  const fromAi = normalizeMainIssueLabel(String(call.primary_issue_label || ''));
  if (fromAi && fromAi !== 'No major issue') return fromAi;

  for (const type of priority) {
    if (evidence.some(e => normalizeMomentType(e.moment_type) === type)) {
      const label = momentToMain[type];
      if (label) return label;
    }
  }
  if (call.caller_cut_off) return 'Caller interrupted / cut off';
  if (call.awkward_pauses) return 'Long pause / dead air';
  if (call.identification_problem) return 'Repeated authentication';
  if (call.missing_integration) return 'Missing integration';
  if (fromAi) return fromAi;
  return 'No major issue';
}

export const compactMainIssue = deriveMainIssue;
