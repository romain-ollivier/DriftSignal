// A section named for the normal recovery path holds the everyday procedure, not a fallback.
const NORMAL_RECOVERY = /\bnormal\b/iu;

function reviewablePassage(passage) {
  if (passage.matchedBy === 'page_context' || passage.outsideEnvironment) return false;
  if (['nominal', 'control'].includes(passage.role)) return true;
  return passage.role === 'recovery' && (passage.section ?? []).some(label => NORMAL_RECOVERY.test(label));
}

export function automaticReviews(report, documents) {
  if (report.coverage?.catalogueAmbiguous) return [];
  if (documents.length === 1) return documents;
  return documents.filter(doc => doc.via || doc.sourceFamilies?.includes('explicit_link') ||
    (doc.contentEvidence?.serviceMatch && doc.contentEvidence.passages?.some(reviewablePassage)));
}
