// A search or read that failed, or a catalogue that could not be followed, is a gap the reader
// should know about: retrieval marks those as partial. Queries the plan left out and results
// beyond the search or read budget are the check's own limits, not a permission problem.
export function coverageNotice(coverage) {
  if (coverage?.partial || coverage?.someReadsFailed || coverage?.catalogueIncomplete) return 'gap';
  if (coverage?.readBudgetTruncated || coverage?.searchIncomplete) return 'limit';
  return null;
}
