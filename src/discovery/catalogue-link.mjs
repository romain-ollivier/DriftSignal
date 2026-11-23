import { htmlToPlainText } from '../core.mjs';
import { containsUnverifiedPageReference } from '../investigation/adf-source-guards.mjs';
import { resolveDirectPage } from './confluence-cql.mjs';

const CATALOGUE_TITLE = /\b(?:catalog(?:ue)?|registry|register|registre)\b/i;
const DOWNSTREAM_SECTION = /\b(?:downstream|dependen[ct]\w*|consumers?|consommateurs?)\b/i;

function resolvedAnchor(paragraph, siteId) {
  const anchors = [...paragraph.matchAll(/<a\b[^>]*>/gi)];
  if (anchors.length !== 1 || /<ac:link\b|<ri:page\b|<ac:structured-macro\b/i.test(paragraph)) return null;
  const href = anchors[0][0].match(/\shref\s*=\s*(["'])(.*?)\1/i)?.[2];
  if (!href) return null;
  try {
    return resolveDirectPage(new URL(href.replaceAll('&amp;', '&'), siteId).href, siteId);
  } catch {
    return null;
  }
}

/** Select a relation from a published Confluence page already authorized by the reader. */
export function findCatalogueLink(page, { siteId, pageId }) {
  const version = page.version?.number;
  if (page.status !== 'current' || String(page.id) !== pageId
      || !Number.isSafeInteger(version) || version < 1) return null;
  const body = page.body.storage.value.slice(0, 64000)
    .replace(/<(script|style|pre|ac:plain-text-body)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const namedCatalogue = CATALOGUE_TITLE.test(page.title);
  let section = '';
  for (const block of body.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>|<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    if (block[1] !== undefined) {
      section = /<a\b|<ac:link\b|<ri:page\b/i.test(block[1]) ? '' : htmlToPlainText(block[1]).trim();
      continue;
    }
    if (!namedCatalogue && !DOWNSTREAM_SECTION.test(section)) continue;
    const target = resolvedAnchor(block[2], siteId);
    if (!target || target.pageId === pageId) continue;
    const quote = htmlToPlainText(block[2].replace(/<\/?a\b[^>]*>/gi, '')).trim();
    if (!quote || quote.length > 260 || containsUnverifiedPageReference(quote)
        || containsUnverifiedPageReference(section)) continue;
    return {
      pageId: target.pageId,
      siteId,
      sourcePageId: pageId,
      sourceVersion: version,
      section: section.slice(0, 160) || null,
      quote,
    };
  }
  return null;
}
