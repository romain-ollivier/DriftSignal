import React, { useEffect, useRef, useState } from 'react';
import { invoke, router } from '@forge/bridge';
import PrivateReviewControls from './PrivateReviewControls.jsx';
import DocumentationImpact from './DocumentationImpact.jsx';
import RovoTrialControls from './RovoTrialControls.jsx';

const discoveryRoutes = {
  narrative_literal: 'Jira wording',
  narrative_alias: 'Suggested search wording',
  catalogue_link: 'Catalogue link',
};
const excerptTypes = {
  literal_endpoint_mention: 'Literal endpoint mention',
  literal_search_mention: 'Literal search term in page',
};
const passageRoles = {
  nominal: 'Operating instruction',
  control: 'Control step',
  recovery: 'Recovery',
  rollback: 'Rollback',
  historical: 'Historical context',
  unknown: 'Role unclear',
};
const passageMatches = {
  endpoint: 'Jira route',
  jira_wording: 'Jira wording',
  utc_time: 'Shared UTC time',
  batch_check: 'Timed batch check',
  shared_words: 'Shared terms',
  page_context: 'Page context',
};
const passageKinds = { code: 'Command', note: 'Note', list_item: 'List item' };
const sourceFailure = 'Source access or version could not be verified. Run investigation again.';

function SourcePassages({ evidence }) {
  const { passages, passageCoverage } = evidence;
  const gaps = passageCoverage?.gaps ?? [];
  return <>
    {passages.map(passage => <div className="evidencePassage" key={passage.position}>
      <p className="note">{[passageRoles[passage.role], passageMatches[passage.matchedBy],
        passageKinds[passage.kind]].filter(Boolean).join(' · ')}</p>
      {passage.section.length > 0 && <p className="note">{passage.section.join(' › ')}</p>}
      {passage.table && <p className="note">{[
        'Row ' + passage.table.row + ', column ' + passage.table.column,
        passage.table.columnHeader, passage.table.rowLabel,
      ].filter(Boolean).join(' · ')}</p>}
      <blockquote className="investigationQuote">{passage.quote}</blockquote>
      {passage.truncated && <p className="note">Excerpt shortened. Open the page to read the full passage.</p>}
    </div>)}
    {passages.length === 0 && <p className="note">No readable source excerpt available. Open the page to verify its instructions.</p>}
    {passageCoverage?.limited && <p className="note">More matching passages exist on this page.</p>}
    {gaps.length > 0 && <p className="note">Page coverage is partial. Review the full page in Confluence.</p>}
  </>;
}

