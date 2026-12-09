import React, { useEffect, useRef, useState } from 'react';
import { invoke, realtime, rovo } from '@forge/bridge';
import DocumentationImpact from './DocumentationImpact.jsx';

const publicationStatus = {
  draft_unavailable: 'Your confirmed draft is unavailable for this version.',
  awaiting_publication: 'Publish a newer version in Confluence, then check again.',
  still_active: 'An instruction with the old value still appears active.',
  insufficient_evidence: 'The publication needs further review.',
  ready_for_human_confirmation: 'The published correction is ready for human confirmation.',
  resolved_verified: 'Your account confirmed the published correction.',
  confirmation_stale: 'The publication changed after confirmation. Start a new review.',
};
const publicationReasons = {
  baseline_unavailable: 'A supported verification baseline is unavailable for this draft.',
  replacement_unverified: 'The approved replacement was not found in the reviewed section.',
  batch_completion_unverified: 'The available evidence does not support the proposed completion condition for this run.',
  endpoint_replacement_unverified: 'The endpoint replacement needs a supported route change.',
  endpoint_retirement_unverified: 'Retirement of the old route for nominal production traffic is unverified.',
  endpoint_production_unverified: 'Deployment of the replacement in the affected production scope is unverified.',
  endpoint_citation_unverified: 'The Jira citation does not establish retirement of the old route.',
  scoped_setting_unverified: 'The publication needs a current instruction for the reviewed site or region.',
  procedure_prerequisite_unverified: 'Jira does not establish the proposed prerequisites for this procedure.',
  procedure_exception_unverified: 'A change to the existing recovery exception is unverified.',
  procedure_preflight_unverified: 'The required preflight or the evidence for its exception is unverified.',
  procedure_snapshot_unverified: 'The snapshot age check or its scope is unverified.',
  procedure_order_unverified: 'The approved step and the rest of the procedure must keep their reviewed order and structure.',
  exception_unverified: 'A protected exception could not be verified in its section.',
  instruction_unverified: 'An existing guide instruction could not be verified.',
  instruction_added_or_changed: 'A guide instruction was added or changed outside the approved replacement.',
  unresolved_legacy_reference: 'An old value still appears in a context that needs review.',
  unreviewed_value: 'A new or changed operational value needs review.',
  linked_content: 'The page contains references that this check could not verify.',
  embedded_content: 'The page contains embedded content that this check could not read.',
  hidden_content: 'The page contains hidden content that this check could not verify.',
  invalid_markup: 'Some page markup needs manual review.',
  empty_body: 'No readable page text was available.',
  body_too_large: 'The page exceeds the review size limit.',
  nesting_limit: 'Some content exceeds the nesting limit.',
  block_limit: 'Some content exceeds the review block limit.',
  nested_heading: 'A heading inside a list or table needs manual review.',
};
const findingLabels = {
  legacy_instruction: 'Old instruction',
  legacy_reference: 'Old reference to review',
  unreviewed_value: 'New value to review',
  unreviewed_instruction: 'Instruction to review',
};

function PublicationExcerpt({ evidence, label }) {
  return <div>
    <p className="note">{label} · {evidence.section.join(' › ') || 'Page'} · <code>{evidence.path}</code></p>
    <blockquote className="investigationQuote">{evidence.quote}</blockquote>
  </div>;
}

