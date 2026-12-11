import React, { useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import RunbookReview from './RunbookReview.jsx';

export default function App() {
  const [issueKey, setIssueKey] = useState(null);

  useEffect(() => {
    let active = true;
    // Atlassian design tokens follow the user's Jira theme, light or dark.
    view.theme?.enable?.().catch(() => {});
    view.getContext()
      .then(context => { if (active) setIssueKey(context?.extension?.issue?.key ?? ''); })
      .catch(() => { if (active) setIssueKey(''); });
    return () => { active = false; };
  }, []);

  if (issueKey === null) return null;
  return <main className="panel">
    {issueKey ? <RunbookReview issueKey={issueKey} />
      : <p className="subtle">Open DriftSignal from a Jira issue to check its runbooks.</p>}
  </main>;
}
