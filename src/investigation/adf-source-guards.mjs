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

/**
 * Blocks that point at a Confluence page. A review cannot cite or rely on
 * them until the page itself is authorized and read.
 */
export function pageReferenceAdfBlocks(issue) {
  const root = issue?.fields?.description;
  const paths = new Set();
  if (!root || typeof root !== 'object') return paths;
  const blockTypes = new Set(['paragraph', 'heading', 'codeBlock']);
  const pointsAtPage = value => typeof value === 'string' && containsUnverifiedPageReference(value);
  function visit(node, path, parentBlock = null) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((child, index) => visit(child, path + '[' + index + ']', parentBlock));
      return;
    }
    const block = blockTypes.has(node.type) ? path : parentBlock;
    if (block && (
      (node.marks ?? []).some(mark => mark?.type === 'link' && pointsAtPage(mark.attrs?.href)) ||
      pointsAtPage(node.attrs?.url) || pointsAtPage(node.attrs?.href) ||
      (['inlineCard', 'blockCard', 'embedCard'].includes(node.type) && !node.attrs?.url)
    )) {
      paths.add(block);
    }
    visit(node.content, path + '.content', block);
  }
  visit(root, 'description');
  return paths;
}

/**
 * Jira text a review may quote. By default every linked block is withheld.
 * With `keepExternalLinks`, only blocks pointing at Confluence pages are
 * withheld: labels of other links and mentions stay readable Jira text.
 */
export function jiraDescriptionForEvidence(issue, { keepExternalLinks = false } = {}) {
  const description = issue?.fields?.description;
  const linked = keepExternalLinks ? pageReferenceAdfBlocks(issue) : linkedAdfBlocks(issue);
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
