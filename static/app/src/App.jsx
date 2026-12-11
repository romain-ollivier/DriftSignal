import React, { useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import RunbookReview from './RunbookReview.jsx';
import PageVerification from './PageVerification.jsx';

export default function App() {
  const [issueKey, setIssueKey] = useState(null);
  const [onPage, setOnPage] = useState(false);

  useEffect(() => {
    let active = true;
    // Atlassian design tokens follow the product theme, light or dark.
    view.theme?.enable?.().catch(() => {});
    view.getContext()
      .then(context => {
        if (!active) return;
        setOnPage(Boolean(context?.extension?.content?.id) && !context?.extension?.issue);
        setIssueKey(context?.extension?.issue?.key ?? '');
      })
      .catch(() => { if (active) setIssueKey(''); });
    return () => { active = false; };
  }, []);

  if (issueKey === null) return null;
  if (onPage) return <main className="panel"><PageVerification /></main>;
  return <main className="panel">
    {issueKey ? <RunbookReview issueKey={issueKey} />
      : <p className="subtle">Open DriftSignal from a Jira issue to check its runbooks.</p>}
  </main>;
}
