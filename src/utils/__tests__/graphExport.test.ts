/**
 * Focused tests for graphExport utility
 * C3-1 Export Graph - unit tests
 */

import { describe, it, expect } from 'vitest';
import { 
  generateGraphFilename, 
  SVG_EXPORT_AVAILABLE,
  exportGraphAsSvg,
  exportGraph 
} from '../graphExport';

describe('graphExport - filename generation', () => {
  it('generates deterministic filename with XPS technique', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Survey',
    };
    
    const filename = generateGraphFilename(options);
    
    expect(filename).toMatch(/^DIFARYX_XPS_region-survey_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}$/);
  });

  it('includes project ID when provided', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Survey',
      identity: { projectId: 'proj-123' },
    };
    
    const filename = generateGraphFilename(options);
    
    expect(filename).toContain('proj-proj-123');
  });

  it('includes sample ID when provided', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Cu 2p',
      identity: { sampleId: 'sample-456' },
    };
    
    const filename = generateGraphFilename(options);
    
    expect(filename).toContain('sample-sample-456');
  });

  it('includes dataset ID when provided', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Survey',
      identity: { datasetId: 'ds-789' },
    };
    
    const filename = generateGraphFilename(options);
    
    expect(filename).toContain('dataset-ds-789');
  });

  it('includes dataset instance ID when provided', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Survey',
      identity: { datasetInstanceId: 'inst-001' },
    };
    
    const filename = generateGraphFilename(options);
    
    expect(filename).toContain('inst-inst-001');
  });

  it('distinguishes Survey vs element region in filename', () => {
    const surveyOptions = {
      technique: 'xps' as const,
      regionContext: 'Survey',
    };
    
    const regionOptions = {
      technique: 'xps' as const,
      regionContext: 'Cu 2p',
    };
    
    const surveyFilename = generateGraphFilename(surveyOptions);
    const regionFilename = generateGraphFilename(regionOptions);
    
    expect(surveyFilename).toContain('region-survey');
    expect(regionFilename).toContain('region-cu-2p');
    expect(surveyFilename).not.toEqual(regionFilename);
  });

  it('sanitizes unsafe filename characters in region', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Fe 2p (special/chars)',
    };
    
    const filename = generateGraphFilename(options);
    
    expect(filename).toContain('region-fe-2p-special-chars');
    expect(filename).not.toMatch(/[()/]/);
  });

  it('handles missing optional identity fields cleanly', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Survey',
      identity: {},
    };
    
    const filename = generateGraphFilename(options);
    
    expect(filename).toMatch(/^DIFARYX_XPS_region-survey_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}$/);
  });

  it('uses technique in filename', () => {
    const xrdOptions = { technique: 'xrd' as const, regionContext: 'Survey' };
    const xpsOptions = { technique: 'xps' as const, regionContext: 'Survey' };
    const ftirOptions = { technique: 'ftir' as const, regionContext: 'Survey' };
    const ramanOptions = { technique: 'raman' as const, regionContext: 'Survey' };
    
    expect(generateGraphFilename(xrdOptions)).toContain('XRD');
    expect(generateGraphFilename(xpsOptions)).toContain('XPS');
    expect(generateGraphFilename(ftirOptions)).toContain('FTIR');
    expect(generateGraphFilename(ramanOptions)).toContain('RAMAN');
  });

  it('truncates long region names', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Very Long Element Region Name That Exceeds Forty Characters Limit',
    };
    
    const filename = generateGraphFilename(options);
    
    // Region part should be truncated to 40 chars
    const regionPart = filename.match(/region-([^_]+)/)?.[1] ?? '';
    expect(regionPart.length).toBeLessThanOrEqual(40);
  });
});

describe('graphExport - SVG availability', () => {
  it('reports SVG_UNAVAILABLE for current architecture', () => {
    expect(SVG_EXPORT_AVAILABLE).toBe(false);
  });

  it('exportGraphAsSvg returns unavailable status', () => {
    const result = exportGraphAsSvg();
    
    expect(result.success).toBe(false);
    expect(result.reason).toBe('SVG_UNAVAILABLE');
  });

  it('exportGraph returns SVG_UNAVAILABLE when SVG requested', async () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Survey',
    };
    
    const result = await exportGraph(null, options, 'svg');
    
    expect(result.success).toBe(false);
    expect(result.reason).toBe('SVG_UNAVAILABLE');
  });

  it('exportGraph returns NO_CHART_ELEMENT when PNG requested without element', async () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Survey',
    };
    
    const result = await exportGraph(null, options, 'png');
    
    expect(result.success).toBe(false);
    expect(result.reason).toBe('NO_CHART_ELEMENT');
  });
});

describe('graphExport - scientific data safety', () => {
  it('generateGraphFilename does not transform scientific data values', () => {
    // The utility should only handle identity/presentation data
    // Scientific values like binding energy, intensity should not be in filename
    const options = {
      technique: 'xps' as const,
      regionContext: 'Cu 2p',
      identity: { projectId: 'test' },
      data: [{ x: 932.5, y: 1000 }, { x: 933.0, y: 1200 }],
    };
    
    const filename = generateGraphFilename(options);
    
    // Filename should not contain scientific data values
    expect(filename).not.toContain('932.5');
    expect(filename).not.toContain('933.0');
    expect(filename).not.toContain('1000');
    expect(filename).not.toContain('1200');
  });

  it('exports do not modify input options', () => {
    const options = {
      technique: 'xps' as const,
      regionContext: 'Survey',
      identity: { projectId: 'test' },
    };
    
    const originalRegion = options.regionContext;
    const originalIdentity = { ...options.identity };
    
    generateGraphFilename(options);
    
    expect(options.regionContext).toBe(originalRegion);
    expect(options.identity).toEqual(originalIdentity);
  });
  it('keeps the actual uploaded identity and removes filesystem-reserved characters from presentation labels', () => {
    const options = { technique: 'ftir' as const, regionContext: 'Spectrum', identity: {
      projectId: 'owned-project', datasetId: 'uploaded-dataset', datasetInstanceId: 'instance-a', sampleId: 'sample/name:trial?'
    } };
    const before = structuredClone(options);
    const filename = generateGraphFilename(options);
    expect(filename).toContain('dataset-uploaded-dataset');
    expect(filename).toContain('inst-instance-a');
    expect(filename).not.toMatch(/[<>:"/\\|?*]/);
    expect(options).toEqual(before);
  });
});
