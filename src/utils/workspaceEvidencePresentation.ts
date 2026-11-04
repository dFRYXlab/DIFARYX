/** Display provenance separately from processing and scientific validation. */
export function displayProcessingDescription(description: string): string {
  // This exact legacy commit label was generated without a validation execution.
  return description.replace(/^(\d+ features detected) · Validated$/, '$1 · Scientific validation not recorded');
}

export function workspaceEvidencePresentation(input: {
  hasComputedResult: boolean; hasSavedResult: boolean; isUploaded: boolean;
  hasPreloadedContext: boolean; featureCount: number; markerCount: number;
  validationStatus?: string;
  sourceOnly?: boolean;
}) {
  const origin = input.hasComputedResult ? 'computed' : input.hasSavedResult ? 'saved' : input.sourceOnly ? 'source'
    : input.isUploaded ? 'uploaded' : input.hasPreloadedContext ? 'preloaded' : 'empty';
  return {
    origin,
    featureLabel: origin === 'computed' ? `${input.featureCount} computed features`
      : origin === 'saved' ? `${input.featureCount} saved features`
      : origin === 'uploaded' ? `${input.featureCount} stored features`
      : origin === 'preloaded' ? `${input.markerCount} preloaded markers` : origin === 'source' ? 'No result selected' : 'No result',
    rowsTitle: origin === 'computed' ? 'Computed features' : origin === 'saved' ? 'Saved result features'
      : origin === 'uploaded' ? 'Stored features' : origin === 'preloaded' ? 'Preloaded sample context' : origin === 'source' ? 'Source metadata' : 'Dataset context',
    validationLabel: input.validationStatus ? input.validationStatus.replaceAll('_', ' ')
      : origin === 'saved' || origin === 'uploaded' ? 'Not recorded' : 'Not run',
    markerLabel: origin === 'source' ? 'None displayed' : input.markerCount ? `${input.markerCount} markers` : 'None supplied',
    emptyMessage: origin === 'computed' ? 'No features detected in this processing result.'
      : origin === 'saved' ? 'The saved result contains no features.'
      : origin === 'uploaded' ? 'No stored features are available.' : 'No processing result selected.',
  };
}
