import { parseFragment } from 'parse5';
import { profileJiraChange } from '../discovery/change-profiler.mjs';
import { resolveDirectPage } from '../discovery/confluence-cql.mjs';
import { normalizeEvidenceText, readPublishedBlocks } from '../evidence/published-page.mjs';
import { containsUnverifiedPageReference } from '../investigation/adf-source-guards.mjs';
import { batchRoundDeclarations, checkBeforeAction, conflictsWithBatchRound, nominalCheckScope, requestedCheckTask } from './a01-batch-control.mjs';

const CONTAINERS = new Set(['div', 'section', 'article', 'ac:layout', 'ac:layout-section', 'ac:layout-cell']);
const INLINE = new Set(['b', 'strong', 'em', 'i', 'span', 'u', 'br']);
const RELATION = /\b(?:use|follow|consult|maintains?|tient|consulte[rz]?|utilise[rz]?|suivre|renvoie vers|s.appuie sur)\s+(?:(?:the|le|la|ce|cette)\s+)?(?:(?:guide|runbook|proc[ée]dure)\s+)?$/iu;
const FOLLOWS_PROCEDURE = /\b(?:suit|suivent)\s+la\s+proc[ée]dure\s+$/iu;
const SCOPED_ENVIRONMENT = /\b(?:(?<staging>pr[ée][- ]?prod(?:uction)?|staging|recette)|(?<development>development|dev|d[ée]veloppement|sandbox)|(?<test>qa|quality assurance|test environment|(?:in|for|en|pour)\s+(?:the\s+)?test)|(?<production>prod(?:uction)?))\b/giu;

function compatibleEnvironment(text, environment) {
  for (const { groups } of text.matchAll(SCOPED_ENVIRONMENT)) {
    if (!groups[environment]) return false;
  }
  return true;
}

function hidden(node) {
  return node.attrs?.some(({ name, value }) => name === 'hidden' ||
    name === 'style' && /display\s*:\s*none|visibility\s*:\s*hidden/iu.test(value));
}

function inlineText(node, parts, depth = 0) {
  if (depth > 20 || hidden(node)) return false;
  if (node.nodeName === '#text' || node.tagName === 'br') {
    parts.text[parts.anchor ? 2 : 0] += node.value ?? ' ';
    return true;
  }
  if (node.tagName === 'a' && parts.allowAnchor && !parts.anchor) {
    const label = { text: ['', '', ''] };
    if (!node.childNodes.every(child => inlineText(child, label, depth + 1))) return false;
    parts.text[1] = label.text[0];
    parts.anchor = node;
    return true;
  }
  return INLINE.has(node.tagName) && node.childNodes.every(child => inlineText(child, parts, depth + 1));
}

function paragraphParts(node, allowAnchor) {
  const parts = { text: ['', '', ''], allowAnchor };
  return node.childNodes.every(child => inlineText(child, parts)) ? parts : null;
}

function linkedCheck(after, calibration) {
  const instruction = after.trim().replace(/^(?:to|for|pour)\s+/iu, '')
    .replace(/^(?:la|le)\s+(?:v[ée]rification|contr[oô]le)\s+(?:de\s+)?/iu, 'vérifier ')
    .replace(/^(?:the\s+)?(?:verification|validation)\s+of\s+/iu, 'verify ');
  if (instruction === after.trim()) return null;
  return (calibration && checkBeforeAction(instruction)) || requestedCheckTask(instruction);
}

function internalGuide(anchor, siteId) {
  const href = anchor.attrs.find(({ name }) => name === 'href')?.value;
  if (!href) return null;
  try {
    return resolveDirectPage(new URL(href, siteId).href, siteId);
  } catch {
    return null;
  }
}

/** Calibration policy for a request-specific relation on an already read, published page. */
export function findRequestedCatalogueLinks(page, { siteId, pageId }, { service, environment, task, calibration, expectedRound }) {
  const version = page.version?.number;
  const body = page.body?.storage?.value;
  if (!service || !task || page.status !== 'current' || String(page.id) !== pageId ||
      !Number.isSafeInteger(version) || version < 1 || typeof body !== 'string' ||
      Buffer.byteLength(body) > 64_000) return [];
  const paragraphs = readPublishedBlocks(body, { includeContext: true }).blocks.filter(block => block.kind === 'paragraph');
  const description = paragraphs.map(block => block.text).join('\n');
  const profile = profileJiraChange({ fields: { description } });
  const services = new Set(profile.signals.filter(signal => signal.family === 'service_identity')
    .map(signal => signal.normalizedValue));
  const conflictingEnvironment = profile.signals.some(signal => signal.family === 'environment' &&
    signal.normalizedValue !== environment);
  if (services.size !== 1 || !services.has(service) || conflictingEnvironment ||
      !nominalCheckScope(page.title ?? '')) return [];
  if (calibration && expectedRound && conflictsWithBatchRound(expectedRound, [page.title,
    ...batchRoundDeclarations(paragraphs.filter(block => block.section.length === 0).map(block => block.text).join('\n'))])) return [];

  const headings = [];
  const links = [];
  function visit(nodes, depth = 0) {
    if (depth > 20) return;
    for (const node of nodes) {
      if (hidden(node)) continue;
      const heading = node.tagName?.match(/^h([1-6])$/u);
      if (heading) {
        const level = Number(heading[1]);
        while (headings.at(-1)?.level >= level) headings.pop();
        const text = normalizeEvidenceText(paragraphParts(node, false)?.text[0] ?? '');
        headings.push({ level, text });
      } else if (CONTAINERS.has(node.tagName)) {
        visit(node.childNodes, depth + 1);
      } else if (node.tagName === 'p') {
        const parts = paragraphParts(node, true);
        if (!parts?.anchor) continue;
        const [before, label, after] = parts.text;
        const quote = normalizeEvidenceText(parts.text.join(''));
        const sections = headings.map(({ text }) => text);
        const scopes = [...sections, quote];
        const scope = scopes.join(' ');
        if (!label.trim() || quote.length > 260 || !nominalCheckScope(scope) ||
            !scopes.every(text => compatibleEnvironment(text, environment)) ||
            calibration && conflictsWithBatchRound(expectedRound, scopes) ||
            containsUnverifiedPageReference(scope) ||
            !(RELATION.test(before.trimStart()) || calibration && FOLLOWS_PROCEDURE.test(before))) continue;
        const check = linkedCheck(after, calibration);
        if (check?.action !== task.action || check.target !== task.target) continue;
        const target = internalGuide(parts.anchor, siteId);
        if (target && target.pageId !== pageId) {
          links.push({ pageId: target.pageId, siteId, sourcePageId: pageId, sourceVersion: version,
            section: sections.at(-1)?.slice(0, 160) || null, quote });
        }
      }
    }
  }
  visit(parseFragment(body).childNodes);
  return links;
}
