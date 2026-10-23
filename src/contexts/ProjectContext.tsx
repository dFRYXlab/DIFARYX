import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { useOrganization } from './OrganizationContext';
import { useWorkspaceProjects } from '../hooks/useWorkspaceProjects';
import { api } from '../services/api/client';
import { cacheServerProject, cacheServerDatasetMetadata } from '../data/canonicalScientificCache';
import { serverProjectProjection } from '../services/api/scientificRecords';
import { projectSelectionKey, resolveProjectContext, type ProjectDatasetState } from './projectContextModel';

function readSelection(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
function writeSelection(key: string, id: string | null) { try { if (id) localStorage.setItem(key, id); else localStorage.removeItem(key); } catch { /* URL and authorized runtime context remain usable. */ } }

export function ProjectContextProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const organization = useOrganization();
  const server = import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server';
  const orgId = server && organization.status === 'ready' ? organization.activeOrganizationId : null;
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const catalog = useWorkspaceProjects(orgId, location.pathname);
  const storageKey = user?.userId && orgId ? projectSelectionKey(user.userId, orgId) : '';
  const [selection, setSelection] = useState<{ key: string; id: string | null }>({ key: '', id: null });
  const [stale, setStale] = useState(false);
  const requestedId = params.get('project');
  const selectedId = requestedId ?? (selection.key === storageKey ? selection.id : storageKey ? readSelection(storageKey) : null);
  const loading = server && (!orgId || catalog.isLoading);
  const error = organization.error ?? catalog.error;
  const resolved = resolveProjectContext(catalog.projects, selectedId, loading && !error, Boolean(error));
  const selectedProject = resolved.selectedProject;
  const status = stale && !selectedProject && !loading && !error ? 'STALE_SELECTION' as const : resolved.status;

  useEffect(() => {
    if (!server || !storageKey || loading || error) return;
    catalog.projects.forEach(project => cacheServerProject(serverProjectProjection(project)));
    if (resolved.status === 'STALE_SELECTION') {
      setSelection({ key: storageKey, id: null });
      writeSelection(storageKey, null);
      setStale(true);
      const next = new URLSearchParams(params);
      for (const key of ['project', 'upload', 'dataset', 'datasetInstanceId', 'canonicalRun', 'sessionId', 'source']) next.delete(key);
      setParams(next, { replace: true });
    } else if (selectedProject) {
      setSelection({ key: storageKey, id: selectedProject.id });
      writeSelection(storageKey, selectedProject.id);
      setStale(false);
    }
  }, [server, storageKey, loading, error, catalog.projects, selectedProject?.id, resolved.status, requestedId]);

  function selectProject(id: string | null) {
    if (loading || error || (id && !catalog.projects.some(project => project.id === id))) return false;
    setSelection({ key: storageKey, id });
    writeSelection(storageKey, id);
    setStale(false);
    const next = new URLSearchParams(params);
    for (const key of ['upload', 'dataset', 'datasetInstanceId', 'canonicalRun', 'sessionId', 'source']) next.delete(key);
    if (id) next.set('project', id); else next.delete('project');
    setParams(next);
    return true;
  }
  function switchOrganization(id: string) {
    setSelection({ key: '', id: null }); setStale(false);
    const next = new URLSearchParams(params);
    for (const key of ['project', 'upload', 'dataset', 'datasetInstanceId', 'canonicalRun', 'sessionId', 'source']) next.delete(key);
    setParams(next, { replace: true });
    organization.setActiveOrganizationId(id);
  }

  const scienceKey = selectedProject && orgId ? `${orgId}:${selectedProject.id}:${location.pathname}:${catalog.revision}` : '';
  const [science, setScience] = useState<{ key: string; datasets: ProjectDatasetState[]; error: string | null }>({ key: '', datasets: [], error: null });
  const [scienceRetry, setScienceRetry] = useState(0);
  useEffect(() => {
    if (!scienceKey || !selectedProject || !orgId) return;
    const controller = new AbortController();
    setScience({ key: '', datasets: [], error: null });
    (async () => {
      try {
        const datasets: ProjectDatasetState[] = [];
        let cursor: string | null = null;
        do {
          const page = await api.tenantRequest(`/api/v1/datasets?project_id=${encodeURIComponent(selectedProject.id)}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { organizationId: orgId, signal: controller.signal });
          if (!Array.isArray(page.items)) throw new Error('Invalid dataset catalog');
          for (const dataset of page.items) {
            if (dataset.projectId !== selectedProject.id) throw new Error('Dataset project identity mismatch');
            const item: ProjectDatasetState = { ...dataset };
            if (['pending_validation', 'validating', 'valid'].includes(item.datasetStatus)) {
              const results = await api.tenantRequest(`/api/v1/datasets/${item.id}/processing-results`, { organizationId: orgId, signal: controller.signal });
              if (!Array.isArray(results.items)) throw new Error('Invalid result catalog');
              const latest = results.items[0];
              if (latest?.runId && latest.metadata?.resultId) item.result = { runId: latest.runId, resultId: latest.metadata.resultId,
                featureCount: Number.isInteger(latest.metadata.featureCount) ? latest.metadata.featureCount : undefined };
            }
            datasets.push(item);
          }
          cursor = page.nextCursor ?? null;
        } while (cursor);
        if (controller.signal.aborted) return;
        datasets.forEach(cacheServerDatasetMetadata);
        setScience({ key: scienceKey, datasets, error: null });
      } catch (reason) {
        if (!controller.signal.aborted) setScience({ key: scienceKey, datasets: [], error: reason instanceof Error ? reason.message : 'Scientific state could not be loaded' });
      }
    })();
    return () => controller.abort();
  }, [scienceKey, scienceRetry]);
  const value = { ...catalog, server, status, selectedProject, selectedProjectId: selectedProject?.id ?? null,
    createProject: async (payload: Parameters<typeof catalog.createProject>[0]) => {
      const created = await catalog.createProject(payload);
      setSelection({ key: storageKey, id: created.id });
      writeSelection(storageKey, created.id);
      setStale(false);
      const next = new URLSearchParams(params); next.set('project', created.id);
      setParams(next);
      return created;
    },
    selectProject, switchOrganization, organization, error,
    datasets: science.key === scienceKey && selectedProject ? science.datasets : [],
    scienceLoading: Boolean(scienceKey) && science.key !== scienceKey,
    scienceError: science.key === scienceKey ? science.error : null,
    retryScience: () => setScienceRetry(value => value + 1),
  };
  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

type ProjectContextValue = ReturnType<typeof useWorkspaceProjects> & {
  server: boolean; status: import('./projectContextModel').ProjectContextState;
  selectedProject: import('../services/api/types').ProjectResponse | null; selectedProjectId: string | null;
  selectProject: (id: string | null) => boolean; switchOrganization: (id: string) => void;
  organization: ReturnType<typeof useOrganization>; datasets: ProjectDatasetState[]; scienceLoading: boolean;
  scienceError: string | null; retryScience: () => void;
};
const ProjectContext = createContext<ProjectContextValue | null>(null);
export function useProjectContext() { return useContext(ProjectContext); }
