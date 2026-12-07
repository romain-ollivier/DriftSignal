import React, { useRef, useState } from 'react';
import { invoke } from '@forge/bridge';

export const stagingIntelligenceResolver = 'runStagingIntelligence';
const maxSourceBytes = 85_000;
const maxEncodedLength = Math.ceil(maxSourceBytes / 3) * 4;

async function decodePastedSource(value) {
  const encoded = value.trim();
  if (encoded.length > maxEncodedLength) throw new Error('Invalid corpus');
  const compressed = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
  let offset = 0;
  const chunks = new ReadableStream({
    pull(controller) {
      if (offset === compressed.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + 256, compressed.length);
      controller.enqueue(compressed.subarray(offset, end));
      offset = end;
    },
  });
  const reader = chunks.pipeThrough(new DecompressionStream('gzip')).getReader();
  const bytes = new Uint8Array(maxSourceBytes);
  let length = 0;
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) return bytes.subarray(0, length);
      if (length + chunk.length > maxSourceBytes) throw new Error('Invalid corpus');
      bytes.set(chunk, length);
      length += chunk.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export default function StagingIntelligence({ metadata }) {
  const [file, setFile] = useState(null);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [completed, setCompleted] = useState(0);
  const [showExport, setShowExport] = useState(false);
  const capture = useRef(new Map());
  const running = useRef(false);
  const fileInput = useRef(null);
  const ready = Boolean(file || pasted.trim());

  async function run() {
    if (running.current || !ready) return;
    running.current = true;
    setBusy(true);
    setMessage('');
    try {
      if (file?.size > maxSourceBytes) throw new Error('Invalid corpus');
      const bytes = file ? await file.arrayBuffer() : await decodePastedSource(pasted);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const fingerprint = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
      if (fingerprint !== metadata.corpusSha256) throw new Error('Invalid corpus');
      const corpus = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const { tickets } = JSON.parse(corpus);
      if (tickets?.length !== 40) throw new Error('Invalid corpus');
      async function call(fields) {
        const result = await invoke(stagingIntelligenceResolver, { corpus, ...fields });
        if (!result?.ok || JSON.stringify(result.metadata) !== JSON.stringify(metadata)) throw new Error('Capture stopped');
        await new Promise(resolve => setTimeout(resolve, 750));
        return result.data;
      }
      for (const { id } of tickets) {
        if (capture.current.has(id)) continue;
        const result = await call({ phase: 'discovery', id });
        for (const profile of result.profiles) {
          profile.decisions = [];
          for (const pageId of profile.reviewIds) {
            const fields = { phase: 'decision', id, role: profile.id, pageId, discoveryProposal: result.proposal };
            const controlFirst = (Number(pageId) + Number(profile.id === 'B')) % 2 === 0;
            const [first, second] = controlFirst
              ? ['without_passages', 'with_passages'] : ['with_passages', 'without_passages'];
            const pair = {};
            pair[first] = await call({ ...fields, variant: first });
            pair[second] = pair[first].usage === null
              ? pair[first] : await call({ ...fields, variant: second });
            profile.decisions.push({ ...pair.with_passages, withoutPassages: pair.without_passages,
              order: pair[first].usage === null ? [] : [first, second] });
          }
        }
        capture.current.set(id, result);
        setCompleted(capture.current.size);
      }
      setMessage('Capture complete. Export the JSON.');
    } catch {
      setMessage('Capture stopped. Check the source file and staging configuration, then resume or download the completed tickets.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function captureJson() {
    const tickets = [...capture.current.values()];
    return JSON.stringify({ ...metadata, complete: tickets.length === 40, tickets }, null, 2);
  }

  function download() {
    const blob = new Blob([captureJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'DriftSignal_Intelligence_Forge_V1.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="reviewTools">
    <h1>Staging intelligence capture</h1>
    <p>Select the frozen <code>sources.json</code> file with the 40 synthetic tickets.</p>
    <p>Each eligible guide is reviewed with and without the linked passages.</p>
    <label>Source file <input ref={fileInput} type="file" accept=".json,application/json" disabled={busy}
      onChange={event => {
        setFile(event.target.files?.[0] ?? null);
        setPasted('');
      }} /></label>
    <details>
      <summary>Paste encoded source</summary>
      <label>Encoded source (gzip + Base64) <textarea value={pasted} rows={3} spellCheck={false}
        maxLength={maxEncodedLength} disabled={busy} onChange={event => {
          setPasted(event.target.value);
          setFile(null);
          fileInput.current.value = '';
        }} /></label>
    </details>
    <p role="status">{completed} / 40 tickets captured. {message}</p>
    <button type="button" onClick={run} disabled={!ready || busy || completed === 40}>{completed ? 'Resume capture' : 'Start capture'}</button>
    {completed > 0 && <>
      <button type="button" className="secondary" onClick={download}>Download capture JSON</button>
      <button type="button" className="secondary" aria-expanded={showExport}
        onClick={() => setShowExport(open => !open)}>{showExport ? 'Hide capture JSON' : 'Show capture JSON'}</button>
      {showExport && <label>Capture JSON <textarea readOnly rows={8} value={captureJson()} /></label>}
    </>}
  </section>;
}