/** Versioned investigation evidence and review actions for the invoking user. */
export default function InvestigationPanel({ issueKey, sourceUnverified, onInvestigationStart, onAccessUnverified }) {
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [focusedPage, setFocusedPage] = useState(null);
  const requestVersion = useRef(0);

  useEffect(() => {
    requestVersion.current += 1;
    setBusy(false);
    setReport(null);
    setFocusedPage(null);
    setError('');
  }, [issueKey]);

  async function investigate() {
    if (!issueKey || busy) return;
    onInvestigationStart?.();
    const currentRequest = ++requestVersion.current;
    setBusy(true);
    setReport(null);
    setFocusedPage(null);
    setError('');
    try {
      const response = await invoke('startInvestigation', { issueKey });
      if (currentRequest !== requestVersion.current) return;
      if (!response?.ok) throw new Error(response?.message || 'Investigation failed.');
      setReport({ ...response.data, clientRunId: currentRequest });
    } catch (reason) {
      if (currentRequest === requestVersion.current) {
        setError(reason instanceof Error ? reason.message : 'Investigation failed.');
      }
    } finally {
      if (currentRequest === requestVersion.current) setBusy(false);
    }
  }

  // Any failed fresh source verification invalidates the entire rendered
  // investigation, including the parent Confluence quote and document title.
  // A user must run a new asUser investigation before further decisions.
  function invalidateSourceEvidence(forRunId) {
    // A late failure from an older private review must not invalidate a newer
    // investigation. A current failure clears every document-bearing panel.
    if (forRunId !== requestVersion.current) return;
    requestVersion.current += 1;
    setBusy(false);
    setReport(null);
    setFocusedPage(null);
    if (onAccessUnverified) onAccessUnverified();
    else setError(sourceFailure);
  }

  const assisted = report?.engine === 'ASSISTED';
  const receipt = report?.catalogueReceipt;
  const needsSource = report && (report.coverage?.catalogueAmbiguous || report.coverage?.catalogueIncomplete ||
    report.coverage?.someReadsFailed || !report.documents.some(doc => doc.rovoTrial));
  const message = error || (sourceUnverified ? sourceFailure : '');
  return <section className="sourceCard investigation">
    <div className="sourceHead">
      <strong>Investigate documentation</strong>
      <span className="tag warning">READ-ONLY · PREVIEW</span>
    </div>
    <p>Explore Jira declarations and Confluence pages you can read.</p>
    <button onClick={investigate} disabled={!issueKey || busy}>
      {busy ? 'Gathering authorized evidence…' : 'Start investigation →'}
    </button>
    {message && <div className="message danger" role="alert">{message}</div>}
    {report && <>
      <div className="investigationMeta">
        <span>Engine: <b>{receipt ? 'Staging catalogue receipt' : assisted ? 'Assisted discovery' : 'B1'}</b></span>
        <span>Jira updated: <b>{report.jiraUpdated ?? 'not supplied'}</b></span>
        <span>Documents readable: <b>{report.documents.length}</b></span>
      </div>
      {receipt && <p className="note">Read attempts: {receipt.attempts} / 10. Failed: {receipt.failedReads}.
        {receipt.lastAttemptFailed && ' Last attempt: source unavailable.'}</p>}
      <p className="note">
        {report.scope === 'CONTROLLED_DSBMK_CORPUS'
          ? 'Controlled DSBMK descendant scope (benchmark issue); this is not an unscoped discovery claim.'
          : report.volumeCampaign ? 'Search limited to the 24 DSVOL campaign spaces and your Confluence permissions.'
          : report.searchSpace ? 'Confluence search space: ' + report.searchSpace + '. Linked pages are checked with your permissions.'
            : 'Standard search with the invoking user permissions.'}
      </p>
      {assisted && ['unavailable', 'invalid_response'].includes(report.narrativeStatus) &&
        <p className="note">Model suggestions unavailable. Search used the structured Jira signals.</p>}
      {report.planStatus === 'INSUFFICIENT_SEARCH_SIGNALS' &&
        <p className="note">No discriminating Jira discovery signals were extracted. No search was initiated.</p>}
      <h3 className="investigationHeading">1. Jira declarations</h3>
      <p className="note">Jira is a declaration, not verified infrastructure state. A V2 deployment alone does not prove V1 retirement.</p>
      {report.jiraUncertainties?.map(uncertainty =>
        <p className="note" key={uncertainty}>{uncertainty}</p>)}
      {report.jiraEvidence.length === 0
        ? <p className="note">No technical signal extracted from the Jira issue.</p>
        : report.jiraEvidence.map((signal, i) =>
          <div className="investigationSignal" key={i}>
            <span className="tag">{signal.family} · {signal.role}</span>
            <code>{signal.value}</code>
            <div className="note">Jira source: {signal.field} · {signal.path}</div>
            {signal.quote
              ? <blockquote className="investigationQuote">{signal.quote}</blockquote>
              : <p className="note">Source excerpt not available or does not contain the exact extracted value. Verify the Jira ticket.</p>}
          </div>)}

      <h3 className="investigationHeading">2. Confluence candidate documents</h3>
      {!receipt && needsSource &&
        <DocumentationImpact report={report} question={report.coverage?.catalogueAmbiguous
          ? 'The catalogue links leave the applicable guide unclear. Which published guide governs this change?'
          : 'Which published instruction applies to this change, and which Jira declaration supports keeping or correcting it?'} />}
      {assisted && report.coverage?.catalogueIncomplete &&
        <p className="note">The investigation could only verify part of the catalogue evidence. Check the source before selecting a guide.</p>}
      {report.documents.length === 0 && <p className="note">No authorized readable documents returned. This does not establish absence of relevant documentation.</p>}
      <div className="investigationDocuments">
        {report.documents.map((doc, index) =>
          <div className="investigationDoc" key={doc.pageId}>
            <div className="sourceHead">
              <strong>{doc.title || 'Readable Confluence page'}</strong>
              <span className="tag">NOT ASSESSED</span>
            </div>
            <p className="note">Discovery routes: {doc.sourceFamilies?.map(route => discoveryRoutes[route] ?? route).join(', ') || 'unspecified'}</p>
            <div className="investigationActions">
              <button type="button" className="secondary"
                aria-expanded={focusedPage === doc.pageId}
                onClick={() => setFocusedPage(id => id === doc.pageId ? null : doc.pageId)}>
                {focusedPage === doc.pageId ? 'Hide ' : 'Inspect '}
                {doc.contentEvidence?.passages ? 'passages' : 'source excerpt'}
              </button>
              {doc.url && <button type="button" className="secondary"
                onClick={() => router.open(doc.url)}>Open in Confluence ↗</button>}
            </div>
            {focusedPage === doc.pageId && <div className="investigationDetail">
              <p className="note">Page version {doc.contentEvidence?.pageVersion ?? 'not supplied'}
                {!receipt && !doc.contentEvidence?.passages && ' · ' + (excerptTypes[doc.contentEvidence?.quoteType] ?? 'Page preview only')}</p>
              {doc.receiptCitation ? <>
                <p className="note">Rank {index + 1} · Read slot {doc.receiptCitation.readSlot}
                  {doc.receiptCitation.section.length > 0 && ' · ' + doc.receiptCitation.section.join(' › ')}</p>
                <blockquote className="investigationQuote">{doc.receiptCitation.quote}</blockquote>
              </> : doc.contentEvidence?.passages ? <SourcePassages evidence={doc.contentEvidence} />
                : doc.contentEvidence?.quote ? <blockquote className="investigationQuote">{doc.contentEvidence.quote}</blockquote>
                  : <p className="note">No readable source excerpt available. Open the page to verify its instructions.</p>}
              {doc.via && <>
                <p className="note">Catalogue {doc.via.title} · v{doc.via.pageVersion}{doc.via.section ? ' · ' + doc.via.section : ''}</p>
                <blockquote className="investigationQuote">{doc.via.quote}</blockquote>
                {doc.via.url && <button type="button" className="secondary"
                  onClick={() => router.open(doc.via.url)}>Open catalogue ↗</button>}
              </>}
              {!assisted && !receipt && <p className="note">An endpoint mention may be historical, conditional, rollback-only or active. Human interpretation is required.</p>}
              {!assisted && !receipt && <PrivateReviewControls key={issueKey + ':' + doc.pageId + ':' + report.clientRunId}
                issueKey={report.issueKey} pageId={doc.pageId}
                jiraUpdated={report.jiraUpdated}
                pageVersion={doc.contentEvidence?.pageVersion ?? null}
                onAccessUnverified={() => invalidateSourceEvidence(report.clientRunId)} />}
              {doc.rovoTrial && <RovoTrialControls key={issueKey + '/' + doc.pageId + '/' + report.clientRunId}
                viewed={{ issueKey: report.issueKey, pageId: doc.pageId,
                  jiraUpdated: report.jiraUpdated, pageVersion: doc.contentEvidence?.pageVersion,
                  ...(doc.rovoTrialCatalogue ? { catalogue: doc.rovoTrialCatalogue } : {}),
                  ...(doc.rovoTrialSelection ? { trialSelection: doc.rovoTrialSelection } : {}) }}
                report={report} doc={doc}
                showModelCheck={doc.rovoTrialModel}
                showVerification={doc.rovoTrialVerification}
                onAccessUnverified={() => invalidateSourceEvidence(report.clientRunId)} />}
            </div>}
          </div>)}
      </div>
      {(report.coverage?.partial || report.coverage?.searchIncomplete ||
        report.coverage?.readBudgetTruncated || report.coverage?.someReadsFailed) &&
        <p className="note">Coverage is partial or uncertain. Missing documents cannot be declared safe, irrelevant, or resolved.</p>}
      {!assisted && !receipt && <div className="investigationBoundary">
        <strong>3. Human review · private decisions only</strong>
        <p className="note">Your private human judgments may be saved through Forge storage. No automatic drift verdict, Confluence edit, source recheck or verified closure is enabled.</p>
      </div>}
      <p className="note">{report.note}</p>
    </>}
  </section>;
}
