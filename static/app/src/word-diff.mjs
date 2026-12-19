// Word-level diff between the current instruction and the proposed wording.
// Words, runs of punctuation and whitespace are separate tokens, so a changed
// path segment such as "v1" is marked on its own.
const TOKEN = /\s+|[\p{L}\p{N}_-]+|[^\s\p{L}\p{N}_-]/gu;
const MAX_TOKENS = 400;

function merge(parts) {
  const merged = [];
  for (const part of parts) {
    const last = merged.at(-1);
    if (last && last.changed === part.changed) last.text += part.text;
    else merged.push({ ...part });
  }
  return merged;
}

/**
 * Returns the two sides of a replacement as runs of text, each flagged as
 * changed or not. Joining the runs of a side always gives back its input.
 */
export function wordDiff(before, after) {
  const a = String(before ?? '').match(TOKEN) ?? [];
  const b = String(after ?? '').match(TOKEN) ?? [];
  if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) {
    return { before: [{ text: a.join(''), changed: true }], after: [{ text: b.join(''), changed: true }] };
  }
  // Longest common subsequence over tokens.
  const lengths = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i][j] = a[i] === b[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const left = [];
  const right = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      left.push({ text: a[i++], changed: false });
      right.push({ text: b[j++], changed: false });
    } else if (j < b.length && (i === a.length || lengths[i][j + 1] >= lengths[i + 1][j])) {
      right.push({ text: b[j++], changed: true });
    } else {
      left.push({ text: a[i++], changed: true });
    }
  }
  // Whitespace alone between two changes reads as part of the change.
  for (const side of [left, right]) {
    for (let k = 1; k < side.length - 1; k++) {
      if (!side[k].changed && /^\s+$/.test(side[k].text) && side[k - 1].changed && side[k + 1].changed) side[k].changed = true;
    }
  }
  return { before: merge(left), after: merge(right) };
}