export default function RovoTrialControls({ viewed, report, doc, showModelCheck, showVerification, onAccessUnverified }) {
  const session = useRef(null);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [preview, setPreview] = useState(null);
  const [editedAfter, setEditedAfter] = useState(null);
  const [saved, setSaved] = useState(null);
  const [recoveryVersion, setRecoveryVersion] = useState('');
  const [publication, setPublication] = useState(null);
  const [alignment, setAlignment] = useState(null);
  const [question, setQuestion] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  function stopSession() {
    const active = session.current;
    session.current = null;
    active?.subscription?.unsubscribe();
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopSession();
    };
  }, []);

  async function call(name, fields = {}, isCurrent = () => mounted.current) {
    const response = await invoke(name, { viewed, ...fields });
    if (!isCurrent()) return undefined;
    if (response?.sourceUnavailable) onAccessUnverified?.();
    if (!response?.ok) throw new Error(response?.message || 'Rovo trial unavailable.');
    return response.data;
  }

  async function openTrial() {
    const active = {};
    session.current = active;
    const isCurrent = () => mounted.current && session.current === active;
    setBusy(true);
    setError('');
    setStatus('');
    setQuestion('');
    setSaved(null);
    setPublication(null);
    setAlignment(null);
    try {
      const enabled = await rovo.isEnabled();
      if (!isCurrent()) return;
      if (!enabled) throw new Error('Rovo is disabled on this site.');
      const trial = await call('startRovoTrial', {}, isCurrent);
      if (!isCurrent()) return;
      const agent = {
        type: 'forge',
        agentKey: 'driftsignal-staging-review',
        agentName: 'DriftSignal Review',
      };
      if (trial.mode === 'question') {
        await rovo.open({
          ...agent,
          prompt: 'Read the authorized evidence. Ask the returned evidence question in this chat. Reference: ' + trial.reference,
        });
        if (isCurrent()) setQuestion(trial.question ?? 'Continue with the evidence question in the Rovo chat.');
        return;
      }
      const subscription = await realtime.subscribeGlobal(trial.channel, async event => {
        if (!isCurrent() || active.receiving || typeof event?.proposal !== 'string') return;
        active.receiving = true;
        try {
          const result = await call('previewRovoTrialDraft', { proposal: event.proposal }, isCurrent);
          if (isCurrent()) {
            if (result.question) setQuestion(result.question);
            else {
              setPreview(result);
              setStatus('Review this draft before saving.');
            }
          }
        } catch (cause) {
          if (isCurrent()) setError(cause.message);
        } finally {
          if (isCurrent()) {
            stopSession();
            setWaiting(false);
            setBusy(false);
          }
        }
      }, { token: trial.subscriptionToken });
      if (!isCurrent()) {
        subscription.unsubscribe();
        return;
      }
      active.subscription = subscription;
      setWaiting(true);
      await rovo.open({
        ...agent,
        prompt: 'Review this case and return the supported draft to the Jira panel. Reference: ' + trial.reference,
      });
    } catch (cause) {
      if (isCurrent()) {
        setError(cause.message);
        setBusy(false);
        setWaiting(false);
        stopSession();
      }
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }

  function discardDraft() {
    stopSession();
    setWaiting(false);
    setPreview(null);
    setEditedAfter(null);
    setStatus('');
    setQuestion('');
    setError('');
  }

  async function run(name, fields, onSuccess) {
    setBusy(true);
    setError('');
    setStatus('');
    setQuestion('');
    setPublication(null);
    setAlignment(null);
    try {
      const result = await call(name, fields);
      if (mounted.current) onSuccess(result);
    } catch (cause) {
      if (mounted.current) setError(cause.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const activeDraft = preview ?? saved;
  const draft = activeDraft?.draft;
  const editing = editedAfter !== null;
  const editTooLong = editing && new TextEncoder().encode(editedAfter).length > 700;
  const version = saved ? saved.source.pageVersion : Number(recoveryVersion);
  const locked = busy || waiting || Boolean(preview);
  const verify = () => run('recheckRovoTrialPublication', { reviewedVersion: version }, setPublication);
  return <div className="privateReview">
    <strong>Rovo review</strong>
    <p className="note">Review the Jira evidence and proposed wording before saving a private draft.</p>
    <div className="investigationActions">
      {showVerification && <button type="button" className="secondary" disabled={locked}
        onClick={() => {
          setSaved(null);
          run('checkRovoTrialAlignment', {}, result => {
            if (result.question) setQuestion(result.question);
            else setAlignment(result);
          });
        }}>Check current alignment</button>}
      {showModelCheck && <button type="button" className="secondary" disabled={locked}
        onClick={() => {
          setSaved(null);
          run('suggestRovoTrialDraft', { retry: true }, result => {
            if (result.reason === 'daily_limit') setError('The daily AI review limit for this site has been reached. Try again tomorrow or open Rovo.');
            else if (result.unavailable) setError('The Forge model could not return a review. Try again or open Rovo.');
            else if (result.question) setQuestion(result.question);
            else {
              setPreview(result);
              setStatus(result.proposedBy === 'source_rule'
                ? 'Source-based suggestion ready. Review the evidence and exact wording before saving.'
                : 'AI suggestion ready. Review the evidence and exact wording before saving.');
            }
          });
        }}>Suggest a correction with AI</button>}
      <button type="button" className="secondary" disabled={locked} onClick={openTrial}>Review with Rovo</button>
      <button type="button" className="secondary" disabled={locked}
        onClick={() => run('loadRovoTrialDraft', {}, result => {
          setSaved(result);
          setStatus(result ? 'Saved draft loaded.' : 'No saved draft for these source versions.');
        })}>Load saved draft</button>
      {showModelCheck && <button type="button" className="secondary" disabled={locked}
        onClick={() => run('checkRovoTrialModel', {}, result => {
          if (!result.available) {
            setError('The configured Forge model did not return the expected test result.');
            return;
          }
          setStatus(result.model + ' responded in ' + result.durationMs + ' ms. Tokens in/out: '
            + (result.inputTokens ?? 'unknown') + '/' + (result.outputTokens ?? 'unknown') + '.');
        })}>Run synthetic model check</button>}
    </div>
    {waiting && <p className="note" role="status">Waiting for the Rovo draft in this panel.</p>}
    <DocumentationImpact report={report} doc={doc} review={activeDraft}
      question={question} saved={Boolean(saved && !preview)} publication={publication} alignment={alignment} />
    {alignment?.confirmation && <button type="button" className="secondary" disabled={locked}
      onClick={() => run('confirmRovoTrialAlignment', { confirmation: alignment.confirmation }, setAlignment)}>
      Confirm keep instruction
    </button>}
    {saved && !preview && !publication && showVerification &&
      <p className="note">Publish the approved wording using Open in Confluence, then verify the published page here.</p>}
    {editing && <label className="note">Edit the proposed instruction
      <textarea value={editedAfter} disabled={busy} onChange={event => setEditedAfter(event.target.value)} />
      {editTooLong && <span role="status">Use up to 700 bytes of text.</span>}
    </label>}
    {(waiting || preview) && <div className="investigationActions">
      {preview && (editing ? <>
        <button type="button" className="secondary"
          disabled={busy || !editedAfter.trim() || editTooLong || editedAfter === draft.after || editedAfter.trim() === draft.before.trim()}
          onClick={() => run('amendRovoTrialDraft', { confirmation: preview.confirmation, after: editedAfter }, result => {
            setPreview(result);
            setEditedAfter(null);
            setStatus('Review this draft before saving.');
          })}>Review amended draft</button>
        <button type="button" className="secondary" disabled={busy}
          onClick={() => setEditedAfter(null)}>Back to draft</button>
      </> : <>
        <button type="button" className="secondary" disabled={busy}
          onClick={() => run('saveRovoTrialDraft', { confirmation: preview.confirmation, draft: preview.draft }, result => {
            setSaved(result);
            setPreview(null);
            setStatus('Private draft saved.');
          })}>Confirm and save this draft</button>
        <button type="button" className="secondary" disabled={busy}
          onClick={() => setEditedAfter(draft.after)}>Edit proposal</button>
      </>)}
      <button type="button" className="secondary" disabled={busy} onClick={discardDraft}>Cancel Rovo trial</button>
    </div>}
    {showVerification && <div className="investigationDetail">
      {saved ? <button type="button" className="secondary" disabled={locked} onClick={verify}>Verify published page</button>
        : <details>
          <summary>Recover a previously approved draft</summary>
          <div className="verifyControls">
            <label>Approved draft version
              <input type="number" min="1" step="1" value={recoveryVersion} disabled={locked}
                onChange={event => { setRecoveryVersion(event.target.value); setPublication(null); }} />
            </label>
            <button type="button" className="secondary" disabled={locked || !Number.isSafeInteger(version) || version < 1}
              onClick={verify}>Verify published page</button>
          </div>
        </details>}
      {publication && <div>
        <p role="status">{publicationStatus[publication.status]}</p>
        <p className="note">Reviewed v{publication.reviewedVersion} · Published v{publication.publishedVersion}
          {Number.isInteger(publication.catalogueVersion) ? ' · Catalogue v' + publication.catalogueVersion : ''}</p>
        {Number.isSafeInteger(publication.confirmedAt) &&
          <p className="note">Confirmed {new Date(publication.confirmedAt).toLocaleString()}</p>}
        {Number.isInteger(publication.reviewedBlocks) &&
          <p className="note">{publication.reviewedBlocks} text blocks checked.</p>}
        {Boolean(publication.reasons?.length) && <ul className="note">
          {publication.reasons.map(reason => <li key={reason}>{publicationReasons[reason]}</li>)}
        </ul>}
        {publication.replacement && <PublicationExcerpt evidence={publication.replacement} label="Published replacement" />}
        {publication.preservedExceptions?.map((evidence, index) =>
          <PublicationExcerpt key={index} evidence={evidence} label="Preserved exception" />)}
        {publication.preservedInstructions?.map((evidence, index) =>
          <PublicationExcerpt key={index} evidence={evidence} label="Preserved guide instruction" />)}
        {publication.findings?.map((finding, index) =>
          <PublicationExcerpt key={index} evidence={finding} label={findingLabels[finding.reason]} />)}
        {publication.status === 'ready_for_human_confirmation' && publication.verificationToken &&
          <button type="button" className="secondary" disabled={locked}
            onClick={() => run('confirmRovoTrialPublication', { verificationToken: publication.verificationToken }, result =>
              setPublication({ ...publication, ...result, verificationToken: null }))}>
            Confirm verified correction
          </button>}
      </div>}
    </div>}
    {status && <p className="note" role="status">{status}</p>}
    {error && <p className="message danger" role="alert">{error}</p>}
  </div>;
}
