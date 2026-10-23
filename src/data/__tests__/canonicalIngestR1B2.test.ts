import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from 'vitest';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * DATA-R1B-2 targeted verification: canonical ingest authority, legacy migration,
 * index rebuild, derived-update immutability, and production writer classification.
 *
 * IndexedDB is replaced by an in-memory double so failure modes (commit failure,
 * read failure) can be injected deterministically. localStorage is replaced by an
 * in-memory store through the localStorageSafe helper mock.
 */

const idbHarness = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const state = { failSaves: false, failReads: false };
  return { store, state };
});

vi.mock('../../utils/indexedDbStorage', () => ({
  saveCanonicalDatasetRecord: vi.fn(async (record: { datasetInstanceId: string }) => {
    if (idbHarness.state.failSaves) {
      return { ok: false, error: 'Simulated IndexedDB commit failure.' };
    }
    idbHarness.store.set(record.datasetInstanceId, structuredClone(record));
    return { ok: true };
  }),
  getCanonicalDatasetRecord: vi.fn(async (id: string) => {
    if (idbHarness.state.failReads) {
      throw new Error('Simulated IndexedDB read failure.');
    }
    const found = idbHarness.store.get(id);
    return found ? structuredClone(found) : null;
  }),
  listAllCanonicalDatasetRecords: vi.fn(async () => [...idbHarness.store.values()].map((v) => structuredClone(v))),
  deleteCanonicalDatasetRecord: vi.fn(async (id: string) => idbHarness.store.delete(id)),
  openCanonicalDatabase: vi.fn(async () => {
    if (idbHarness.state.failReads) {
      throw new Error('Simulated IndexedDB unavailability.');
    }
    return {} as IDBDatabase;
  }),
  clearAllCanonicalDatasetsForTesting: vi.fn(async () => {
    idbHarness.store.clear();
    return true;
  }),
}));

const localStorageHarness = vi.hoisted(() => {
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  };
  return { map, storage };
});

