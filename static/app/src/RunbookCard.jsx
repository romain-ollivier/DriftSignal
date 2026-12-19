import React, { useEffect, useId, useRef, useState } from 'react';
import { invoke, router } from '@forge/bridge';
import { ExternalIcon, Line, LockIcon, Message, PageIcon, Replacement, RovoIcon, Stepper } from './parts.jsx';
import { useRovoDraft } from './rovo-draft.js';

const lozenges = {
  checking: ['Checking', ''],
  needs_update: ['Needs update', 'warning'],
  ready_to_publish: ['Ready to publish', 'information'],
  check_failed: ['Check failed', 'danger'],
  ready_to_confirm: ['Ready to confirm', 'information'],
  verified: ['Verified', 'successBold'],
  up_to_date: ['Up to date', 'success'],
  up_to_date_confirmed: ['Up to date', 'success'],
  needs_evidence: ['Needs evidence', 'discovery'],
  rejected: ['Rejected', ''],
  unavailable: ['Not checked', ''],
};

const rationale = {
  batch: 'The batch change moves the moment when this check can run.',
  flag: 'The feature flag change applies to the group named in this instruction.',
  configuration: 'The cache profile change applies to the region named in this instruction.',
  network: 'The network cutover applies to the site named in this instruction.',
  endpoint: 'The ticket retires the route that this instruction sends normal traffic to.',
  procedure: 'The change affects the prerequisites or the order of this step.',
};

const retainedLabel = { rollback: 'Rollback', recovery: 'Recovery', control: 'Check', historical: 'History' };

const publicationMessages = {
  awaiting_publication: 'No newer version yet. Publish the change in Confluence, then verify again.',
  still_active: 'The previous instruction is still active in the runbook. Remove it in Confluence, then check again.',
  insufficient_evidence: 'The published page needs a closer look before it can be confirmed.',
  draft_unavailable: 'The approval for this version has expired or is unavailable. Run the check again to review the page.',
  confirmation_stale: 'The page changed after it was confirmed. Run the check again.',
};

const reasonText = {
  baseline_unavailable: 'The approval does not include what is needed to verify this page.',
  replacement_unverified: 'The approved wording was not found in the reviewed section.',
  batch_completion_unverified: 'The page does not support the approved completion condition for this run.',
  endpoint_replacement_unverified: 'The route change could not be confirmed on the page.',
  endpoint_retirement_unverified: 'The page does not confirm that the old route is retired for normal traffic.',
  endpoint_production_unverified: 'The page does not confirm the new route in the affected production scope.',
  endpoint_citation_unverified: 'The ticket citation does not establish the retirement of the old route.',
  scoped_setting_unverified: 'The page needs a current instruction for the reviewed site or region.',
  procedure_prerequisite_unverified: 'The ticket does not establish the published prerequisites.',
  procedure_exception_unverified: 'A change to the recovery exception could not be confirmed.',
  procedure_preflight_unverified: 'The required preflight or its exception could not be confirmed.',
  procedure_snapshot_unverified: 'The snapshot age check or its scope could not be confirmed.',
  procedure_order_unverified: 'The steps must keep their reviewed order.',
  exception_unverified: 'A protected exception could not be found in its section.',
  instruction_unverified: 'An existing instruction could not be found.',
  instruction_added_or_changed: 'An instruction was added or changed outside the approved wording.',
  unresolved_legacy_reference: 'An old value still appears where it needs review.',
  unreviewed_value: 'A new or changed operational value needs review.',
  linked_content: 'The page contains references that could not be checked.',
  embedded_content: 'The page contains embedded content that could not be read.',
  hidden_content: 'The page contains hidden content that could not be checked.',
  invalid_markup: 'Some page markup needs a manual check.',
  empty_body: 'No readable page text was available.',
  body_too_large: 'The page is larger than DriftSignal can check.',
  nesting_limit: 'Some content is nested too deeply to check.',
  block_limit: 'The page has more blocks than DriftSignal can check.',
  nested_heading: 'A heading inside a list or table needs a manual check.',
};
const PROTECTION_REASONS = ['exception_unverified', 'instruction_unverified', 'instruction_added_or_changed', 'procedure_order_unverified'];

