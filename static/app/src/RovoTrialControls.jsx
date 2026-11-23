import React, { useEffect, useRef, useState } from 'react';
import { invoke, realtime, rovo } from '@forge/bridge';

export default function RovoTrialControls({ viewed, showModelCheck, onAccessUnverified }) {
  const session = useRef(null);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [preview, setPreview] = useState(null);
  const [saved, setSaved] = useState(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  function stopSession() {
    const active = session.current;
    session.current = null;
    active?.subscription?.unsubscribe();
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopSession();
    };
  }, []);

  async function call(name, fields = {}, isCurrent = () => mounted.current) {
    const response = await invoke(name, { viewed, ...fields });
    if (!isCurrent()) return undefined;
    if (response?.sourceUnavailable) onAccessUnverified?.();
    if (!response?.ok) throw new Error(response?.message || 'Rovo trial unavailable.');
    return response.data;
  }

  async function openTrial() {
    const active = {};
    session.current = active;
    const isCurrent = () => mounted.current && session.current === active;
    setBusy(true);
    setError('');
    setStatus('');
    setSaved(null);
    try {
      const enabled = await rovo.isEnabled();
      if (!isCurrent()) return;
      if (!enabled) throw new Error('Rovo is disabled on this site.');
      const trial = await call('startRovoTrial', {}, isCurrent);
      if (!isCurrent()) return;
      const agent = {
        type: 'forge',
        agentKey: 'driftsignal-staging-review',
        agentName: 'DriftSignal Staging Review',
      };
      if (trial.mode === 'question') {
        await rovo.open({
          ...agent,
          prompt: 'Review the evidence and ask for the same batch’s completion evidence in chat. Reference: ' + trial.reference,
        });
        if (isCurrent()) setStatus('Continue with the evidence question in the Rovo chat.');
        return;
      }
      const subscription = await realtime.subscribeGlobal(trial.channel, async event => {
        if (!isCurrent() || active.receiving || typeof event?.proposal !== 'string') return;
        active.receiving = true;
        try {
          const result = await call('previewRovoTrialDraft', { proposal: event.proposal }, isCurrent);
          if (isCurrent()) {
            setPreview(result);
            setStatus('Review this draft before saving.');
          }
        } catch (cause) {
          if (isCurrent()) setError(cause.message);
        } finally {
          if (isCurrent()) {
            stopSession();
            setWaiting(false);
            setBusy(false);
          }
        }
      }, { token: trial.subscriptionToken });
      if (!isCurrent()) {
        subscription.unsubscribe();
        return;
      }
      active.subscription = subscription;
      setWaiting(true);
      await rovo.open({
        ...agent,
        prompt: 'Review this staging case and return the supported draft to the Jira panel. Reference: ' + trial.reference,
      });
    } catch (cause) {
      if (isCurrent()) {
        setError(cause.message);
        setBusy(false);
        setWaiting(false);
        stopSession();
      }
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }

  function discardDraft() {
    stopSession();
    setWaiting(false);
    setPreview(null);
    setStatus('');
    setError('');
  }

  async function run(name, fields, onSuccess) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await call(name, fields);
      if (mounted.current) onSuccess(result);
    } catch (cause) {
      if (mounted.current) setError(cause.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const draft = preview?.draft ?? saved?.draft;
  return <div className="privateReview">
    <strong>Rovo staging trial</strong>
    <p className="note">Read questions in Rovo. Review any proposed replacement here before saving a private draft.</p>
    <div className="investigationActions">
      <button type="button" className="secondary" disabled={busy || waiting || Boolean(preview)} onClick={openTrial}>Review with Rovo</button>
      <button type="button" className="secondary" disabled={busy || waiting || Boolean(preview)}
        onClick={() => run('loadRovoTrialDraft', {}, result => {
          setSaved(result);
          setStatus(result ? 'Saved draft loaded.' : 'No saved draft for these source versions.');
        })}>Load saved draft</button>
      {showModelCheck && <button type="button" className="secondary" disabled={busy || waiting || Boolean(preview)}
        onClick={() => run('checkRovoTrialModel', {}, result => {
          if (!result.available) {
            setError('The configured Forge model did not return the expected test result.');
            return;
          }
          setStatus(result.model + ' responded in ' + result.durationMs + ' ms. Tokens in/out: '
            + (result.inputTokens ?? 'unknown') + '/' + (result.outputTokens ?? 'unknown') + '.');
        })}>Run synthetic model check</button>}
    </div>
    {waiting && <p className="note" role="status">Waiting for the Rovo draft in this panel.</p>}
    {draft && <>
      <p className="note">Jira evidence</p>
      <blockquote className="investigationQuote">{draft.jiraQuote}</blockquote>
      <p className="note">Current instruction</p>
      <blockquote className="investigationQuote">{draft.before}</blockquote>
      <p className="note">Proposed instruction</p>
      <blockquote className="investigationQuote" style={{ whiteSpace: 'pre-wrap' }}>{draft.after}</blockquote>
    </>}
    {preview && <button type="button" className="secondary" disabled={busy}
      onClick={() => run('saveRovoTrialDraft', { confirmation: preview.confirmation, draft: preview.draft }, result => {
        setSaved(result);
        setPreview(null);
        setStatus('Private draft saved.');
      })}>Confirm and save this draft</button>}
    {(waiting || preview) && <button type="button" className="secondary" disabled={busy}
      onClick={discardDraft}>Cancel Rovo trial</button>}
    {status && <p className="note" role="status">{status}</p>}
    {error && <p className="message danger" role="alert">{error}</p>}
  </div>;
}
