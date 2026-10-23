import { describe, expect, it } from 'vitest';
import { resolveRuntimeConfigFromEnv } from '../runtimeConfig';
import { readFileSync } from 'node:fs';

describe('production workspace configuration gate', () => {
  it('rejects omitted and unsupported production modes', () => {
    for (const mode of [undefined, '', 'invalid']) {
      const result = resolveRuntimeConfigFromEnv({ VITE_WORKSPACE_DATA_MODE: mode }, true);
      expect(result.config).toBeNull();
      expect(result.error).toBeTruthy();
    }
  });
  it('permits the explicitly selected local-first demo artifact', () => {
    expect(resolveRuntimeConfigFromEnv({ VITE_WORKSPACE_DATA_MODE: 'demo' }, true)).toEqual({
      config: { mode: 'demo', apiBaseUrl: null, authProvider: null }, error: null,
    });
  });
  it('does not downgrade missing or insecure server configuration to demo', () => {
    for (const url of [undefined, 'http://external.example.com', 'ftp://external.example.com']) {
      const result = resolveRuntimeConfigFromEnv({ VITE_WORKSPACE_DATA_MODE: 'server', VITE_API_BASE_URL: url }, true);
      expect(result.config).toBeNull();
      expect(result.error).toBeTruthy();
    }
  });
  it('retains explicit server mode and API target', () => {
    const result = resolveRuntimeConfigFromEnv({ VITE_WORKSPACE_DATA_MODE: 'server', VITE_API_BASE_URL: 'https://api.example.com/' }, true);
    expect(result.config).toEqual({ mode: 'server', apiBaseUrl: 'https://api.example.com', authProvider: null });
    expect(result.error).toBeNull();
  });
  it('keeps development default separate and rejects production test auth', () => {
    expect(resolveRuntimeConfigFromEnv({}, false).config?.mode).toBe('demo');
    expect(resolveRuntimeConfigFromEnv({ VITE_WORKSPACE_DATA_MODE: 'demo', VITE_AUTH_PROVIDER: 'test' }, true).config).toBeNull();
  });
  it('entry point has no collector, page scraper, or history patch', () => {
    const entry = readFileSync('src/main.jsx', 'utf8');
    expect(entry).toContain('createRoot(');
    for (const removed of ['7777', 'fetch(', 'innerText', 'pushState', 'replaceState', 'PerformanceObserver']) {
      expect(entry).not.toContain(removed);
    }
  });
});
