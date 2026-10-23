import { useState, useEffect, useRef, useCallback } from 'react';
import { listProjects, createProject, updateProject, type ProjectCreatePayload, type ProjectUpdatePayload } from '../services/api/projects';
import type { ProjectResponse, ApiError } from '../services/api/types';
import { createProjectReliably } from '../services/projectCreation';

export function useWorkspaceProjects(activeOrganizationId: string | null, refreshKey = '') {
  const [projects, setProjects] = useState<ProjectResponse[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(activeOrganizationId));
  const [loadedOrganization, setLoadedOrganization] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const [isCreatePending, setIsCreatePending] = useState<boolean>(false);
  const [isUpdatePending, setIsUpdatePending] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const generationRef = useRef<number>(0);

  const loadProjects = useCallback(async () => {
    const currentGen = ++generationRef.current;
    abortControllerRef.current?.abort();
    setProjects([]);
    setLoadedOrganization(null);
    const mode = import.meta.env.VITE_WORKSPACE_DATA_MODE;
    if (mode !== 'server' || !activeOrganizationId) {
      setProjects([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const all: ProjectResponse[] = [];
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        const res = await listProjects(activeOrganizationId, { limit: 100, cursor }, controller.signal);
        if (res.projects.some(project => project.organizationId !== activeOrganizationId)) throw new Error('Project organization mismatch');
        all.push(...res.projects);
        cursor = res.nextCursor ?? undefined;
        if (cursor && seen.has(cursor)) throw new Error('Project catalog cursor repeated');
        if (cursor) seen.add(cursor);
      } while (cursor);
      
      if (currentGen !== generationRef.current) return;

      setProjects(all);
      setLoadedOrganization(activeOrganizationId);
      setRevision(value => value + 1);
      setIsLoading(false);
    } catch (err: any) {
      if (currentGen !== generationRef.current) return;
      if (err.name === 'AbortError') return;

      setError(err);
      setIsLoading(false);
    }
  }, [activeOrganizationId]);

  useEffect(() => {
    loadProjects();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [loadProjects, refreshKey]);

  const handleCreateProject = useCallback(async (payload: ProjectCreatePayload) => {
    if (!activeOrganizationId) {
      throw new Error('No active organization selected');
    }
    setIsCreatePending(true);
    const generation = generationRef.current;
    try {
      const newProj = await createProjectReliably(activeOrganizationId, payload);
      if (generation !== generationRef.current) throw new Error('Project context changed during creation; reload its organization');
      setProjects((prev) => [newProj, ...prev.filter(project => project.id !== newProj.id)]);
      setIsCreatePending(false);
      return newProj;
    } catch (err: any) {
      setIsCreatePending(false);
      throw err;
    }
  }, [activeOrganizationId]);

  const handleUpdateProject = useCallback(async (projectId: string, payload: ProjectUpdatePayload) => {
    if (!activeOrganizationId) {
      throw new Error('No active organization selected');
    }
    setIsUpdatePending(true);
    const generation = generationRef.current;
    try {
      const updated = await updateProject(activeOrganizationId, projectId, payload);
      if (generation !== generationRef.current) throw new Error('Project context changed during update; reload its organization');
      setProjects((prev) => prev.map((p) => p.id === projectId ? updated : p));
      setIsUpdatePending(false);
      return updated;
    } catch (err: any) {
      setIsUpdatePending(false);
      throw err;
    }
  }, [activeOrganizationId]);

  return {
    projects: loadedOrganization === activeOrganizationId ? projects : [],
    isLoading: isLoading || Boolean(activeOrganizationId && loadedOrganization !== activeOrganizationId && !error),
    error,
    isCreatePending,
    isUpdatePending,
    retry: loadProjects,
    createProject: handleCreateProject,
    updateProject: handleUpdateProject,
    revision,
  };
}
export default useWorkspaceProjects;
