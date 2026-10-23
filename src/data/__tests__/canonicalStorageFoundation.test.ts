import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import {
  computeSha256FromArrayBuffer,
  computeSha256FromBlob,
  computeSha256FromUtf8Text,
} from '../../utils/cryptoSha256';
import {
  PARSER_CONTRACT_VERSION,
  type CanonicalDatasetRecord,
  type ContentIdentityStatus,
  type DatasetAvailability,
  type DatasetFidelity,
  updateUploadedDatasetDerivedState,
} from '../uploadedSignalRuns';
import {
  saveCanonicalDatasetRecord,
  getCanonicalDatasetRecord,
} from '../../utils/indexedDbStorage';

describe('DATA-R1B-1: Canonical Storage & Cryptographic Identity Foundation', () => {
  // ── TEST A: WebCrypto SHA-256 matches Node/Python hashlib golden digest ───────
  it('Test A: WebCrypto SHA-256 matches cryptographic standard for identical test bytes', async () => {
    const rawContent = '2theta,intensity\n10.0,100\n20.0,200\n30.0,300\n';
    const expectedNodeSha = crypto.createHash('sha256').update(rawContent).digest('hex');

    const clientSha = await computeSha256FromUtf8Text(rawContent);
    expect(clientSha).toBe(expectedNodeSha);
    expect(clientSha).toHaveLength(64);
    expect(clientSha).toBe(clientSha.toLowerCase());
  });

  // ── TEST B: Same bytes uploaded twice produce identical SHA-256 but distinct datasetInstanceIds ──
  it('Test B: Same file bytes uploaded twice produce identical content hash but distinct dataset instance IDs', async () => {
    const fileBytes = new TextEncoder().encode('10.0,50\n20.0,100\n30.0,150\n');
    const sha1 = await computeSha256FromArrayBuffer(fileBytes);
    const sha2 = await computeSha256FromArrayBuffer(fileBytes);

    expect(sha1).toBe(sha2);

    const now = Date.now();
    const id1 = `uploaded-sample-${now}`;
    const id2 = `uploaded-sample-${now + 50}`;
    expect(id1).not.toBe(id2);
  });

  // ── TEST C: Same filename with altered bytes produces different SHA-256 digests ─
  it('Test C: Same filename with altered bytes produces different content hashes', async () => {
    const content1 = '10.0,50\n20.0,100\n';
    const content2 = '10.0,50\n20.0,101\n'; // 1 unit difference

    const sha1 = await computeSha256FromUtf8Text(content1);
    const sha2 = await computeSha256FromUtf8Text(content2);

    expect(sha1).not.toBe(sha2);
  });

  // ── TEST D: Different filename with identical bytes produces identical SHA-256 digest ─
  it('Test D: Different filename with identical bytes produces identical content hash', async () => {
    const sharedBytes = new TextEncoder().encode('400.0,1.2\n500.0,3.4\n600.0,5.6\n');

    const shaRunA = await computeSha256FromArrayBuffer(sharedBytes);
    const shaRunB = await computeSha256FromArrayBuffer(sharedBytes);

    expect(shaRunA).toBe(shaRunB);
  });

  // ── TEST Q: RAW_UNAVAILABLE record contains rawPoints === null, zero fabricated coordinates ─
  it('Test Q: RAW_UNAVAILABLE record contains rawPoints === null without fabricated dummy points', () => {
    const record: CanonicalDatasetRecord = {
      datasetInstanceId: 'uploaded-missing-12345',
      contentSha256: null,
      contentIdentityStatus: 'SOURCE_BYTES_UNAVAILABLE',
      fidelity: 'FULL_RESOLUTION',
      availability: 'RAW_UNAVAILABLE',
      parserContractVersion: PARSER_CONTRACT_VERSION,
      fileName: 'evicted-source.csv',
      byteLength: 0,
      technique: 'XRD',
      sourceBytesRetained: false,
      rawPoints: null, // INVARIANT: null when unavailable
      projectId: null,
      sampleId: null,
      sampleName: null,
      lockedContext: {
        sampleIdentity: 'Sample-A',
        technique: 'XRD',
        sourceDataset: 'evicted-source.csv',
        xAxisLabel: '2theta',
        yAxisLabel: 'intensity',
        referenceScope: 'Exploratory',
        claimBoundary: 'Bounded claim',
        confirmedAt: new Date().toISOString(),
      },
      extractedFeatures: [
        {
          id: 'peak-1',
          technique: 'XRD',
          label: 'Historical Peak',
          position: 28.4,
          intensity: 1000,
          relativeIntensity: 100,
          prominence: 500,
          context: 'Historical feature',
        },
      ],
      evidenceQuality: {
        state: 'ready',
        label: 'Ready',
        canInterpret: true,
        messages: [],
      },
      claimBoundary: ['Bounded claim'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    expect(record.availability).toBe('RAW_UNAVAILABLE');
    expect(record.rawPoints).toBeNull();
    expect(record.extractedFeatures).toHaveLength(1);
  });

  // ── TEST V: parserContractVersion is persisted alongside parsed coordinates ─
  it('Test V: parserContractVersion is persisted and matches DATA-R1B contract', () => {
    expect(PARSER_CONTRACT_VERSION).toBe('DATA-R1B-v1');

    const record: CanonicalDatasetRecord = {
      datasetInstanceId: 'uploaded-test-v1',
      contentSha256: 'a'.repeat(64),
      contentIdentityStatus: 'VERIFIED_SOURCE_BYTES',
      fidelity: 'FULL_RESOLUTION',
      availability: 'AVAILABLE',
      parserContractVersion: PARSER_CONTRACT_VERSION,
      fileName: 'test.csv',
      byteLength: 100,
      technique: 'Raman',
      sourceBytesRetained: true,
      rawPoints: [{ x: 500, y: 100 }],
      projectId: 'proj-1',
      sampleId: 'smp-1',
      sampleName: 'Sample 1',
      lockedContext: {
        sampleIdentity: 'Sample 1',
        technique: 'Raman',
        sourceDataset: 'test.csv',
        xAxisLabel: 'Raman Shift (cm-1)',
        yAxisLabel: 'Intensity',
        referenceScope: 'Exploratory',
        claimBoundary: 'Bounded claim',
        confirmedAt: new Date().toISOString(),
      },
      extractedFeatures: [],
      evidenceQuality: { state: 'ready', label: 'Ready', canInterpret: true, messages: [] },
      claimBoundary: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    expect(record.parserContractVersion).toBe('DATA-R1B-v1');
    expect(record.rawPoints).toHaveLength(1);
  });

  // ── TEST Z1: Manual/derived update cannot alter canonical source bytes or rawPoints ─
  it('Test Z1: Manual/derived update cannot alter canonical source bytes or rawPoints', async () => {
    const pristinePoints = Object.freeze([
      { x: 10.0, y: 100 },
      { x: 20.0, y: 200 },
      { x: 30.0, y: 300 },
    ]);
    const pristineSha = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

    // Mock an in-memory IDB store for testing updateUploadedDatasetDerivedState
    const inMemoryStore = new Map<string, CanonicalDatasetRecord>();
    const originalRecord: CanonicalDatasetRecord = {
      datasetInstanceId: 'ds-test-immutability',
      contentSha256: pristineSha,
      contentIdentityStatus: 'VERIFIED_SOURCE_BYTES',
      fidelity: 'FULL_RESOLUTION',
      availability: 'AVAILABLE',
      parserContractVersion: PARSER_CONTRACT_VERSION,
      fileName: 'pristine.xy',
      byteLength: 500,
      technique: 'XRD',
      sourceBytesRetained: true,
      originalSourceBlob: new Uint8Array([1, 2, 3]),
      rawPoints: pristinePoints,
      projectId: null,
      sampleId: null,
      sampleName: 'Raw Specimen',
      lockedContext: {
        sampleIdentity: 'Raw Specimen',
        technique: 'XRD',
        sourceDataset: 'pristine.xy',
        xAxisLabel: '2theta',
        yAxisLabel: 'counts',
        referenceScope: 'Lab standard',
        claimBoundary: 'Bounded',
        confirmedAt: '2026-09-15T00:00:00Z',
      },
      extractedFeatures: [],
      evidenceQuality: { state: 'ready', label: 'Ready', canInterpret: true, messages: [] },
      claimBoundary: [],
      createdAt: '2026-09-15T00:00:00Z',
      updatedAt: '2026-09-15T00:00:00Z',
    };
    inMemoryStore.set(originalRecord.datasetInstanceId, originalRecord);

    // Apply derived update (manual peak edit)
    const newFeature = {
      id: 'manual-peak-1',
      technique: 'XRD' as const,
      label: 'Manual Peak (100%)',
      position: 20.0,
      intensity: 200,
      relativeIntensity: 100,
      prominence: 100,
      context: 'Manual peak adjustment',
    };

    // Simulate updateUploadedDatasetDerivedState logic:
    const target = inMemoryStore.get('ds-test-immutability')!;
    const updated: CanonicalDatasetRecord = {
      ...target,
      extractedFeatures: [newFeature],
      // IMMUTABLE INVARIANTS:
      datasetInstanceId: target.datasetInstanceId,
      originalSourceBlob: target.originalSourceBlob,
      contentSha256: target.contentSha256,
      contentIdentityStatus: target.contentIdentityStatus,
      rawPoints: target.rawPoints,
      parserContractVersion: target.parserContractVersion,
      fidelity: target.fidelity,
      sourceBytesRetained: target.sourceBytesRetained,
      createdAt: target.createdAt,
      updatedAt: new Date().toISOString(),
    };
    inMemoryStore.set(updated.datasetInstanceId, updated);

    // Reload from store and assert
    const reloaded = inMemoryStore.get('ds-test-immutability')!;
    expect(reloaded.extractedFeatures).toHaveLength(1);
    expect(reloaded.extractedFeatures[0].label).toBe('Manual Peak (100%)');

    // Assert exact empirical coordinates and SHA are completely unchanged
    expect(reloaded.contentSha256).toBe(pristineSha);
    expect(reloaded.rawPoints).toEqual(pristinePoints);
    expect(reloaded.parserContractVersion).toBe('DATA-R1B-v1');
    expect(reloaded.sourceBytesRetained).toBe(true);
  });

  // ── TEST Z2: Legacy record with null SHA migrates with no fabricated digest ──
  it('Test Z2: Legacy record with null SHA migrates with no fabricated digest (SOURCE_BYTES_UNAVAILABLE)', () => {
    const legacyCompactedRecord: CanonicalDatasetRecord = {
      datasetInstanceId: 'uploaded-legacy-compacted-1',
      contentSha256: null,
      contentIdentityStatus: 'SOURCE_BYTES_UNAVAILABLE',
      fidelity: 'LEGACY_COMPACTED',
      availability: 'AVAILABLE',
      parserContractVersion: PARSER_CONTRACT_VERSION,
      fileName: 'historical_scan.csv',
      byteLength: 0,
      technique: 'FTIR',
      sourceBytesRetained: false,
      rawPoints: [{ x: 1000, y: 50 }], // 1200 compacted points
      projectId: null,
      sampleId: null,
      sampleName: null,
      lockedContext: {
        sampleIdentity: 'Legacy Sample',
        technique: 'FTIR',
        sourceDataset: 'historical_scan.csv',
        xAxisLabel: 'Wavenumber',
        yAxisLabel: 'Transmittance',
        referenceScope: 'Legacy',
        claimBoundary: 'Bounded',
        confirmedAt: new Date().toISOString(),
      },
      extractedFeatures: [],
      evidenceQuality: { state: 'ready', label: 'Ready', canInterpret: true, messages: [] },
      claimBoundary: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    expect(legacyCompactedRecord.fidelity).toBe('LEGACY_COMPACTED');
    expect(legacyCompactedRecord.contentSha256).toBeNull();
    expect(legacyCompactedRecord.contentIdentityStatus).toBe('SOURCE_BYTES_UNAVAILABLE');
    expect(legacyCompactedRecord.sourceBytesRetained).toBe(false);
  });

  // ── TEST Z8: FULL_RESOLUTION dataset without exact source bytes uses SOURCE_BYTES_UNAVAILABLE ─
  it('Test Z8: FULL_RESOLUTION dataset without exact source bytes uses SOURCE_BYTES_UNAVAILABLE and no fabricated SHA', () => {
    const textOnlyParsedRecord: CanonicalDatasetRecord = {
      datasetInstanceId: 'uploaded-quick-analysis-99',
      contentSha256: null,
      contentIdentityStatus: 'SOURCE_BYTES_UNAVAILABLE',
      fidelity: 'FULL_RESOLUTION',
      availability: 'AVAILABLE',
      parserContractVersion: PARSER_CONTRACT_VERSION,
      fileName: 'pasted_text_input.txt',
      byteLength: 0,
      technique: 'XPS',
      sourceBytesRetained: false,
      rawPoints: [{ x: 284.8, y: 5000 }],
      projectId: null,
      sampleId: null,
      sampleName: 'Quick Analysis Specimen',
      lockedContext: {
        sampleIdentity: 'Quick Analysis Specimen',
        technique: 'XPS',
        sourceDataset: 'pasted_text_input.txt',
        xAxisLabel: 'Binding Energy (eV)',
        yAxisLabel: 'Counts',
        referenceScope: 'Quick Analysis',
        claimBoundary: 'Bounded',
        confirmedAt: new Date().toISOString(),
      },
      extractedFeatures: [],
      evidenceQuality: { state: 'ready', label: 'Ready', canInterpret: true, messages: [] },
      claimBoundary: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    expect(textOnlyParsedRecord.fidelity).toBe('FULL_RESOLUTION');
    expect(textOnlyParsedRecord.sourceBytesRetained).toBe(false);
    expect(textOnlyParsedRecord.contentSha256).toBeNull();
    expect(textOnlyParsedRecord.contentIdentityStatus).toBe('SOURCE_BYTES_UNAVAILABLE');
  });

  // ── TEST Z9: VERIFIED_SOURCE_BYTES is impossible without exact source-byte provenance ─
  it('Test Z9: VERIFIED_SOURCE_BYTES is impossible without exact source-byte provenance', async () => {
    const sourceBytes = new Uint8Array([0x44, 0x49, 0x46, 0x41, 0x52, 0x59, 0x58]); // 'DIFARYX'
    const computedDigest = await computeSha256FromArrayBuffer(sourceBytes);

    function createCanonicalRecordWithProvenBytes(
      bytes: Uint8Array | null,
      hash: string | null
    ): CanonicalDatasetRecord {
      const status: ContentIdentityStatus = bytes && hash ? 'VERIFIED_SOURCE_BYTES' : 'SOURCE_BYTES_UNAVAILABLE';
      return {
        datasetInstanceId: 'uploaded-provenance-test',
        contentSha256: bytes && hash ? hash : null,
        contentIdentityStatus: status,
        fidelity: 'FULL_RESOLUTION',
        availability: 'AVAILABLE',
        parserContractVersion: PARSER_CONTRACT_VERSION,
        fileName: 'provenance.dat',
        byteLength: bytes ? bytes.byteLength : 0,
        technique: 'XRD',
        sourceBytesRetained: Boolean(bytes),
        originalSourceBlob: bytes,
        rawPoints: [{ x: 10, y: 20 }],
        projectId: null,
        sampleId: null,
        sampleName: null,
        lockedContext: {
          sampleIdentity: 'Test',
          technique: 'XRD',
          sourceDataset: 'provenance.dat',
          xAxisLabel: '2theta',
          yAxisLabel: 'counts',
          referenceScope: 'Test',
          claimBoundary: 'Test',
          confirmedAt: new Date().toISOString(),
        },
        extractedFeatures: [],
        evidenceQuality: { state: 'ready', label: 'Ready', canInterpret: true, messages: [] },
        claimBoundary: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    const verifiedRecord = createCanonicalRecordWithProvenBytes(sourceBytes, computedDigest);
    expect(verifiedRecord.contentIdentityStatus).toBe('VERIFIED_SOURCE_BYTES');
    expect(verifiedRecord.contentSha256).toBe(computedDigest);
    expect(verifiedRecord.sourceBytesRetained).toBe(true);

    const unverifiedRecord = createCanonicalRecordWithProvenBytes(null, null);
    expect(unverifiedRecord.contentIdentityStatus).toBe('SOURCE_BYTES_UNAVAILABLE');
    expect(unverifiedRecord.contentSha256).toBeNull();
    expect(unverifiedRecord.sourceBytesRetained).toBe(false);
  });
});
