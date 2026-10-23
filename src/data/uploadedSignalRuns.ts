import { getRecordStorage } from '../utils/recordNamespace';
export type Technique = 'XRD' | 'XPS' | 'FTIR' | 'Raman' | 'Unknown';

import { safeSetRuns } from '../utils/localStorageSafe';
import { cacheCompleteUploadedRun, cachedUploadedRuns, evictCanonicalReadCache, type CanonicalResultReference } from './canonicalScientificCache';
import { clearLastUploadedContext, readLastUploadedContext } from '../utils/uploadedContextStore';
import { getCanonicalDatasetRecord, saveCanonicalDatasetRecord, listAllCanonicalDatasetRecords } from '../utils/indexedDbStorage';
import { computeSha256FromBlob, computeSha256FromArrayBuffer } from '../utils/cryptoSha256';
// Note: safeSetRuns signature is (key, runs, maxRuns?, maxEvictions?)

export type EvidenceQualityState =
  | 'ready'
  | 'needs_mapping'
  | 'insufficient_numeric_data'
  | 'low_signal_variation'
  | 'no_clear_features'
  | 'unsupported_format';

export interface UploadedSignalPoint {
  x: number;
  y: number;
}

export interface TechniqueFeature {
  id: string;
  technique: Technique;
  label: string;
  position: number;
  intensity: number;
  relativeIntensity: number;
  prominence: number;
  fwhm?: number;
  context: string;
}

export interface EvidenceQuality {
  state: EvidenceQualityState;
  label: string;
  canInterpret: boolean;
  messages: string[];
}

export interface UploadedLockedContext {
  sampleIdentity: string;
  technique: Technique;
  sourceDataset: string;
  xAxisLabel: string;
  yAxisLabel: string;
  referenceScope: string;
  claimBoundary: string;
  confirmedAt: string;
}

export interface UploadedSignalRun {
  parserExecution?: { origin: 'local' | 'backend' | 'local_fallback'; message: string };
  projectId?: string;
  canonicalResult?: CanonicalResultReference;
  featureCount?: number;
  parameterSnapshot?: Record<string, unknown>;
  id: string;
  sourceType: 'uploaded';
  fileName: string;
  technique: Technique;
  sampleIdentity: string;
  xAxisLabel: string;
  yAxisLabel: string;
  points: UploadedSignalPoint[];
  extractedFeatures: TechniqueFeature[];
  evidenceQuality: EvidenceQuality;
  claimBoundary: string[];
  lockedContext: UploadedLockedContext;
  createdAt: string;
  datasetSha256?: string | null;
}

export type ContentIdentityStatus =
  | 'VERIFIED_SOURCE_BYTES'
  | 'SOURCE_BYTES_UNAVAILABLE';

export type DatasetFidelity =
  | 'FULL_RESOLUTION'
  | 'LEGACY_COMPACTED';

export type DatasetAvailability =
  | 'AVAILABLE'
  | 'RAW_UNAVAILABLE';

export const PARSER_CONTRACT_VERSION = 'DATA-R1B-v1';

