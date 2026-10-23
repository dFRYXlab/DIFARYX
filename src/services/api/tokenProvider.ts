import { subscribeWebSession } from './webSession';

export interface AccessTokenProvider {
  getAccessToken(): Promise<string | null>;
  subscribe?(listener: () => void): () => void;
}

class DefaultAccessTokenProvider implements AccessTokenProvider {
  private listeners: (() => void)[] = [];
  private developmentBearer: string | null = null;

  constructor() {
    subscribeWebSession(() => this.notifyListeners());
    if (typeof window !== 'undefined') {
      // Listen to storage events to notify of auth changes/signouts
      window.addEventListener('storage', (e) => {
        if (e.key === 'demoProfile' || e.key === 'demoAuth') {
          this.notifyListeners();
        }
      });
    }
  }

  async getAccessToken(): Promise<string | null> {
    const mode = import.meta.env.VITE_WORKSPACE_DATA_MODE;
    if (mode !== 'server') {
      return null;
    }

    const isDev = import.meta.env.DEV;
    const isTestProvider = import.meta.env.VITE_AUTH_PROVIDER === 'test';

    // Explicit, ephemeral API-test adapter. Demo storage is never an identity source.
    if (isDev && isTestProvider) return this.developmentBearer;

    // Customer Web requests use HttpOnly DIFARYX sessions. This adapter remains
    // separable for explicitly enabled development/API bearer clients.
    return null;
  }

  setDevelopmentBearer(token: string | null): void {
    if (!import.meta.env.DEV || import.meta.env.VITE_AUTH_PROVIDER !== 'test') {
      throw new Error('Development bearer adapter is disabled');
    }
    this.developmentBearer = token;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  notifyListeners() {
    this.listeners.forEach((l) => l());
  }

  // Trigger manually on programmatical logout
  triggerChange() {
    this.notifyListeners();
  }
}

export const tokenProvider = new DefaultAccessTokenProvider();
