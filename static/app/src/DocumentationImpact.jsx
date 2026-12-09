import React from 'react';

const rationale = {
  batch: 'The declared batch change affects when the operator can carry out this check.',
  flag: 'The declared feature flag change applies to the group named in the instruction.',
  configuration: 'The declared cache profile applies to the region named in the instruction.',
  network: 'The declared network cutover applies to the site named in the instruction.',
  endpoint: 'The cited retirement changes the route for nominal production traffic.',
  procedure: 'The declared change affects the prerequisites or order of this operating step.',
};

function Quote({ label, children }) {
  return <div>
    <p className="note">{label}</p>
    <blockquote className="investigationQuote">{children}</blockquote>
  </div>;
}

export default function DocumentationImpact({ report, doc, review, question, publication, saved, alignment }) {
  const confirmed = publication?.status === 'resolved_verified';
  if (!review && !question && !confirmed && !alignment) return null;
  const scope = report.jiraEvidence.filter(item => item.quote &&
    ['environment', 'service_identity'].includes(item.family)).map(item => item.value);
  const source = review?.source;
  const draft = review?.draft;
  const evidence = review?.impact;
  const jiraCitation = draft && report.jiraEvidence.find(item => item.quote?.includes(draft.jiraQuote));
  const passage = evidence?.passage;
  const action = alignment ? 'Keep instruction'
    : confirmed ? 'Keep verified correction' : question ? 'Request evidence' : 'Correct instruction';
  return <section className="impactCard" aria-label="Documentation impact">
    <div className="sourceHead"><strong>Documentation impact</strong>
      <span className="tag">{action}</span></div>
    <p className="note">{[report.issueKey, ...new Set(scope)].join(' · ')} · Jira revision {report.jiraUpdated ?? 'unavailable'}</p>
    {alignment ? <>
      <p>{Number.isSafeInteger(alignment.confirmedAt)
        ? 'Your account confirmed the current instruction for this version.'
        : 'The current published instruction covers this declared change.'}</p>
      <Quote label="Jira declaration">{alignment.jiraQuote}</Quote>
      {alignment.catalogue && <Quote label={[
        'Catalogue evidence', doc.via?.title, 'v' + alignment.source.catalogue.pageVersion, alignment.catalogue.section,
      ].filter(Boolean).join(' · ')}>{alignment.catalogue.quote}</Quote>}
      {alignment.passages.map(passage => <Quote key={passage.path} label={[
        doc.title, 'v' + alignment.source.pageVersion, passage.section.join(' › '), passage.path,
      ].filter(Boolean).join(' · ')}>{passage.quote}</Quote>)}
    </> : confirmed ? <>
      <p>Your account confirmed the correction on published version {publication.publishedVersion} of {doc.title || 'this page'}.</p>
      {publication.replacement && <Quote label={['Verified instruction', publication.replacement.section.join(' › '),
        publication.replacement.path].filter(Boolean).join(' · ')}>{publication.replacement.quote}</Quote>}
    </>
      : question ? <p role="status">{question}</p>
        : <>
          <p>{rationale[evidence?.family] ?? 'Review the cited change against the published instruction.'}</p>
          <Quote label={'Jira declaration · ' + (jiraCitation?.path || 'description')}>{draft.jiraQuote}</Quote>
          {draft.catalogueQuote && source.catalogue && <Quote label={[
            'Catalogue evidence', doc.via?.title, 'v' + source.catalogue.pageVersion, doc.via?.section,
          ].filter(Boolean).join(' · ')}>{draft.catalogueQuote}</Quote>}
          <Quote label={[doc.title, 'v' + source.pageVersion, passage?.section.join(' › '), passage?.path].filter(Boolean).join(' · ')}>
            {draft.before}
          </Quote>
          <Quote label={saved ? 'Approved wording' : review.amended ? 'Amended instruction' : 'Proposed instruction'}>{draft.after}</Quote>
          {evidence?.retained.map(item => <Quote key={item.path} label={[
            item.role === 'rollback' ? 'Keep rollback exception' : item.role === 'recovery' ? 'Keep recovery exception' : 'Keep in this guide',
            'v' + source.pageVersion, item.section.join(' › '), item.path,
          ].filter(Boolean).join(' · ')}>{item.quote}</Quote>)}
        </>}
    {(report.coverage?.partial || report.coverage?.searchIncomplete || report.coverage?.readBudgetTruncated || report.coverage?.someReadsFailed) &&
      <p className="note">Search coverage is partial for this investigation.</p>}
  </section>;
}
