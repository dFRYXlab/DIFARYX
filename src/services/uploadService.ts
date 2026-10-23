import { isRealBackendEnabled } from '../utils/featureToggle';
import {
  createUploadedSignalRun,
  parseUploadedSignalText,
  mapUploadedSignalColumns,
  AXIS_DEFAULTS_BY_TECHNIQUE,
  checkTechniqueCompatibility,
  type UploadedSignalRun,
  type Technique
} from '../data/uploadedSignalRuns';
import { computeSha256FromBlob } from '../utils/cryptoSha256';

export function assertUploadActive(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('File intake cancelled. Any server acknowledgement must be reconciled before retry.', 'AbortError');
}

/** Abort stops waiting for a read; it never converts cancellation into local fallback. */
async function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  assertUploadActive(signal);
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new DOMException('File intake cancelled', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

// Base URL defaults to http://localhost:8000
const DEFAULT_BASE_URL = 'http://localhost:8000';

function getBackendBaseUrl(): string {
  return import.meta.env.VITE_XRD_API_URL || import.meta.env.VITE_XRD_BACKEND_URL || DEFAULT_BASE_URL;
}

export function normalizeUploadTechnique(technique: string): Technique {
  const upperTech = technique.toUpperCase();
  if (upperTech === 'RAMAN') return 'Raman';
  if (upperTech === 'XRD' || upperTech === 'XPS' || upperTech === 'FTIR') return upperTech;
  return 'Unknown';
}

/**
 * Structured error indicating that the session upload quota has been exceeded (HTTP 429).
 */
export class SessionUploadQuotaError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    message: string = 'Anonymous session upload limit of 5 files reached. Please refresh or create a new session.',
    status: number = 429,
    code: string = 'SESSION_UPLOAD_QUOTA_EXCEEDED',
    details?: unknown
  ) {
    super(message);
    this.name = 'SessionUploadQuotaError';
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isSessionUploadQuotaError(error: unknown): error is SessionUploadQuotaError {
  return (
    error instanceof SessionUploadQuotaError ||
    ((error as any)?.status === 429 && (error as any)?.code === 'SESSION_UPLOAD_QUOTA_EXCEEDED') ||
    (error as any)?.name === 'SessionUploadQuotaError'
  );
}

/**
 * Helper to read a file as text in the browser.
 */
export async function readSignalFileText(file: File, signal?: AbortSignal): Promise<string> {
  assertUploadActive(signal);
  if (typeof file.arrayBuffer === 'function') {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(await abortable(file.arrayBuffer(), signal)); }
    catch (error) { assertUploadActive(signal); throw new Error('The source could not be read as UTF-8 text. Export a UTF-8 CSV, TXT, XY or DAT file.'); }
  }
  if (typeof file.text === 'function') {
    return abortable(file.text(), signal);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => { reader.abort(); reject(new DOMException('File intake cancelled', 'AbortError')); };
    const cleanup = () => signal?.removeEventListener('abort', abort);
    signal?.addEventListener('abort', abort, { once: true });
    reader.onload = () => {
      cleanup();
      try { assertUploadActive(signal); resolve(new TextDecoder('utf-8', { fatal: true }).decode(reader.result as ArrayBuffer)); }
      catch (error) { reject(error); }
    };
    reader.onerror = () => { cleanup(); reject(reader.error); };
    reader.onabort = () => { cleanup(); reject(new DOMException('File intake cancelled', 'AbortError')); };
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Standard client-side fallback parsing when backend is offline or disabled.
 */
export async function parseSignalFile(file: File, requestedTechnique?: string, signal?: AbortSignal) {
  const text = await readSignalFileText(file, signal);
  assertUploadActive(signal);
  const parsed = parseUploadedSignalText(file.name, text);
  
  if (!parsed.ok) {
    throw new Error((parsed as any).error || 'Failed to parse file content locally.');
  }

  const cleanTechnique = requestedTechnique
    ? normalizeUploadTechnique(requestedTechnique)
    : parsed.suggestedTechnique;
  if (cleanTechnique === 'Unknown') {
    throw new Error('DIFARYX could not determine the technique from this file. Add a technique label in the filename or include an axis header such as 2theta, binding energy, wavenumber, or Raman shift.');
  }

  const axisDefaults = AXIS_DEFAULTS_BY_TECHNIQUE[cleanTechnique] || AXIS_DEFAULTS_BY_TECHNIQUE.Unknown;
  const mappedPoints = (parsed as any).points && (parsed as any).points.length > 0
    ? (parsed as any).points
    : mapUploadedSignalColumns(parsed as any, 1, 2);

  const compat = checkTechniqueCompatibility(mappedPoints, cleanTechnique, parsed.suggestedTechnique);
  if (!compat.compatible) {
    throw new Error(compat.message);
  }

  return { parsed, points: mappedPoints, technique: cleanTechnique, axisDefaults };
}

function localParsedRun(file: File, source: Awaited<ReturnType<typeof parseSignalFile>>, sha256: string): UploadedSignalRun {
  const { parsed, points, technique, axisDefaults } = source;
  const run = createUploadedSignalRun({
    fileName: parsed.fileName,
    technique,
    sampleIdentity: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
    xAxisLabel: axisDefaults.xAxisLabel,
    yAxisLabel: axisDefaults.yAxisLabel,
    referenceScope: 'Upload-derived evidence; validation checks pending',
    points,
  });

  return { ...run, points, datasetSha256: sha256, parserExecution: { origin: 'local', message: 'LOCAL PARSE SUCCESS — parsed locally; source is not saved yet. Scientific validation has not run.' } };
}

/**
 * Upload raw data file to FastAPI backend with HttpOnly session support or fallback to local parsing.
 * 
 * Endpoint: POST /api/v1/analysis/upload (multipart/form-data)
 */
export type UploadStage = 'READING' | 'PARSING' | 'UPLOADING' | 'FINALIZING' | 'SAVED' | 'FAILED' | 'CANCELLED' | 'COMPLETION_UNKNOWN';
export type UploadProgress = (stage: UploadStage, acknowledgedRun?: UploadedSignalRun) => void;
export async function uploadRawData(file: File, requestedTechnique?: string, onProgress?: UploadProgress, signal?: AbortSignal): Promise<UploadedSignalRun> {
  onProgress?.('READING');
  // Read/validate real bytes even when the optional parser executes on the backend.
  const source = await parseSignalFile(file, requestedTechnique, signal);
  const sourceSha256 = await abortable(computeSha256FromBlob(file), signal);
  onProgress?.('PARSING');
  // If feature toggle is off, run local fallback immediately
  if (!isRealBackendEnabled()) {
    return localParsedRun(file, source, sourceSha256);
  }

  const baseUrl = getBackendBaseUrl();
  const url = `${baseUrl}/api/v1/analysis/upload`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    console.info(`[upload-service] Attempting real backend upload to ${url}`);
    
    const formData = new FormData();
    formData.append('file', file);
    formData.append('technique', source.technique.toLowerCase());

    const response = await fetch(url, {
      method: 'POST',
      body: formData,
      credentials: 'include',
      signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
    });

    if (response.status === 429) {
      let errorMessage = 'Anonymous session upload limit of 5 files reached. Please refresh or create a new session.';
      let errorCode = 'SESSION_UPLOAD_QUOTA_EXCEEDED';
      let errorDetails: unknown = undefined;

      try {
        const errorData = await abortable(response.json(), signal ? AbortSignal.any([signal, controller.signal]) : controller.signal);
        if (errorData?.detail) {
          if (typeof errorData.detail === 'object' && errorData.detail !== null) {
            errorMessage = errorData.detail.message || errorMessage;
            errorCode = errorData.detail.errorCode || errorCode;
            errorDetails = errorData.detail.details;
          } else if (typeof errorData.detail === 'string') {
            errorMessage = errorData.detail;
          }
        } else if (typeof errorData?.message === 'string') {
          errorMessage = errorData.message;
        }
      } catch {
        // Body parsing failed or not JSON; use default error message
      }
      assertUploadActive(signal);
      throw new SessionUploadQuotaError(errorMessage, 429, errorCode, errorDetails);
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: Failed to process raw file on the server.`);
    }

    const data = await abortable(response.json(), signal ? AbortSignal.any([signal, controller.signal]) : controller.signal);
    assertUploadActive(signal);

    // Map backend response back to our frontend's UploadedSignalRun shape.
    let points = data.points || [];
    if (Array.isArray(data.x) && Array.isArray(data.y)) {
      points = data.x.map((xVal: number, idx: number) => ({ x: xVal, y: data.y[idx] }));
    }
    if (!Array.isArray(points) || points.length !== source.points.length || points.some((point: { x: number; y: number }, index: number) =>
      point?.x !== source.points[index].x || point?.y !== source.points[index].y ||
      !Number.isFinite(point?.x) || !Number.isFinite(point?.y))) {
      throw new Error('The backend parser did not preserve the validated source coordinates and order.');
    }

    const inferredTechnique = source.parsed.suggestedTechnique;
    const cleanTechnique = source.technique;
    const axisDefaults = AXIS_DEFAULTS_BY_TECHNIQUE[cleanTechnique] || AXIS_DEFAULTS_BY_TECHNIQUE.Unknown;

    const compat = checkTechniqueCompatibility(points, cleanTechnique, inferredTechnique);
    if (!compat.compatible) {
      throw new Error(compat.message);
    }

    const backendSha = data.datasetSha256 || data.metadata?.datasetSha256;
    if (backendSha && backendSha !== sourceSha256) throw new Error('Backend source checksum mismatch');
    if (data.technique && normalizeUploadTechnique(data.technique) !== source.technique) throw new Error('Backend technique mismatch');

    const run = createUploadedSignalRun({
      fileName: file.name,
      technique: cleanTechnique,
      sampleIdentity: data.sampleIdentity || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
      xAxisLabel: data.xAxisLabel || axisDefaults.xAxisLabel,
      yAxisLabel: data.yAxisLabel || axisDefaults.yAxisLabel,
      referenceScope: 'Backend file parsing; scientific validation has not run',
      points: points,
      datasetSha256: sourceSha256,
    });

    return { ...run, points: source.points, parserExecution: { origin: 'backend', message: 'BACKEND SUCCESS — backend coordinates match supplied bytes; source is not durably saved by parsing. Scientific validation has not run.' } };
  } catch (error) {
    assertUploadActive(signal);
    if (isSessionUploadQuotaError(error)) {
      throw error;
    }
    console.warn('[upload-service] Real backend upload failed or timed out. Falling back to local parser.', error);
    // Offline / Network Error / Timeout fallback
    const run = localParsedRun(file, source, sourceSha256);
    return { ...run, parserExecution: { origin: 'local_fallback', message:
      `BACKEND FAILED — LOCAL FALLBACK USED. Backend parsing failed or timed out: ${error instanceof Error ? error.message : 'unavailable'}. Validated supplied bytes parsed locally; no backend success or durable save is claimed.` } };
  } finally {
    clearTimeout(timeoutId);
  }
}