async function request(name, viewed, fields = {}) {
  const response = await invoke(name, { viewed, ...fields });
  if (response?.ok) return response.data;
  const error = new Error(response?.message || 'The review could not be completed.');
  error.sourceUnavailable = response?.sourceUnavailable;
  throw error;
}

// The first answer that applies, cheapest first: a verified publication, an
// instruction that already covers the change, a saved approval, then a proposal.
async function assessRunbook(viewed, active) {
  const publication = await request('loadReviewPublicationConfirmation', viewed);
  if (!active() || publication) return { publication };
  const alignment = await request('checkReviewAlignment', viewed);
  if (!active() || !alignment.question) return { alignment };
  const saved = await request('loadReviewDraft', viewed);
  if (!active() || saved) return { review: saved, saved: Boolean(saved) };
  return proposal(await request('suggestReviewDraft', viewed));
}

function proposal(result) {
  if (result.draft) return { review: result };
  if (result.question) return { question: result.question };
  return { unavailable: result.reason === 'daily_limit' ? 'limit' : 'model' };
}

export function cardStatus(state) {
  const { loading, rejected, publication, saved, review, alignment, question } = state;
  if (loading) return 'checking';
  if (rejected) return 'rejected';
  if (publication?.status === 'resolved_verified') return 'verified';
  if (publication?.status === 'ready_for_human_confirmation' && publication.verificationToken) return 'ready_to_confirm';
  if (publication && publication.status !== 'awaiting_publication') return 'check_failed';
  if (saved) return 'ready_to_publish';
  if (review) return 'needs_update';
  if (alignment) return alignment.confirmedAt ? 'up_to_date_confirmed' : 'up_to_date';
  if (question) return 'needs_evidence';
  return 'unavailable';
}

const stepFor = {
  needs_update: [1], ready_to_publish: [3], check_failed: [3, 'failed'], ready_to_confirm: [4],
  verified: [4, 'complete'], needs_evidence: [1, 'asking'],
};

