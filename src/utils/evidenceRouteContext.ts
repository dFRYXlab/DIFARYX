import {
  getEffectiveWorkspaceMode,
  type EffectiveWorkspaceMode,
  type WorkspaceMode,
} from './workspaceMode';
import { buildEvidenceContextQuery, parseEvidenceContext } from './evidenceContext';
import {
  clearLastUploadedContext,
  readLastUploadedContext,
  saveLastUploadedContext,
} from './uploadedContextStore';
import { getUploadedRunById } from '../data/uploadedSignalRuns';
import { getAnalysisSession } from '../data/analysisSessions';

interface RouteAuthUserLike {
  provider?: string | null;
}

export type RouteEvidenceSourceMode =
  | 'user_uploaded'
  | 'google_drive_connected'
  | 'mixed'
  | 'demo_preloaded'
  | null;

export interface EvidenceRouteContext {
  source: string | null;
  sourceMode: RouteEvidenceSourceMode;
  sessionId: string | null;
  uploadedRunId: string | null;
  driveFileId: string | null;
  projectId: string | null;
  technique: string | null;
  isUploadedContext: boolean;
  isGoogleConnectedContext: boolean;
  isDemoExplicit: boolean;
  hasEvidenceContext: boolean;
  effectiveWorkspaceMode: EffectiveWorkspaceMode;
  isProjectMismatch?: boolean;
}

interface EvidenceRouteContextOptions {
  authUser?: RouteAuthUserLike | null;
  searchParams?: URLSearchParams | string | null;
  storedMode?: WorkspaceMode | null;
}

function normalizeSearchParams(searchParams?: URLSearchParams | string | null): URLSearchParams {
  if (searchParams instanceof URLSearchParams) return searchParams;
  if (typeof searchParams === 'string') return new URLSearchParams(searchParams);
  return new URLSearchParams();
}

function firstParam(params: URLSearchParams, names: string[]): string | null {
  for (const name of names) {
    const value = params.get(name);
    if (value) return value;
  }
  return null;
}

