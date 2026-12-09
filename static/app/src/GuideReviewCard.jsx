import React, { useEffect, useId, useRef, useState } from 'react';
import { invoke, router } from '@forge/bridge';

const messages = {
  draft_unavailable: 'No approved update for that guide version.',
  awaiting_publication: 'Publish the update in Confluence, then check again.',
  still_active: 'The previous instruction is still active in the guide.',
  insufficient_evidence: 'Check that the published guide includes the approved wording and preserves its other instructions.',
  ready_for_human_confirmation: 'The published update matches the approved wording.',
  resolved_verified: 'Published update verified.',
  confirmation_stale: 'The guide changed after confirmation. Review it again.',
};

async function request(name, viewed, fields = {}) {
  const response = await invoke(name, { viewed, ...fields });
  if (response?.ok) return response.data;
  const error = new Error(response?.message || 'The review could not be completed.');
  error.sourceUnavailable = response?.sourceUnavailable;
  throw error;
}

async function assessGuide(viewed, active) {
  const publication = await request('loadRovoTrialPublicationConfirmation', viewed);
  if (!active() || publication) return { publication };
  const alignment = await request('checkRovoTrialAlignment', viewed);
  if (!active() || !alignment.question) return { alignment };
  const saved = await request('loadRovoTrialDraft', viewed);
  if (!active() || saved) return { review: saved, saved: Boolean(saved) };
  const result = await request('suggestRovoTrialDraft', viewed);
  return { review: result.draft ? result : null, question: result.question,
    error: result.reason === 'daily_limit'
      ? 'The daily AI review limit for this site has been reached. Saved drafts and verification still work. Try again tomorrow.'
      : result.unavailable ? 'The model could not complete the review. Try again.' : null };
}

