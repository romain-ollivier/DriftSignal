import { parseFragment } from 'parse5';
import { parseRunbook, validPageId } from '../core.mjs';
import { normalizeEvidenceText } from '../evidence/published-page.mjs';
import { containsUnverifiedPageReference } from '../investigation/adf-source-guards.mjs';
import { resolveDirectPage } from './confluence-cql.mjs';

const CATALOGUE_TITLE = /\b(?:catalog(?:ue)?|registry|register)\b/i;
const DOWNSTREAM_SECTION = /\b(?:downstream|dependen[ct]\w*|consumers?)\b/iu;
const PROSE_SERVICE = /^the ([a-z0-9][a-z0-9._:-]{2,63}) service uses the(?: (guide|procedure|runbook))?$/iu;
const PROSE_PURPOSE = /^to (?:reconcile|check|verify|compare|validate)\s+\S/iu;
const PROSE_DOCUMENT = /(?:^|\s)(?:guide|procedure|runbook)$/iu;
const SCOPED_RELATION = /^For (?:the )?(?<scope>[^,!:;?.]+), use$/iu;
const NON_NOMINAL_RELATION = /\b(?:staging|sandbox|qa|pre[- ]?production|non[- ]production|simulat\w*|trials?|exercises?|histor\w*|archives?|ficti\w*|examples?|previous\w*|former\w*|only|except|if|training|provisional|temporary)\b/iu;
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

function withdrawn(node) {
  return ['del', 's', 'strike'].includes(node.tagName) || node.attrs?.some(({ name, value }) =>
    name === 'style' && /\bline-through\b/iu.test(value));
}

function nativeParagraphs(page) {
  const raw = page.body?.atlas_doc_format?.value;
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > 256000) return new Map();
  let doc;
  try { doc = JSON.parse(raw); } catch { return new Map(); }
  if (doc?.type !== 'doc' || !Array.isArray(doc.content)) return new Map();
  const groups = new Map();
  for (const block of doc.content) {
    if (block?.type !== 'paragraph') continue;
    const localId = block.attrs?.localId;
    // Pages written through the API carry no local IDs: such a paragraph can only be matched by
    // its text, and only when that text is unique on the page.
    const id = typeof localId === 'string' && localId ? localId : null;
    const nodes = block.content;
    const plain = Array.isArray(nodes) && nodes.every(node => node?.type === 'text' && typeof node.text === 'string');
    const textKey = TEXT_KEY + (plain ? normalizeEvidenceText(nodes.map(node => node.text).join('')) : '');
    const key = id ?? (plain ? textKey : null);
    if (!key) continue;
    if (groups.has(key)) {
      groups.set(key, null);
      continue;
    }
    if (!plain) {
      groups.set(key, null);
      continue;
    }
    const linked = nodes.filter(node => Array.isArray(node.marks) && node.marks.some(mark => mark?.type === 'link'));
    const mark = linked[0]?.marks;
    groups.set(key, linked.length === 1 && mark?.length === 1 && typeof mark[0].attrs?.href === 'string' ? {
      text: normalizeEvidenceText(nodes.map(node => node.text).join('')),
      label: normalizeEvidenceText(linked[0].text),
      before: normalizeEvidenceText(nodes.slice(0, nodes.indexOf(linked[0])).map(node => node.text).join('')),
      href: mark[0].attrs.href,
      active: !nodes.some(node => node.marks?.some(item => item?.type === 'strike')),
    } : null);
  }
  return groups;
}

const TEXT_KEY = 'text:';

// Confluence stores plain link text as CDATA, which an HTML parser reads as a comment.
function linkBodyText(body) {
  const nodes = body?.childNodes ?? [];
  if (nodes.length && nodes.every(item => item.nodeName === '#text')) return nodes.map(item => item.value).join('');
  if (nodes.length === 1 && nodes[0].nodeName === '#comment') {
    return /^\[CDATA\[([\s\S]*)\]\]$/u.exec(nodes[0].data ?? '')?.[1] ?? null;
  }
  return null;
}

/** The space key in a Confluence page URL, when the URL names one. */
function hrefSpaceKey(href, siteId) {
  try {
    return new URL(href, siteId).pathname.match(/^\/wiki\/spaces\/([^/]+)\/pages\/\d+/u)?.[1] ?? null;
  } catch {
    return null;
  }
}

