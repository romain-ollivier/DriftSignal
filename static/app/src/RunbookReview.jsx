import React, { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@forge/bridge';
import RunbookCard from './RunbookCard.jsx';
import { Message } from './parts.jsx';
import { automaticReviews } from '../../../src/investigation/automatic-review.mjs';

// How each card status counts in the summary at the top of the panel.
const groups = [
  { key: 'update', label: 'needs update', tone: 'warning', statuses: ['needs_update'] },
  { key: 'publish', label: 'to publish', tone: 'information', statuses: ['ready_to_publish', 'check_failed', 'ready_to_confirm'] },
  { key: 'evidence', label: 'needs evidence', tone: 'discovery', statuses: ['needs_evidence'] },
  { key: 'verified', label: 'verified', tone: 'success', statuses: ['verified'] },
  { key: 'current', label: 'up to date', tone: 'success', statuses: ['up_to_date', 'up_to_date_confirmed'] },
];

const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

// Pages that could not be searched or read are a gap the reader should know about. A search that
// found more pages than the check reads is a limit, not a permission problem.
function coverageNotice(coverage) {
  if (coverage?.someReadsFailed || coverage?.searchIncomplete || coverage?.catalogueIncomplete) return 'gap';
  if (coverage?.readBudgetTruncated) return 'limit';
  return coverage?.partial ? 'gap' : null;
}

export default function RunbookReview({ issueKey }) {
  const [run, setRun] = useState({ phase: 'idle', attempt: 0 });
  const [statuses, setStatuses] = useState({});
  const heading = useRef(null);

  const check = useCallback(async () => {
    const attempt = run.attempt + 1;
    setStatuses({});
    setRun({ phase: 'checking', attempt });
    try {
      const result = await invoke('startInvestigation', { issueKey, reviewOnly: true });
      if (!result?.ok) throw new Error();
      const report = result.data;
      const eligible = report.documents.filter(doc => doc.reviewable && doc.reviewModel && doc.reviewVerification);
      setRun({ phase: 'done', attempt, report, eligible, selected: automaticReviews(report, eligible) });
    } catch {
      setRun({ phase: 'error', attempt });
    }
  }, [issueKey, run.attempt]);

  // Move focus to the result once a check ends, so keyboard users land on it.
  useEffect(() => {
    if (run.phase !== 'idle') heading.current?.focus();
  }, [run.phase, run.attempt]);

  const onStatus = useCallback((pageId, status) => {
    setStatuses(previous => previous[pageId] === status ? previous : { ...previous, [pageId]: status });
  }, []);
  const sourceChanged = useCallback(() => setRun(previous => ({ ...previous, phase: 'unverified' })), []);

  const runAgain = <button type="button" className="btn" onClick={check}>Run again</button>;
  const footer = <p className="footnote">Read with your Atlassian permissions. Nothing is published without your approval.</p>;

  if (run.phase === 'idle') {
    return <section className="panel" aria-label="Runbook review">
      <div className="panelHead">
        <h1 style={{ fontSize: 16, lineHeight: '20px', fontWeight: 600 }}>Check this change against your runbooks</h1>
        <p className="subtle">DriftSignal finds the Confluence runbooks that {issueKey} makes wrong, proposes the smallest
          correction with its evidence, and verifies the page once you publish it.</p>
        <div><button type="button" className="btn primary" onClick={check}>Check runbooks</button></div>
      </div>
      {footer}
    </section>;
  }

  if (run.phase === 'checking') {
    return <section className="panel" aria-label="Runbook review" aria-busy="true">
      <div className="panelHead" role="status">
        <div className="panelTitle"><h1 ref={heading} tabIndex={-1}>Checking runbooks for {issueKey}</h1><span className="spinner" aria-hidden="true" /></div>
        <ol className="steps">
          <li>Reading the change in Jira</li>
          <li>Searching Confluence with your permissions</li>
          <li>Checking the passages that the change affects</li>
        </ol>
      </div>
    </section>;
  }

  const { report, eligible = [], selected = [] } = run;
  const showCards = run.phase === 'done' && report && !report.ticketDecision;
  // A catalogue that led to a selected runbook is evidence, not another runbook to review.
  const catalogues = new Set(selected.map(doc => doc.via?.pageId).filter(Boolean));
  const remaining = eligible.filter(doc => !catalogues.has(doc.pageId) && !selected.some(item => item.pageId === doc.pageId));
  const counts = groups.map(group => ({ ...group,
    count: selected.filter(doc => group.statuses.includes(statuses[doc.pageId])).length }))
    .filter(group => group.count > 0);
  const checking = selected.filter(doc => !statuses[doc.pageId] || statuses[doc.pageId] === 'checking').length;

  let title = 'Runbooks for ' + issueKey;
  if (run.phase === 'error') title = 'The check could not be completed';
  else if (run.phase === 'unverified') title = 'The sources changed';
  else if (report?.ticketDecision?.action === 'none') title = 'No documentation update indicated';
  else if (report?.ticketDecision) title = 'Deployment confirmation needed';
  else if (selected.length) title = plural(selected.length, 'runbook') + ' affected by this change';
  else if (remaining.length) title = 'Choose the runbook that applies';
  else title = 'No runbook to update was found';

  return <section className="panel" aria-label="Runbook review">
    <div className="panelHead">
      <div className="panelTitle">
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        {runAgain}
      </div>
      {showCards && (counts.length > 0 || checking > 0) && <div className="counts" aria-live="polite">
        {counts.map(group => <span key={group.key} className={'lz ' + group.tone}>{group.count} {group.label}</span>)}
        {checking > 0 && <span className="lz">{checking} checking</span>}
      </div>}
    </div>

    {run.phase === 'error' && <Message tone="danger" title="DriftSignal could not read the ticket or search Confluence.">
      Try again in a moment. If it keeps failing, check that DriftSignal is installed on Jira and Confluence.
    </Message>}
    {run.phase === 'unverified' && <Message tone="danger" title="The ticket or a runbook changed while you were reviewing.">
      Run the check again to review the current versions.
    </Message>}

    {run.phase === 'done' && report?.ticketDecision && <TicketDecision decision={report.ticketDecision} />}

    {showCards && <>
      {coverageNotice(report.coverage) === 'gap' && <Message tone="neutral" title="Coverage is partial">
        Some pages could not be searched or read with your permissions, so this check may be incomplete.
      </Message>}
      {coverageNotice(report.coverage) === 'limit' && <p className="subtle">
        Many pages mention this service. DriftSignal read the ones most likely to hold its instructions.</p>}
      {report.coverage?.catalogueAmbiguous && <Message tone="discovery" title="The service catalogues disagree">
        They point to different runbooks for this service. Choose the one that applies.
      </Message>}
      {!selected.length && !remaining.length && <p className="subtle">
        DriftSignal searched Confluence for this change and found no runbook that it makes wrong.</p>}
      {selected.map(doc => <RunbookCard key={run.attempt + ':' + doc.pageId} report={report} doc={doc}
        onStatus={onStatus} onSourceChanged={sourceChanged} />)}
      {remaining.length > 0 && <div>
        <p className="label">{selected.length ? 'Other runbooks found' : 'Runbooks found'}</p>
        <ul className="steps">{remaining.map(doc => <li key={doc.pageId}>
          <span style={{ flex: 1 }}>{doc.title || 'Confluence page'}</span>
          <button type="button" className="btn small" onClick={() => setRun(previous => ({
            ...previous, selected: [...previous.selected, doc] }))}>Review</button>
        </li>)}</ul>
      </div>}
    </>}
    {footer}
  </section>;
}

function TicketDecision({ decision }) {
  const none = decision.action === 'none';
  return <div className="card" role="status">
    <div className="cardBody">
      {none ? <p>The ticket declares a change that does not affect operating instructions.</p> : <>
        <p><strong>DriftSignal won’t guess.</strong> The ticket does not confirm that this change runs in production yet.</p>
        {decision.question && <Message tone="discovery" title="Question to resolve">{decision.question}</Message>}
      </>}
      {decision.jiraQuotes.length > 0 && <div>
        <p className="label">From the ticket</p>
        {decision.jiraQuotes.map((quote, index) => <div key={index} className="row same mono">
          <span className="sign" aria-hidden="true">›</span><span className="text">{quote}</span>
        </div>)}
      </div>}
    </div>
  </div>;
}
