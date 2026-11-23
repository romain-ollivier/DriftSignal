import { adfToText } from '../core.mjs';

/**
 * ADF quote guard shared by the investigation and Rovo evidence.
 * The B1 profiler's source.path identifies the containing block.
 * A mixed block carrying a link may quote its *label* even if the target URL
 * itself was redacted. Suppress the full mixed quote.
 */
export function linkedAdfBlocks(issue) {
  const root = issue?.fields?.description;
  const paths = new Set();
  if (!root || typeof root !== 'object') return paths;
  const blockTypes = new Set(['paragraph', 'heading', 'codeBlock']);
  function visit(node, path, parentBlock = null) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((child, index) => visit(child, path + '[' + index + ']', parentBlock));
      return;
    }
    const block = blockTypes.has(node.type) ? path : parentBlock;
    if (block && (
      (node.type === 'text' && (node.marks ?? []).some(mark =>
        mark?.type === 'link' || mark?.type === 'mention')) ||
      ['inlineCard', 'blockCard', 'embedCard'].includes(node.type) ||
      (typeof node.attrs?.url === 'string' && node.attrs.url.includes('/wiki/'))
    )) {
      paths.add(block);
    }
    visit(node.content, path + '.content', block);
  }
  visit(root, 'description');
  return paths;
}

// Authorize a Jira reference's destination before citing the page.
export function containsUnverifiedPageReference(value) {
  return /(?:https?:\/\/\S+\.atlassian\.net\/wiki\/|\bpageId\s*=|\/wiki\/(?:spaces|pages)\/)/i.test(String(value ?? ''));
}

export function jiraDescriptionForEvidence(issue) {
  const description = issue?.fields?.description;
  const linked = linkedAdfBlocks(issue);
  function redact(node, path) {
    if (linked.has(path)) return { type: 'hardBreak' };
    if (!Array.isArray(node?.content)) return node;
    return {
      ...node,
      content: node.content.map((child, index) => redact(child, path + '.content[' + index + ']')),
    };
  }

  const text = typeof description === 'string' ? description : adfToText(redact(description, 'description'));
  return text.split(/\r?\n/).filter(line => !containsUnverifiedPageReference(line)).join('\n');
}
