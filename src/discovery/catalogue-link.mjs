import { parseFragment } from 'parse5';
import { parseRunbook } from '../core.mjs';
import { normalizeEvidenceText } from '../evidence/published-page.mjs';
import { containsUnverifiedPageReference } from '../investigation/adf-source-guards.mjs';
import { resolveDirectPage } from './confluence-cql.mjs';

const CATALOGUE_TITLE = /\b(?:catalog(?:ue)?|registry|register|registre)\b/i;
const DOWNSTREAM_SECTION = /\b(?:downstream|dependen[ct]\w*|consumers?|consommateurs?)\b/i;
const CONTAINERS = new Set(['div', 'section', 'article', 'main', 'ul', 'ol', 'li', 'dl', 'dd', 'dt',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'ac:layout', 'ac:layout-section', 'ac:layout-cell']);
const INLINE = new Set(['span', 'b', 'strong', 'em', 'i', 'u', 'code', 'sub', 'sup']);
const INERT = new Set(['template', 'script', 'style', 'pre', 'ac:plain-text-body']);

export function isCatalogueTitle(title) {
  return typeof title === 'string' && CATALOGUE_TITLE.test(title);
}

function hidden(node) {
  return node.attrs?.some(({ name, value }) => name === 'hidden' ||
    name === 'aria-hidden' && value.trim().toLowerCase() === 'true' ||
    name === 'style' && /display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)/iu.test(value));
}

function inlineContent(node) {
  const parts = [];
  const hrefs = [];
  let complete = true;
  function read(child, depth) {
    if (hidden(child) || INERT.has(child.tagName) || child.nodeName === '#comment') return;
    if (depth > 32) {
      complete = false;
      return;
    }
    if (child.nodeName === '#text' || child.tagName === 'br') {
      parts.push(child.value ?? ' ');
      return;
    }
    const anchor = child.tagName === 'a';
    if (!anchor && !INLINE.has(child.tagName)) {
      complete = false;
    }
    const start = parts.length;
    for (const item of child.childNodes ?? []) read(item, depth + 1);
    if (anchor) {
      const label = normalizeEvidenceText(parts.slice(start).join(''));
      hrefs.push(label ? child.attrs.find(attr => attr.name === 'href')?.value : null);
    }
  }
  for (const child of node.childNodes) read(child, 0);
  return { text: normalizeEvidenceText(parts.join('')), hrefs, complete };
}

function internalTarget(href, siteId) {
  if (!href) return null;
  try {
    return resolveDirectPage(new URL(href, siteId).href, siteId)?.pageId ?? null;
  } catch {
    return null;
  }
}

/** Use only visible published paragraphs inside supported Confluence structure. */
export function inspectCatalogue(page, { siteId, pageId }) {
  const version = page.version?.number;
  const storage = page.body?.storage?.value;
  const named = isCatalogueTitle(page.title);
  const result = { links: [], ambiguous: false, incomplete: false };
  if (page.status !== 'current' || String(page.id) !== pageId || !Number.isSafeInteger(version) ||
      version < 1 || typeof storage !== 'string') return result;
  if (Buffer.byteLength(storage) > 64000) return { ...result, incomplete: named };
  const links = new Map();
  const mentioned = new Set();
  const declarations = [];
  let section = '';
  function visit(nodes, depth, citable = true) {
    if (depth > 32) {
      result.incomplete = true;
      return;
    }
    for (const node of nodes) {
      if (hidden(node) || INERT.has(node.tagName) || !node.tagName) continue;
      if (CONTAINERS.has(node.tagName)) {
        visit(node.childNodes, depth + 1, citable);
        continue;
      }
      const heading = /^h[1-6]$/u.test(node.tagName);
      if (!heading && node.tagName !== 'p' && node.tagName !== 'a') {
        // Other visible structures can contradict a citation but cannot produce one.
        visit(node.childNodes ?? [], depth + 1, false);
        continue;
      }
      const standalone = node.tagName === 'a';
      const { text, hrefs, complete } = inlineContent(standalone ? { childNodes: [node] } : node);
      if (heading) {
        section = citable && complete && !hrefs.length ? text : '';
        continue;
      }
      if (!hrefs.length) {
        if (citable && complete) declarations.push(text);
        continue;
      }
      if (!named && !DOWNSTREAM_SECTION.test(section)) continue;
      const targets = new Set(hrefs.map(href => internalTarget(href, siteId)));
      for (const target of targets) if (target && target !== pageId) mentioned.add(target);
      if (targets.size > 1 && !targets.has(null)) {
        result.ambiguous = true;
        continue;
      }
      if (!complete || targets.has(null)) {
        if (targets.size > 1 || !complete && !targets.has(null)) result.incomplete = true;
        continue;
      }
      const [target] = targets;
      if (!citable || standalone || target === pageId || links.has(target) || !text || text.length > 260 ||
          containsUnverifiedPageReference(text) || containsUnverifiedPageReference(section)) continue;
      links.set(target, { pageId: target, siteId, sourcePageId: pageId, sourceVersion: version,
        section: section.slice(0, 160) || null, quote: text });
    }
  }
  visit(parseFragment(storage).childNodes, 0);
  result.ambiguous ||= mentioned.size > 1;
  result.incomplete ||= [...mentioned].some(id => !links.has(id));
  const serviceId = parseRunbook(declarations.join('\n')).serviceId;
  result.links = [...links.values()].map(link => ({ ...link, serviceId }));
  return result;
}

/** Rovo rechecks the same unambiguous, visible catalogue evidence. */
export function findCatalogueLink(page, source) {
  const { links, ambiguous, incomplete } = inspectCatalogue(page, source);
  return !ambiguous && !incomplete && links.length === 1 ? links[0] : null;
}
