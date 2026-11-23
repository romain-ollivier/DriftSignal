import { parseFragment } from 'parse5';
import { containsUnverifiedPageReference } from '../investigation/adf-source-guards.mjs';

const MAX_BODY_BYTES = 256 * 1024;
const MAX_DEPTH = 48;
const MAX_BLOCKS = 1800;
const BLOCK_KINDS = new Map([
  ['p', 'paragraph'], ['li', 'list_item'], ['td', 'table_cell'],
  ['th', 'table_cell'], ['pre', 'code'], ['caption', 'caption'],
]);
const CONTAINERS = new Set([
  'div', 'section', 'article', 'aside', 'blockquote', 'ul', 'ol',
  'dl', 'dt', 'dd', 'table', 'tbody', 'thead', 'tfoot', 'tr', 'hr',
  'ac:layout', 'ac:layout-section', 'ac:layout-cell',
]);
const STATIC_CONFLUENCE_CONTAINERS = new Set(['ac:layout', 'ac:layout-section', 'ac:layout-cell']);

export function normalizeEvidenceText(value) {
  return value.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

function unsupportedContent(node) {
  const tag = node.tagName ?? '';
  if (['a', 'ac:link', 'ri:page', 'ri:attachment', 'ri:url'].includes(tag)) {
    return 'linked_content';
  }
  if ((/^(?:ac|ri):/.test(tag) && !STATIC_CONFLUENCE_CONTAINERS.has(tag)) ||
      ['iframe', 'object', 'embed', 'script', 'style', 'template', 'img', 'svg', 'math'].includes(tag)) {
    return 'embedded_content';
  }
  if (node.attrs?.some(attr => attr.name === 'hidden' ||
      (attr.name === 'style' && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr.value)))) {
    return 'hidden_content';
  }
  return null;
}

export function readPublishedBlocks(storage) {
  if (typeof storage !== 'string' || !storage.trim()) return { blocks: [], gaps: ['empty_body'] };
  if (Buffer.byteLength(storage) > MAX_BODY_BYTES) return { blocks: [], gaps: ['body_too_large'] };
  const gaps = new Set();
  const root = parseFragment(storage, {
    onParseError: () => gaps.add('invalid_markup'),
  });
  const blocks = [];
  const headings = [];
  let pending = null;

  function visibleText(value) {
    const text = normalizeEvidenceText(value);
    if (!containsUnverifiedPageReference(text)) return text;
    gaps.add('linked_content');
    return '';
  }

  function record(kind, text, path) {
    const quote = visibleText(text);
    if (quote) blocks.push({ kind, text: quote, path, section: headings.map(item => item.text) });
  }

  function flush() {
    if (pending) record(pending.owner.kind, pending.parts.join(''), pending.owner.path);
    pending = null;
  }

  function inlineText(node, depth) {
    if (depth > MAX_DEPTH) {
      gaps.add('nesting_limit');
      return '';
    }
    const gap = unsupportedContent(node);
    if (gap) {
      gaps.add(gap);
      return '';
    }
    if (node.nodeName === '#text') return node.value;
    if (node.tagName === 'br') return ' ';
    return (node.childNodes ?? []).map(child => inlineText(child, depth + 1)).join('');
  }

  function visit(node, path, owner, depth) {
    if (blocks.length >= MAX_BLOCKS || depth > MAX_DEPTH) {
      gaps.add(blocks.length >= MAX_BLOCKS ? 'block_limit' : 'nesting_limit');
      return;
    }
    const gap = unsupportedContent(node);
    if (gap) {
      flush();
      gaps.add(gap);
      return;
    }
    if (node.nodeName === '#text' || node.tagName === 'br') {
      if (pending?.owner !== owner) flush();
      pending ??= { owner, parts: [] };
      pending.parts.push(node.tagName === 'br' ? ' ' : node.value);
      return;
    }
    const heading = node.tagName?.match(/^h([1-6])$/);
    if (heading) {
      flush();
      const text = visibleText(inlineText(node, depth));
      if (owner.kind === 'table_cell' || owner.kind === 'list_item') {
        gaps.add('nested_heading');
      } else {
        const level = Number(heading[1]);
        while (headings.at(-1)?.level >= level) headings.pop();
        if (text) headings.push({ level, text });
      }
      record('heading', text, path);
      return;
    }
    const blockKind = BLOCK_KINDS.get(node.tagName);
    const boundary = blockKind || CONTAINERS.has(node.tagName);
    if (boundary) flush();
    const kind = blockKind === 'paragraph' && ['table_cell', 'list_item'].includes(owner.kind)
      ? owner.kind : blockKind;
    const nextOwner = kind ? { kind, path } : owner;
    for (const [index, child] of (node.childNodes ?? []).entries()) {
      const nextPath = child.tagName ? path + child.tagName + '[' + (index + 1) + ']/' : path;
      visit(child, nextPath, nextOwner, depth + 1);
    }
    if (boundary) flush();
  }

  visit(root, '/', { kind: 'text', path: '/' }, 0);
  flush();
  if (!blocks.length) gaps.add('empty_body');
  return { blocks, gaps: [...gaps] };
}
