import { setParameterOverrides } from './parameterStateManager';
import type { TechniqueWorkspaceId } from '../data/techniqueWorkspaceContent';
import { getDataset } from '../data/demoProjects';
import { XRD_DEMO_DATASETS } from '../data/xrdDemoDatasets';
import { getCanonicalDatasetRecord } from './indexedDbStorage';

export type CanonicalAvailabilityState = 'LOADING' | 'AVAILABLE' | 'UNAVAILABLE' | 'ERROR';

/**
 * Evaluates the truthful canonical availability state of a dataset:
 * 'AVAILABLE'   - canonical record exists in IndexedDB with availability AVAILABLE and valid non-null rawPoints (or valid demo)
 * 'UNAVAILABLE' - record is missing, has availability RAW_UNAVAILABLE, or rawPoints is null
 * 'ERROR'       - storage access failed or threw
 */
export async function getCanonicalAvailabilityState(
  uploadId?: string,
  source?: string
): Promise<CanonicalAvailabilityState> {
  if (!uploadId) return 'UNAVAILABLE';

  // Strict separation: when source is explicitly 'user_uploaded', NEVER check demo registry or demo datasets
  const isExplicitUserUpload = source === 'user_uploaded';

  if (!isExplicitUserUpload) {
    if (getDataset(uploadId) || XRD_DEMO_DATASETS.some((d) => d.id === uploadId)) {
      return 'AVAILABLE';
    }
  }

  // Authoritative check: User uploads MUST exist in IndexedDB and have AVAILABLE status with non-null rawPoints
  try {
    const record = await getCanonicalDatasetRecord(uploadId);
    if (!record) return 'UNAVAILABLE';
    if (record.availability !== 'AVAILABLE') return 'UNAVAILABLE';
    if (record.rawPoints === null || !Array.isArray(record.rawPoints)) return 'UNAVAILABLE';
    return 'AVAILABLE';
  } catch {
    // Truthful error handling: If IDB throws or is inaccessible, report ERROR state
    return 'ERROR';
  }
}

/**
 * Check whether a dataset is available for scientific reproduction.
 * For user uploads, IndexedDB is the authoritative canonical storage.
 * LocalStorage / secondary metadata indices NEVER represent canonical availability.
 */
export async function isUploadedDatasetAvailable(uploadId?: string, source?: string): Promise<boolean> {
  const state = await getCanonicalAvailabilityState(uploadId, source);
  return state === 'AVAILABLE';
}

function isHeadlessAutomation(): boolean {
  if (typeof window === 'undefined') return true;
  return Boolean(
    window.navigator?.webdriver ||
    (window as any).__DIFARYX_AUTOMATION__ ||
    (window as any).__PUPPETEER__ ||
    (window as any).__PLAYWRIGHT__ ||
    window.localStorage?.getItem('DIFARYX_AUTOMATION') === 'true'
  );
}

function showAlert(message: string): void {
  if (isHeadlessAutomation()) {
    console.warn(`[reproduceAnalysis:Alert] ${message}`);
    return;
  }
  if (typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(message);
  } else if (typeof alert === 'function') {
    alert(message);
  }
}

function showConfirm(message: string): boolean {
  if (isHeadlessAutomation()) {
    console.info(`[reproduceAnalysis:Confirm] Auto-approving dialog in headless automation: ${message.split('\n')[0]}`);
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    return window.confirm(message);
  } else if (typeof confirm === 'function') {
    return confirm(message);
  }
  return true;
}