export interface CanonicalDatasetRecord {
  readonly canonicalResult?: CanonicalResultReference;
  readonly datasetInstanceId: string;
  readonly contentSha256: string | null;
  readonly contentIdentityStatus: ContentIdentityStatus;
  readonly fidelity: DatasetFidelity;
  readonly availability: DatasetAvailability;
  readonly parserContractVersion: string;
  readonly fileName: string;
  readonly byteLength: number;
  readonly technique: Technique;
  readonly sourceBytesRetained: boolean;
  readonly originalSourceBlob?: Blob | ArrayBuffer | null;
  readonly rawPoints: ReadonlyArray<UploadedSignalPoint> | null;
  readonly projectId: string | null;
  readonly sampleId: string | null;
  readonly sampleName: string | null;
  readonly lockedContext: UploadedLockedContext;
  readonly extractedFeatures: TechniqueFeature[];
  readonly evidenceQuality: EvidenceQuality;
  readonly claimBoundary: string[];
  readonly processingLog?: string[];
  readonly parameterSnapshot?: Record<string, unknown>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface IngestCanonicalDatasetInput {
  readonly fileName: string;
  readonly technique: Technique;
  readonly file?: File | Blob;
  readonly arrayBuffer?: ArrayBuffer;
  readonly textContent?: string;
  readonly rawPoints?: UploadedSignalPoint[];
  readonly sampleId?: string | null;
  readonly sampleName?: string | null;
  readonly projectId?: string | null;
  readonly lockedContext?: Partial<UploadedLockedContext>;
}

export interface IngestCanonicalDatasetResult {
  readonly ok: boolean;
  readonly record?: CanonicalDatasetRecord;
  readonly error?: string;
}

export interface UpdateDatasetDerivedStateInput {
  readonly datasetInstanceId: string;
  readonly extractedFeatures?: TechniqueFeature[];
  readonly evidenceQuality?: EvidenceQuality;
  readonly processingLog?: string[];
  readonly parameterSnapshot?: Record<string, unknown>;
  readonly sampleName?: string | null;
  readonly projectId?: string | null;
}

/**
 * Updates derived state (extractedFeatures, evidenceQuality, processingLog, parameterSnapshot, sampleName, projectId)
 * for a canonical dataset record in IndexedDB.
 * 
 * INVARIANT: Strictly prohibited from mutating originalSourceBlob, contentSha256,
 * contentIdentityStatus, or canonical rawPoints coordinates.
 */
export async function updateUploadedDatasetDerivedState(
  input: UpdateDatasetDerivedStateInput
): Promise<boolean> {
  try {
    const existing = await getCanonicalDatasetRecord(input.datasetInstanceId);
    if (!existing) {
      return false;
    }

    const updated: CanonicalDatasetRecord = {
      ...existing,
      ...(input.extractedFeatures && { extractedFeatures: input.extractedFeatures }),
      ...(input.evidenceQuality && { evidenceQuality: input.evidenceQuality }),
      ...(input.processingLog && { processingLog: input.processingLog }),
      ...(input.parameterSnapshot && { parameterSnapshot: input.parameterSnapshot }),
      ...(input.sampleName !== undefined && { sampleName: input.sampleName }),
      ...(input.projectId !== undefined && { projectId: input.projectId }),
      // Strictly immutable empirical fields:
      datasetInstanceId: existing.datasetInstanceId,
      originalSourceBlob: existing.originalSourceBlob,
      contentSha256: existing.contentSha256,
      contentIdentityStatus: existing.contentIdentityStatus,
      rawPoints: existing.rawPoints,
      parserContractVersion: existing.parserContractVersion,
      fidelity: existing.fidelity,
      sourceBytesRetained: existing.sourceBytesRetained,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };

    const { ok } = await saveCanonicalDatasetRecord(updated);
    return ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Canonical IndexedDB persistence API — DATA-R1B contract
// ---------------------------------------------------------------------------

/**
 * Key for the localStorage secondary index (metadata-only, no coordinate arrays).
 * Canonical scientific coordinates live in IndexedDB only.
 */
export const DATASET_INDEX_KEY = 'difaryx.uploadedSignalIndex.v1';

/**
 * Metadata-only index entry stored in localStorage under DATASET_INDEX_KEY.
 * Never contains rawPoints, originalSourceBlob, or any coordinate arrays.
 */
export interface DatasetIndexEntry {
  readonly datasetInstanceId: string;
  readonly fileName: string;
  readonly technique: Technique;
  readonly fidelity: DatasetFidelity;
  readonly availability: DatasetAvailability;
  readonly contentIdentityStatus: ContentIdentityStatus;
  readonly projectId: string | null;
  readonly sampleId: string | null;
  readonly createdAt: string;
}

/** Read the dataset index from localStorage. Returns [] if unavailable or corrupt. */
export function readDatasetIndex(): DatasetIndexEntry[] {
  try {
    const raw = typeof window !== 'undefined'
      ? getRecordStorage().getItem(DATASET_INDEX_KEY)
      : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as DatasetIndexEntry[];
  } catch {
    return [];
  }
}

/** Write the dataset index to localStorage. */
function writeDatasetIndex(entries: DatasetIndexEntry[]): void {
  try {
    if (typeof window === 'undefined') return;
    getRecordStorage().setItem(DATASET_INDEX_KEY, JSON.stringify(entries));
  } catch {
    // localStorage full or unavailable — index write is best-effort
  }
}

/** Upsert a single entry into the localStorage dataset index. */
function upsertDatasetIndexEntry(entry: DatasetIndexEntry): void {
  const existing = readDatasetIndex();
  const next = [
    entry,
    ...existing.filter((e) => e.datasetInstanceId !== entry.datasetInstanceId),
  ].slice(0, 50); // cap secondary index size
  writeDatasetIndex(next);
}

/**
 * Canonical ingest API — DATA-R1B-2.
 *
 * Guarantees:
 * 1. If exact source bytes (File | Blob | ArrayBuffer) are provided, SHA-256 is computed
 *    over those bytes → contentIdentityStatus: 'VERIFIED_SOURCE_BYTES'.
 * 2. If only rawPoints or text are provided → contentIdentityStatus: 'SOURCE_BYTES_UNAVAILABLE',
 *    contentSha256: null.  NO fabricated hash.
 * 3. IndexedDB transaction must COMMIT before localStorage index is updated.
 * 4. Returns { ok: false, error } on any IDB failure.  localStorage index is NOT updated on failure.
 */
export async function persistCanonicalUploadedDataset(
  input: IngestCanonicalDatasetInput & {
    readonly run: UploadedSignalRun;
    readonly rawPoints?: UploadedSignalPoint[];
  }
): Promise<IngestCanonicalDatasetResult> {
  try {
    const now = new Date().toISOString();
    const run = input.run;

    // --- Determine content identity ---
    let contentSha256: string | null = null;
    let contentIdentityStatus: ContentIdentityStatus = 'SOURCE_BYTES_UNAVAILABLE';
    let byteLength = 0;
    let originalSourceBlob: Blob | ArrayBuffer | null = null;
    let sourceBytesRetained = false;

    if (input.file) {
      try {
        const ab = await (input.file as File | Blob).arrayBuffer();
        contentSha256 = await computeSha256FromArrayBuffer(ab);
        contentIdentityStatus = 'VERIFIED_SOURCE_BYTES';
        byteLength = ab.byteLength;
        originalSourceBlob = input.file;
        sourceBytesRetained = true;
      } catch {
        // Byte access failed — fall back to SOURCE_BYTES_UNAVAILABLE
        contentIdentityStatus = 'SOURCE_BYTES_UNAVAILABLE';
        contentSha256 = null;
      }
    } else if (input.arrayBuffer) {
      try {
        contentSha256 = await computeSha256FromArrayBuffer(input.arrayBuffer);
        contentIdentityStatus = 'VERIFIED_SOURCE_BYTES';
        byteLength = input.arrayBuffer.byteLength;
        originalSourceBlob = input.arrayBuffer;
        sourceBytesRetained = true;
      } catch {
        contentIdentityStatus = 'SOURCE_BYTES_UNAVAILABLE';
        contentSha256 = null;
      }
    }

    // --- Build rawPoints: prefer explicit pre-binning rawPoints, fall back to run.points ---
    const canonicalRawPoints: ReadonlyArray<UploadedSignalPoint> | null =
      input.rawPoints && input.rawPoints.length > 0
        ? input.rawPoints
        : run.points.length > 0
          ? run.points
          : null;

    // --- Build CanonicalDatasetRecord ---
    const record: CanonicalDatasetRecord = {
      datasetInstanceId: run.id,
      contentSha256,
      contentIdentityStatus,
      fidelity: 'FULL_RESOLUTION',
      availability: 'AVAILABLE',
      parserContractVersion: PARSER_CONTRACT_VERSION,
      fileName: run.fileName,
      byteLength,
      technique: run.technique,
      sourceBytesRetained,
      originalSourceBlob: originalSourceBlob ?? null,
      rawPoints: canonicalRawPoints,
      projectId: input.projectId ?? null,
      sampleId: input.sampleId ?? null,
      sampleName: input.sampleName ?? (run.sampleIdentity || null),
      lockedContext: {
        sampleIdentity: run.lockedContext.sampleIdentity,
        technique: run.technique,
        sourceDataset: run.fileName,
        xAxisLabel: run.xAxisLabel,
        yAxisLabel: run.yAxisLabel,
        referenceScope: run.lockedContext.referenceScope,
        claimBoundary: run.claimBoundary[0] ?? '',
        confirmedAt: run.createdAt,
        ...(input.lockedContext ?? {}),
      },
      extractedFeatures: run.extractedFeatures,
      evidenceQuality: run.evidenceQuality,
      claimBoundary: run.claimBoundary,
      createdAt: run.createdAt,
      updatedAt: now,
    };

    // --- Commit to IndexedDB first ---
    const idbResult = await saveCanonicalDatasetRecord(record);
    if (!idbResult.ok) {
      return { ok: false, record: undefined, error: idbResult.error ?? 'IndexedDB commit failed.' };
    }

    // --- Only update localStorage index after IDB success ---
    const indexEntry: DatasetIndexEntry = {
      datasetInstanceId: record.datasetInstanceId,
      fileName: record.fileName,
      technique: record.technique,
      fidelity: record.fidelity,
      availability: record.availability,
      contentIdentityStatus: record.contentIdentityStatus,
      projectId: record.projectId,
      sampleId: record.sampleId,
      createdAt: record.createdAt,
    };
    upsertDatasetIndexEntry(indexEntry);

    return { ok: true, record };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unknown error during canonical ingest.',
    };
  }
}

/**
 * Idempotent legacy migration — DATA-R1B-2.
 *
 * Reads existing UploadedSignalRun records from localStorage and commits
 * them to IndexedDB tagged as LEGACY_COMPACTED + SOURCE_BYTES_UNAVAILABLE.
 *
 * Invariants:
 * - Preserves existing run.id as datasetInstanceId.
 * - Never generates a fabricated SHA-256.
 * - Reads back from IDB to verify commit before marking migrated.
 * - Leaves legacy localStorage records intact on failure.
 */
export async function migrateLegacyCompactedRunsToIdb(): Promise<{
  migrated: number;
  skipped: number;
  failed: number;
}> {
  const result = { migrated: 0, skipped: 0, failed: 0 };
  let runs: UploadedSignalRun[];
  try {
    runs = readUploadedSignalRuns();
  } catch {
    return result;
  }

  for (const run of runs) {
    try {
      // Idempotency: skip if already in IDB
      const existing = await getCanonicalDatasetRecord(run.id);
      if (existing) {
        result.skipped += 1;
        continue;
      }

      const now = new Date().toISOString();
      const record: CanonicalDatasetRecord = {
        datasetInstanceId: run.id,
        contentSha256: null,                              // Zero synthetic hashing
        contentIdentityStatus: 'SOURCE_BYTES_UNAVAILABLE',
        fidelity: 'LEGACY_COMPACTED',
        availability: 'AVAILABLE',
        parserContractVersion: PARSER_CONTRACT_VERSION,
        fileName: run.fileName,
        byteLength: 0,
        technique: run.technique,
        sourceBytesRetained: false,
        originalSourceBlob: null,
        rawPoints: run.points.length > 0 ? [...run.points] : null,
        projectId: null,
        sampleId: null,
        sampleName: run.sampleIdentity || null,
        lockedContext: run.lockedContext,
        extractedFeatures: run.extractedFeatures,
        evidenceQuality: run.evidenceQuality,
        claimBoundary: run.claimBoundary,
        createdAt: run.createdAt,
        updatedAt: now,
      };

      const idbResult = await saveCanonicalDatasetRecord(record);
      if (!idbResult.ok) {
        result.failed += 1;
        continue;
      }

      // Read-back verification
      const readBack = await getCanonicalDatasetRecord(run.id);
      if (!readBack || readBack.datasetInstanceId !== run.id) {
        result.failed += 1;
        continue;
      }

      // Update localStorage index only after read-back confirms IDB commit
      upsertDatasetIndexEntry({
        datasetInstanceId: record.datasetInstanceId,
        fileName: record.fileName,
        technique: record.technique,
        fidelity: record.fidelity,
        availability: record.availability,
        contentIdentityStatus: record.contentIdentityStatus,
        projectId: record.projectId,
        sampleId: record.sampleId,
        createdAt: record.createdAt,
      });

      result.migrated += 1;
    } catch {
      result.failed += 1;
      // Legacy localStorage source is NOT touched on failure
    }
  }

  return result;
}

/**
 * Rebuilds the localStorage dataset index from IndexedDB records.
 * Used to restore the index if localStorage was wiped.
 * Does NOT alter dataset instance IDs.
 */
export async function rebuildDatasetIndexFromIdb(): Promise<number> {
  try {
    const allRecords = await listAllCanonicalDatasetRecords();
    const entries: DatasetIndexEntry[] = allRecords.map((record) => ({
      datasetInstanceId: record.datasetInstanceId,
      fileName: record.fileName,
      technique: record.technique,
      fidelity: record.fidelity,
      availability: record.availability,
      contentIdentityStatus: record.contentIdentityStatus,
      projectId: record.projectId,
      sampleId: record.sampleId,
      createdAt: record.createdAt,
    }));
    writeDatasetIndex(entries);
    return entries.length;
  } catch {
    return 0;
  }
}

export interface UploadStorageStatus {
  available: boolean;
  corrupted: boolean;
  savedCount: number;
  message: string;
}

export interface ParsedUploadedSignalSuccess {
  ok: true;
  fileName: string;
  format: string;
  points: UploadedSignalPoint[];
  numericRowsData: number[][];
  numericRows: number;
  ignoredRows: number;
  numericColumnCount: number;
  columnMapping: {
    xColumn: number;
    yColumn: number;
    summary: string;
  };
  suggestedTechnique: Technique;
  warnings: string[];
}

export interface ParsedUploadedSignalFailure {
  ok: false;
  fileName: string;
  evidenceQuality: EvidenceQuality;
  error: string;
}

export type ParsedUploadedSignal = ParsedUploadedSignalSuccess | ParsedUploadedSignalFailure;

export const UPLOADED_SIGNAL_RUNS_KEY = 'difaryx.uploadedSignalRuns.v1';

export const MAX_PERSISTED_RUNS = 12;
export const MAX_PERSISTED_POINTS = 1200;

export const SUPPORTED_UPLOAD_EXTENSIONS = ['csv', 'txt', 'xy', 'dat'] as const;

export const BETA_TECHNIQUES: Technique[] = ['XRD', 'XPS', 'FTIR', 'Raman', 'Unknown'];

export const EVIDENCE_ROLE_BY_TECHNIQUE: Record<Technique, string> = {
  XRD: 'Crystal structure / phase evidence',
  XPS: 'Surface composition / oxidation-state evidence',
  FTIR: 'Bonding / functional-group / support evidence',
  Raman: 'Vibrational fingerprint / local structure',
  Unknown: 'Generic signal inspection only',
};

export const CLAIM_BOUNDARY_BY_TECHNIQUE: Record<Technique, string> = {
  XRD: 'XRD may support phase assignment, but phase purity remains validation-limited.',
  XPS: 'XPS may support surface oxidation-state interpretation when calibrated, but cannot establish bulk phase identity alone.',
  FTIR: 'FTIR may contextualize bonding or support features, but cannot independently establish crystalline phase purity.',
  Raman: 'Raman supports local vibrational consistency, but does not replace crystallographic assignment.',
  Unknown: 'Unknown technique supports feature inspection only; no material-specific claim is generated.',
};

export const FEATURE_TABLE_TITLES: Record<Technique, string> = {
  XRD: 'Detected reflections',
  XPS: 'Detected binding-energy regions',
  FTIR: 'Detected band regions',
  Raman: 'Detected mode regions',
  Unknown: 'Detected signal features',
};

export const AXIS_DEFAULTS_BY_TECHNIQUE: Record<Technique, { xAxisLabel: string; yAxisLabel: string }> = {
  XRD: { xAxisLabel: '2theta (deg)', yAxisLabel: 'Intensity (a.u.)' },
  XPS: { xAxisLabel: 'Binding energy (eV)', yAxisLabel: 'Counts (a.u.)' },
  FTIR: { xAxisLabel: 'Wavenumber (cm^-1)', yAxisLabel: 'Absorbance / transmittance' },
  Raman: { xAxisLabel: 'Raman shift (cm^-1)', yAxisLabel: 'Intensity (a.u.)' },
  Unknown: { xAxisLabel: 'X', yAxisLabel: 'Signal' },
};

export const QUALITY_LABELS: Record<EvidenceQualityState, string> = {
  ready: 'Ready',
  needs_mapping: 'Needs mapping',
  insufficient_numeric_data: 'Insufficient numeric data',
  low_signal_variation: 'Low signal variation',
  no_clear_features: 'No clear features',
  unsupported_format: 'Unsupported format',
};

const BOUNDED_INTERPRETATION_MESSAGE =
  'Interpretation is bounded by current evidence coverage.';

export const INSUFFICIENT_EVIDENCE_MESSAGE =
  'DIFARYX could not generate a bounded interpretation because the uploaded signal does not contain enough detectable evidence under the current beta settings.';

function makeEvidenceQuality(state: EvidenceQualityState, messages: string[]): EvidenceQuality {
  return {
    state,
    label: QUALITY_LABELS[state],
    canInterpret: state === 'ready',
    messages: [BOUNDED_INTERPRETATION_MESSAGE, ...messages],
  };
}

function getExtension(fileName: string) {
  const match = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? '';
}

function parseNumericToken(token: string): number | null {
  const cleaned = token.trim().replace(/^["']|["']$/g, '');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function tokenizeLine(line: string): string[] {
  // Delimited empty cells retain their positions; never shift a later column into Y.
  if (/[,;\t]/.test(line)) return line.split(/[,;\t]/).map((cell) => cell.trim());
  return line.trim().split(/\s+/);
}

export function inferTechniqueFromFileName(fileName: string): Technique {
  const lower = fileName.toLowerCase();
  if (/\bxrd\b|diffraction|2theta|2-theta/.test(lower)) return 'XRD';
  if (/\bxps\b|binding|survey|core[-_ ]?level/.test(lower)) return 'XPS';
  if (/\bftir\b|\bir\b|infrared/.test(lower)) return 'FTIR';
  if (/raman|shift/.test(lower)) return 'Raman';
  return 'Unknown';
}

export function inferTechnique(
  fileName: string,
  points: Array<{ x: number; y: number }>,
  headerText?: string
): Technique {
  const fromName = inferTechniqueFromFileName(fileName);
  if (fromName !== 'Unknown') return fromName;

  if (headerText) {
    const lowerHeader = headerText.toLowerCase();
    if (/2theta|2-theta|theta|angle|deg|diffraction/i.test(lowerHeader)) return 'XRD';
    if (/binding\s*energy|be\s*\(ev\)/i.test(lowerHeader)) return 'XPS';
    if (/wavenumber|cm-1|cm\^-1/i.test(lowerHeader)) {
      if (/raman/i.test(lowerHeader)) return 'Raman';
      return 'FTIR';
    }
    if (/raman\s*shift/i.test(lowerHeader)) return 'Raman';
  }

  if (points && points.length > 0) {
    const xValues = points.map((p) => p.x);
    const minX = Math.min(...xValues);
    const maxX = Math.max(...xValues);

    if (maxX > 5 && maxX < 130) {
      return 'XRD';
    }
    if (maxX >= 130 && maxX < 1500) {
      return 'XPS';
    }
    if (maxX >= 1500 && maxX <= 4500) {
      return 'FTIR';
    }
  }

  return 'Unknown';
}

export function checkTechniqueCompatibility(
  points: Array<{ x: number; y: number }>,
  technique: Technique,
  suggestedTechnique: Technique
): { compatible: boolean; message?: string } {
  if (points.length === 0) {
    return { compatible: false, message: 'The file contains no data points.' };
  }

  if (suggestedTechnique !== 'Unknown' && suggestedTechnique !== technique) {
    return {
      compatible: false,
      message: `Technique mismatch: The file is identified as containing ${suggestedTechnique} data, but the active workspace is configured for ${technique}.`
    };
  }

  const xValues = points.map((p) => p.x);
  const minX = Math.min(...xValues);
  const maxX = Math.max(...xValues);

  if (technique === 'XRD') {
    if (maxX > 150) {
      return {
        compatible: false,
        message: `X-axis range incompatibility: XRD scans typically operate in the 2-theta range (5° to 100°). The uploaded file contains values up to ${maxX.toFixed(1)}, which is too high for XRD.`
      };
    }
  }

  if (technique === 'XPS') {
    if (maxX < 150) {
      return {
        compatible: false,
        message: `X-axis range incompatibility: XPS scans typically operate in the binding energy range (200 eV to 1100 eV). The uploaded file's maximum value of ${maxX.toFixed(1)} eV is too low for XPS.`
      };
    }
  }

  if (technique === 'FTIR') {
    if (minX < 150 || maxX < 300) {
      return {
        compatible: false,
        message: `X-axis range incompatibility: FTIR scans operate in wavenumbers (typically 400 to 4000 cm⁻¹). The uploaded file contains values down to ${minX.toFixed(1)}, which is too low for FTIR.`
      };
    }
  }

  if (technique === 'Raman') {
    if (minX < 0 || maxX < 100) {
      return {
        compatible: false,
        message: `X-axis range incompatibility: Raman shift scans typically operate in the 100 to 3200 cm⁻¹ range. The uploaded file contains values down to ${minX.toFixed(1)}, which is too low for Raman.`
      };
    }
  }

  return { compatible: true };
}

export function parseUploadedSignalText(fileName: string, text: string): ParsedUploadedSignal {
  const fileText = text;
  const extension = getExtension(fileName);

  if (text.includes('\uFFFD') || text.includes('\0')) {
    return { ok: false, fileName, evidenceQuality: makeEvidenceQuality('unsupported_format', [
      'Export a UTF-8 text file without binary content.',
    ]), error: 'The source contains invalid text encoding or binary content.' };
  }

  if (!SUPPORTED_UPLOAD_EXTENSIONS.includes(extension as typeof SUPPORTED_UPLOAD_EXTENSIONS[number])) {
    return {
      ok: false,
      fileName,
      evidenceQuality: makeEvidenceQuality('unsupported_format', [
        'Supported public-beta formats are .csv, .txt, .xy, and .dat.',
      ]),
      error: 'Unsupported file format.',
    };
  }

  const points: UploadedSignalPoint[] = [];
  const numericRowsData: number[][] = [];
  let numericRows = 0;
  let ignoredRows = 0;
  let rowsWithOneNumericColumn = 0;
  let numericColumnCount = 0;
  let malformedRow: number | undefined;

  fileText.split(/\r?\n/).forEach((rawLine, rowIndex) => {

    const line = rawLine.trim();
    if (!line) return;
    if (line.startsWith('#') || line.startsWith('//')) {
      ignoredRows += 1;
      return;
    }

    const tokens = tokenizeLine(line);
    const values = tokens.map(parseNumericToken);
    const hasNumeric = values.some((value) => value !== null);
    if (tokens.some((token) => {
      const cleaned = token.trim().replace(/^["']|["']$/g, '');
      return /^[+-]?(?:nan|inf(?:inity)?)$/i.test(cleaned) ||
        (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(cleaned) && !Number.isFinite(Number(cleaned)));
    })) {
      malformedRow ??= rowIndex + 1;
      return;
    }
    if (!hasNumeric && numericRows > 0) {
      malformedRow ??= rowIndex + 1;
      return;
    }
    if (hasNumeric && values.some((value) => value === null)) {
      // Text headers before the data are allowed. Mixed/missing cells in data are not.
      malformedRow ??= rowIndex + 1;
      ignoredRows += 1;
      return;
    }
    const numericValues = values.filter((value): value is number => value !== null);

    numericColumnCount = Math.max(numericColumnCount, numericValues.length);

    if (numericValues.length >= 2) {
      const [x, y] = numericValues;
      points.push({ x, y });
      numericRowsData.push(numericValues);
      numericRows += 1;
      return;
    }

    if (numericValues.length === 1) rowsWithOneNumericColumn += 1;
    ignoredRows += 1;
  });

  if (malformedRow !== undefined || (points.length > 0 && rowsWithOneNumericColumn > 0)) {
    return { ok: false, fileName, evidenceQuality: makeEvidenceQuality('needs_mapping', [
      'Numeric rows must contain complete numeric columns. No values were shifted or substituted.',
    ]), error: malformedRow !== undefined
      ? `Malformed numeric row ${malformedRow}. Check missing or nonnumeric cells.`
      : 'Inconsistent numeric row shape: an X/Y pair is missing.' };
  }

  if (points.length === 0 && rowsWithOneNumericColumn > 0) {
    return {
      ok: false,
      fileName,
      evidenceQuality: makeEvidenceQuality('needs_mapping', [
        'At least two numeric columns are required. Map or export an X column and a Y column before analysis.',
      ]),
      error: 'Only one numeric column was detected.',
    };
  }

  if (points.length < 10) {
    return {
      ok: false,
      fileName,
      evidenceQuality: makeEvidenceQuality('insufficient_numeric_data', [
        'Insufficient valid data points after parsing. At least 10 valid coordinate pairs required.',
      ]),
      error: `Insufficient valid data points after parsing: ${points.length}. At least 10 required.`,
    };
  }

  const headerLines = fileText.split(/\r?\n/).slice(0, 3).join('\n');
  return {
    ok: true,
    fileName,
    format: extension,
    points,
    numericRowsData,
    numericRows,
    ignoredRows,
    numericColumnCount,
    columnMapping: {
      xColumn: 1,
      yColumn: 2,
      summary: 'Using first numeric column as X and second numeric column as Y.',
    },
    suggestedTechnique: inferTechnique(fileName, points, headerLines),
    warnings: ignoredRows > 0 ? [`${ignoredRows} header, comment, or nonnumeric row${ignoredRows === 1 ? '' : 's'} ignored.`] : [],
  };
}

function compactSignalPoints(points: UploadedSignalPoint[], limit = MAX_PERSISTED_POINTS) {
  const finitePoints = points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (finitePoints.length <= limit) return finitePoints;

  const step = (finitePoints.length - 1) / (limit - 1);
  return Array.from({ length: limit }, (_, index) => finitePoints[Math.round(index * step)]);
}

export function mapUploadedSignalColumns(
  parsed: ParsedUploadedSignalSuccess,
  xColumn: number,
  yColumn: number,
): UploadedSignalPoint[] {
  const xIndex = xColumn - 1;
  const yIndex = yColumn - 1;

  if (xIndex === yIndex || xIndex < 0 || yIndex < 0) return [];

  return parsed.numericRowsData
    .map((row) => {
      const x = row[xIndex];
      const y = row[yIndex];
      return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    })
    .filter((point): point is UploadedSignalPoint => point !== null);
}

function getFeatureSignal(points: UploadedSignalPoint[], technique: Technique) {
  if (technique !== 'FTIR') return points.map((point) => point.y);

  const yValues = points.map((point) => point.y);
  const maxY = Math.max(...yValues);
  return yValues.map((value) => maxY - value);
}

function getTechniqueContext(technique: Technique, position: number): string {
  if (technique === 'XRD') {
    return 'Reflection candidate; phase assignment requires reference-aware validation.';
  }

  if (technique === 'XPS') {
    const coreRegion =
      position >= 280 && position <= 292 ? 'possible C 1s region' :
      position >= 528 && position <= 535 ? 'possible O 1s region' :
      position >= 705 && position <= 735 ? 'possible Fe 2p region' :
      position >= 925 && position <= 965 ? 'possible Cu 2p region' :
      position >= 99 && position <= 105 ? 'possible Si 2p region' :
      position >= 160 && position <= 170 ? 'possible S 2p region' :
      position >= 396 && position <= 408 ? 'possible N 1s region' :
      position >= 71 && position <= 76 ? 'possible Al 2p region' :
      position >= 128 && position <= 135 ? 'possible P 2p region' :
      position >= 197 && position <= 203 ? 'possible Cl 2p region' :
      position >= 1070 && position <= 1073 ? 'possible Na 1s region' :
      position >= 291 && position <= 297 ? 'possible K 2p region' :
      position >= 345 && position <= 353 ? 'possible Ca 2p region' :
      position >= 1020 && position <= 1046 ? 'possible Zn 2p region' :
      position >= 683 && position <= 687 ? 'possible F 1s region' :
      position >= 49 && position <= 53 ? 'possible Mg 2p region' :
      position >= 452 && position <= 466 ? 'possible Ti 2p region' :
      position >= 572 && position <= 588 ? 'possible Cr 2p region' :
      position >= 640 && position <= 656 ? 'possible Mn 2p region' :
      position >= 851 && position <= 875 ? 'possible Ni 2p region' :
      position >= 82 && position <= 90 ? 'possible Au 4f region' :
      position >= 366 && position <= 371 ? 'possible Ag 3d region' :
      'binding-energy region';

    return `${coreRegion}; calibration and peak fitting are required before oxidation-state claims.`;
  }

  if (technique === 'FTIR') {
    const bandContext =
      position >= 3200 && position <= 3700 ? 'O-H / N-H stretching context' :
      position >= 2800 && position <= 3100 ? 'C-H stretching context' :
      position >= 1650 && position <= 1800 ? 'carbonyl / adsorbate context' :
      position >= 1500 && position <= 1650 ? 'water bending or aromatic / carbonate context' :
      position >= 900 && position <= 1250 ? 'support, Si-O, or C-O bonding context' :
      position >= 400 && position <= 700 ? 'metal-oxygen or lattice-vibration context' :
      'qualitative functional-group context';

    return `${bandContext}; bonding support remains contextual.`;
  }

  if (technique === 'Raman') {
    const modeContext =
      position >= 100 && position <= 800 ? 'lattice or local-structure mode region' :
      position >= 1300 && position <= 1650 ? 'possible carbon D/G or disorder-related region' :
      'vibrational mode region';

    return `${modeContext}; fluorescence and baseline effects should be reviewed.`;
  }

  return 'Generic local maximum; no material-specific claim is generated.';
}

function getFeatureLabel(technique: Technique, index: number, position: number) {
  const roundedPosition = Number(position.toFixed(2));
  if (technique === 'XRD') return `Reflection ${index + 1} at ${roundedPosition}`;
  if (technique === 'XPS') return `Binding-energy region ${index + 1} at ${roundedPosition} eV`;
  if (technique === 'FTIR') return `Band region ${index + 1} at ${roundedPosition} cm^-1`;
  if (technique === 'Raman') return `Mode region ${index + 1} at ${roundedPosition} cm^-1`;
  return `Signal feature ${index + 1} at ${roundedPosition}`;
}

export function extractTechniqueFeatures(
  points: UploadedSignalPoint[],
  technique: Technique,
  limit = 10,
): TechniqueFeature[] {
  if (points.length < 5) return [];

  const signal = getFeatureSignal(points, technique);
  const minSignal = Math.min(...signal);
  const maxSignal = Math.max(...signal);
  const variation = maxSignal - minSignal;
  if (variation <= 0) return [];

  const candidates: Array<Omit<TechniqueFeature, 'id' | 'label' | 'context'> & { index: number }> = [];
  const windowRadius = Math.max(2, Math.min(8, Math.floor(points.length / 80)));

  for (let index = 1; index < points.length - 1; index += 1) {
    const current = signal[index];
    const previous = signal[index - 1];
    const next = signal[index + 1];
    if (!(current >= previous && current > next)) continue;

    const windowStart = Math.max(0, index - windowRadius);
    const windowEnd = Math.min(points.length - 1, index + windowRadius);
    const localWindow = signal.slice(windowStart, windowEnd + 1);
    const localMinimum = Math.min(...localWindow);
    const prominence = current - localMinimum;
    const relativeIntensity = ((current - minSignal) / variation) * 100;

    if (prominence < variation * 0.03 || relativeIntensity < 8) continue;

    candidates.push({
      index,
      technique,
      position: points[index].x,
      intensity: points[index].y,
      relativeIntensity: Number(relativeIntensity.toFixed(1)),
      prominence: Number(prominence.toFixed(4)),
    });
  }

  const selected: typeof candidates = [];
  const xValues = points.map((point) => point.x);
  const xRange = Math.max(...xValues) - Math.min(...xValues);
  const minSpacing = xRange > 0 ? xRange / 120 : 0;

  candidates
    .sort((a, b) => b.prominence - a.prominence || b.relativeIntensity - a.relativeIntensity)
    .forEach((candidate) => {
      const tooClose = selected.some((feature) => Math.abs(feature.position - candidate.position) < minSpacing);
      if (!tooClose && selected.length < limit) selected.push(candidate);
    });

  return selected
    .sort((a, b) => b.relativeIntensity - a.relativeIntensity)
    .map((feature, index) => ({
      id: `feature-${index + 1}`,
      technique,
      label: getFeatureLabel(technique, index, feature.position),
      position: Number(feature.position.toFixed(4)),
      intensity: Number(feature.intensity.toFixed(4)),
      relativeIntensity: feature.relativeIntensity,
      prominence: feature.prominence,
      context: getTechniqueContext(technique, feature.position),
    }));
}

export function evaluateEvidenceQuality(
  points: UploadedSignalPoint[],
  features: TechniqueFeature[],
): EvidenceQuality {
  if (points.length < 5) {
    return makeEvidenceQuality('insufficient_numeric_data', [
      'At least five numeric X/Y points are required for beta feature extraction.',
    ]);
  }

  const yValues = points.map((point) => point.y);
  const minY = Math.min(...yValues);
  const maxY = Math.max(...yValues);
  const variation = maxY - minY;
  const meanAbs = yValues.reduce((sum, value) => sum + Math.abs(value), 0) / yValues.length || 1;

  if (variation <= Number.EPSILON || variation / meanAbs < 0.01) {
    return makeEvidenceQuality('low_signal_variation', [
      'The uploaded signal varies too little for bounded feature extraction under the beta gate.',
    ]);
  }

  if (features.length === 0) {
    return makeEvidenceQuality('no_clear_features', [
      'No clear peaks, bands, or modes were detected with the current beta settings.',
    ]);
  }

  return makeEvidenceQuality('ready', [
    'Feature extraction is ready for bounded Notebook/Report handoff.',
  ]);
}

export function createUploadedSignalRun(input: {
  fileName: string;
  technique: Technique;
  sampleIdentity: string;
  xAxisLabel: string;
  yAxisLabel: string;
  referenceScope?: string;
  points: UploadedSignalPoint[];
  datasetSha256?: string | null;
}): UploadedSignalRun {
  const createdAt = new Date().toISOString();
  
  // Ensure points are sorted by X ascending to prevent baseline/smoothing corruption
  const sortedPoints = [...input.points].sort((a, b) => a.x - b.x);

  // Bin and average points with nearly identical X values to handle multi-scan files
  const deduplicatedPoints: { x: number; y: number }[] = [];
  let currentBin: { xSum: number; ySum: number; count: number } | null = null;
  const BIN_SIZE = 0.005;

  for (const p of sortedPoints) {
    if (!currentBin) {
      currentBin = { xSum: p.x, ySum: p.y, count: 1 };
    } else {
      if (p.x - (currentBin.xSum / currentBin.count) < BIN_SIZE) {
        currentBin.xSum += p.x;
        currentBin.ySum += p.y;
        currentBin.count += 1;
      } else {
        deduplicatedPoints.push({
          x: currentBin.xSum / currentBin.count,
          y: currentBin.ySum / currentBin.count
        });
        currentBin = { xSum: p.x, ySum: p.y, count: 1 };
      }
    }
  }
  if (currentBin) {
    deduplicatedPoints.push({
      x: currentBin.xSum / currentBin.count,
      y: currentBin.ySum / currentBin.count
    });
  }

  const extractedFeatures = extractTechniqueFeatures(deduplicatedPoints, input.technique);
  const evidenceQuality = evaluateEvidenceQuality(deduplicatedPoints, extractedFeatures);
  const claimBoundary = [
    CLAIM_BOUNDARY_BY_TECHNIQUE[input.technique],
    BOUNDED_INTERPRETATION_MESSAGE,
  ];
  const safeFileSlug = input.fileName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'signal';
  const createdAtMs = Date.parse(createdAt);

  return {
    id: `uploaded-${safeFileSlug}-${createdAtMs}`,
    sourceType: 'uploaded',
    fileName: input.fileName,
    technique: input.technique,
    sampleIdentity: input.sampleIdentity.trim(),
    xAxisLabel: input.xAxisLabel.trim(),
    yAxisLabel: input.yAxisLabel.trim(),
    points: deduplicatedPoints,
    extractedFeatures,
    evidenceQuality,
    claimBoundary,
    lockedContext: {
      sampleIdentity: input.sampleIdentity.trim(),
      technique: input.technique,
      sourceDataset: input.fileName,
      xAxisLabel: input.xAxisLabel.trim(),
      yAxisLabel: input.yAxisLabel.trim(),
      referenceScope: input.referenceScope?.trim() || 'User-provided beta upload context',
      claimBoundary: CLAIM_BOUNDARY_BY_TECHNIQUE[input.technique],
      confirmedAt: createdAt,
    },
    createdAt,
    datasetSha256: input.datasetSha256 ?? null,
  };
}

function isUploadedSignalRun(value: unknown): value is UploadedSignalRun {
  if (!value || typeof value !== 'object') return false;
  const run = value as UploadedSignalRun;

  return (
    run.sourceType === 'uploaded' &&
    typeof run.id === 'string' &&
    typeof run.fileName === 'string' &&
    BETA_TECHNIQUES.includes(run.technique) &&
    typeof run.sampleIdentity === 'string' &&
    Array.isArray(run.points) &&
    Array.isArray(run.claimBoundary) &&
    typeof run.createdAt === 'string'
  );
}

function compactUploadedSignalRunForStorage(run: UploadedSignalRun): UploadedSignalRun {
  return {
    ...run,
    points: compactSignalPoints(run.points),
    // Metadata-only compatibility index. Complete evidence lives in IDB/server result,
    // never in a presentation subset masquerading as scientific authority.
    featureCount: run.featureCount ?? run.extractedFeatures.length,
    extractedFeatures: [],
  };
}

export function readUploadedSignalRuns(): UploadedSignalRun[] {
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') return cachedUploadedRuns();
  let raw: unknown;
  try {
    const serialized = getRecordStorage().getItem(UPLOADED_SIGNAL_RUNS_KEY);
    raw = serialized === null ? [] : JSON.parse(serialized);
    if (!Array.isArray(raw) || !raw.every(isUploadedSignalRun)) throw new Error('Invalid uploaded catalog');
  } catch {
    throw new Error('Uploaded dataset catalog is unavailable or corrupt. Existing records were not replaced.');
  }
  const stored = raw
    .map(compactUploadedSignalRunForStorage);
  const complete = cachedUploadedRuns();
  return [...complete, ...stored.filter((run) => !complete.some((item) => item.id === run.id))];
}

export function getUploadedSignalStorageStatus(): UploadStorageStatus {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {
      available: false,
      corrupted: false,
      savedCount: 0,
      message: 'Browser storage is unavailable; uploaded runs remain in this session only.',
    };
  }

  try {
    const raw = getRecordStorage().getItem(UPLOADED_SIGNAL_RUNS_KEY);
    if (!raw) {
      return {
        available: true,
        corrupted: false,
        savedCount: 0,
        message: 'No saved beta uploads yet.',
      };
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return {
        available: true,
        corrupted: true,
        savedCount: 0,
        message: 'Saved beta upload data was not in the expected format and was ignored.',
      };
    }

    const savedCount = parsed.filter(isUploadedSignalRun).length;
    return {
      available: true,
      corrupted: savedCount !== parsed.length,
      savedCount,
      message: savedCount === 0
        ? 'No readable saved beta uploads were found.'
        : `${savedCount} saved beta upload${savedCount === 1 ? '' : 's'} available.`,
    };
  } catch {
    return {
      available: true,
      corrupted: true,
      savedCount: 0,
      message: 'Saved beta uploads could not be read and were ignored for this session.',
    };
  }
}

/**
 * LEGACY_ONLY — DATA-R1B-2
 *
 * Writes a compacted UploadedSignalRun to the localStorage legacy store
 * (difaryx.uploadedSignalRuns.v1) for backward-compatibility with the
 * pre-DATA-R1B runtime.
 *
 * This function MUST NOT be used as canonical scientific persistence.
 * Canonical persistence requires `persistCanonicalUploadedDataset(...)`,
 * which commits to IndexedDB and confirms the IDB transaction before
 * updating the localStorage secondary index.
 *
 * Allowed callers:
 *   - Legacy migration shims only
 *   - Tests that verify backward-compat behaviour
 *
 * @deprecated Use `persistCanonicalUploadedDataset` for all user uploads.
 */
export function saveUploadedSignalRun(run: UploadedSignalRun): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;

  try {
    cacheCompleteUploadedRun(run);
    const existing = readUploadedSignalRuns();
    const storedRun = compactUploadedSignalRunForStorage(run);
    const next = [storedRun, ...existing.filter((item) => item.id !== storedRun.id)];
    const { ok } = safeSetRuns(UPLOADED_SIGNAL_RUNS_KEY, next);
    return ok;
  } catch {
    return false;
  }
}

export function deleteUploadedSignalRun(runId: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;

  try {
    const existing = readUploadedSignalRuns();
    const next = existing.filter((run) => run.id !== runId);
    if (next.length === existing.length) return false;
    const { ok } = safeSetRuns(UPLOADED_SIGNAL_RUNS_KEY, next);
    if (ok) {
      evictCanonicalReadCache(runId);
      const lastCtx = readLastUploadedContext();
      if (lastCtx?.uploadedRunId === runId) {
        clearLastUploadedContext();
      }
    }
    return ok;
  } catch {
    return false;
  }
}

/**
 * Update uploaded run with new processing results
 */
export function updateUploadedRunProcessingResults(
  runId: string,
  updates: {
    extractedFeatures?: TechniqueFeature[];
    evidenceQuality?: EvidenceQuality;
    processingLog?: string[];
    parameterSnapshot?: Record<string, unknown>;
  },
): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;

  try {
    const existing = readUploadedSignalRuns();
    const runIndex = existing.findIndex((r) => r.id === runId);

    if (runIndex === -1) {
      console.warn(`Uploaded run ${runId} not found for update`);
      return false;
    }

    // Server Results are immutable authority; only the acknowledged server-save path updates their cache.
    if (existing[runIndex].canonicalResult) return false;
    if (updates.extractedFeatures?.some(feature => feature.technique !== existing[runIndex].technique
      || !Number.isFinite(feature.position) || !Number.isFinite(feature.intensity))) return false;

    const updatedRun: UploadedSignalRun = {
      ...existing[runIndex],
      ...(updates.extractedFeatures && { extractedFeatures: updates.extractedFeatures }),
      ...(updates.evidenceQuality && { evidenceQuality: updates.evidenceQuality }),
      // Store processing metadata in run (extend interface if needed)
      ...(updates.processingLog && { processingLog: updates.processingLog } as any),
      ...(updates.parameterSnapshot && { parameterSnapshot: updates.parameterSnapshot } as any),
      updatedAt: new Date().toISOString(),
    } as any;

    const storedRun = compactUploadedSignalRunForStorage(updatedRun);
    const next = [
      storedRun,
      ...existing.filter((item, idx) => idx !== runIndex),
    ];

    // Updating a scientific record must never evict another record to make space.
    const { ok } = safeSetRuns(UPLOADED_SIGNAL_RUNS_KEY, next, Number.MAX_SAFE_INTEGER, 0);
    if (ok) cacheCompleteUploadedRun({ ...updatedRun, featureCount: updatedRun.extractedFeatures.length });
    return ok;
  } catch (error) {
    console.error('Failed to update uploaded run:', error);
    return false;
  }
}

export function getUploadedRunById(runId: string): UploadedSignalRun | null {
  const runs = readUploadedSignalRuns();
  const run = runs.find((r) => r.id === runId) || null;
  if (!run) return null;

  return run;
}