function inlineContent(node, nativeFor, siteId) {
  const parts = [];
  const anchors = [];
  let complete = true;
  let active = true;
  function read(child, depth) {
    if (hidden(child) || INERT.has(child.tagName) || child.nodeName === '#comment') return;
    if (withdrawn(child)) active = false;
    if (depth > 32) {
      complete = false;
      return;
    }
    if (child.nodeName === '#text' || child.tagName === 'br') {
      parts.push(child.value ?? ' ');
      return;
    }
    if (child.tagName === 'ac:link') {
      const children = child.childNodes.filter(item => item.tagName || item.value?.trim());
      const [page, siblingBody] = children;
      // The HTML parser nests following content in Confluence's self-closing ri:page.
      const referenceChildren = page?.childNodes?.filter(item => item.tagName || item.value?.trim()) ?? [];
      const body = siblingBody ?? referenceChildren[0];
      if (page && withdrawn(page) || body && withdrawn(body)) active = false;
      const nativeShape = (children.length === 1 && referenceChildren.length === 1) ||
        (children.length === 2 && !referenceChildren.length);
      const attribute = name => page?.attrs?.find(attr => attr.name === name)?.value;
      const title = attribute('ri:content-title');
      const contentId = attribute('ri:content-id');
      const spaceKey = attribute('ri:space-key');
      const native = nativeShape && page?.tagName === 'ri:page' &&
        !hidden(page) && title?.trim() && (spaceKey === undefined || spaceKey.trim()) &&
        ['ac:link-body', 'ac:plain-text-link-body'].includes(body?.tagName) &&
        typeof linkBodyText(body) === 'string' && !hidden(body);
      const start = parts.length;
      if (native) parts.push(linkBodyText(body));
      anchors.push({ start, end: parts.length, native: true, title, contentId, spaceKey,
        label: normalizeEvidenceText(parts.slice(start).join('')) });
      complete &&= Boolean(native);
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
      anchors.push({
        start, end: parts.length, label,
        href: label ? child.attrs.find(attr => attr.name === 'href')?.value : null,
      });
    }
  }
  for (const child of node.childNodes) read(child, 0);
  const text = normalizeEvidenceText(parts.join(''));
  const unresolvedNative = anchors.some(anchor => anchor.native);
  const nativeParagraph = nativeFor(text);
  if (complete && anchors.length === 1 && unresolvedNative && nativeParagraph) {
    const [anchor] = anchors;
    const target = internalTarget(nativeParagraph.href, siteId);
    // A link to another space must resolve to a URL in that same space.
    const sameSpace = anchor.spaceKey === undefined || hrefSpaceKey(nativeParagraph.href, siteId) === anchor.spaceKey;
    if (anchor.label && nativeParagraph.text === text && nativeParagraph.label === anchor.label &&
        nativeParagraph.before === normalizeEvidenceText(parts.slice(0, anchor.start).join('')) &&
        target && sameSpace && (!anchor.contentId || anchor.contentId === target)) {
      anchor.href = nativeParagraph.href;
    }
  }
  return {
    text, hrefs: anchors.map(anchor => anchor.href), complete,
    active: active && (!unresolvedNative || nativeParagraph?.active === true),
    nativeLink: unresolvedNative,
    nativeTitle: anchors.find(anchor => anchor.native && anchor.href)?.title,
    nativeSpaceKey: anchors.find(anchor => anchor.native && anchor.href)?.spaceKey,
    unresolvedNative: anchors.some(anchor => anchor.native && !anchor.href),
    ...(anchors.length === 1 ? { relation: {
      before: normalizeEvidenceText(parts.slice(0, anchors[0].start).join('')),
      after: normalizeEvidenceText(parts.slice(anchors[0].end).join('')),
      label: anchors[0].label,
    } } : {}),
  };
}

