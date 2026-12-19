import React, { useEffect, useState } from 'react';
import { invoke, router } from '@forge/bridge';
import { Message } from './parts.jsx';

const formatDate = time => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** The byline dialog on a Confluence page: what DriftSignal verified, as far as the reader may know. */
export default function PageVerification() {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    invoke('pageVerification')
      .then(result => setState(result?.ok ? { view: result.data } : { error: true }))
      .catch(() => setState({ error: true }));
  }, []);

  const { loading, error, view } = state;
  return <section className="panel" aria-label="Runbook verification" aria-busy={Boolean(loading)}>
    <h1 style={{ fontSize: 16, lineHeight: '20px', fontWeight: 600 }}>Runbook verification</h1>
    {loading && <p className="subtle" role="status" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <span className="spinner" aria-hidden="true" />Reading the verification…</p>}
    {error && <Message tone="danger" title="The verification could not be read." />}
    {view && !view.verified && <p className="subtle">No runbook change has been verified on this page yet. DriftSignal
      verifies a page after a reviewer approves a correction from a Jira change and confirms the published version.</p>}
    {view?.verified && <>
      <Message tone={view.current ? 'information' : 'neutral'} title={view.current
        ? 'This version of the page was verified.' : 'The page has changed since it was verified.'}>
        {'Version ' + view.verifiedVersion + ' was checked against ' + (view.issueKey ?? 'a Jira change') +
          ' on ' + formatDate(view.confirmedAt) + '.'}
      </Message>
      <p className="subtle">{view.current
        ? 'The approved wording is on the page, the previous instruction is gone, and protected instructions were kept.'
        : 'In version ' + view.verifiedVersion + ', the approved wording was on the page, the previous instruction was gone, '
          + 'and protected instructions were kept. Later versions were not checked.'}</p>
      {view.issueKey && <div><button type="button" className="btn" onClick={() => router.navigate('/browse/' + view.issueKey)}>
        Open {view.issueKey}</button></div>}
    </>}
  </section>;
}