export function getEvidenceRouteContext({
  authUser,
  searchParams,
  storedMode,
}: EvidenceRouteContextOptions): EvidenceRouteContext {
  const params = normalizeSearchParams(searchParams);
  const canonicalContext = parseEvidenceContext(params);
  const rawSource = params.get('source');
  const sessionId = firstParam(params, ['sessionId', 'analysisId', 'session']);
  const uploadedRunId = firstParam(params, ['upload', 'uploadId', 'uploadedRunId', 'uploadedRun']);
  const driveFileId = firstParam(params, ['driveFileId', 'driveImportId']);
  const projectId = firstParam(params, ['project', 'project_id']);
  const technique = canonicalContext?.technique ?? params.get('technique');
  const isDemoExplicit = params.get('mode') === 'demo';

  // 1. Explicit project / source mismatch check (Requirement 1):
  // Explicit route upload/session is authoritative for source selection,
  // but project association must be validated against AnalysisSession.projectId.
  let isProjectMismatch = false;
  const explicitSession = sessionId ? getAnalysisSession(sessionId) : null;
  if (projectId && explicitSession?.projectId && explicitSession.projectId !== projectId) {
    isProjectMismatch = true;
  }

  // 2. Check if URL has explicit upload parameters:
  const urlHasExplicitUploadContext = Boolean(
    canonicalContext?.mode === 'uploaded' ||
      rawSource === 'user_uploaded' ||
      rawSource === 'uploaded-beta' ||
      rawSource === 'quick_analysis' ||
      sessionId ||
      uploadedRunId,
  );

  const urlHasDemoContext = Boolean(
    rawSource === 'demo_preloaded' ||
      params.get('mode') === 'demo',
  );

  let stored = !urlHasExplicitUploadContext && !urlHasDemoContext
    ? readLastUploadedContext()
    : null;

  // 3. Stale-Source Invalidation Rule & Project-Compatibility Check (Requirement 1 & 2):
  if (stored) {
    if (stored.uploadedRunId) {
      const storedRun = getUploadedRunById(stored.uploadedRunId);
      if (!storedRun) {
        // Missing uploaded run invalidates last-upload context immediately.
        // Never reconstruct source data from surviving session metadata.
        clearLastUploadedContext();
        stored = null;
      }
    }
  }

  if (stored) {
    const storedSession = stored.sessionId ? getAnalysisSession(stored.sessionId) : null;
    if (projectId) {
      // Named project route without explicit upload:
      // - session exists AND session.projectId === requested project -> may restore
      // - session.projectId differs -> reject
      // - session missing or project association unavailable -> do NOT restore into named project
      if (!storedSession || storedSession.projectId !== projectId) {
        stored = null;
      }
    } else {
      // Unattached Quick Analysis route (no project parameter in URL):
      // - may restore valid unattached context if session has no projectId
      // - if session belongs to a project, do NOT bleed into unattached workspace
      if (storedSession?.projectId) {
        stored = null;
      }
    }
  }

  const effectiveSessionId = sessionId ?? stored?.sessionId ?? null;
  const effectiveUploadedRunId = uploadedRunId ?? stored?.uploadedRunId ?? null;
  const effectiveTechnique = technique ?? stored?.technique ?? null;
  const effectiveSource = rawSource ?? (stored ? 'user_uploaded' : null);

  const isUploadedContext = Boolean(
    canonicalContext?.mode === 'uploaded' ||
      effectiveSource === 'user_uploaded' ||
      effectiveSource === 'uploaded-beta' ||
      effectiveSource === 'quick_analysis' ||
      effectiveSessionId ||
      effectiveUploadedRunId,
  );
  const isGoogleConnectedContext = Boolean(
    rawSource === 'google_drive_connected' ||
      rawSource === 'google-drive-connected' ||
      driveFileId,
  );

  const sourceMode: RouteEvidenceSourceMode = isUploadedContext
    ? 'user_uploaded'
    : isGoogleConnectedContext
      ? 'google_drive_connected'
      : rawSource === 'mixed'
        ? 'mixed'
        : isDemoExplicit
          ? 'demo_preloaded'
          : null;

  // Persist the context whenever we have valid uploaded IDs and the run actually exists
  if (isUploadedContext && effectiveSessionId && effectiveUploadedRunId) {
    const runExists = Boolean(getUploadedRunById(effectiveUploadedRunId));
    if (runExists && !isProjectMismatch) {
      saveLastUploadedContext({
        sessionId: effectiveSessionId,
        uploadedRunId: effectiveUploadedRunId,
        technique: effectiveTechnique ?? 'xrd',
      });
    }
  }

  return {
    source: isUploadedContext ? 'user_uploaded' : rawSource,
    sourceMode,
    sessionId: effectiveSessionId,
    uploadedRunId: effectiveUploadedRunId,
    driveFileId,
    projectId,
    technique: effectiveTechnique,
    isUploadedContext,
    isGoogleConnectedContext,
    isDemoExplicit,
    hasEvidenceContext: Boolean(isUploadedContext || isGoogleConnectedContext || rawSource === 'mixed'),
    effectiveWorkspaceMode: isUploadedContext || isGoogleConnectedContext
      ? 'user'
      : getEffectiveWorkspaceMode({ authUser, searchParams: params, storedMode }),
    isProjectMismatch,
  };
}

export function hasUploadedEvidenceContext(searchParams?: URLSearchParams | string | null): boolean {
  return getEvidenceRouteContext({ searchParams }).isUploadedContext;
}

export function buildEvidenceRouteSearch(context: EvidenceRouteContext): string {
  const result = context.uploadedRunId ? getUploadedRunById(context.uploadedRunId)?.canonicalResult : undefined;
  const canonicalSuffix = result ? `&canonicalRun=${encodeURIComponent(result.runId)}` : '';
  if (context.isUploadedContext && context.source === 'user_uploaded' && context.sessionId && context.uploadedRunId) {
    return buildEvidenceContextQuery({
      mode: 'uploaded',
      source: 'user_uploaded',
      sessionId: context.sessionId,
      uploadId: context.uploadedRunId,
      technique: context.technique ?? 'xrd',
      projectId: context.projectId ?? undefined,
    }) + canonicalSuffix;
  }

  const params = new URLSearchParams();
  if (context.isUploadedContext) params.set('source', 'user_uploaded');
  else if (context.source) params.set('source', context.source);
  if (context.sessionId) params.set('sessionId', context.sessionId);
  if (context.uploadedRunId) params.set('upload', context.uploadedRunId);
  if (context.technique) params.set('technique', context.technique);
  if (context.driveFileId) params.set('driveFileId', context.driveFileId);
  if (context.projectId) params.set('project', context.projectId);
  if (result) params.set('canonicalRun', result.runId);
  return params.toString();
}

export function appendEvidenceRouteSearch(path: string, context: EvidenceRouteContext): string {
  const query = buildEvidenceRouteSearch(context);
  if (!query) return path;
  return path.includes('?') ? `${path}&${query}` : `${path}?${query}`;
}