const formatDate = time => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function RunbookCard({ report, doc, onStatus, onSourceChanged }) {
  const heading = useId();
  const dialogHeading = useId();
  const dialog = useRef(null);
  const title = useRef(null);
  const locked = useRef(false);
  const mounted = useRef(false);
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState(null);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const viewed = {
    issueKey: report.issueKey, jiraUpdated: report.jiraUpdated, pageId: doc.pageId,
    pageVersion: doc.contentEvidence?.pageVersion, catalogue: doc.reviewCatalogue,
    reviewSelection: doc.reviewSelection,
  };
  const status = cardStatus(state);

  function fail(cause) {
    if (!mounted.current) return;
    if (cause.sourceUnavailable) onSourceChanged();
    else setError(cause.message);
  }

  useEffect(() => {
    let active = true;
    mounted.current = true;
    assessRunbook(viewed, () => active)
      .then(result => { if (active) setState(result); })
      .catch(cause => { if (active) { setState({}); fail(cause); } });
    return () => { active = false; mounted.current = false; };
  }, [report, doc]);

  useEffect(() => { onStatus(doc.pageId, status); }, [status]);
  useEffect(() => { if (decision) dialog.current?.showModal(); }, [decision]);

  const rovo = useRovoDraft({
    start: () => request('startReview', viewed),
    preview: proposalText => request('previewReviewDraft', viewed, { proposal: proposalText }),
    onDraft: result => {
      setEditing(null);
      setState(result.question ? { question: result.question } : { review: { ...result, fromRovo: true } });
      setNotice(result.question ? '' : 'Rovo drafted this change. Review it before you approve.');
    },
    onQuestion: () => setNotice('Continue in the Rovo chat. DriftSignal shared the question and the evidence.'),
    onError: fail,
  });

  async function act(name, fields, onSuccess) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request(name, viewed, fields);
      if (mounted.current) {
        onSuccess(result);
        title.current?.focus();
      }
    } catch (cause) {
      fail(cause);
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const { review, saved, alignment, publication, question } = state;
  const draft = review?.draft;
  const disabled = busy || rovo.waiting;

  function verify() {
    act('recheckReviewPublication', { reviewedVersion: review.source.pageVersion }, result => {
      setState(previous => ({ ...previous, publication: result }));
      if (result.status === 'awaiting_publication') setNotice(publicationMessages.awaiting_publication);
    });
  }

  function confirmDecision() {
    const approval = decision === 'approve';
    const fields = { confirmation: review.confirmation, ...(approval ? { draft } : {}) };
    act(approval ? 'saveReviewDraft' : 'rejectReviewDraft', fields, result => {
      setState(approval ? { review: result, saved: true } : { rejected: true });
      setDecision(null);
      dialog.current?.close();
    });
  }

  function copy(text) {
    navigator.clipboard?.writeText(text).then(() => setNotice('Copied.'), () => setNotice('Select the text to copy it.'));
  }

  const [lozenge, tone] = lozenges[status];
  // Once a publication was checked, the badge names the version that was checked, not the one first reviewed.
  const shownVersion = publication?.publishedVersion ?? viewed.pageVersion;
  const [step, stepState] = stepFor[status] ?? [];
  const editBytes = editing === null ? 0 : new TextEncoder().encode(editing).length;
  const rovoButton = label => <button type="button" className={'btn discovery' + (label === 'Ask in Rovo' ? '' : ' push')}
    disabled={disabled} onClick={rovo.open}><RovoIcon />{label}</button>;

  return <article className="card" aria-labelledby={heading} aria-busy={Boolean(state.loading || busy)}>
    <div className="cardHead">
      <PageIcon />
      <h2 id={heading} ref={title} tabIndex={-1}>{doc.title || 'Confluence page'}</h2>
      <span className={'lz ' + tone} aria-live="polite">{lozenge}</span>
      {doc.url && <button type="button" className="link" onClick={() => router.open(doc.url)}
        aria-label={'Open ' + (doc.title || 'the page') + ' in Confluence'}>
        {shownVersion ? 'v' + shownVersion + ' ' : ''}<ExternalIcon /></button>}
    </div>

    <div className="cardBody">
      {step !== undefined && <Stepper current={step} state={stepState} />}

      {status === 'checking' && <p className="subtle" role="status" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span className="spinner" aria-hidden="true" />Checking this runbook…</p>}

      {status === 'needs_update' && draft && <>
        {editing === null ? <div>
          <p className="label">{(review.impact?.passage?.section ?? []).join(' › ') || 'Instruction'}</p>
          <Replacement before={draft.before} after={draft.after} />
        </div> : <div>
          <label className="field">Proposed instruction
            <textarea value={editing} disabled={busy} onChange={event => setEditing(event.target.value)} />
          </label>
          {editBytes > 700 && <p className="footnote" role="status">Use up to 700 bytes of text.</p>}
        </div>}
        <Protected items={review.impact?.retained} />
        <Why report={report} doc={doc} review={review} />
      </>}

      {(status === 'ready_to_publish' || status === 'check_failed' || status === 'ready_to_confirm') && draft && <>
        {status === 'ready_to_publish' && <p className="subtle">Edit the runbook in Confluence with this wording, then verify the publication.</p>}
        {publication && status !== 'ready_to_publish' && <Checks publication={publication} />}
        <div>
          <p className="label">Approved wording</p>
          <div className="row added" style={{ borderRadius: 4, alignItems: 'center' }}>
            <span className="sign" aria-hidden="true">+</span><span className="text">{draft.after}</span>
            <button type="button" className="btn small" onClick={() => copy(draft.after)}>Copy</button>
          </div>
        </div>
        <Protected items={review.impact?.retained} />
      </>}

      {status === 'verified' && <>
        <Message tone="information" title="Published update verified.">
          {'Verified on version ' + publication.publishedVersion + ', approved on version ' + publication.reviewedVersion +
            (Number.isSafeInteger(publication.confirmedAt) ? ' · ' + formatDate(publication.confirmedAt) : '') + '.'}
        </Message>
        {publication.replacement && <div><p className="label">Published instruction</p>
          <Line sign="=">{publication.replacement.quote}</Line></div>}
      </>}

      {(status === 'up_to_date' || status === 'up_to_date_confirmed') && <>
        <p className="subtle">{status === 'up_to_date_confirmed'
          ? 'You confirmed that this version of the runbook already covers the change.'
          : 'The published instruction already covers the change declared in the ticket.'}</p>
        <div>
          <p className="label">Already covers the change</p>
          {alignment.passages.map(passage => <Line key={passage.path}>{passage.quote}</Line>)}
        </div>
      </>}

      {status === 'needs_evidence' && <>
        <div>
          <p style={{ fontWeight: 600, marginBottom: 4 }}>DriftSignal won’t guess</p>
          <p className="subtle">The sources do not establish the exact correction. Answer this question, then run the check again.</p>
        </div>
        <Message tone="discovery" title="Question to resolve">{question}</Message>
      </>}

      {status === 'unavailable' && <Message tone="neutral" title={state.unavailable === 'limit'
        ? 'AI suggestions have reached today’s limit for this site.' : 'The model could not complete the review.'}>
        {state.unavailable === 'limit' ? 'Saved approvals and verification still work. You can also draft the change with Rovo.'
          : 'Try again, or draft the change with Rovo.'}
      </Message>}

      {status === 'rejected' && <p className="subtle" role="status">Proposal rejected.</p>}

      {rovo.waiting && <p className="subtle" role="status" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span className="spinner" aria-hidden="true" />Waiting for the draft from Rovo…</p>}
      {notice && <p className="footnote" role="status">{notice}</p>}
      {error && <Message tone="danger" role="alert" title={error} />}

      {actions()}
    </div>

    {decision && draft && <dialog ref={dialog} aria-labelledby={dialogHeading}
      onCancel={event => { event.preventDefault(); if (!busy) setDecision(null); }}>
      <h2 id={dialogHeading}>{decision === 'approve' ? 'Approve this change?' : 'Reject this proposal?'}</h2>
      <p>{decision === 'approve'
        ? 'DriftSignal keeps this wording as your private approval for 24 hours. Nothing is published: you edit the runbook in Confluence, then verify it here.'
        : 'DriftSignal records that you rejected this proposal for this version of the runbook.'}</p>
      <blockquote>{draft.after}</blockquote>
      {error && <p role="alert" style={{ marginTop: 12, color: 'var(--ds-text-danger, #AE2E24)' }}>{error}</p>}
      <div className="dialogActions">
        <button type="button" className="btn subtle" autoFocus disabled={busy} onClick={() => setDecision(null)}>Cancel</button>
        <button type="button" className={'btn ' + (decision === 'approve' ? 'primary' : 'danger')} disabled={busy}
          onClick={confirmDecision}>{decision === 'approve' ? 'Approve' : 'Reject'}</button>
      </div>
    </dialog>}
  </article>;

  function actions() {
    if (rovo.waiting) {
      return <div className="actions"><button type="button" className="btn" onClick={rovo.cancel}>Cancel Rovo draft</button></div>;
    }
    if (status === 'needs_update' && editing !== null) {
      return <div className="actions">
        <button type="button" className="btn primary"
          disabled={busy || !editing.trim() || editBytes > 700 || editing === draft.after || editing.trim() === draft.before.trim()}
          onClick={() => act('amendReviewDraft', { confirmation: review.confirmation, after: editing }, result => {
            setState({ review: result });
            setEditing(null);
            setNotice('Your wording passed the checks. Review it before you approve.');
          })}>Check wording</button>
        <button type="button" className="btn subtle" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
      </div>;
    }
    if (status === 'needs_update') {
      return <div className="actions">
        <button type="button" className="btn primary" disabled={disabled} onClick={() => setDecision('approve')}>Approve change</button>
        <button type="button" className="btn" disabled={disabled} onClick={() => setEditing(draft.after)}>Edit</button>
        <button type="button" className="btn subtle" disabled={disabled} onClick={() => setDecision('reject')}>Reject</button>
        {rovoButton('Draft with Rovo')}
      </div>;
    }
    if (status === 'ready_to_publish' || status === 'check_failed') {
      return <div className="actions">
        <button type="button" className="btn primary" disabled={disabled} onClick={verify}>
          {status === 'check_failed' ? 'Check again' : 'Verify publication'}</button>
        {doc.url && <button type="button" className="btn" onClick={() => router.open(doc.url)}>Edit in Confluence <ExternalIcon /></button>}
      </div>;
    }
    if (status === 'ready_to_confirm') {
      return <div className="actions">
        <button type="button" className="btn primary" disabled={disabled}
          onClick={() => act('confirmReviewPublication', { verificationToken: publication.verificationToken }, result =>
            setState(previous => ({ ...previous, publication: result })))}>Confirm published update</button>
        {doc.url && <button type="button" className="btn" onClick={() => router.open(doc.url)}>Open in Confluence <ExternalIcon /></button>}
      </div>;
    }
    if (status === 'up_to_date') {
      return <div className="actions">
        <button type="button" className="btn primary" disabled={disabled}
          onClick={() => act('confirmReviewAlignment', { confirmation: alignment.confirmation }, result =>
            setState({ alignment: result }))}>Confirm up to date</button>
      </div>;
    }
    if (status === 'needs_evidence' || status === 'unavailable') {
      return <div className="actions">
        {status === 'needs_evidence' && <button type="button" className="btn" onClick={() => copy(question)}>Copy question</button>}
        <button type="button" className="btn" disabled={disabled}
          onClick={() => act('suggestReviewDraft', { retry: true }, result => setState(proposal(result)))}>Suggest again</button>
        {rovoButton(status === 'needs_evidence' ? 'Ask in Rovo' : 'Draft with Rovo')}
      </div>;
    }
    return null;
  }
}

