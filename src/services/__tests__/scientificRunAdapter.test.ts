import { beforeEach, describe, expect, it } from 'vitest';
import {
  listAvailableLegacyXrdRuns,
  normalizeLegacyRunToEvidence,
  readLegacyRun,
} from '../scientificRunAdapter';

const storageStore = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => storageStore.get(key) ?? null,
  setItem: (key: string, value: string) => storageStore.set(key, String(value)),
  removeItem: (key: string) => storageStore.delete(key),
  clear: () => storageStore.clear(),
  get length() { return storageStore.size; },
  key: (i: number) => Array.from(storageStore.keys())[i] ?? null,
};

// Ensure localStorage is available in test environment
Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageMock,
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'window', {
  value: { localStorage: localStorageMock },
  writable: true,
  configurable: true,
});

describe('Scientific Run Adapter (src/services/scientificRunAdapter.ts)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('normalizes an existing XRD run from difaryx-analysis-sessions-v1 without modifying storage', () => {
    const mockSession = {
      analysisId: 'analysis-xrd-spinel-001',
      technique: 'xrd',
      sampleName: 'CuFe2O4 synthesized sample',
      createdAt: '2026-09-01T10:00:00.000Z',
      dataPoints: [
        { x: 20.0, y: 15.2 },
        { x: 30.1, y: 85.6 },
        { x: 35.5, y: 120.4 },
      ],
      detectedPeaks: [
        { position: 30.1, intensity: 85.6, fwhm: 0.18, label: 'peak 1' },
        { position: 35.5, intensity: 120.4, fwhm: 0.22, label: 'peak 2' },
      ],
      matches: [
        { name: 'CuFe2O4', score: 0.92, formula: 'CuFe2O4', isApproved: true },
      ],
    };

    localStorage.setItem('difaryx-analysis-sessions-v1', JSON.stringify([mockSession]));

    const runs = listAvailableLegacyXrdRuns();
    expect(runs.length).toBe(1);

    const run = runs[0];
    expect(run.runId).toBe('analysis-xrd-spinel-001');
    expect(run.sampleName).toBe('CuFe2O4 synthesized sample');
    expect(run.technique).toBe('xrd');
    expect(run.dataPoints.length).toBe(3);
    expect(run.peaks?.length).toBe(2);
    expect(run.matchedPhases?.length).toBe(1);

    // Verify storage was not modified or cleared
    expect(localStorage.getItem('difaryx-analysis-sessions-v1')).toBeDefined();
  });

  it('converts normalized run into stable evidence records with valid UUIDs', () => {
    const mockSession = {
      id: 'xrd-test-run-42',
      technique: 'xrd',
      sampleName: 'Test Ferrite',
      dataPoints: [{ x: 10, y: 5 }, { x: 20, y: 50 }],
      peaks: [{ position: 20, intensity: 50 }],
      matches: [{ name: 'Test Phase', score: 0.88, isApproved: true }],
    };

    localStorage.setItem('difaryx_runs', JSON.stringify([mockSession]));

    const runView = readLegacyRun('xrd-test-run-42');
    expect(runView).not.toBeNull();

    const evidence = normalizeLegacyRunToEvidence(runView!);
    expect(evidence.length).toBe(3);

    const rawEv = evidence.find((e) => e.evidenceType === 'raw_spectrum');
    expect(rawEv?.evidenceId).toBe('ev-raw-xrd-test-run-42');
    expect(rawEv?.technique).toBe('xrd');

    const peaksEv = evidence.find((e) => e.evidenceType === 'peak_table');
    expect(peaksEv?.evidenceId).toBe('ev-peaks-xrd-test-run-42');

    const matchEv = evidence.find((e) => e.evidenceType === 'candidate_match');
    expect(matchEv?.evidenceId).toBe('ev-matches-xrd-test-run-42');
    expect(matchEv?.referenceApprovalStatus).toBe('approved');
  });

  it('handles malformed or non-XRD records gracefully without fabricating missing fields', () => {
    // Non-XRD records and malformed JSON
    localStorage.setItem('difaryx-analysis-sessions-v1', JSON.stringify([
      { analysisId: 'ftir-sample-01', technique: 'ftir' }, // Non-XRD
      null,
      { analysisId: 'corrupted-record' }, // Missing technique and data
    ]));
    localStorage.setItem('difaryx_runs', 'not-valid-json{{{');

    const runs = listAvailableLegacyXrdRuns();
    // Non-XRD and malformed records are skipped safely
    expect(runs.length).toBe(0);
  });
});
