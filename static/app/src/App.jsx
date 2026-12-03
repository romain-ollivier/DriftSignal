import React, { useEffect, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import ChangeReview from './ChangeReview.jsx';
import InvestigationPanel from './InvestigationPanel.jsx';
import StagingIntelligence, { stagingIntelligenceResolver } from './StagingIntelligence.jsx';

export default function App() {
  const [issueKey, setIssueKey] = useState('');
  const [security, setSecurity] = useState({ epoch: 0, unverified: false });
  const [stagingCapture, setStagingCapture] = useState(undefined);

  useEffect(() => {
    let active = true;
    view.getContext()
      .then(async context => {
        if (!active) return;
        const key = context?.extension?.issue?.key ?? '';
        setIssueKey(key);
        if (key !== 'DSSTG-22') return;
        try {
          const response = await invoke(stagingIntelligenceResolver, { phase: 'status' });
          if (active) setStagingCapture(response?.ok ? response.metadata : null);
        } catch {
          if (active) setStagingCapture(null);
        }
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

  if (issueKey === 'DSSTG-22' && stagingCapture === undefined) {
    return <main className="shell"><p role="status">Opening DriftSignal…</p></main>;
  }
  if (issueKey === 'DSSTG-22' && stagingCapture) {
    return <main className="shell"><StagingIntelligence metadata={stagingCapture} /></main>;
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
