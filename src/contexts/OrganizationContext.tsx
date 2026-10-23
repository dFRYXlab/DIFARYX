import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { getOrganizations } from '../services/api/organizations';
import type { OrganizationResponse, ApiError } from '../services/api/types';
import { useAuth } from './AuthContext';
import { tokenProvider } from '../services/api/tokenProvider';
import { userIdForOrganization } from '../services/api/webSession';
import { setRecordScope, scopedRecordKey } from '../utils/recordNamespace';
import { rememberOrganizationSelection } from './organizationSelectionStorage';

export interface OrganizationContextType {
  organizations: OrganizationResponse[];
  activeOrganizationId: string | null;
  status: 'idle' | 'loading' | 'selection_required' | 'ready' | 'error';
  error: ApiError | null;
  setActiveOrganizationId: (id: string | null) => void;
  refresh: () => Promise<void>;
}

const OrganizationContext = createContext<OrganizationContextType | undefined>(undefined);

const ORG_STORAGE_KEY = 'difaryx-active-organization-id:v1';

export function OrganizationProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, status: authStatus } = useAuth();
  const [organizations, setOrganizations] = useState<OrganizationResponse[]>([]);
  const [activeOrganizationId, setActiveOrgState] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'selection_required' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<ApiError | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const generationRef = useRef<number>(0);

  const loadOrganizations = useCallback(async () => {
    const mode = import.meta.env.VITE_WORKSPACE_DATA_MODE;
    if (mode !== 'server') {
      setStatus('idle');
      return;
    }

    if (!isAuthenticated) {
      generationRef.current++;
      abortControllerRef.current?.abort();
      setStatus('idle');
      setOrganizations([]);
      setActiveOrgState(null);
      return;
    }

    setStatus('loading');
    setError(null);

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const currentGen = ++generationRef.current;

    try {
      const list = await getOrganizations(controller.signal);

      if (currentGen !== generationRef.current) return;

      setOrganizations(list);

      if (list.length === 0) {
        setStatus('selection_required');
        setActiveOrgState(null);
        localStorage.removeItem(ORG_STORAGE_KEY);
        return;
      }

      const savedId = localStorage.getItem(scopedRecordKey(ORG_STORAGE_KEY));
      const isSavedValid = savedId ? list.some((o) => o.id === savedId) : false;

      if (list.length === 1) {
        const autoId = list[0].id;
        const userId = userIdForOrganization(autoId);
        if (userId) setRecordScope({ userId, organizationId: autoId });
        setActiveOrgState(autoId);
        rememberOrganizationSelection(list.map(org => org.id), autoId);
        setStatus('ready');
      } else if (isSavedValid && savedId) {
        const userId = userIdForOrganization(savedId);
        if (userId) setRecordScope({ userId, organizationId: savedId });
        setActiveOrgState(savedId);
        rememberOrganizationSelection(list.map(org => org.id), savedId);
        setStatus('ready');
      } else {
        setActiveOrgState(null);
        localStorage.removeItem(ORG_STORAGE_KEY);
        setStatus('selection_required');
      }
    } catch (err: any) {
      if (currentGen !== generationRef.current) return;
      if (err.name === 'AbortError') return;

      setError(err);
      setStatus('error');
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (authStatus === 'authenticated' || authStatus === 'guest') {
      loadOrganizations();
    } else if (authStatus === 'unauthenticated') {
      generationRef.current++;
      abortControllerRef.current?.abort();
      setOrganizations([]);
      setActiveOrgState(null);
      setStatus('idle');
      setError(null);
      localStorage.removeItem(ORG_STORAGE_KEY);
    }
  }, [authStatus, loadOrganizations]);

  useEffect(() => {
    if (tokenProvider.subscribe) {
      const unsubscribe = tokenProvider.subscribe(() => {
        loadOrganizations();
      });
      return unsubscribe;
    }
  }, [loadOrganizations]);

  const setActiveOrganizationId = useCallback((id: string | null) => {
    if (id) {
      const userId = userIdForOrganization(id);
      if (!userId || !organizations.some(o => o.id === id)) return;
      setRecordScope({ userId, organizationId: id });
      setActiveOrgState(id);
      rememberOrganizationSelection(organizations.map(org => org.id), id);
      setStatus('ready');
    } else {
      setActiveOrgState(null);
      rememberOrganizationSelection(organizations.map(org => org.id), null);
      setStatus('selection_required');
    }
  }, [organizations]);

  const value = React.useMemo(() => ({
    organizations,
    activeOrganizationId,
    status,
    error,
    setActiveOrganizationId,
    refresh: loadOrganizations,
  }), [organizations, activeOrganizationId, status, error, setActiveOrganizationId, loadOrganizations]);

  return (
    <OrganizationContext.Provider value={value}>
      {children}
    </OrganizationContext.Provider>
  );
}

export function useOrganization() {
  const context = useContext(OrganizationContext);
  if (context === undefined) {
    throw new Error('useOrganization must be used within an OrganizationProvider');
  }
  return context;
}
