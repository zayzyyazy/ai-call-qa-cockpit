import { useEffect, useRef, useState } from 'react';
import type { Database } from '../../services/storageService';
import type { CallReview, TranscriptSegment } from '../../types/CallReview';
import type { EvidenceMoment } from '../../types/EvidenceMoment';
import { callerRequestLabels } from '../../utils/anliegen';
import { deriveMainIssue } from '../../utils/issueLabels';
import { finalizeDatabaseState } from '../../services/issuePatternService';
import { shortCallId, id } from '../../utils/text';
import { deleteEvidence, replaceEvidenceForCall, upsertEvidence } from '../../services/evidenceService';
import { upsertCall } from '../../services/callsService';
import { reanalyzeCall } from '../../services/openaiService';
import { loadPlayableAudioUrl, openRecording, revokePlayableAudioUrl, revealRecording } from '../../services/audioStorageService';
import { nowIso, secondsToClock } from '../../utils/dates';
import { Modal } from '../ui/Modal';
import { Badge } from '../ui/Badge';
import { InvestigationPanel } from '../ask-ai/InvestigationPanel';
import { ConfirmDeleteModal } from '../ui/ConfirmDeleteModal';
import { toggleCallFlag } from '../../services/callTriageService';
import { deleteCall } from '../../services/callsService';
import { CallerRequestTag } from './CallerRequestTag';
import { ResultPill } from './ResultPill';
import { LightweightEvidenceModal } from './LightweightEvidenceModal';
import { TranscriptSelectionToolbar } from './TranscriptSelectionToolbar';
import { SelectionAiPanel } from './SelectionAiPanel';
import { EditableAnalysisPanel } from './EditableAnalysisPanel';
import { TranscriptReviewPanel } from './TranscriptReviewPanel';
import { FullscreenButton, FullscreenPanel } from '../ui/FullscreenPanel';
import { inferEvidenceMetadata } from '../../utils/inferEvidence';
import type { mergeSegmentSelection } from '../../utils/transcriptContext';

function CallAudioPlayer({ call, seekSeconds }: { call: CallReview; seekSeconds?: number }) {
  const [src, setSrc] = useState<string>();
  const [playError, setPlayError] = useState('');
  const [rate, setRate] = useState(1);
  const audioRef = useRef<HTMLAudioElement>(null);
  const srcRef = useRef<string | undefined>(undefined);
  const hasStored = !!call.audio_local_path || !!call.audio_storage_key;
  const openPath = call.audio_local_path;

  useEffect(() => {
    let active = true;
    setPlayError('');
    if (!call.audio_local_path && !call.audio_storage_key) return;
    loadPlayableAudioUrl(call.audio_local_path, call.audio_storage_key).then(url => {
      if (!active) return;
      if (!url) {
        setPlayError('Playback unavailable — use Reveal in Finder or re-import audio.');
        return;
      }
      srcRef.current = url;
      setSrc(url);
    });
    return () => {
      active = false;
      revokePlayableAudioUrl(srcRef.current);
    };
  }, [call.audio_local_path, call.audio_storage_key, call.id]);

  useEffect(() => {
    if (seekSeconds != null && audioRef.current) {
      audioRef.current.currentTime = Math.max(0, seekSeconds);
      void audioRef.current.play().catch(() => undefined);
    }
  }, [seekSeconds]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate, src]);

  if (!hasStored) return <p className="muted">No app-managed recording. Re-import audio to persist a local copy.</p>;
  return (
    <div className="audio-bar">
      <p className="muted stored-audio-label">
        {call.audio_file_name || 'Recording'}
        {call.audio_file_size ? ` · ${Math.round(call.audio_file_size / 1024)} KB` : ''}
        {call.audio_local_path ? ' · stored in app' : ' · browser storage'}
      </p>
      {src ? (
        <audio
          ref={audioRef}
          controls
          src={src}
          className="inline-audio"
          onError={() => setPlayError('Embedded player failed — open via Finder.')}
        />
      ) : (
        <p className="muted">Loading audio…</p>
      )}
      <div className="row wrap audio-controls">
        <label className="field inline-field">
          <span>Speed</span>
          <select value={rate} onChange={e => setRate(Number(e.target.value))}>
            <option value={0.75}>0.75×</option>
            <option value={1}>1×</option>
            <option value={1.25}>1.25×</option>
            <option value={1.5}>1.5×</option>
          </select>
        </label>
      </div>
      {playError && <p className="error">{playError}</p>}
      <div className="btn-group">
        <button type="button" className="btn-sm primary-soft" disabled={!openPath} onClick={() => openRecording(openPath).catch(e => alert(e.message))}>Open recording</button>
        <button type="button" className="btn-sm" disabled={!openPath} onClick={() => revealRecording(openPath).catch(e => alert(e.message))}>Reveal in Finder</button>
      </div>
    </div>
  );
}

