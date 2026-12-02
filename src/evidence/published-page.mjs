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
const TABLE_GROUPS = new Set(['thead', 'tbody', 'tfoot']);
const NOTE_CONTAINERS = new Set(['aside', 'blockquote']);
const SCOPE_HEADER = /^(?:scope|environment|region|portée|périmètre|environnement|région)$/iu;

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
      (attr.name === 'aria-hidden' && attr.value.trim().toLowerCase() === 'true') ||
      (attr.name === 'style' && /display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)/i.test(attr.value)))) {
    return 'hidden_content';
  }
  return null;
}

function tablePositions(table, cellText) {
  const rows = (table.childNodes ?? []).flatMap(node => TABLE_GROUPS.has(node.tagName)
    ? node.childNodes.filter(child => child.tagName === 'tr')
    : node.tagName === 'tr' ? [node] : []);
  const tableRows = rows.map(row => row.childNodes.filter(cell => ['th', 'td'].includes(cell.tagName)));
  if (tableRows.some(cells => cells.some(cell => cell.attrs.some(attr =>
    ['rowspan', 'colspan'].includes(attr.name) && attr.value !== '1')))) return null;
  const positions = new Map();
  let headers = [];
  for (const [row, cells] of tableRows.entries()) {
    if (cells.length === 0) continue;
    const isHeader = cells.every(cell => cell.tagName === 'th' &&
      !cell.attrs.some(attr => attr.name === 'scope' && attr.value !== 'col'));
    if (isHeader) headers = cells.map(cellText);
    const rowLabelIndex = cells.findIndex((cell, column) =>
      cell.attrs.some(attr => attr.name === 'scope' && attr.value === 'row') ||
      (headers.length === cells.length && SCOPE_HEADER.test(headers[column] ?? '')));
    const rowLabel = rowLabelIndex < 0 ? '' : cellText(cells[rowLabelIndex]);
    cells.forEach((cell, column) => positions.set(cell, {
      row: row + 1, column: column + 1,
      isHeader: isHeader || cell.tagName === 'th' || column === rowLabelIndex,
      ...(headers.length === cells.length && headers[column] ? { columnHeader: headers[column] } : {}),
      ...(rowLabel && rowLabelIndex !== column ? { rowLabel } : {}),
    }));
  }
  return positions;
}

