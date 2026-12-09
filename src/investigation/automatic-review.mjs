export function automaticReviews(report, documents) {
  if (report.coverage?.catalogueAmbiguous) return [];
  if (documents.length === 1) return documents;
  return documents.filter(doc => doc.via || doc.sourceFamilies?.includes('explicit_link') ||
    (doc.contentEvidence?.serviceMatch && doc.contentEvidence.passages?.some(passage =>
      ['nominal', 'control'].includes(passage.role) && passage.matchedBy !== 'page_context' && !passage.outsideEnvironment)));
}