export function CallDetailView({
  call,
  db,
  setDb,
  initialEvidenceId,
  onClose,
  onEdit
}: {
  call: CallReview;
  db: Database;
  setDb: (db: Database) => void;
  initialEvidenceId?: string;
  onClose: () => void;
  onEdit?: () => void;
}) {
  const evidence = db.evidence.filter(e => e.call_id === call.id);
  const mainIssue = deriveMainIssue(call, evidence);
  const [ask, setAsk] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [transcriptFs, setTranscriptFs] = useState(false);
  const [evidenceFs, setEvidenceFs] = useState(false);
  const [highlightedEvidenceId, setHighlightedEvidenceId] = useState(initialEvidenceId);
  const [highlightDraft, setHighlightDraft] = useState<EvidenceMoment | null>(null);
  const [transcriptRange, setTranscriptRange] = useState<ReturnType<typeof mergeSegmentSelection> | null>(null);
  const [selectionAiOpen, setSelectionAiOpen] = useState(false);
  const [callNotesDraft, setCallNotesDraft] = useState(call.reviewer_call_notes || '');

  useEffect(() => {
    setCallNotesDraft(call.reviewer_call_notes || '');
  }, [call.id, call.reviewer_call_notes]);
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [reanalyzing, setReanalyzing] = useState(false);
  const [audioSeek, setAudioSeek] = useState<number | undefined>();
  const [deleteCallOpen, setDeleteCallOpen] = useState(false);
  const [deleteEvidenceId, setDeleteEvidenceId] = useState<string | null>(null);
  const [investigationSeed, setInvestigationSeed] = useState('');
  const [highlightEvidenceId, setHighlightEvidenceId] = useState<string | undefined>();

  const sortedEvidence = [...evidence].sort((a, b) => (a.timestamp_start_seconds || 0) - (b.timestamp_start_seconds || 0));

  function jumpToTranscript(seconds?: number) {
    setShowTranscript(true);
    if (seconds != null) {
      setAudioSeek(seconds);
      requestAnimationFrame(() => document.getElementById(`seg-${Math.round(seconds)}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    }
  }

  function openCreateEvidence(range: ReturnType<typeof mergeSegmentSelection>) {
    const now = nowIso();
    setHighlightDraft({
      id: id('ev'),
      call_id: call.id,
      speaker: range.speaker,
      moment_type: 'manual_highlight',
      severity: 'medium',
      timestamp_start_seconds: range.start,
      timestamp_end_seconds: range.end,
      quote_or_transcript_excerpt: range.text.slice(0, 280),
      segment_starts: range.indices.map(i => segments[i]?.start).filter((n): n is number => n != null),
      explanation: '',
      recommended_fix: '',
      voice_cue_notes: '',
      source: 'manual',
      created_at: now,
      updated_at: now
    });
  }

  function saveReviewerEvidence(label: string, note: string) {
    if (!highlightDraft) return;
    const inferred = inferEvidenceMetadata(
      { ...highlightDraft, reviewer_label: label, reviewer_note: note },
      call
    );
    const moment: EvidenceMoment = {
      ...highlightDraft,
      ...inferred,
      reviewer_label: label,
      reviewer_note: note,
      explanation: note || inferred.explanation || label,
      source: 'manual',
      updated_at: nowIso()
    } as EvidenceMoment;
    const next = upsertEvidence(db, moment);
    setDb(next);
    setHighlightedEvidenceId(moment.id);
    setHighlightDraft(null);
    setTranscriptRange(null);
  }

  function saveHighlight(moment: EvidenceMoment) {
    const next = upsertEvidence(db, moment);
    setDb(next);
    setHighlightedEvidenceId(moment.id);
    setHighlightDraft(null);
    setTranscriptRange(null);
  }

  function toggleEvidencePin(evidenceId: string) {
    const ev = db.evidence.find(e => e.id === evidenceId);
    if (!ev) return;
    setDb(upsertEvidence(db, { ...ev, pinned: !ev.pinned, updated_at: nowIso() }));
  }

  function persistCall(patch: Partial<CallReview>) {
    setDb(upsertCall(db, { ...call, ...patch, updated_at: nowIso() }));
  }

  async function runReanalyze() {
    if (!call.transcript?.trim()) {
      alert('No transcript on this call.');
      return;
    }
    setReanalyzing(true);
    try {
      const manual = evidence.filter(e => e.source === 'manual' || !e.source);
      const { call: nextCall, evidence: nextEvidence } = await reanalyzeCall(db.settings, call, manual);
      setDb(finalizeDatabaseState(replaceEvidenceForCall(upsertCall(db, nextCall), call.id, nextEvidence)));
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Re-analysis failed');
    } finally {
      setReanalyzing(false);
    }
  }

  const segments = call.transcript_segments?.length
    ? call.transcript_segments
    : call.transcript.split('\n').filter(Boolean).map((line, i) => ({ start: i, end: i + 1, text: line, speaker: 'unknown' as const }));

  const filteredSegments = segments.filter(s => !transcriptQuery || s.text.toLowerCase().includes(transcriptQuery.toLowerCase()));

  function openNoteFromRange() {
    if (!transcriptRange) return;
    openCreateEvidence(transcriptRange);
  }

  function applySelectionNote(moment: EvidenceMoment) {
    saveHighlight(moment);
    setSelectionAiOpen(false);
    setTranscriptRange(null);
  }

  const selectionSegment: TranscriptSegment | undefined = transcriptRange
    ? {
        start: transcriptRange.start,
        end: transcriptRange.end,
        text: transcriptRange.text,
        speaker: transcriptRange.speaker
      }
    : undefined;

  function scrollToEvidence(evidenceId: string) {
    setHighlightedEvidenceId(evidenceId);
    document.getElementById(`ev-${evidenceId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  const transcriptBody = filteredSegments.length ? (
    <TranscriptReviewPanel
      segments={segments}
      filteredSegments={filteredSegments}
      evidence={evidence}
      highlightedEvidenceId={highlightedEvidenceId}
      onSelectRange={range => setTranscriptRange(range.text.length >= 3 ? range : null)}
      onScrollToEvidence={scrollToEvidence}
      onJumpToTime={s => jumpToTranscript(s)}
    />
  ) : (
    <pre className="transcript tall">{call.transcript || 'No transcript yet.'}</pre>
  );

  const triageBtn = (key: Parameters<typeof toggleCallFlag>[2], label: string, on?: boolean) => (
    <button
      type="button"
      className={`triage-btn${on ? ' on' : ''}`}
      onClick={() => setDb(toggleCallFlag(db, call.id, key))}
    >
      {label}
    </button>
  );

  return (
    <>
      <Modal title={shortCallId(call.call_id)} onClose={onClose} wide>
        <div className={`call-detail-layout${ask ? ' with-investigation' : ''}`}>
          <div className="call-detail-v2">
          <header className="call-detail-top">
            <div>
              <h2>{shortCallId(call.call_id)}</h2>
              <p className="muted">{call.date} · {secondsToClock(call.duration_seconds)}</p>
              <div className="triage-badges">
                {call.pinned && <span className="pin-badge">Pinned</span>}
                {call.critical && <span className="pin-badge critical">Critical</span>}
                {call.needs_review && <span className="pin-badge review">Needs review</span>}
              </div>
            </div>
            <ResultPill status={call.solved_status} />
          </header>

          <div className="triage-toolbar row wrap">
            {triageBtn('pinned', 'Pin', call.pinned)}
            {triageBtn('critical', 'Critical', call.critical)}
            {triageBtn('needs_review', 'Needs review', call.needs_review)}
            {triageBtn('watch_later', 'Watch later', call.watch_later)}
            {triageBtn('investigation_starred', 'Star', call.investigation_starred)}
            {triageBtn('training_example', 'Training ex.', call.training_example)}
          </div>

          <CallAudioPlayer call={call} seekSeconds={audioSeek} />

          <EditableAnalysisPanel call={call} mainIssue={mainIssue} onSave={persistCall} />

          <div className="kpi-strip">
            <div><span className="label">Caller request</span><CallerRequestTag category={call.anliegen} /></div>
            <div><span className="label">Main issue</span><b>{mainIssue}</b></div>
            <div><span className="label">Rating</span><b>{call.overall_rating}/10</b></div>
            <div><span className="label">Workflow</span><b>{call.workflow_node || '—'}</b></div>
          </div>

          <section className="detail-section call-notes-section">
            <h3>Full call notes</h3>
            <p className="muted">Your persistent QA / engineering observations for this call.</p>
            <textarea
              className="call-notes-area"
              value={callNotesDraft}
              onChange={e => setCallNotesDraft(e.target.value)}
              onBlur={() => {
                if (callNotesDraft !== (call.reviewer_call_notes || '')) {
                  persistCall({ reviewer_call_notes: callNotesDraft });
                }
              }}
              placeholder="QA findings, escalation comments, customer behavior, engineering notes…"
              rows={5}
            />
          </section>

          <section className="detail-section">
            <div className="row between">
              <h3>Evidence timeline</h3>
              <div className="row">
                <span className="muted">
                  {sortedEvidence.filter(e => e.source === 'manual').length} yours ·{' '}
                  {sortedEvidence.filter(e => e.source === 'ai' || e.source === 'ai_suggested').length} AI
                </span>
                <FullscreenButton onClick={() => setEvidenceFs(true)} />
              </div>
            </div>
            <div className="evidence-events compact-timeline">
              {sortedEvidence.map(e => {
                const isAi = e.source === 'ai' || e.source === 'ai_suggested';
                return (
                <article
                  id={`ev-${e.id}`}
                  className={`evidence-event${highlightedEvidenceId === e.id ? ' active' : ''}${e.source === 'manual' ? ' manual' : ''}${isAi ? ' ai-suggested' : ''}${e.pinned ? ' pinned' : ''}`}
                  key={e.id}
                  onClick={() => {
                    setHighlightedEvidenceId(e.id);
                    jumpToTranscript(e.timestamp_start_seconds);
                  }}
                >
                  <div className="evidence-event-head">
                    <span className="ev-time">{secondsToClock(e.timestamp_start_seconds)}</span>
                    <strong className="ev-label">{e.reviewer_label || e.moment_type.replace(/_/g, ' ')}</strong>
                    {isAi && <Badge tone="yellow">AI suggested</Badge>}
                    {e.source === 'manual' && <Badge tone="blue">Reviewer</Badge>}
                    {e.pinned && <Badge tone="neutral">Pinned</Badge>}
                  </div>
                  <blockquote>{e.quote_or_transcript_excerpt}</blockquote>
                  {(e.reviewer_note || e.explanation) && (
                    <p className="ev-why">{e.reviewer_note || e.explanation}</p>
                  )}
                  <div className="btn-group" onClick={ev => ev.stopPropagation()}>
                    <button type="button" className="btn-sm" onClick={() => jumpToTranscript(e.timestamp_start_seconds)}>Transcript</button>
                    <button type="button" className={`btn-sm${e.pinned ? ' on' : ''}`} onClick={() => toggleEvidencePin(e.id)}>{e.pinned ? 'Unpin' : 'Pin'}</button>
                    <button type="button" className="btn-sm" onClick={() => { setAsk(true); setHighlightEvidenceId(e.id); setInvestigationSeed(e.quote_or_transcript_excerpt); }}>Ask AI</button>
                    <button type="button" className="btn-sm btn-danger-soft" onClick={() => setDeleteEvidenceId(e.id)}>Delete</button>
                  </div>
                </article>
              );})}
              {!sortedEvidence.length && (
                <p className="muted">No evidence yet. Select transcript lines (click, drag, or Shift+click) then Create evidence.</p>
              )}
            </div>
          </section>

          <section className="detail-section transcript-section">
            <p className="muted transcript-hint">Click or drag across lines · Shift+click for range · then create evidence or ask AI.</p>
            <div className="row between transcript-toolbar">
              <button type="button" className="btn-text" onClick={() => setShowTranscript(v => !v)}>{showTranscript ? 'Hide transcript' : 'Show transcript'}</button>
              {showTranscript && (
                <>
                  <input className="search compact" placeholder="Search transcript…" value={transcriptQuery} onChange={e => setTranscriptQuery(e.target.value)} />
                  <FullscreenButton onClick={() => setTranscriptFs(true)} />
                  <button type="button" className="btn-sm" onClick={() => navigator.clipboard.writeText(call.transcript || '')}>Copy</button>
                </>
              )}
            </div>
            {showTranscript && transcriptRange && !highlightDraft && !selectionAiOpen && (
              <TranscriptSelectionToolbar
                quote={transcriptRange.text}
                lineCount={transcriptRange.indices.length}
                onCreateEvidence={openNoteFromRange}
                onDiscussAi={() => setSelectionAiOpen(true)}
                onClear={() => setTranscriptRange(null)}
              />
            )}
            {showTranscript && transcriptBody}
          </section>

          <footer className="detail-footer">
            {onEdit && <button type="button" className="btn-sm primary-soft" onClick={onEdit}>Edit call</button>}
            <button type="button" className={`btn-sm${ask ? ' primary-soft' : ''}`} onClick={() => setAsk(!ask)}>Investigate</button>
            <button type="button" className="btn-sm primary-soft" disabled={reanalyzing} onClick={runReanalyze}>
              {reanalyzing ? 'Re-analyzing…' : 'Re-analyze call'}
            </button>
            <button type="button" className="btn-sm btn-danger-soft" onClick={() => setDeleteCallOpen(true)}>Delete call</button>
          </footer>
          </div>
          {ask && (
            <InvestigationPanel
              db={db}
              setDb={setDb}
              focus={{
                type: 'call',
                relatedId: call.id,
                evidenceId: highlightEvidenceId,
                highlightQuote: investigationSeed
              }}
              onClose={() => setAsk(false)}
            />
          )}
        </div>
      </Modal>

      {highlightDraft && (
        <LightweightEvidenceModal
          draft={highlightDraft}
          segmentCount={transcriptRange?.indices.length || 1}
          onCancel={() => setHighlightDraft(null)}
          onSave={saveReviewerEvidence}
        />
      )}

      {selectionAiOpen && transcriptRange && selectionSegment && (
        <SelectionAiPanel
          call={call}
          db={db}
          excerpt={transcriptRange.text}
          segment={selectionSegment}
          onApplyNote={applySelectionNote}
          onClose={() => setSelectionAiOpen(false)}
        />
      )}

      {deleteCallOpen && (
        <ConfirmDeleteModal
          title="Delete call review?"
          description="Removes this call and all linked evidence from local storage."
          onCancel={() => setDeleteCallOpen(false)}
          onConfirm={() => {
            setDb(deleteCall(db, call.id));
            onClose();
          }}
        />
      )}

      {deleteEvidenceId && (
        <ConfirmDeleteModal
          title="Delete evidence moment?"
          description="Removes this evidence from the timeline. Manual highlights cannot be recovered."
          onCancel={() => setDeleteEvidenceId(null)}
          onConfirm={() => {
            setDb(deleteEvidence(db, deleteEvidenceId));
            setDeleteEvidenceId(null);
          }}
        />
      )}

      {transcriptFs && (
        <FullscreenPanel title={`Transcript · ${shortCallId(call.call_id)}`} onClose={() => setTranscriptFs(false)}>
          <div className="row wrap" style={{ marginBottom: 10 }}>
            <input className="search" placeholder="Search transcript…" value={transcriptQuery} onChange={e => setTranscriptQuery(e.target.value)} />
          </div>
          {transcriptBody}
        </FullscreenPanel>
      )}

      {evidenceFs && (
        <FullscreenPanel title={`Evidence · ${shortCallId(call.call_id)}`} onClose={() => setEvidenceFs(false)}>
          <div className="evidence-events">
            {sortedEvidence.map(e => (
              <article className="evidence-event" key={e.id}>
                <div className="evidence-event-head">
                  <span className="ev-time">{secondsToClock(e.timestamp_start_seconds)}</span>
                  <Badge tone={e.severity === 'high' ? 'red' : 'yellow'}>{e.moment_type.replace(/_/g, ' ')}</Badge>
                </div>
                <blockquote>{e.quote_or_transcript_excerpt}</blockquote>
                {e.explanation && <p>{e.explanation}</p>}
                {e.recommended_fix && <p><b>Fix:</b> {e.recommended_fix}</p>}
              </article>
            ))}
          </div>
        </FullscreenPanel>
      )}
    </>
  );
}