function catalogueProseService(relation, text, headings, title) {
  if (!relation || !DOWNSTREAM_SECTION.test(headings.at(-1)?.text ?? '') ||
      NON_NOMINAL_RELATION.test([title, ...headings.map(heading => heading.text), text].join(' '))) return null;
  const match = relation.before.match(PROSE_SERVICE);
  if (!match || (!match[2] && !PROSE_DOCUMENT.test(relation.label)) || !PROSE_PURPOSE.test(relation.after)) return null;
  return match[1].toLowerCase();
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
export function inspectCatalogue(page, { siteId, pageId, includeContext = false }) {
  const version = page.version?.number;
  const storage = page.body?.storage?.value;
  const named = isCatalogueTitle(page.title);
  const result = { links: [], ambiguous: false, incomplete: false };
  if (page.status !== 'current' || String(page.id) !== pageId || !Number.isSafeInteger(version) ||
      version < 1 || typeof storage !== 'string') return result;
  if (Buffer.byteLength(storage) > 64000) return { ...result, incomplete: named };
  const native = nativeParagraphs(page);
  const root = parseFragment(storage);
  if (native.size) {
    const seen = new Set();
    const pending = [root];
    while (pending.length) {
      const node = pending.pop();
      const id = node.attrs?.find(attr => attr.name === 'local-id')?.value;
      if (native.has(id)) {
        if (seen.has(id)) native.set(id, null);
        seen.add(id);
      }
      for (const child of node.childNodes ?? []) pending.push(child);
    }
  }
  const links = new Map();
  const mentions = new Map();
  const declarations = [];
  const activeDeclarations = [];
  const proseByTarget = new Map();
  const headings = [];
  function visit(nodes, depth, citable = true, activeParent = true) {
    if (depth > 32) {
      result.incomplete = true;
      return;
    }
    for (const node of nodes) {
      if (hidden(node) || INERT.has(node.tagName) || !node.tagName) continue;
      const activeNode = activeParent && !withdrawn(node);
      if (CONTAINERS.has(node.tagName)) {
        visit(node.childNodes, depth + 1, citable, activeNode);
        continue;
      }
      const heading = /^h([1-6])$/u.exec(node.tagName);
      if (!heading && node.tagName !== 'p' && node.tagName !== 'a') {
        // Other visible structures can contradict a citation but cannot produce one.
        visit(node.childNodes ?? [], depth + 1, false, activeNode);
        continue;
      }
      const standalone = node.tagName === 'a';
      const localId = node.attrs?.find(attr => attr.name === 'local-id')?.value;
      const nativeFor = paragraphText => localId ? native.get(localId) : native.get(TEXT_KEY + paragraphText);
      const { text, hrefs, complete, active, relation, nativeLink, nativeTitle, nativeSpaceKey, unresolvedNative } =
        inlineContent(standalone ? { childNodes: [node] } : node, nativeFor, siteId);
      if (heading) {
        const level = Number(heading[1]);
        while (headings.at(-1)?.level >= level) headings.pop();
        headings.push({ level, text: citable && complete && !hrefs.length ? text : '', active: active && activeNode });
        continue;
      }
      const section = headings.at(-1)?.text ?? '';
      if (!hrefs.length) {
        if (citable && complete) {
          declarations.push(text);
          if (active && activeNode) activeDeclarations.push(text);
        }
        continue;
      }
      if (!named && !DOWNSTREAM_SECTION.test(section)) continue;
      if (unresolvedNative || nativeLink && !validPageId(page.spaceId)) {
        result.nativeLinksUnverified = true;
        result.incomplete = true;
        if (!unresolvedNative) continue;
      }
      const resolved = hrefs.map(href => internalTarget(href, siteId));
      const targets = new Set(resolved);
      for (const target of resolved) {
        if (target && target !== pageId) mentions.set(target, (mentions.get(target) ?? 0) + 1);
      }
      if (targets.size > 1 && !targets.has(null)) {
        result.ambiguous = true;
        continue;
      }
      if (!complete || targets.has(null)) {
        if (nativeLink || targets.size > 1 || !complete && !targets.has(null)) result.incomplete = true;
        continue;
      }
      const [target] = targets;
      if (!citable || standalone || target === pageId || !text || text.length > 260 ||
          containsUnverifiedPageReference(text) || containsUnverifiedPageReference(section)) continue;

      const prose = PROSE_SERVICE.test(relation?.before ?? '');
      const proseService = catalogueProseService(relation, text, headings, page.title);
      if (prose && !proseService) continue;
      if (proseService) {
        if (!proseByTarget.has(target)) proseByTarget.set(target, new Set());
        proseByTarget.get(target).add(proseService);
      }
      if (!links.has(target) || (proseService && !links.get(target).proseService)) {
        const operationScope = active && activeNode && headings.length === 1 && headings[0].active &&
          relation?.label && relation.after === '.' && relation.before.match(SCOPED_RELATION)?.groups.scope;
        links.set(target, { pageId: target, siteId, sourcePageId: pageId, sourceVersion: version,
          section: section.slice(0, 160) || null, quote: text, proseService,
          ...(operationScope ? { operationScope } : {}),
          ...(nativeTitle ? { nativeTarget: nativeSpaceKey !== undefined
            ? { title: nativeTitle, spaceKey: nativeSpaceKey }
            : { title: nativeTitle, spaceId: String(page.spaceId) } } : {}),
          ...(includeContext ? { sectionPath: headings.map(heading => heading.text) } : {}),
        });
      }
    }
  }
  visit(root.childNodes, 0);
  result.ambiguous ||= mentions.size > 1;
  result.incomplete ||= [...mentions.keys()].some(id => !links.has(id));
  const header = parseRunbook(declarations.join('\n')).serviceId;
  const activeHeader = parseRunbook(activeDeclarations.join('\n')).serviceId;
  const hasHeader = declarations.some(declaration => /^service(?:\s+id)?\s*:/iu.test(declaration));
  result.links = [...links.values()].map(({ proseService, operationScope, ...link }) => {
    const conflict = (proseByTarget.get(link.pageId)?.size ?? 0) > 1 ||
      (hasHeader && proseService && proseService !== header);
    return {
      ...link, serviceId: conflict ? null : hasHeader ? header : proseService,
      ...(operationScope && header && activeHeader === header ? { operationScope } : {}),
      ...(includeContext ? { references: mentions.get(link.pageId) } : {}),
    };
  });
  return result;
}

/** Rovo rechecks the same unambiguous, visible catalogue evidence. */
export function findCatalogueLink(page, source) {
  const { links, ambiguous, incomplete } = inspectCatalogue(page, source);
  return !ambiguous && !incomplete && links.length === 1 ? links[0] : null;
}

/** A title-only reference must agree with the independently authorized target. */
export function catalogueLinkMatchesTarget(link, page) {
  if (!link.nativeTarget) return true;
  if (link.nativeTarget.title !== page?.title) return false;
  // A link that names its space was matched to a URL in that space; otherwise it stays in the catalogue's space.
  return link.nativeTarget.spaceKey !== undefined || link.nativeTarget.spaceId === String(page.spaceId ?? '');
}
