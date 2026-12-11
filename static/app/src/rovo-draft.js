import { useEffect, useRef, useState } from 'react';
import { realtime, rovo } from '@forge/bridge';

const agent = { type: 'forge', agentKey: 'driftsignal-review', agentName: 'DriftSignal Review' };

/**
 * Opens the DriftSignal Review agent on the runbook shown in a card. In draft
 * mode the agent returns its proposal to this panel through a realtime channel,
 * and the panel checks it again before showing it. In question mode the agent
 * asks the evidence question in the chat.
 */
export function useRovoDraft({ start, preview, onDraft, onQuestion, onError }) {
  const session = useRef(null);
  const mounted = useRef(true);
  const [waiting, setWaiting] = useState(false);

  function stop() {
    const active = session.current;
    session.current = null;
    active?.subscription?.unsubscribe();
    if (mounted.current) setWaiting(false);
  }

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop(); };
  }, []);

  async function open() {
    const active = {};
    session.current = active;
    const current = () => mounted.current && session.current === active;
    setWaiting(true);
    try {
      if (!(await rovo.isEnabled())) throw new Error('Rovo is turned off on this site.');
      const engine = await start();
      if (!current()) return;
      if (engine.mode === 'question') {
        await rovo.open({ ...agent,
          prompt: 'Read the authorized evidence. Ask the returned evidence question in this chat. Reference: ' + engine.reference });
        if (current()) { onQuestion(engine.question); stop(); }
        return;
      }
      const subscription = await realtime.subscribeGlobal(engine.channel, async event => {
        if (!current() || active.receiving || typeof event?.proposal !== 'string') return;
        active.receiving = true;
        try {
          const result = await preview(event.proposal);
          if (current()) onDraft(result);
        } catch (cause) {
          if (current()) onError(cause);
        } finally {
          if (current()) stop();
        }
      }, { token: engine.subscriptionToken });
      if (!current()) { subscription.unsubscribe(); return; }
      active.subscription = subscription;
      await rovo.open({ ...agent,
        prompt: 'Review this case and return the supported draft to the Jira panel. Reference: ' + engine.reference });
    } catch (cause) {
      if (current()) { onError(cause); stop(); }
    }
  }

  return { waiting, open, cancel: stop };
}