export async function reproduceAnalysis(
  projectId: string,
  workspaceParameters: Record<string, any>,
  technique: TechniqueWorkspaceId,
  sessionId?: string,
  uploadId?: string,
  source?: string
): Promise<boolean> {
  // 1. Validate technique support
  const validTechniques: string[] = ['xrd', 'xps', 'ftir', 'raman'];
  const techLower = (technique || '').toLowerCase();
  
  if (!validTechniques.includes(techLower)) {
    showAlert(
      `DIFARYX Analysis Reproduction Error\n` +
      `------------------------------------\n` +
      `Error: Unsupported technique "${technique || 'unknown'}".\n\n` +
      `Recovery Guidance:\n` +
      `Only XRD, XPS, FTIR, and Raman workflows support parameter-level reproduction. ` +
      `Please select a notebook entry or report associated with one of these supported techniques.`
    );
    return false;
  }

  // 2. Validate project context
  if (!projectId) {
    showAlert(
      `DIFARYX Analysis Reproduction Error\n` +
      `------------------------------------\n` +
      `Error: Project identifier is missing.\n\n` +
      `Recovery Guidance:\n` +
      `Reproduction requires an active, registered project context. ` +
      `Please navigate back to the Dashboard, select your project, and re-trigger reproduction.`
    );
    return false;
  }

  // 3. DATA-R1B-4: Truthful missing/deleted source validation.
  // Enforce strict separation between demo and user-uploaded sources:
  // If source is 'user_uploaded' (or uploadId is not in demo registry), verify canonical IndexedDB authority.
  const isDemo = uploadId && source !== 'user_uploaded'
    ? Boolean(getDataset(uploadId) || XRD_DEMO_DATASETS.some((d) => d.id === uploadId))
    : false;
  const isUpload = uploadId ? !isDemo : false;

  if (isUpload && uploadId) {
    let datasetAvailable = false;
    try {
      datasetAvailable = await isUploadedDatasetAvailable(uploadId, 'user_uploaded');
    } catch {
      datasetAvailable = false;
    }

    if (!datasetAvailable) {
      showAlert(
        `DIFARYX Analysis Reproduction Blocked\n` +
        `------------------------------------\n` +
        `Error: The canonical raw dataset (ID: ${uploadId}) was deleted or is unavailable in local browser storage.\n\n` +
        `Scientific reproduction is blocked until the genuine raw source is restored.\n` +
        `Historical notebook derived evidence remains preserved for auditability.`
      );
      return false;
    }
  }

  // 4. Check for missing parameters (warn but allow default recovery)
  const isParamsEmpty = !workspaceParameters || Object.keys(workspaceParameters).length === 0;
  if (isParamsEmpty) {
    const proceed = showConfirm(
      `DIFARYX Reproduction Warning\n` +
      `----------------------------\n` +
      `Warning: No parameter snapshots were recorded in this notebook entry.\n\n` +
      `Recovery Guidance:\n` +
      `The workspace will load, but will fall back to using default instrument settings for ${technique.toUpperCase()}.\n\n` +
      `Do you wish to proceed with default parameters?`
    );
    if (!proceed) return false;
  }

  // Extract technique-specific parameters if they are nested under technique keys
  let flatParams: Record<string, any> = {};
  if (workspaceParameters && typeof workspaceParameters === 'object') {
    const techKey = technique.toLowerCase();
    const techUpper = technique.toUpperCase();
    if (workspaceParameters[techKey] && typeof workspaceParameters[techKey] === 'object') {
      flatParams = workspaceParameters[techKey];
    } else if (workspaceParameters[techUpper] && typeof workspaceParameters[techUpper] === 'object') {
      flatParams = workspaceParameters[techUpper];
    } else {
      // Fallback: assume it is flat
      flatParams = workspaceParameters;
    }
  }

  // Ensure parameter values are mapped and parsed correctly
  const overridesToSet: Record<string, any> = {};
  Object.entries(flatParams).forEach(([key, val]) => {
    // If the value is a string representation of a number, convert it
    if (typeof val === 'string' && val !== '') {
      if (val === 'true') {
        overridesToSet[key] = true;
      } else if (val === 'false') {
        overridesToSet[key] = false;
      } else {
        const num = Number(val);
        if (!isNaN(num)) {
          overridesToSet[key] = num;
        } else {
          overridesToSet[key] = val;
        }
      }
    } else {
      overridesToSet[key] = val;
    }
  });

  // DATA-R1B-4: Restore the overrides into localStorage scoped to datasetId (when present and an upload)
  // For demo projects, scopes to projectId + technique as before.
  const effectiveDatasetId = isUpload ? uploadId : undefined;
  setParameterOverrides(projectId || 'standalone', technique, overridesToSet, 'workspace', effectiveDatasetId);

  // Build the target route URL, preserving datasetInstanceId and source=user_uploaded
  let targetUrl = `/workspace/${technique}?project=${projectId || 'standalone'}&reproduce=true`;
  if (sessionId) {
    targetUrl += `&sessionId=${sessionId}`;
  }
  if (isUpload && uploadId) {
    targetUrl += `&upload=${uploadId}&source=user_uploaded`;
  } else if (isDemo && uploadId) {
    targetUrl += `&dataset=${uploadId}`;
  }

  // Redirect to target workspace (triggers hard reload to refresh state cleanly)
  if (typeof window !== 'undefined' && window.location) {
    window.location.href = targetUrl;
  }
  return true;
}
