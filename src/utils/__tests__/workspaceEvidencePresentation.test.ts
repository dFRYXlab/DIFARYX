import { describe, expect, it } from 'vitest';
import { displayProcessingDescription, workspaceEvidencePresentation } from '../workspaceEvidencePresentation';

const base = { hasComputedResult: false, hasSavedResult: false, isUploaded: false,
  hasPreloadedContext: true, featureCount: 0, markerCount: 0 };
describe('Workspace evidence origin and validation', () => {
  it('raw-source inspection does not promote supplied annotations or cached features into a Result', () => {
    expect(workspaceEvidencePresentation({ ...base, sourceOnly: true, isUploaded: true, markerCount: 5, featureCount: 5 })).toMatchObject({
      origin: 'source', featureLabel: 'No result selected', rowsTitle: 'Source metadata', markerLabel: 'None displayed',
      emptyMessage: 'No processing result selected.', validationLabel: 'Not run',
    });
    expect(workspaceEvidencePresentation({ ...base, sourceOnly: true, hasSavedResult: true, featureCount: 0 })).toMatchObject({
      origin: 'saved', featureLabel: '0 saved features', emptyMessage: 'The saved result contains no features.',
    });
  });
  it('does not present the legacy automatic Validated suffix as scientific execution', () => {
    expect(displayProcessingDescription('3 features detected · Validated')).toBe('3 features detected · Scientific validation not recorded');
    expect(displayProcessingDescription('No processing performed')).toBe('No processing performed');
  });
  it.each(['XRD', 'XPS', 'FTIR', 'Raman'])('%s context is not newly computed or validated', () => {
    expect(workspaceEvidencePresentation(base)).toMatchObject({ origin: 'preloaded',
      rowsTitle: 'Preloaded sample context', featureLabel: '0 preloaded markers',
      markerLabel: 'None supplied', validationLabel: 'Not run' });
  });
  it('labels supplied markers as preloaded rather than detected', () => {
    expect(workspaceEvidencePresentation({ ...base, markerCount: 5, featureCount: 5 }).featureLabel).toBe('5 preloaded markers');
  });
  it('a completed zero-feature result never resurrects reference markers', () => {
    expect(workspaceEvidencePresentation({ ...base, hasComputedResult: true, markerCount: 5 })).toMatchObject({
      origin: 'computed', featureLabel: '0 computed features', validationLabel: 'Not run' });
  });
  it('saved and uploaded values are not labeled as a new computation', () => {
    expect(workspaceEvidencePresentation({ ...base, hasSavedResult: true, featureCount: 3 }).featureLabel).toBe('3 saved features');
    expect(workspaceEvidencePresentation({ ...base, isUploaded: true, featureCount: 3 }).featureLabel).toBe('3 stored features');
    expect(workspaceEvidencePresentation({ ...base, hasSavedResult: true }).validationLabel).toBe('Not recorded');
    expect(workspaceEvidencePresentation(base).emptyMessage).toBe('No processing result selected.');
    expect(workspaceEvidencePresentation({ ...base, hasComputedResult: true }).emptyMessage).toBe('No features detected in this processing result.');
  });
  it('shows recorded validation independently of processing without mutating input', () => {
    const input = { ...base, hasSavedResult: true, validationStatus: 'not_run' };
    const before = structuredClone(input);
    expect(workspaceEvidencePresentation(input).validationLabel).toBe('not run');
    expect(input).toEqual(before);
    expect(workspaceEvidencePresentation({ ...input, validationStatus: 'review_required' }).validationLabel).toBe('review required');
  });
});
