import test from 'node:test';
import { exerciseAiLoop } from './ai-loop.mjs';

test('Dispatch review from Jira discovery to confirmed publication', { timeout: 120_000 }, t =>
  exerciseAiLoop(t, 'dispatch'));
