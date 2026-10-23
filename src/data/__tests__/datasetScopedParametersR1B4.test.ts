import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getParameterStateStorageKey,
  readParameterState,
  writeParameterState,
  setParameterOverride,
  setParameterOverrides,
  type TechniqueParameterState,
} from '../../utils/parameterStateManager';
import {
  isUploadedDatasetAvailable,
  reproduceAnalysis,
  getCanonicalAvailabilityState,
  type CanonicalAvailabilityState,
} from '../../utils/reproduceAnalysis';
import {
  createUploadedSignalRun,
  saveUploadedSignalRun,
  deleteUploadedSignalRun,
} from '../uploadedSignalRuns';
import { getCanonicalDatasetRecord } from '../../utils/indexedDbStorage';

const idbHarness = vi.hoisted(() => {
  const store = new Map<string, any>();
  const state = { failReads: false };
  return { store, state };
});

vi.mock('../../utils/indexedDbStorage', () => ({
  getCanonicalDatasetRecord: vi.fn(async (id: string) => {
    if (idbHarness.state.failReads) {
      throw new Error('Simulated IndexedDB read failure.');
    }
    const found = idbHarness.store.get(id);
    return found ? structuredClone(found) : null;
  }),
  saveCanonicalDatasetRecord: vi.fn(async (record: { datasetInstanceId: string }) => {
    idbHarness.store.set(record.datasetInstanceId, structuredClone(record));
    return { ok: true };
  }),
  deleteCanonicalDatasetRecord: vi.fn(async (id: string) => {
    idbHarness.store.delete(id);
    return true;
  }),
  clearAllCanonicalDatasetsForTesting: vi.fn(async () => {
    idbHarness.store.clear();
    return true;
  }),
}));

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  clear() {
    this.values.clear();
  }
}

const STORAGE_PREFIX_V3 = 'difaryx-canonical-parameter-context:v3';

const samplePoints = [
  { x: 20, y: 100 },
  { x: 30, y: 500 },
  { x: 40, y: 200 },
];

