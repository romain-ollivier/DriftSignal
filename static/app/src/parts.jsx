import React from 'react';
import { wordDiff } from './word-diff.mjs';

export function Message({ tone = 'information', title, children, role }) {
  return <div className={'message ' + tone} role={role}>
    <div>{title && <strong>{title}</strong>}{children && <span>{children}</span>}</div>
  </div>;
}

const STEPS = ['Detected', 'Proposed', 'Approved', 'Published', 'Verified'];
// The step in progress names what to do next, so it never reads as done.
const NEXT = ['Detected', 'Review', 'Approve', 'Publish', 'Verify'];

/**
 * The review loop as five steps. `current` is the index of the step in
 * progress; `state` marks it as failed or waiting on evidence.
 */
export function Stepper({ current, state }) {
  return <ol className="stepper" aria-label="Review progress">
    {STEPS.map((step, index) => {
      const done = index < current || (state === 'complete' && index === current);
      const here = index === current && state !== 'complete';
      const tone = here ? (state === 'failed' ? 'failed' : state === 'asking' ? 'asking' : 'current') : done ? 'done' : '';
      const label = here && state === 'asking' ? 'Evidence' : here && state !== 'failed' ? NEXT[index] : step;
      const mark = done ? '✓' : here && state === 'failed' ? '!' : here && state === 'asking' ? '?' : String(index + 1);
      return <li key={step} className={tone} aria-current={here ? 'step' : undefined}>
        <span className="dot" aria-hidden="true">{mark}</span>
        <span>{label}{done ? <span className="visuallyHidden"> (done)</span> : null}</span>
      </li>;
    })}
  </ol>;
}

export function Replacement({ before, after }) {
  const diff = wordDiff(before, after);
  return <div className="diff">
    <div className="row removed">
      <span className="sign" aria-hidden="true">−</span>
      <span className="visuallyHidden">Current instruction: </span>
      <span className="text">
        {diff.before.map((run, index) => run.changed ? <del key={index} className="change">{run.text}</del> : run.text)}
      </span>
    </div>
    <div className="row added">
      <span className="sign" aria-hidden="true">+</span>
      <span className="visuallyHidden">Proposed instruction: </span>
      <span className="text">
        {diff.after.map((run, index) => run.changed ? <ins key={index} className="change">{run.text}</ins> : run.text)}
      </span>
    </div>
  </div>;
}

export function Line({ sign = '=', tone = 'same', children }) {
  return <div className={'row ' + tone}>
    <span className="sign" aria-hidden="true">{sign}</span><span className="text">{children}</span>
  </div>;
}

export const LockIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
  strokeWidth="1.5" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 015 0v2" /></svg>;

export const PageIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
  strokeWidth="1.5" aria-hidden="true" style={{ color: 'var(--ds-icon, #44546F)', flex: 'none' }}>
  <path d="M4 1.5h5.5L13 5v9.5H4z" /><path d="M9.5 1.5V5H13M6.5 8.5h4M6.5 11h4" /></svg>;

export const ExternalIcon = () => <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor"
  strokeWidth="1.4" aria-hidden="true"><path d="M7 2h3v3M10 2L5.5 6.5M9 7v2.5H2.5V3H5" /></svg>;

export const RovoIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
  strokeWidth="1.5" aria-hidden="true"><path d="M8 1.5l1.6 4.2 4.4.3-3.4 2.8 1.1 4.3L8 10.8 4.3 13.1l1.1-4.3L2 6l4.4-.3z" /></svg>;
