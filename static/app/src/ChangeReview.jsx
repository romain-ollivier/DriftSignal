import React, { useEffect, useRef, useState } from 'react';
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

function viewedSource(report, doc) {
  return {
    issueKey: report.issueKey,
    jiraUpdated: report.jiraUpdated,
    pageId: doc.pageId,
    pageVersion: doc.contentEvidence?.pageVersion,
    catalogue: doc.rovoTrialCatalogue,
    trialSelection: doc.rovoTrialSelection,
  };
}

function reviewSummary(review) {
  const source = review.draft.jiraQuote.trim().replace(/\s+/gu, ' ');
  const firstSentence = source.split(/(?<=[.!?])\s+(?=[A-ZÀ-ÖØ-Þ])/u)[0];
  const change = firstSentence.endsWith('.') || /[!?]$/u.test(firstSentence) ? firstSentence : firstSentence + '.';
  return change + ' The Confluence instruction below needs to be updated.';
}

async function request(name, payload) {
  const result = await invoke(name, payload);
  if (!result?.ok) throw new Error(result?.message || 'The review could not be completed.');
  return result.data;
}

export default function ChangeReview({ issueKey, onAccessUnverified }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({});
  const [confirming, setConfirming] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [reviewedVersion, setReviewedVersion] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const dialog = useRef(null);

  useEffect(() => {
    if (confirming) dialog.current?.showModal();
  }, [confirming]);

  async function analyze(report, doc, isCurrent, publishResult) {
    const viewed = viewedSource(report, doc);
    const publication = await request('loadRovoTrialPublicationConfirmation', { viewed });
    if (!isCurrent()) return;
    if (publication) {
      publishResult({ report, doc, viewed, publication });
      return;
    }
    const alignment = await request('checkRovoTrialAlignment', { viewed });
    if (!isCurrent()) return;
    if (!alignment.question) {
      publishResult({ report, doc, viewed, alignment });
      return;
    }
    const saved = await request('loadRovoTrialDraft', { viewed });
    if (!isCurrent()) return;
    if (saved) {
      publishResult({ report, doc, viewed, review: saved, saved: true });
      return;
    }
    const review = await request('suggestRovoTrialDraft', { viewed });
    if (isCurrent()) {
      publishResult({ report, doc, viewed, review: review.draft ? review : null,
        question: review.question, error: review.unavailable ? 'The model could not complete the review. Try again.' : null });
    }
  }

  useEffect(() => {
    if (!issueKey) return;
    let active = true;
    const current = ++generation.current;
    const isCurrent = () => active && generation.current === current;
    setState({ loading: true });
    setConfirming(false);
    setVerifying(false);
    setReviewedVersion('');
    lock.current = false;
    setBusy(false);
    async function start() {
      try {
        const report = await request('startInvestigation', { issueKey });
        if (!isCurrent()) return;
        if (report.coverage?.catalogueAmbiguous) {
          setState({ question: 'The catalogues point to different guides. Which published guide applies to this change?' });
          return;
        }
        const eligible = report.documents.filter(doc => doc.rovoTrial && doc.rovoTrialModel && doc.rovoTrialVerification);
        const linked = eligible.filter(doc => doc.via);
        const doc = eligible.length === 1 ? eligible[0] : linked.length === 1 ? linked[0] : null;
        if (doc) await analyze(report, doc, isCurrent, setState);
        else if (eligible.length) setState({ report, choices: eligible });
        else if (report.catalogueReceipt || report.engine !== 'ASSISTED') setState({ diagnosticsOnly: true });
        else setState({ question: 'Which published Confluence instruction applies to this Jira change?' });
      } catch (error) {
        if (isCurrent()) setState({ error: error.message });
      }
    }
    start();
    return () => { active = false; generation.current += 1; };
  }, [issueKey, attempt]);

  async function run(name, fields, onSuccess) {
    if (lock.current || !state.viewed) return;
    lock.current = true;
    const current = generation.current;
    setBusy(true);
    setState(previous => ({ ...previous, error: null }));
    try {
      const result = await invoke(name, { viewed: state.viewed, ...fields });
      if (generation.current !== current) return;
      if (result?.sourceUnavailable) {
        setState({ error: 'The Jira or Confluence source changed. Run a new review.' });
        setConfirming(false);
        onAccessUnverified?.();
        return;
      }
      if (!result?.ok) throw new Error(result?.message || 'The review could not be completed.');
      onSuccess(result.data);
    } catch (error) {
      if (generation.current === current) setState(previous => ({ ...previous, error: error.message }));
    } finally {
      if (generation.current === current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }

  async function selectGuide(doc) {
    const current = ++generation.current;
    const isCurrent = () => generation.current === current;
    const { report } = state;
    setState({ loading: true });
    try {
      await analyze(report, doc, isCurrent, setState);
    } catch (error) {
      if (isCurrent()) setState({ error: error.message });
    }
  }

  const { review, alignment, doc, publication, saved } = state;
  const verificationVersion = Number(reviewedVersion || review?.source.pageVersion || state.viewed?.pageVersion);
  const alreadyVerified = publication?.status === 'resolved_verified';
  const readyToConfirm = publication?.status === 'ready_for_human_confirmation' && publication.verificationToken;
  return <section className="changeReview" aria-label="Documentation review">
    <header className="reviewHeader"><h1>DriftSignal</h1>{issueKey && <span>{issueKey}</span>}</header>
    <div className="reviewBody" aria-busy={Boolean(state.loading || busy)}>
      {!issueKey && <p>Open DriftSignal from a Jira issue to review its documentation.</p>}
      {state.loading && <p role="status">Reviewing this change and its Confluence documentation…</p>}
      {state.diagnosticsOnly && <p>Use the investigation tools below to review this issue.</p>}
      {state.error && <p role="alert" className="reviewError">{state.error}</p>}
      {state.question && <div role="status"><h2>More information needed</h2><p>{state.question}</p></div>}
      {state.choices && <>
        <h2>Which guide applies to this change?</h2>
        <ul className="guideChoices">{state.choices.map(item => <li key={item.pageId}>
          <button className="secondary" type="button" onClick={() => selectGuide(item)}>{item.title}</button>
        </li>)}</ul>
      </>}
      {alignment && <>
        <h2>Keep the current instruction</h2>
        <p>{alignment.confirmedAt ? 'You confirmed the published instruction for this version.' :
          'The current Confluence instruction already covers the change declared in Jira.'}</p>
        {alignment.confirmation && <button type="button" disabled={busy}
          onClick={() => run('confirmRovoTrialAlignment', { confirmation: alignment.confirmation }, result =>
            setState(previous => ({ ...previous, alignment: result })))}>Confirm keep instruction</button>}
      </>}
      {review && !alreadyVerified && <>
        <h2>{saved ? 'Update approved' : 'Suggested documentation update'}</h2>
        <p>{reviewSummary(review)}</p>
        <div className="reviewComparison">
          <div><h3>Current documentation</h3><p>{review.draft.before}</p></div>
          <div><h3>Proposed documentation</h3><p>{review.draft.after}</p></div>
        </div>
        {!saved && <button type="button" disabled={busy} onClick={() => setConfirming(true)}>Accept change</button>}
      </>}
      {saved && !alreadyVerified && <p role="status">Private draft saved. Publish the approved wording in Confluence, then verify the publication.</p>}
      {doc?.url && (review || alignment) && <button className="secondary" type="button"
        onClick={() => router.open(doc.url)}>Open in Confluence ↗</button>}
      {state.viewed && !alreadyVerified && (saved || verifying) && <div className="verifyControls">
        <label>Approved draft version <input type="number" min="1" step="1" value={reviewedVersion || review?.source.pageVersion || state.viewed.pageVersion}
          disabled={busy} onChange={event => {
            setReviewedVersion(event.target.value);
            setState(previous => ({ ...previous, publication: null }));
          }} /></label>
        <button className="secondary" type="button" disabled={busy || !Number.isSafeInteger(verificationVersion) || verificationVersion < 1}
          onClick={() => run('recheckRovoTrialPublication', { reviewedVersion: verificationVersion }, result =>
            setState(previous => ({ ...previous, publication: result,
              ...(result.status === 'resolved_verified' ? { question: null, alignment: null } : {}),
            })))}>Verify publication</button>
      </div>}
      {state.viewed && !saved && !verifying && !alreadyVerified && <button className="reviewTextButton" type="button"
        onClick={() => setVerifying(true)}>Verify a previously approved update</button>}
      {publication && <div role="status">
        <p>{messages[publication.status]}</p>
        <p>Reviewed v{publication.reviewedVersion} · Published v{publication.publishedVersion}</p>
      </div>}
      {readyToConfirm && <button type="button" disabled={busy}
        onClick={() => run('confirmRovoTrialPublication', { verificationToken: publication.verificationToken }, result =>
          setState(previous => ({ ...previous, publication: result, question: null, alignment: null })))}>Confirm published update</button>}
      {(state.error || state.question) && <button type="button" className="secondary" disabled={busy}
        onClick={() => setAttempt(value => value + 1)}>Run a new review</button>}
    </div>
    {confirming && review && <dialog ref={dialog} className="reviewDialog" aria-labelledby="review-confirm-title"
      onCancel={event => { event.preventDefault(); if (!busy) setConfirming(false); }}>
      <h2 id="review-confirm-title">Confirm documentation update</h2>
      <p>Save this wording as a private draft for publication in Confluence?</p>
      <blockquote>{review.draft.after}</blockquote>
      {state.error && <p role="alert" className="reviewError">{state.error}</p>}
      <div className="dialogActions">
        <button className="secondary" type="button" autoFocus disabled={busy}
          onClick={() => setConfirming(false)}>Back</button>
        <button type="button" disabled={busy}
          onClick={() => run('saveRovoTrialDraft', { confirmation: review.confirmation, draft: review.draft }, result => {
            setState(previous => ({ ...previous, review: result, saved: true }));
            setConfirming(false);
          })}>{busy ? 'Saving…' : 'Confirm and save'}</button>
      </div>
    </dialog>}
  </section>;
}
