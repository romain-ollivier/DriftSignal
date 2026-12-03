import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import GuideReviewCard from './GuideReviewCard.jsx';
import { automaticReviews } from '../../../src/investigation/automatic-review.mjs';

export default function ChangeReview({ issueKey, sourceUnverified, onReviewStart, onAccessUnverified }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({});

  useEffect(() => {
    if (!issueKey || sourceUnverified) return;
    let active = true;
    setState({ loading: true });
    async function start() {
      try {
        const result = await invoke('startInvestigation', { issueKey, reviewOnly: true });
        if (!active) return;
        if (!result?.ok) throw new Error(result?.message || 'The investigation could not be completed.');
        const report = result.data;
        const eligible = report.documents.filter(doc => doc.rovoTrial && doc.rovoTrialModel && doc.rovoTrialVerification);
        setState({ report, eligible, selected: automaticReviews(report, eligible) });
      } catch (error) {
        if (active) setState({ error: error.message });
      }
    }
    start();
    return () => { active = false; };
  }, [issueKey, attempt, sourceUnverified]);

  function restart() {
    setState({ loading: true });
    onReviewStart();
    setAttempt(value => value + 1);
  }

  const { report, eligible = [], selected = [] } = state;
  const remaining = eligible.filter(doc => !selected.some(item => item.pageId === doc.pageId));
  return <section className="changeReview" aria-label="Documentation review">
    <header className="reviewHeader"><h1>DriftSignal</h1>{issueKey && <span>{issueKey}</span>}</header>
    <div className="reviewBody" aria-busy={Boolean(state.loading && !sourceUnverified)}>
      {!issueKey && <p>Open DriftSignal from a Jira issue to review its documentation.</p>}
      {sourceUnverified ? <>
        <p role="alert" className="reviewError">The Jira or Confluence source changed or is unavailable. Run a new review.</p>
        <button type="button" onClick={restart}>Run a new review</button>
      </> : <>
        {state.loading && <p role="status">Reviewing this change and its Confluence documentation…</p>}
        {state.error && <>
          <p role="alert" className="reviewError">{state.error}</p>
          <button type="button" onClick={restart}>Run a new review</button>
        </>}
        {report?.ticketDecision && <div role="status" className="impactCard">
          <h2>{report.ticketDecision.action === 'none' ? 'No documentation update indicated' : 'Deployment confirmation needed'}</h2>
          {report.ticketDecision.question && <p>{report.ticketDecision.question}</p>}
          {report.ticketDecision.jiraQuotes.map((quote, index) => <blockquote key={index}>{quote}</blockquote>)}
          <button type="button" className="reviewTextButton" onClick={restart}>Run a new review</button>
        </div>}
        {report && !report.ticketDecision && <>
          {report.coverage?.partial && <p className="note">Search coverage is partial.</p>}
          {!eligible.length && <div role="status"><h2>More information needed</h2>
            <p>Use the investigation tools to check which published guide applies to this Jira change.</p></div>}
          {selected.map(doc => <GuideReviewCard key={attempt + ':' + doc.pageId} report={report} doc={doc}
            onAccessUnverified={onAccessUnverified} />)}
          {remaining.length > 0 && <details className="reviewCandidates" open={!selected.length}>
            <summary>{selected.length ? 'Other guides to review' : 'Choose a guide to resolve the uncertainty'}</summary>
            {report.coverage?.catalogueAmbiguous &&
              <p>The catalogues point to different guides. Check which one applies before reviewing it.</p>}
            <ul className="guideChoices">{remaining.map(doc => <li key={doc.pageId}>
              <button className="secondary" type="button" onClick={() => setState(previous => ({
                ...previous, selected: [...previous.selected, doc],
              }))}>{doc.title || 'Confluence guide'}</button>
            </li>)}</ul>
          </details>}
          <button type="button" className="reviewTextButton" onClick={restart}>Run a new review</button>
        </>}
      </>}
    </div>
  </section>;
}