export default function GuideReviewCard({ report, doc, onAccessUnverified }) {
  const heading = useId();
  const dialogHeading = useId();
  const dialog = useRef(null);
  const locked = useRef(false);
  const mounted = useRef(false);
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState(null);
  const [recoveryVersion, setRecoveryVersion] = useState('');
  const viewed = {
    issueKey: report.issueKey, jiraUpdated: report.jiraUpdated, pageId: doc.pageId,
    pageVersion: doc.contentEvidence?.pageVersion, catalogue: doc.rovoTrialCatalogue,
    trialSelection: doc.rovoTrialSelection,
  };

  useEffect(() => {
    let active = true;
    mounted.current = true;
    assessGuide(viewed, () => active)
      .then(result => { if (active) setState(result); })
      .catch(error => {
        if (!active) return;
        if (error.sourceUnavailable) onAccessUnverified();
        else setState({ error: error.message });
      });
    return () => { active = false; mounted.current = false; };
  }, [report, doc]);

  useEffect(() => {
    if (decision) dialog.current?.showModal();
  }, [decision]);

  async function run(name, fields, onSuccess) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setState(previous => ({ ...previous, error: null }));
    try {
      const result = await request(name, viewed, fields);
      if (mounted.current) onSuccess(result);
    } catch (error) {
      if (!mounted.current) return;
      if (error.sourceUnavailable) onAccessUnverified();
      else setState(previous => ({ ...previous, error: error.message }));
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const { loading, error, question, review, saved, alignment, publication, rejected } = state;
  const verified = publication?.status === 'resolved_verified';
  const ready = publication?.status === 'ready_for_human_confirmation' && publication.verificationToken;
  const verificationVersion = saved ? review.source.pageVersion : Number(recoveryVersion);
  const draft = review?.draft;
  const hasRecovery = !loading && !saved && !verified;

  function verify() {
    run('recheckRovoTrialPublication', { reviewedVersion: verificationVersion }, result =>
      setState(previous => ({ ...previous, publication: result,
        ...(result.status === 'resolved_verified' ? { question: null, alignment: null } : {}),
      })));
  }

  function confirmDecision() {
    const approval = decision === 'approve';
    const fields = { confirmation: review.confirmation, ...(approval ? { draft } : {}) };
    run(approval ? 'saveRovoTrialDraft' : 'rejectRovoTrialDraft', fields, result => {
      setState(approval ? { review: result, saved: true } : { rejected: true });
      setDecision(null);
    });
  }

  return <article className="guideReview" aria-labelledby={heading} aria-busy={Boolean(loading || busy)}>
    <div className="sourceHead">
      <h2 id={heading}>{doc.title || 'Confluence guide'}</h2>
      <span className="tag">v{viewed.pageVersion}</span>
    </div>
    {loading && <p role="status">Checking this guide…</p>}
    {error && <p role="alert" className="reviewError">{error}</p>}
    {question && !verified && !ready && <div role="status"><h3>More information needed</h3><p>{question}</p></div>}
    {alignment && !verified && !ready && <>
      <h3>Keep the current instruction</h3>
      <p>{alignment.confirmedAt ? 'You confirmed the published instruction for this version.' :
        'The current Confluence instruction already covers the change declared in Jira.'}</p>
      {alignment.confirmation && <button type="button" disabled={busy}
        onClick={() => run('confirmRovoTrialAlignment', { confirmation: alignment.confirmation }, result =>
          setState(previous => ({ ...previous, alignment: result })))}>Confirm keep instruction</button>}
    </>}
    {draft && !verified && !ready && <>
      <h3>{saved ? 'Update approved' : 'Suggested documentation update'}</h3>
      <p>{draft.jiraQuote}</p>
      <div className="reviewComparison">
        <div><h4>Current documentation</h4><p>{draft.before}</p></div>
        <div><h4>Proposed documentation</h4><p>{draft.after}</p></div>
      </div>
      {review.impact?.retained?.length > 0 && <details className="reviewRetained">
        <summary>Instructions to preserve</summary>
        <ul>{review.impact.retained.map(item => <li key={item.path}>{item.quote}</li>)}</ul>
      </details>}
      {!saved && <>
        <button type="button" disabled={busy} onClick={() => setDecision('approve')}>Accept change</button>
        <button className="secondary" type="button" disabled={busy} onClick={() => setDecision('reject')}>Reject change</button>
      </>}
    </>}
    {rejected && <p role="status">Proposal rejected.</p>}
    {saved && !verified && <p role="status">Private draft saved. Publish the approved wording in Confluence, then verify the publication.</p>}
    {doc.url && <button className="secondary" type="button" onClick={() => router.open(doc.url)}>Open in Confluence ↗</button>}
    {saved && !verified && <button className="secondary" type="button" disabled={busy} onClick={verify}>Verify publication</button>}
    {hasRecovery && <details className="reviewRecovery">
      <summary>Recover a previously approved draft</summary>
      <div className="verifyControls">
        <label>Approved draft version <input type="number" min="1" step="1" value={recoveryVersion}
          disabled={busy} onChange={event => {
            setRecoveryVersion(event.target.value);
            setState(previous => ({ ...previous, publication: null }));
          }} /></label>
        <button className="secondary" type="button"
          disabled={busy || !Number.isSafeInteger(verificationVersion) || verificationVersion < 1}
          onClick={verify}>Verify publication</button>
      </div>
    </details>}
    {publication && <div role="status">
      <p>{messages[publication.status]}</p>
      <p>Reviewed v{publication.reviewedVersion} · Published v{publication.publishedVersion}</p>
    </div>}
    {ready && <button type="button" disabled={busy}
      onClick={() => run('confirmRovoTrialPublication', { verificationToken: publication.verificationToken }, result =>
        setState(previous => ({ ...previous, publication: result, question: null, alignment: null })))}>Confirm published update</button>}
    {decision && draft && <dialog ref={dialog} className="reviewDialog" aria-labelledby={dialogHeading}
      onCancel={event => { event.preventDefault(); if (!busy) setDecision(null); }}>
      <h2 id={dialogHeading}>{decision === 'approve' ? 'Confirm documentation update' : 'Reject proposed update'}</h2>
      <p>{decision === 'approve' ? 'Save this wording as a private draft for publication in Confluence?' :
        'Record your rejection of this proposal?'}</p>
      <blockquote>{draft.after}</blockquote>
      {error && <p role="alert" className="reviewError">{error}</p>}
      <div className="dialogActions">
        <button className="secondary" type="button" autoFocus disabled={busy} onClick={() => setDecision(null)}>Back</button>
        <button type="button" disabled={busy} onClick={confirmDecision}>
          {decision === 'approve' ? 'Confirm and save' : 'Confirm rejection'}
        </button>
      </div>
    </dialog>}
  </article>;
}