export function readPublishedBlocks(storage, { includeContext = false, requireActiveText = false } = {}) {
  if (typeof storage !== 'string' || !storage.trim()) return { blocks: [], gaps: ['empty_body'] };
  if (Buffer.byteLength(storage) > MAX_BODY_BYTES) return { blocks: [], gaps: ['body_too_large'] };
  const gaps = new Set();
  const root = parseFragment(storage, {
    onParseError: () => gaps.add('invalid_markup'),
  });
  const blocks = [];
  const headings = [];
  const blockOwners = new Map();
  const incompleteOwners = new Set();
  const cellParts = new Map();
  const incompleteCells = new Set();
  let pending = null;

  function contentGap(node) {
    if (requireActiveText && (NOTE_CONTAINERS.has(node.tagName) || node.tagName === 'q')) return 'quoted_content';
    if (requireActiveText && (['del', 's', 'strike'].includes(node.tagName) ||
        node.attrs?.some(attr => attr.name === 'style' && /\bline-through\b/iu.test(attr.value)))) {
      return 'withdrawn_content';
    }
    return unsupportedContent(node);
  }

  function visibleText(value) {
    const text = normalizeEvidenceText(value);
    if (!containsUnverifiedPageReference(text)) return text;
    gaps.add('linked_content');
    return '';
  }

  function markIncomplete(owner) {
    if (!includeContext) return;
    incompleteOwners.add(owner);
    if (owner.cell) incompleteCells.add(owner.cell);
  }

  function record(owner, text) {
    const { kind, path, cell, note } = owner;
    const quote = visibleText(text);
    if (!quote) {
      if (text.trim()) markIncomplete(owner);
      return;
    }
    const block = { kind, text: quote, path, section: headings.map(item => item.text) };
    if (includeContext) blockOwners.set(block, owner);
    if (includeContext && kind === 'code') block.literalText = text;
    if (includeContext && note && (kind === 'text' || kind === 'paragraph')) block.kind = 'note';
    if (cell) {
      if (!cellParts.has(cell)) cellParts.set(cell, []);
      cellParts.get(cell).push(quote);
    }
    blocks.push(block);
  }

  function flush() {
    if (pending) record(pending.owner, pending.parts.join(''));
    pending = null;
  }

  function inlineText(node, depth, reportGap) {
    if (depth > MAX_DEPTH) {
      reportGap('nesting_limit');
      return '';
    }
    const gap = contentGap(node);
    if (gap) {
      reportGap(gap);
      return '';
    }
    if (node.nodeName === '#text') return node.value;
    if (node.tagName === 'br') return ' ';
    return (node.childNodes ?? []).map(child => inlineText(child, depth + 1, reportGap)).join('');
  }

  function visit(node, path, owner, depth) {
    if (blocks.length >= MAX_BLOCKS || depth > MAX_DEPTH) {
      gaps.add(blocks.length >= MAX_BLOCKS ? 'block_limit' : 'nesting_limit');
      return;
    }
    const gap = contentGap(node);
    if (gap) {
      flush();
      gaps.add(gap);
      markIncomplete(owner);
      const heading = includeContext && node.tagName?.match(/^h([1-6])$/);
      if (heading) {
        while (headings.at(-1)?.level >= Number(heading[1])) headings.pop();
      }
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
      let incomplete = false;
      const visible = inlineText(node, depth, reason => {
        gaps.add(reason);
        incomplete = true;
      });
      const text = includeContext && incomplete ? '' : visibleText(visible);
      if (owner.kind === 'table_cell' || owner.kind === 'list_item') {
        gaps.add('nested_heading');
      } else {
        const level = Number(heading[1]);
        while (headings.at(-1)?.level >= level) headings.pop();
        if (text) headings.push({ level, text });
      }
      record({ kind: 'heading', path }, text);
      return;
    }
    const blockKind = BLOCK_KINDS.get(node.tagName);
    const boundary = blockKind || CONTAINERS.has(node.tagName);
    if (boundary) flush();
    const kind = blockKind === 'paragraph' && ['table_cell', 'list_item'].includes(owner.kind)
      ? owner.kind : blockKind;
    const note = includeContext && (owner.note || NOTE_CONTAINERS.has(node.tagName));
    const cell = includeContext ? (blockKind === 'table_cell' ? node : owner.cell) : undefined;
    const nextOwner = kind ? { kind, path, cell, note }
      : note && !owner.note ? { ...owner, path, note } : owner;
    for (const [index, child] of (node.childNodes ?? []).entries()) {
      const nextPath = child.tagName ? path + child.tagName + '[' + (index + 1) + ']/' : path;
      visit(child, nextPath, nextOwner, depth + 1);
    }
    if (boundary) flush();
  }

  visit(root, '/', { kind: 'text', path: '/' }, 0);
  flush();
  const readable = includeContext ? blocks.filter(block => !incompleteOwners.has(blockOwners.get(block))) : blocks;
  if (includeContext) {
    const tables = new Map();
    const cellText = cell => incompleteCells.has(cell) ? '' : (cellParts.get(cell) ?? []).join(' ').slice(0, 100);
    for (const block of readable) {
      const { cell } = blockOwners.get(block);
      if (!cell) continue;
      const group = cell.parentNode.parentNode;
      const table = TABLE_GROUPS.has(group.tagName) ? group.parentNode : group;
      if (!tables.has(table)) tables.set(table, tablePositions(table, cellText));
      const position = tables.get(table)?.get(cell);
      if (position) block.table = position;
      else {
        gaps.add('table_context');
        if (cell.tagName === 'th') block.table = { isHeader: true };
      }
    }
  }
  if (!readable.length) gaps.add('empty_body');
  return { blocks: readable, gaps: [...gaps] };
}