vi.mock('../../utils/localStorageSafe', () => ({
  safeGetItem: vi.fn(<T,>(key: string, fallback: T): T => {
    const raw = localStorageHarness.storage.getItem(key);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }),
  safeSetRuns: vi.fn((key: string, runs: unknown): { ok: boolean } => {
    try {
      localStorageHarness.storage.setItem(key, JSON.stringify(runs));
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }),
}));

vi.mock('../../utils/uploadedContextStore', () => ({
  clearLastUploadedContext: vi.fn(),
  readLastUploadedContext: vi.fn(() => null),
  saveLastUploadedContext: vi.fn(),
}));

// window is required by saveUploadedSignalRun / dataset index helpers.
beforeAll(() => {
  vi.stubGlobal('window', { localStorage: localStorageHarness.storage });
});

import {
  DATASET_INDEX_KEY,
  PARSER_CONTRACT_VERSION,
  UPLOADED_SIGNAL_RUNS_KEY,
  createUploadedSignalRun,
  migrateLegacyCompactedRunsToIdb,
  persistCanonicalUploadedDataset,
  readDatasetIndex,
  rebuildDatasetIndexFromIdb,
  saveUploadedSignalRun,
  updateUploadedDatasetDerivedState,
  type CanonicalDatasetRecord,
  type UploadedSignalRun,
} from '../uploadedSignalRuns';

function makeLegacyRun(id: string, pointCount: number): UploadedSignalRun {
  const points = Array.from({ length: pointCount }, (_, i) => ({ x: i * 0.5, y: 100 + i }));
  return {
    id,
    sourceType: 'uploaded',
    fileName: `${id}.csv`,
    technique: 'XRD',
    sampleIdentity: `Legacy Sample ${id}`,
    xAxisLabel: '2theta',
    yAxisLabel: 'intensity',
    points,
    extractedFeatures: [
      {
        id: 'legacy-peak-1',
        technique: 'XRD',
        label: 'Legacy peak',
        position: 12.5,
        intensity: 320,
        relativeIntensity: 100,
        prominence: 120,
        context: 'Legacy feature',
      },
    ],
    evidenceQuality: { state: 'ready', label: 'Ready', canInterpret: true, messages: [] },
    claimBoundary: ['Legacy bounded claim'],
    lockedContext: {
      sampleIdentity: `Legacy Sample ${id}`,
      technique: 'XRD',
      sourceDataset: `${id}.csv`,
      xAxisLabel: '2theta',
      yAxisLabel: 'intensity',
      referenceScope: 'Legacy beta upload context',
      claimBoundary: 'Legacy bounded claim',
      confirmedAt: '2026-01-01T00:00:00.000Z',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    datasetSha256: null,
  };
}

function seedLegacyLocalStorage(runs: UploadedSignalRun[]): void {
  localStorageHarness.map.set(UPLOADED_SIGNAL_RUNS_KEY, JSON.stringify(runs));
}

function makeSignalBlob(): { blob: Blob; bytes: Uint8Array; rawPoints: { x: number; y: number }[] } {
  const rows = Array.from({ length: 20 }, (_, i) => `${10 + i * 0.5},${100 + i * 7}`).join('\n');
  const text = `2theta,intensity\n${rows}\n`;
  const bytes = new TextEncoder().encode(text);
  const rawPoints = Array.from({ length: 20 }, (_, i) => ({ x: 10 + i * 0.5, y: 100 + i * 7 }));
  return { blob: new Blob([bytes]), bytes, rawPoints };
}

function makeRun(id: string): UploadedSignalRun {
  return {
    id,
    sourceType: 'uploaded',
    fileName: 'canonical_target.csv',
    technique: 'XRD',
    sampleIdentity: 'Canonical Target',
    xAxisLabel: '2theta',
    yAxisLabel: 'intensity',
    points: [{ x: 10, y: 100 }, { x: 20, y: 200 }],
    extractedFeatures: [],
    evidenceQuality: { state: 'ready', label: 'Ready', canInterpret: true, messages: [] },
    claimBoundary: ['Bounded'],
    lockedContext: {
      sampleIdentity: 'Canonical Target',
      technique: 'XRD',
      sourceDataset: 'canonical_target.csv',
      xAxisLabel: '2theta',
      yAxisLabel: 'intensity',
      referenceScope: 'Test context',
      claimBoundary: 'Bounded',
      confirmedAt: '2026-01-01T00:00:00.000Z',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    datasetSha256: null,
  };
}

beforeEach(() => {
  idbHarness.store.clear();
  idbHarness.state.failSaves = false;
  idbHarness.state.failReads = false;
  localStorageHarness.map.clear();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('DATA-R1B-2: canonical ingest authority', () => {
  it('K: IDB commit failure produces no successful record, no local index entry, and a truthful error', async () => {
    idbHarness.state.failSaves = true;
    const { blob } = makeSignalBlob();
    const run = makeRun('uploaded-k-target');

    const result = await persistCanonicalUploadedDataset({ fileName: run.fileName, technique: 'XRD', file: blob, run });

    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(idbHarness.store.size).toBe(0);
    expect(readDatasetIndex()).toHaveLength(0);
  });

  it('Z3: localStorage index is written only after the IDB transaction succeeds', async () => {
    const { blob } = makeSignalBlob();
    const run = makeRun('uploaded-z3-target');

    const result = await persistCanonicalUploadedDataset({ fileName: run.fileName, technique: 'XRD', file: blob, run });

    expect(result.ok).toBe(true);
    expect(idbHarness.store.has(run.id)).toBe(true);
    const index = readDatasetIndex();
    expect(index).toHaveLength(1);
    expect(index[0].datasetInstanceId).toBe(run.id);
    expect(DATASET_INDEX_KEY).toBe('difaryx.uploadedSignalIndex.v1');
  });

  it('Z9: VERIFIED_SOURCE_BYTES requires exact source bytes; SHA-256 matches the golden digest', async () => {
    const { blob, bytes } = makeSignalBlob();
    const run = makeRun('uploaded-z9-target');

    const verified = await persistCanonicalUploadedDataset({ fileName: run.fileName, technique: 'XRD', file: blob, run });
    expect(verified.ok).toBe(true);
    expect(verified.record?.contentIdentityStatus).toBe('VERIFIED_SOURCE_BYTES');
    expect(verified.record?.contentSha256).toBe(crypto.createHash('sha256').update(bytes).digest('hex'));

    const unverified = await persistCanonicalUploadedDataset({
      fileName: 'no-bytes.csv',
      technique: 'XRD',
      run: makeRun('uploaded-no-bytes'),
      rawPoints: [{ x: 1, y: 2 }],
    });
    expect(unverified.record?.contentIdentityStatus).toBe('SOURCE_BYTES_UNAVAILABLE');
    expect(unverified.record?.contentSha256).toBeNull();
  });

  it('U: Blob byte round-trip preserves the exact byte sequence and therefore the exact SHA', async () => {
    const { blob, bytes } = makeSignalBlob();
    const roundTripped = await blob.arrayBuffer();
    expect(new Uint8Array(roundTripped)).toEqual(bytes);
    expect(crypto.createHash('sha256').update(new Uint8Array(roundTripped)).digest('hex'))
      .toBe(crypto.createHash('sha256').update(bytes).digest('hex'));
  });

  it('R1B2-A + Z8: canonical FULL_RESOLUTION stores pre-binning rawPoints exactly; without exact bytes it is SOURCE_BYTES_UNAVAILABLE with null SHA', async () => {
    const rawPoints = [
      { x: 10.0, y: 5 },
      { x: 10.002, y: 9 },
      { x: 10.004, y: 3 },
      { x: 20.0, y: 40 },
      { x: 20.0, y: 44 },
      { x: 30.5, y: 12 },
    ];

    const result = await persistCanonicalUploadedDataset({
      fileName: 'prebinning.csv',
      technique: 'XRD',
      run: makeRun('uploaded-prebinning'),
      rawPoints,
    });

    expect(result.ok).toBe(true);
    expect(result.record?.fidelity).toBe('FULL_RESOLUTION');
    expect(result.record?.contentIdentityStatus).toBe('SOURCE_BYTES_UNAVAILABLE');
    expect(result.record?.contentSha256).toBeNull();
    expect(result.record?.rawPoints).toEqual(rawPoints);
    expect(result.record?.rawPoints).toHaveLength(rawPoints.length);
  });

  it('V: parserContractVersion persists on the committed canonical record', async () => {
    const { blob } = makeSignalBlob();
    const run = makeRun('uploaded-v-target');
    const result = await persistCanonicalUploadedDataset({ fileName: run.fileName, technique: 'XRD', file: blob, run });
    expect(result.record?.parserContractVersion).toBe('DATA-R1B-v1');
    const stored = idbHarness.store.get(run.id) as CanonicalDatasetRecord;
    expect(stored.parserContractVersion).toBe('DATA-R1B-v1');
  });
});

describe('DATA-R1B-2: legacy migration', () => {
  it('J + Z2: legacy compacted record migrates as LEGACY_COMPACTED with null SHA and no synthesized points', async () => {
    const legacy = makeLegacyRun('uploaded-legacy-1', 5);
    seedLegacyLocalStorage([legacy]);

    const result = await migrateLegacyCompactedRunsToIdb();
    expect(result.migrated).toBe(1);
    expect(result.failed).toBe(0);

    const record = idbHarness.store.get('uploaded-legacy-1') as CanonicalDatasetRecord;
    expect(record.fidelity).toBe('LEGACY_COMPACTED');
    expect(record.contentSha256).toBeNull();
    expect(record.contentIdentityStatus).toBe('SOURCE_BYTES_UNAVAILABLE');
    expect(record.availability).toBe('AVAILABLE');
    expect(record.rawPoints).toEqual(legacy.points);
    expect(record.rawPoints).toHaveLength(5);
  });

  it('R: repeated migration creates zero duplicate canonical datasets', async () => {
    seedLegacyLocalStorage([makeLegacyRun('uploaded-legacy-2', 5)]);

    const first = await migrateLegacyCompactedRunsToIdb();
    expect(first.migrated).toBe(1);

    const second = await migrateLegacyCompactedRunsToIdb();
    expect(second.migrated).toBe(0);
    expect(second.skipped).toBe(1);
    expect(idbHarness.store.size).toBe(1);
  });

  it('S: failed migration leaves the legacy localStorage source untouched', async () => {
    const legacy = makeLegacyRun('uploaded-legacy-3', 5);
    seedLegacyLocalStorage([legacy]);
    const legacyBefore = localStorageHarness.map.get(UPLOADED_SIGNAL_RUNS_KEY);

    idbHarness.state.failSaves = true;
    const failed = await migrateLegacyCompactedRunsToIdb();
    expect(failed.failed).toBe(1);
    expect(failed.migrated).toBe(0);
    expect(idbHarness.store.size).toBe(0);
    expect(localStorageHarness.map.get(UPLOADED_SIGNAL_RUNS_KEY)).toBe(legacyBefore);

    idbHarness.state.failSaves = false;
    const recovered = await migrateLegacyCompactedRunsToIdb();
    expect(recovered.migrated).toBe(1);
    expect(idbHarness.store.has('uploaded-legacy-3')).toBe(true);
  });
});

describe('DATA-R1B-2: local index', () => {
  it('L + T + R1B2-C: a wiped index rebuilds from IndexedDB, preserves datasetInstanceIds, and never contains coordinate arrays', async () => {
    seedLegacyLocalStorage([makeLegacyRun('uploaded-legacy-4', 5)]);
    await migrateLegacyCompactedRunsToIdb();

    const { blob } = makeSignalBlob();
    const run = makeRun('uploaded-canonical-target');
    await persistCanonicalUploadedDataset({ fileName: run.fileName, technique: 'XRD', file: blob, run });

    localStorageHarness.map.clear();
    expect(readDatasetIndex()).toHaveLength(0);

    const rebuilt = await rebuildDatasetIndexFromIdb();
    expect(rebuilt).toBe(2);

    const entries = readDatasetIndex();
    expect(entries.map((e) => e.datasetInstanceId).sort()).toEqual(
      ['uploaded-canonical-target', 'uploaded-legacy-4'].sort(),
    );

    for (const entry of entries) {
      const record = entry as unknown as Record<string, unknown>;
      expect(record.rawPoints).toBeUndefined();
      expect(record.originalSourceBlob).toBeUndefined();
      expect(JSON.stringify(entry)).not.toContain('"points"');
    }
  });
});

describe('DATA-R1B-2: derived-update immutability', () => {
  it('R1B2-D: updateUploadedDatasetDerivedState cannot modify rawPoints, source blob, SHA, or parser contract', async () => {
    const { blob, bytes } = makeSignalBlob();
    const run = makeRun('uploaded-r1b2d-target');
    const persisted = await persistCanonicalUploadedDataset({ fileName: run.fileName, technique: 'XRD', file: blob, run });
    expect(persisted.ok).toBe(true);

    const before = structuredClone(idbHarness.store.get(run.id)) as CanonicalDatasetRecord;

    const updated = await updateUploadedDatasetDerivedState({
      datasetInstanceId: run.id,
      projectId: 'project-r1b2',
      sampleName: 'Renamed Sample',
      processingLog: ['Derived association update'],
      // Hostile extra fields cast past the typed input: the implementation must ignore them.
      ...( {
        rawPoints: [{ x: 999, y: 999 }],
        contentSha256: 'f'.repeat(64),
        parserContractVersion: 'TAMPERED',
        originalSourceBlob: null,
        fidelity: 'LEGACY_COMPACTED',
      } as Record<string, unknown>),
    } as Parameters<typeof updateUploadedDatasetDerivedState>[0]);
    expect(updated).toBe(true);

    const after = idbHarness.store.get(run.id) as CanonicalDatasetRecord;
    expect(after.rawPoints).toEqual(before.rawPoints);
    expect(after.contentSha256).toBe(before.contentSha256);
    expect(after.contentIdentityStatus).toBe(before.contentIdentityStatus);
    expect(after.parserContractVersion).toBe(before.parserContractVersion);
    expect(after.fidelity).toBe(before.fidelity);
    expect(after.createdAt).toBe(before.createdAt);
    expect(after.projectId).toBe('project-r1b2');
    expect(after.sampleName).toBe('Renamed Sample');
    if (before.originalSourceBlob instanceof Blob) {
      expect(after.contentSha256).toBe(crypto.createHash('sha256').update(bytes).digest('hex'));
    }
  });
});

describe('DATA-R1B-2: legacy cache compatibility boundary', () => {
  it('Z4 + R1B2-B: saveUploadedSignalRun stays legacy-cache-only and coexists with canonical full-resolution storage', async () => {
    const { blob } = makeSignalBlob();
    const run = makeRun('uploaded-z4-target');

    const canonical = await persistCanonicalUploadedDataset({ fileName: run.fileName, technique: 'XRD', file: blob, run, rawPoints: makeSignalBlob().rawPoints });
    expect(canonical.ok).toBe(true);
    expect(canonical.record?.fidelity).toBe('FULL_RESOLUTION');
    expect(canonical.record?.rawPoints).toHaveLength(20);

    const cacheSaved = saveUploadedSignalRun(run);
    expect(cacheSaved).toBe(true);
    const cachedRaw = JSON.parse(localStorageHarness.map.get(UPLOADED_SIGNAL_RUNS_KEY) ?? '[]');
    expect(cachedRaw).toHaveLength(1);

    const stored = idbHarness.store.get(run.id) as CanonicalDatasetRecord;
    expect(stored.fidelity).toBe('FULL_RESOLUTION');
    expect(stored.contentSha256).toBe(canonical.record?.contentSha256);
  });
});

describe('DATA-R1B-2: production writer classification guards (Z5/Z6/Z7/X)', () => {
  const readSource = (relativePath: string): string =>
    readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');

  it('X + Z5: MultiTechWorkspace performs canonical ingest and contains no legacy scientific persistence call', () => {
    const multiTechSource = readSource('../../pages/MultiTechWorkspace.tsx');
    expect(multiTechSource).toContain('persistCanonicalUploadedDataset');
    expect(multiTechSource).not.toMatch(/\bsaveUploadedSignalRun\s*\(/);
    expect(multiTechSource).toContain('if (!persisted.ok)');
    expect(multiTechSource).toContain('was NOT persisted');
  });

  it('X + Z5: standaloneEvidenceIntakeService separates raw ingest from derived association', () => {
    const intakeSource = readSource('../../scientificReview/services/standaloneEvidenceIntakeService.ts');
    expect(intakeSource).toContain('persistCanonicalUploadedDataset');
    expect(intakeSource).toContain('updateUploadedDatasetDerivedState');
    expect(intakeSource).not.toMatch(/\bsaveUploadedSignalRun\s*\(/);
    expect(intakeSource).toContain('if (!persisted.ok)');
  });

  it('Z5: saveUploadedSignalRun is contractually marked LEGACY_ONLY and cannot represent canonical persistence', () => {
    const source = readSource('../uploadedSignalRuns.ts');
    expect(source).toMatch(/LEGACY_ONLY[\s\S]{0,900}@deprecated[\s\S]{0,900}export function saveUploadedSignalRun/s);
    expect(source).toContain('MUST NOT be used as canonical scientific persistence');
  });

  it('Z6 + Z7: MultiTech evidence confirmation is gated on the canonical ok-state (no false persisted evidence)', () => {
    const multiTechSource = readSource('../../pages/MultiTechWorkspace.tsx');
    const gateIndex = multiTechSource.indexOf('if (!persisted.ok)');
    const successStateIndex = multiTechSource.indexOf('setLatestUploadedRun(run)');
    expect(gateIndex).toBeGreaterThan(-1);
    expect(successStateIndex).toBeGreaterThan(gateIndex);
  });
});
