import React, { useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import ChangeReview from './ChangeReview.jsx';
import InvestigationPanel from './InvestigationPanel.jsx';

export default function App() {
  const [issueKey, setIssueKey] = useState('');
  const [security, setSecurity] = useState({ epoch: 0, unverified: false });

  useEffect(() => {
    let active = true;
    view.getContext()
      .then(context => {
        if (active) setIssueKey(context?.extension?.issue?.key ?? '');
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  function invalidateEvidence() {
    setSecurity(current => current.epoch === security.epoch
      ? { epoch: current.epoch + 1, unverified: true } : current);
  }

  function recheckEvidence() {
    setSecurity(current => ({ ...current, unverified: false }));
  }

  return <main className="shell">
    <ChangeReview key={issueKey + ':' + security.epoch} issueKey={issueKey}
      sourceUnverified={security.unverified} onReviewStart={recheckEvidence}
      onAccessUnverified={invalidateEvidence} />
    <details className="reviewTools">
      <summary>Investigation tools</summary>
      <InvestigationPanel key={security.epoch} issueKey={issueKey}
        sourceUnverified={security.unverified}
        onInvestigationStart={recheckEvidence}
        onAccessUnverified={invalidateEvidence} />
    </details>
  </main>;
}