function Protected({ items }) {
  if (!items?.length) return null;
  return <div>
    <p className="label">Protected</p>
    <ul className="protected">{items.map(item => <li key={item.path}>
      <LockIcon /><span>{retainedLabel[item.role] ? <strong>{retainedLabel[item.role]} · </strong> : null}
        <span>{item.quote}</span></span>
    </li>)}</ul>
  </div>;
}

function Why({ report, doc, review }) {
  const { draft, source, impact } = review;
  return <div>
    <p className="label">Why</p>
    <ul className="why">
      <li><span className="lz information">Jira</span><span>{report.issueKey}: “{draft.jiraQuote}”</span></li>
      {draft.catalogueQuote && <li><span className="lz information">Catalogue</span>
        <span>{doc.via?.title ? doc.via.title + ': ' : ''}“{draft.catalogueQuote}”</span></li>}
      <li><span className="lz information">Runbook</span>
        <span>{'Version ' + source.pageVersion + '. ' + (rationale[impact?.family] ?? 'The published instruction no longer matches the change.')}</span></li>
    </ul>
  </div>;
}

function Checks({ publication }) {
  const { status, reasons = [], findings = [] } = publication;
  const ready = status === 'ready_for_human_confirmation';
  const legacy = findings.filter(finding => ['legacy_instruction', 'legacy_reference'].includes(finding.reason));
  const checks = [
    ['Approved wording is published', ready || Boolean(publication.replacement) || !reasons.includes('replacement_unverified')],
    ['Previous instruction removed', status !== 'still_active' && !legacy.length],
    ['Protected instructions kept', !reasons.some(reason => PROTECTION_REASONS.includes(reason))],
  ];
  const other = reasons.filter(reason => !PROTECTION_REASONS.includes(reason) && reason !== 'replacement_unverified');
  return <>
    {!ready && <Message tone="danger" role="alert" title={'Version ' + publication.publishedVersion + ' is not verified yet'}>
      {publicationMessages[status] ?? publicationMessages.insufficient_evidence}
    </Message>}
    <div className="checks">
      <p>{'Checks on version ' + publication.publishedVersion}</p>
      {checks.map(([label, ok]) => <div key={label} className={'check ' + (ok ? 'pass' : 'fail')}>
        <span className="mark" aria-hidden="true">{ok ? '✓' : '✕'}</span>
        <span>{label}<span className="visuallyHidden">{ok ? ': passed' : ': failed'}</span></span>
      </div>)}
      {legacy.map((finding, index) => <Line key={index} sign="−" tone="removed">{finding.quote}</Line>)}
    </div>
    {other.length > 0 && <ul className="subtle" style={{ paddingLeft: 20 }}>
      {other.map(reason => <li key={reason}>{reasonText[reason] ?? 'The page needs a manual check.'}</li>)}
    </ul>}
  </>;
}
