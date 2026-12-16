import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearWorkspaceMode,
  getEffectiveWorkspaceMode,
  getStoredWorkspaceMode,
  setWorkspaceMode,
} from '../workspaceMode';

describe('workspace mode selection', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    clearWorkspaceMode();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    clearWorkspaceMode();
  });

  it('resolves explicit demo URLs to demo_explicit in a demo build', () => {
    expect(getEffectiveWorkspaceMode({ searchParams: 'mode=demo' })).toBe('demo_explicit');
  });

  it('resolves an explicit mode=user URL to the user presentation (existing route contract)', () => {
    expect(getEffectiveWorkspaceMode({ searchParams: 'mode=user', authUser: { provider: 'guest' } })).toBe('user');
  });

  it('never resolves a persisted user mode in a demo build without server authority', () => {
    // A stale persisted `user` selection (e.g. written by an earlier `mode=user`
    // visit) must not label a demo build as User Workspace while every write
    // stays refused by the read-only Demo Showcase boundary.
    localStorage.setItem('difaryx-workspace-mode:v1', 'user');
    localStorage.setItem('difaryx-workspace-mode-explicit:v1', 'true');
    expect(getEffectiveWorkspaceMode({ authUser: { provider: 'guest' }, storedMode: getStoredWorkspaceMode() })).toBe('demo');
    expect(getEffectiveWorkspaceMode({ storedMode: 'user' })).toBe('demo');
  });

  it('still honors an explicitly stored user mode for server authority', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    expect(getEffectiveWorkspaceMode({ searchParams: 'mode=demo', authUser: { provider: 'google' } })).toBe('user');
    expect(getEffectiveWorkspaceMode({ searchParams: 'mode=user', authUser: { provider: 'google' } })).toBe('user');
    expect(getEffectiveWorkspaceMode({ storedMode: 'user' })).toBe('user');
  });
});
