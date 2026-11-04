import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useOrganization } from '../../contexts/OrganizationContext';
import { restoreServerScientificRecords, usesServerScientificAuthority } from '../../services/api/scientificRecords';
import { listAllCanonicalDatasetRecords, getCanonicalDatasetRecord } from '../../utils/indexedDbStorage';
import { cacheCanonicalDataset } from '../../data/canonicalScientificCache';
import { useLocation } from 'react-router-dom';
import { restoreAuthoredRecords } from '../../services/api/authoredRecords';
import { cachedAuthoredRecord } from '../../data/authoredRecordCache';
import { useProjectContext } from '../../contexts/ProjectContext';
import { ProjectContextStatus } from './ProjectContextStatus';
import { api } from '../../services/api/client';

export async function verifyTechniqueDatasetProject(datasetId: string, projectId: string, organizationId: string, signal?: AbortSignal) {
  const dataset = await api.tenantRequest(`/api/v1/datasets/${encodeURIComponent(datasetId)}`, { organizationId, signal });
  if (dataset.id !== datasetId || dataset.projectId !== projectId) {
    throw new Error('Requested dataset does not belong to the selected project. Return to the Workspace Hub and select a dataset from that project.');
  }
}

/** A scientific view must not infer server authority from a leftover browser index. */
export function ScientificRecordBoundary({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { activeOrganizationId } = useOrganization();
  const server = usesServerScientificAuthority();
  const location = useLocation();
  const projectContext = useProjectContext();
  const catalogSurface = ['/dashboard', '/projects', '/workspace', '/workspace/analysis'].includes(location.pathname);
  const techniqueSurface = /^\/workspace\/(xrd|xps|ftir|raman)$/.test(location.pathname);
  const params = new URLSearchParams(location.search);
  const datasetId = params.get('upload') ?? params.get('datasetInstanceId') ?? params.get('dataset');
  const localDatasetId = params.get('upload') ?? params.get('uploadId') ?? params.get('uploadedRunId')
    ?? params.get('uploadedRun') ?? params.get('datasetInstanceId');
  const runId = params.get('canonicalRun');
  const localRunId = params.get('run') ?? params.get('runId') ?? runId;
  const authoredId = params.get('authored') ?? params.get('investigation') ?? params.get('entry');
  const key = server ? `${user?.userId ?? ''}:${activeOrganizationId ?? ''}:${techniqueSurface ? projectContext?.selectedProjectId ?? '' : ''}:${datasetId ?? ''}:${runId ?? ''}:${authoredId ?? ''}` : `demo:${localDatasetId ?? ''}:${localDatasetId ? localRunId ?? '' : ''}`;
  const [readyKey, setReadyKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (server && catalogSurface) return;
    if (server && techniqueSurface && projectContext?.status !== 'PROJECT_SELECTED') return;
    if (server && (!user?.userId || !activeOrganizationId)) return;
    const controller = new AbortController();
    setReadyKey('');
    setError(null);
    (async () => {
      try {
        if (server) {
          if (techniqueSurface && datasetId && projectContext?.selectedProjectId && activeOrganizationId) {
            await verifyTechniqueDatasetProject(datasetId, projectContext.selectedProjectId, activeOrganizationId, controller.signal);
          }
          await restoreAuthoredRecords(controller.signal);
          const selected = authoredId ? cachedAuthoredRecord(authoredId) : null;
          if (authoredId && !selected) throw new Error('Owned authored record is unavailable');
          const ref = selected?.sourceRefs[0];
          await restoreServerScientificRecords(controller.signal, ref?.datasetId ?? datasetId, ref?.runId ?? runId,
            techniqueSurface && !ref?.runId && !runId ? { sourceOnly: true } : undefined);
        }
        else {
          if (localDatasetId && !await getCanonicalDatasetRecord(localDatasetId, { fresh: true })) {
            throw new Error('Selected retained source is unavailable; no cached scientific result may replace it');
          }
          for (const record of await listAllCanonicalDatasetRecords()) {
            // The selected source was just verified from actual retained bytes.
            // Other catalog rows remain projections, not authorization to process.
            if (record.datasetInstanceId !== localDatasetId) cacheCanonicalDataset(record);
          }
        }
        if (!controller.signal.aborted) setReadyKey(key);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error && reason.message.startsWith('Requested dataset does not belong')
          ? reason.message : server
            ? 'Saved scientific records could not be loaded from the server. Your browser cache has not been used as a replacement. Retry loading or return to the Workspace Hub.'
            : 'Saved browser records could not be loaded. Check browser storage and retry. No replacement scientific data has been generated.');
      }
    })();
    return () => controller.abort();
  }, [key, server, attempt, catalogSurface, techniqueSurface, projectContext?.selectedProjectId]);
  // Authentication / organization selection owns signed-out and no-membership views.
  if (server && (!user?.userId || !activeOrganizationId)) return <>{children}</>;
  if (server && catalogSurface) return <>{children}</>;
  if (server && techniqueSurface && projectContext?.status !== 'PROJECT_SELECTED') return <main className="p-8"><ProjectContextStatus /><a href="/workspace">Return to Workspace Hub</a></main>;
  if (error) return <main role="alert" className="p-8"><p>{error}</p><button onClick={() => setAttempt((value) => value + 1)}>Retry loading records</button>{techniqueSurface && <a className="ml-4 underline" href={`/workspace?project=${encodeURIComponent(projectContext?.selectedProjectId ?? '')}`}>Return to Workspace Hub</a>}</main>;
  if (readyKey !== key) return <main role="status" className="p-8">Restoring scientific records…</main>;
  return <>{children}</>;
}