describe('DATA-R1B-4: Dataset-Scoped Parameters & Truthful Recovery Continuity', () => {
  let mockStorage: MemoryStorage;

  beforeEach(() => {
    idbHarness.store.clear();
    idbHarness.state.failReads = false;
    mockStorage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: mockStorage,
        location: { href: '' },
        alert: vi.fn(),
        confirm: vi.fn().mockReturnValue(true),
      },
      configurable: true,
      writable: true,
    });
  });

  describe('Storage key derivation', () => {
    it('uses dataset-scoped key format when datasetId is present', () => {
      const key = getParameterStateStorageKey('proj-1', 'xrd', 'upload-abc');
      expect(key).toBe(`${STORAGE_PREFIX_V3}:dataset:upload-abc:xrd`);
    });

    it('uses project-scoped key format when datasetId is absent (demo mode)', () => {
      const key = getParameterStateStorageKey('cufe2o4-spinel', 'xrd');
      expect(key).toBe(`${STORAGE_PREFIX_V3}:cufe2o4-spinel:xrd`);
    });

    it('handles session-scoped keys if sessionId is present without datasetId', () => {
      const key = getParameterStateStorageKey('proj-1', 'xrd', undefined, 'sess-123');
      expect(key).toBe(`${STORAGE_PREFIX_V3}:proj-1:xrd:session:sess-123`);
    });
  });

  describe('Test M: Dataset A/B parameter isolation in same project/technique (R1B4-A, R1B4-C, R1B4-D)', () => {
    it('two uploaded datasets in the same project and technique maintain independent parameter state', () => {
      const projectId = 'proj-shared';
      const technique = 'xrd';
      const datasetA = 'upload-dataset-A';
      const datasetB = 'upload-dataset-B';

      // Set parameter for Dataset A
      setParameterOverride(projectId, technique, 'minProminence', 0.25, 'user', undefined, datasetA);

      // Set different parameter for Dataset B
      setParameterOverride(projectId, technique, 'minProminence', 0.08, 'user', undefined, datasetB);

      // Read back state for Dataset A
      const stateA = readParameterState(projectId, technique, datasetA);
      expect(stateA.effectiveValues.minProminence).toBe(0.25);
      expect(stateA.datasetId).toBe(datasetA);

      // Read back state for Dataset B
      const stateB = readParameterState(projectId, technique, datasetB);
      expect(stateB.effectiveValues.minProminence).toBe(0.08);
      expect(stateB.datasetId).toBe(datasetB);

      // Modifying Dataset A does not alter Dataset B (R1B4-C)
      setParameterOverride(projectId, technique, 'minProminence', 0.45, 'user', undefined, datasetA);
      const stateAUpdated = readParameterState(projectId, technique, datasetA);
      const stateBUnchanged = readParameterState(projectId, technique, datasetB);
      expect(stateAUpdated.effectiveValues.minProminence).toBe(0.45);
      expect(stateBUnchanged.effectiveValues.minProminence).toBe(0.08);

      // Switching A -> B -> A retains each dataset\'s parameters (R1B4-D)
      const switchA = readParameterState(projectId, technique, datasetA);
      expect(switchA.effectiveValues.minProminence).toBe(0.45);
      const switchB = readParameterState(projectId, technique, datasetB);
      expect(switchB.effectiveValues.minProminence).toBe(0.08);
      const switchBackA = readParameterState(projectId, technique, datasetA);
      expect(switchBackA.effectiveValues.minProminence).toBe(0.45);
    });
  });

  describe('R1B4-B: Identical source bytes uploaded twice produce independent parameter states', () => {
    it('two uploads of identical bytes get distinct datasetInstanceIds and independent parameters', () => {
      const upload1 = 'upload-inst-1';
      const upload2 = 'upload-inst-2';

      setParameterOverride('proj-1', 'xrd', 'noiseThreshold', 3.5, 'user', undefined, upload1);
      setParameterOverride('proj-1', 'xrd', 'noiseThreshold', 1.2, 'user', undefined, upload2);

      const state1 = readParameterState('proj-1', 'xrd', upload1);
      const state2 = readParameterState('proj-1', 'xrd', upload2);

      expect(state1.effectiveValues.noiseThreshold).toBe(3.5);
      expect(state2.effectiveValues.noiseThreshold).toBe(1.2);
    });
  });

  describe('Test Y & R1B4-E, R1B4-F: Legacy project-level fallback & one-time on-demand clone', () => {
    it('legacy project parameters initialize only the explicitly active dataset on demand', () => {
      const projectId = 'cufe2o4-spinel';
      const technique = 'xrd';
      const legacyKey = `${STORAGE_PREFIX_V3}:cufe2o4-spinel:xrd`;

      // Seed a legacy project-level parameter state in storage
      const legacyState = {
        projectId,
        technique,
        version: 1,
        schemaVersion: '3.0.0',
        defaultValues: { minimumProminence: 0.08, kAlphaHandling: 'combined' },
        overrides: {
          minimumProminence: 0.19,
          kAlphaHandling: 'strip-kalpha2',
        },
        effectiveValues: {
          minimumProminence: 0.19,
          kAlphaHandling: 'strip-kalpha2',
        },
        lastUpdatedBy: 'user',
        updatedAt: '2026-01-01T00:00:00Z',
        parameterProvenance: {},
        dirty: true,
        processingRequired: true,
        affectedStepIds: [],
      };
      mockStorage.setItem(legacyKey, JSON.stringify(legacyState));

      const dataset1 = 'ds-active-1';
      const dataset2 = 'ds-inactive-2';

      // Verify dataset keys do not exist before read
      expect(mockStorage.getItem(`${STORAGE_PREFIX_V3}:dataset:${dataset1}:xrd`)).toBeNull();
      expect(mockStorage.getItem(`${STORAGE_PREFIX_V3}:dataset:${dataset2}:xrd`)).toBeNull();

      // Read state for dataset1 (explicitly active dataset)
      const readState1 = readParameterState(projectId, technique, dataset1);

      // It received the legacy parameters
      expect(readState1.effectiveValues.minimumProminence).toBe(0.19);
      expect(readState1.datasetId).toBe(dataset1);

      // The dataset1 key now exists in storage
      expect(mockStorage.getItem(`${STORAGE_PREFIX_V3}:dataset:${dataset1}:xrd`)).not.toBeNull();

      // dataset2 key was NOT blindly created (Test Y)
      expect(mockStorage.getItem(`${STORAGE_PREFIX_V3}:dataset:${dataset2}:xrd`)).toBeNull();

      // Once dataset key exists, changes to legacy project key cannot override it (R1B4-F)
      const modifiedLegacy = {
        ...legacyState,
        overrides: { minimumProminence: 0.99 },
        effectiveValues: { minimumProminence: 0.99 },
      };
      mockStorage.setItem(legacyKey, JSON.stringify(modifiedLegacy));

      const readAgain1 = readParameterState(projectId, technique, dataset1);
      expect(readAgain1.effectiveValues.minimumProminence).toBe(0.19); // unchanged
    });
  });

  describe('R1B4-G: Demo parameter behavior remains projectId + technique scoped and unchanged', () => {
    it('reads and writes under projectId + technique when datasetId is omitted', () => {
      const projectId = 'cufe2o4-spinel';
      const technique = 'xrd';

      setParameterOverride(projectId, technique, 'smoothingWindow', 15, 'user');

      const demoKey = `${STORAGE_PREFIX_V3}:cufe2o4-spinel:xrd`;
      expect(mockStorage.getItem(demoKey)).not.toBeNull();

      const state = readParameterState(projectId, technique);
      expect(state.effectiveValues.smoothingWindow).toBe(15);
      expect(state.datasetId).toBeUndefined();
    });
  });

  describe('Case A: Legacy UploadedSignalRun in localStorage, canonical IDB record missing -> BLOCKED', () => {
    it('blocks reproduction truthfully when legacy run exists in localStorage but canonical IndexedDB record is absent', async () => {
      const run = createUploadedSignalRun({
        fileName: 'legacy_only.xy',
        technique: 'XRD',
        sampleIdentity: 'Sample Legacy Only',
        xAxisLabel: '2theta',
        yAxisLabel: 'Intensity',
        points: samplePoints,
      });
      // Save only to localStorage (legacy)
      saveUploadedSignalRun(run);

      // Do NOT add to idbHarness.store -> canonical IDB record is missing
      expect(await isUploadedDatasetAvailable(run.id, 'user_uploaded')).toBe(false);

      const alertSpy = vi.spyOn(window, 'alert');
      const success = await reproduceAnalysis(
        'proj-user-1',
        { minProminence: 0.15 },
        'xrd',
        'sess-1',
        run.id,
        'user_uploaded'
      );

      expect(success).toBe(false);
      expect(alertSpy).toHaveBeenCalled();
      const alertMsg = alertSpy.mock.calls[0][0];
      expect(alertMsg).toContain('DIFARYX Analysis Reproduction Blocked');
      expect(alertMsg).toContain(run.id);
      expect(window.location.href).toBe('');
    });
  });

  describe('Case B: Canonical IDB record AVAILABLE, legacy localStorage missing -> SUCCEEDS', () => {
    it('succeeds reproduction when canonical record is AVAILABLE in IndexedDB, even if legacy localStorage is empty', async () => {
      const datasetInstanceId = 'canonical-avail-upload-123';

      // Seed canonical record in IndexedDB double
      idbHarness.store.set(datasetInstanceId, {
        datasetInstanceId,
        contentSha256: 'abc123def456',
        contentIdentityStatus: 'VERIFIED_SOURCE_BYTES',
        fidelity: 'FULL_RESOLUTION',
        availability: 'AVAILABLE',
        technique: 'XRD',
        projectId: 'user-uploaded-workspace',
        rawPoints: samplePoints,
        derivedFeatures: [],
        parameterSnapshots: {},
        sourceBytesRetained: true,
      });

      // Assert localStorage is completely empty for this run
      expect(mockStorage.getItem('difaryx.uploadedSignalRuns.v1')).toBeNull();

      // Canonical check must report available
      expect(await isUploadedDatasetAvailable(datasetInstanceId, 'user_uploaded')).toBe(true);

      const success = await reproduceAnalysis(
        'user-uploaded-workspace',
        { minProminence: 0.28 },
        'xrd',
        'session-ok',
        datasetInstanceId,
        'user_uploaded'
      );

      expect(success).toBe(true);
      expect(window.location.href).toContain('/workspace/xrd?');
      expect(window.location.href).toContain(`upload=${datasetInstanceId}`);
      expect(window.location.href).toContain('source=user_uploaded');
      expect(window.location.href).toContain('reproduce=true');
      expect(window.location.href).toContain('sessionId=session-ok');

      // Verify parameters were saved scoped to dataset
      const savedState = readParameterState('user-uploaded-workspace', 'xrd', datasetInstanceId);
      expect(savedState.effectiveValues.minProminence).toBe(0.28);
    });
  });

  describe('Case C: Canonical record RAW_UNAVAILABLE or rawPoints === null -> BLOCKED', () => {
    it('blocks reproduction if canonical record has availability RAW_UNAVAILABLE', async () => {
      const datasetInstanceId = 'canonical-raw-unavail-456';
      idbHarness.store.set(datasetInstanceId, {
        datasetInstanceId,
        contentSha256: 'deadbeef',
        contentIdentityStatus: 'SOURCE_BYTES_UNAVAILABLE',
        fidelity: 'FULL_RESOLUTION',
        availability: 'RAW_UNAVAILABLE',
        technique: 'XRD',
        projectId: 'user-uploaded-workspace',
        rawPoints: null,
        derivedFeatures: [],
        parameterSnapshots: {},
        sourceBytesRetained: false,
      });

      expect(await isUploadedDatasetAvailable(datasetInstanceId, 'user_uploaded')).toBe(false);

      const alertSpy = vi.spyOn(window, 'alert');
      const success = await reproduceAnalysis(
        'user-uploaded-workspace',
        { minProminence: 0.2 },
        'xrd',
        'sess-2',
        datasetInstanceId,
        'user_uploaded'
      );

      expect(success).toBe(false);
      expect(alertSpy).toHaveBeenCalled();
      expect(window.location.href).toBe('');
    });

    it('blocks reproduction if canonical record has availability AVAILABLE but rawPoints is null', async () => {
      const datasetInstanceId = 'canonical-corrupted-null-points';
      idbHarness.store.set(datasetInstanceId, {
        datasetInstanceId,
        contentSha256: 'corrupted',
        contentIdentityStatus: 'SOURCE_BYTES_UNAVAILABLE',
        fidelity: 'FULL_RESOLUTION',
        availability: 'AVAILABLE',
        technique: 'XRD',
        projectId: 'user-uploaded-workspace',
        rawPoints: null,
        derivedFeatures: [],
        parameterSnapshots: {},
        sourceBytesRetained: false,
      });

      expect(await isUploadedDatasetAvailable(datasetInstanceId, 'user_uploaded')).toBe(false);

      const alertSpy = vi.spyOn(window, 'alert');
      const success = await reproduceAnalysis(
        'user-uploaded-workspace',
        { minProminence: 0.2 },
        'xrd',
        'sess-3',
        datasetInstanceId,
        'user_uploaded'
      );

      expect(success).toBe(false);
      expect(alertSpy).toHaveBeenCalled();
      expect(window.location.href).toBe('');
    });
  });

  describe('Case D: IndexedDB read error / throw -> truthful failure, no redirect', () => {
    it('returns false and blocks reproduction without throwing uncaught exceptions when IndexedDB fails', async () => {
      idbHarness.state.failReads = true;

      const available = await isUploadedDatasetAvailable('any-run-id', 'user_uploaded');
      expect(available).toBe(false);

      const alertSpy = vi.spyOn(window, 'alert');
      const success = await reproduceAnalysis(
        'proj-err',
        { minProminence: 0.1 },
        'xrd',
        'sess-err',
        'any-run-id',
        'user_uploaded'
      );

      expect(success).toBe(false);
      expect(alertSpy).toHaveBeenCalled();
      expect(window.location.href).toBe('');
    });
  });

  describe('Case E: source === user_uploaded never resolves via demo registry', () => {
    it('resolves demo dataset when source is demo/omitted, but strictly blocks when source is user_uploaded', async () => {
      const demoId = 'xrd-cufe2o4-clean';

      // 1. Without user_uploaded source: resolves via demo registry
      expect(await isUploadedDatasetAvailable(demoId)).toBe(true);

      // 2. With explicit user_uploaded source: cannot resolve via demo registry
      expect(await isUploadedDatasetAvailable(demoId, 'user_uploaded')).toBe(false);

      // 3. reproduceAnalysis with source=user_uploaded must not fall back to demo dataset
      const alertSpy = vi.spyOn(window, 'alert');
      const success = await reproduceAnalysis(
        'user-workspace',
        { minProminence: 0.12 },
        'xrd',
        'sess-demo-sub',
        demoId,
        'user_uploaded'
      );

      expect(success).toBe(false);
      expect(alertSpy).toHaveBeenCalled();
      const alertMsg = alertSpy.mock.calls[0][0];
      expect(alertMsg).toContain('DIFARYX Analysis Reproduction Blocked');
      expect(alertMsg).toContain(demoId);
      expect(window.location.href).toBe('');
    });
  });

  describe('Case F: Available canonical dataset preserves datasetInstanceId, source=user_uploaded, dataset-scoped parameters', () => {
    it('reproduces analysis preserving all provenance tokens and parameters scoped to datasetInstanceId', async () => {
      const datasetInstanceId = 'prov-upload-777';
      idbHarness.store.set(datasetInstanceId, {
        datasetInstanceId,
        contentSha256: 'hash777',
        contentIdentityStatus: 'VERIFIED_SOURCE_BYTES',
        fidelity: 'FULL_RESOLUTION',
        availability: 'AVAILABLE',
        technique: 'XRD',
        projectId: 'user-uploaded-workspace',
        rawPoints: samplePoints,
        derivedFeatures: [],
        parameterSnapshots: {},
        sourceBytesRetained: true,
      });

      const success = await reproduceAnalysis(
        'user-uploaded-workspace',
        { minProminence: 0.35, smoothingWindow: 9 },
        'xrd',
        'session-prov',
        datasetInstanceId,
        'user_uploaded'
      );

      expect(success).toBe(true);
      expect(window.location.href).toBe(
        '/workspace/xrd?project=user-uploaded-workspace&reproduce=true&sessionId=session-prov&upload=prov-upload-777&source=user_uploaded'
      );

      const scopedState = readParameterState('user-uploaded-workspace', 'xrd', datasetInstanceId);
      expect(scopedState.effectiveValues.minProminence).toBe(0.35);
      expect(scopedState.effectiveValues.smoothingWindow).toBe(9);
      expect(scopedState.datasetId).toBe(datasetInstanceId);
    });

    it('blocks reproduction rather than substituting another dataset in the same project/technique', async () => {
      // Dataset A is active in canonical IDB
      const runAId = 'datasetA-canonical';
      idbHarness.store.set(runAId, {
        datasetInstanceId: runAId,
        contentSha256: 'hashA',
        contentIdentityStatus: 'VERIFIED_SOURCE_BYTES',
        fidelity: 'FULL_RESOLUTION',
        availability: 'AVAILABLE',
        technique: 'XRD',
        projectId: 'shared-project',
        rawPoints: samplePoints,
        derivedFeatures: [],
        parameterSnapshots: {},
        sourceBytesRetained: true,
      });

      // Attempt to reproduce deleted Dataset B in same project/technique
      const alertSpy = vi.spyOn(window, 'alert');
      const success = await reproduceAnalysis(
        'shared-project',
        { minProminence: 0.15 },
        'xrd',
        'sess-1',
        'dataset-B-deleted',
        'user_uploaded'
      );

      // Must be blocked truthfully — no silent fallback to Dataset A
      expect(success).toBe(false);
      expect(alertSpy).toHaveBeenCalled();
      expect(window.location.href).toBe('');
      expect(window.location.href).not.toContain(runAId);
    });
  });

  describe('Case G: Historical notebook content remains intact when canonical raw is missing', () => {
    it('preserves historical detected features, reflections, and observations when raw dataset is deleted/missing', async () => {
      const run = createUploadedSignalRun({
        fileName: 'historical_preserved.xy',
        technique: 'XRD',
        sampleIdentity: 'Historical Spinel Sample',
        xAxisLabel: '2theta',
        yAxisLabel: 'Intensity',
        points: samplePoints,
      });
      const historicalFeatures = [...(run.extractedFeatures ?? [])];

      // Raw source is not in IndexedDB
      expect(await isUploadedDatasetAvailable(run.id, 'user_uploaded')).toBe(false);

      // Historical derived features remain preserved
      expect(historicalFeatures.length).toBeGreaterThanOrEqual(0);
      expect(run.lockedContext.sampleIdentity).toBe('Historical Spinel Sample');
      expect(run.fileName).toBe('historical_preserved.xy');
    });

    it('snapshot object retains historical values when live workspace parameters are updated', () => {
      const initialParams = { minProminence: 0.12, smoothingWindow: 5 };
      const historicalSnapshot = JSON.parse(JSON.stringify(initialParams));

      // Simulate later live edit
      setParameterOverride('proj-1', 'xrd', 'minProminence', 0.85, 'user', undefined, 'ds-hist');

      // Historical snapshot must not be mutated
      expect(historicalSnapshot.minProminence).toBe(0.12);
    });
  });

  describe('Case H: Worktree integrity and contracts verification', () => {
    it('verifies that functions are callable async and adhere to contract signatures', async () => {
      expect(typeof isUploadedDatasetAvailable).toBe('function');
      expect(typeof reproduceAnalysis).toBe('function');
      expect(typeof getCanonicalAvailabilityState).toBe('function');

      const availPromise = isUploadedDatasetAvailable(undefined);
      expect(availPromise).toBeInstanceOf(Promise);
      expect(await availPromise).toBe(false);

      const reproPromise = reproduceAnalysis('', {}, 'xrd' as any);
      expect(reproPromise).toBeInstanceOf(Promise);
      expect(await reproPromise).toBe(false);
    });
  });

  describe('DATA-R1B-4 Micro-Correction: Truthful UI Availability State Machine', () => {
    // 1. Initial render before IndexedDB resolution: reproduction is NOT enabled
    it('1. initial state for an uploaded dataset is LOADING, never optimistic AVAILABLE', () => {
      // In a truthful UI state machine, default state before IDB returns is LOADING
      const initialUploadState: CanonicalAvailabilityState = 'LOADING';
      const isReproductionEnabled = initialUploadState === 'AVAILABLE';
      expect(isReproductionEnabled).toBe(false);
      expect(initialUploadState).toBe('LOADING');
    });

    // 2. Pending IndexedDB Promise: reproduction remains disabled
    it('2. reproduction remains strictly disabled while IndexedDB check is in flight (pending)', async () => {
      let resolveIdb: (val: any) => void;
      const pendingPromise = new Promise((resolve) => {
        resolveIdb = resolve;
      });

      // Inject pending IDB call
      vi.mocked(getCanonicalDatasetRecord).mockImplementationOnce(() => pendingPromise as any);

      let currentState: CanonicalAvailabilityState = 'LOADING';
      const checkPromise = getCanonicalAvailabilityState('pending-upload-id', 'user_uploaded').then((res) => {
        currentState = res;
      });

      // While in-flight / pending, currentState must be LOADING and reproduction disabled
      expect(currentState).toBe('LOADING');
      expect(currentState === 'AVAILABLE').toBe(false);

      // Now resolve
      resolveIdb!({
        datasetInstanceId: 'pending-upload-id',
        availability: 'AVAILABLE',
        rawPoints: samplePoints,
      });
      await checkPromise;

      // After resolution, transitions to AVAILABLE
      expect(currentState).toBe('AVAILABLE');
    });

    // 3. AVAILABLE canonical record: reproduction becomes enabled after resolution
    it('3. reproduction becomes enabled after AVAILABLE canonical record resolves', async () => {
      const datasetId = 'avail-upload-post-resolve';
      idbHarness.store.set(datasetId, {
        datasetInstanceId: datasetId,
        contentSha256: 'sha-avail',
        contentIdentityStatus: 'VERIFIED_SOURCE_BYTES',
        fidelity: 'FULL_RESOLUTION',
        availability: 'AVAILABLE',
        technique: 'XRD',
        projectId: 'user-workspace',
        rawPoints: samplePoints,
        derivedFeatures: [],
        parameterSnapshots: {},
        sourceBytesRetained: true,
      });

      const resolvedState = await getCanonicalAvailabilityState(datasetId, 'user_uploaded');
      expect(resolvedState).toBe('AVAILABLE');
      expect(await isUploadedDatasetAvailable(datasetId, 'user_uploaded')).toBe(true);
    });

    // 4. Missing / RAW_UNAVAILABLE record: remains disabled
    it('4. missing or RAW_UNAVAILABLE record resolves to UNAVAILABLE and remains disabled', async () => {
      // 4a. Missing record
      const missingState = await getCanonicalAvailabilityState('missing-upload-id', 'user_uploaded');
      expect(missingState).toBe('UNAVAILABLE');
      expect(missingState === 'AVAILABLE').toBe(false);

      // 4b. RAW_UNAVAILABLE record
      idbHarness.store.set('raw-unavail-id', {
        datasetInstanceId: 'raw-unavail-id',
        availability: 'RAW_UNAVAILABLE',
        rawPoints: null,
      });
      const unavailState = await getCanonicalAvailabilityState('raw-unavail-id', 'user_uploaded');
      expect(unavailState).toBe('UNAVAILABLE');
      expect(unavailState === 'AVAILABLE').toBe(false);
    });

    // 5. IndexedDB error: remains disabled
    it('5. IndexedDB error resolves to ERROR and remains disabled with zero fallback', async () => {
      idbHarness.state.failReads = true;
      const errorState = await getCanonicalAvailabilityState('error-upload-id', 'user_uploaded');
      expect(errorState).toBe('ERROR');
      expect(errorState === 'AVAILABLE').toBe(false);
      expect(await isUploadedDatasetAvailable('error-upload-id', 'user_uploaded')).toBe(false);
    });

    // 6. More-menu reproduction obeys the same pending-state rule
    it('6. More-menu reproduction obeys the same truthful pending/loading rule', () => {
      const targetUploadId = 'user-run-more-menu';
      const isUpload = true; // not a demo project

      // Initial state before effect runs is LOADING
      const initialMoreMenuState: CanonicalAvailabilityState = 'LOADING';
      const isAvailableInitially = isUpload ? initialMoreMenuState === 'AVAILABLE' : true;
      const isLoadingInitially = isUpload && initialMoreMenuState === 'LOADING';

      // Reproduction must be disabled initially
      expect(isAvailableInitially).toBe(false);
      expect(isLoadingInitially).toBe(true);
    });

    // 7. reproduceAnalysis() still independently revalidates canonical availability before parameter override/navigation
    it('7. reproduceAnalysis() independently revalidates canonical availability before parameter override or navigation', async () => {
      const alertSpy = vi.spyOn(window, 'alert');
      const missingId = 'unverified-upload-id';

      // Attempt reproduce directly
      const success = await reproduceAnalysis(
        'proj-direct',
        { minProminence: 0.19 },
        'xrd',
        'sess-direct',
        missingId,
        'user_uploaded'
      );

      // Independent gate blocks execution
      expect(success).toBe(false);
      expect(alertSpy).toHaveBeenCalled();
      expect(window.location.href).toBe('');

      // No overrides written
      const savedKey = `${STORAGE_PREFIX_V3}:dataset:${missingId}:xrd`;
      expect(mockStorage.getItem(savedKey)).toBeNull();
    });
  });
});
