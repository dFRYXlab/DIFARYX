import React from 'react';
import { useProjectContext } from '../../contexts/ProjectContext';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bot,
  BookOpen,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  Settings,
  Search,
  User,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  LogOut,
} from 'lucide-react';
import { cn } from '../ui/Button';
import { DEFAULT_PROJECT_ID } from '../../data/demoProjects';
import { isKnownProjectId, normalizeRegistryProjectId } from '../../data/demoProjectRegistry';
import { useAuth } from '../../contexts/AuthContext';
import {
  clearWorkspaceMode,
  getEffectiveWorkspaceMode,
  getStoredWorkspaceMode,
  type WorkspaceMode,
} from '../../utils/workspaceMode';
import {
  buildEvidenceRouteSearch,
  getEvidenceRouteContext,
} from '../../utils/evidenceRouteContext';

interface NavItem {
  label: string;
  icon: React.ElementType;
  path: string;
  match: string[];
}

export function isMeasurementTechniqueRoute(pathname: string): boolean {
  return /^\/workspace\/(xrd|xps|ftir|raman)(\/|$)/.test(pathname);
}

export function resolveNavigationProjectId(requestedProjectId: string | null): string | null {
  if (!requestedProjectId) return DEFAULT_PROJECT_ID;
  return isKnownProjectId(requestedProjectId) ? normalizeRegistryProjectId(requestedProjectId) : null;
}

const TECHNIQUE_SIDEBAR_COMPACT_BREAKPOINT = 1380;

export function DashboardLayout({ children, search, hideSearch = false }: { children: React.ReactNode; search?: { value: string; onChange: (value: string) => void; label: string; placeholder: string }; hideSearch?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, status: authStatus, user, signOut, error: authError } = useAuth();
  const demoSession = import.meta.env.VITE_WORKSPACE_DATA_MODE !== 'server' && authStatus === 'guest';
  const [storedMode, setStoredModeState] = React.useState<WorkspaceMode | null>(() => getStoredWorkspaceMode());
  
  // Independent sidebar states:
  // 1. globalSidebarCollapsed: user's manual preference for non-technique routes (Dashboard, Notebook, Reports, etc.)
  const [globalSidebarCollapsed, setGlobalSidebarCollapsed] = React.useState(false);
  // 2. techniqueSidebarOverride: session-scoped manual override for measurement workspace family (XRD, XPS, FTIR, Raman)
  const [techniqueSidebarOverride, setTechniqueSidebarOverride] = React.useState<boolean | null>(() => {
    if (typeof window !== 'undefined') {
      const saved = sessionStorage.getItem('difaryx_technique_sidebar_override');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    }
    return null;
  });
  
  // Track viewport width relative to empirical technique compact breakpoint (1380px)
  const [isCompactDesktop, setIsCompactDesktop] = React.useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth <= TECHNIQUE_SIDEBAR_COMPACT_BREAKPOINT;
    }
    return false;
  });

  const isTechniqueRoute = isMeasurementTechniqueRoute(location.pathname);

  // Technique override lifecycle:
  // When user leaves the measurement workspace family, clear the technique override so re-entry re-evaluates responsive default fresh.
  React.useEffect(() => {
    if (!isTechniqueRoute) {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('difaryx_technique_sidebar_override');
      }
      setTechniqueSidebarOverride(null);
    }
  }, [isTechniqueRoute]);

  // Viewport resize listener for technique compact breakpoint
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia(`(max-width: ${TECHNIQUE_SIDEBAR_COMPACT_BREAKPOINT}px)`);
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setIsCompactDesktop(e.matches);
    };
    mql.addEventListener('change', handleMediaChange);
    return () => mql.removeEventListener('change', handleMediaChange);
  }, []);

  // Effective sidebar collapsed state
  const isSidebarCollapsed = isTechniqueRoute
    ? (techniqueSidebarOverride !== null ? techniqueSidebarOverride : isCompactDesktop)
    : globalSidebarCollapsed;

  const handleToggleSidebar = (collapsed: boolean) => {
    if (isTechniqueRoute) {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('difaryx_technique_sidebar_override', String(collapsed));
      }
      setTechniqueSidebarOverride(collapsed);
    } else {
      setGlobalSidebarCollapsed(collapsed);
    }
  };

  const [isProfileOpen, setIsProfileOpen] = React.useState(false);

  React.useEffect(() => {
    const handleWorkspaceModeChange = () => {
      setStoredModeState(getStoredWorkspaceMode());
    };

    window.addEventListener('workspace-mode-changed', handleWorkspaceModeChange);
    window.addEventListener('storage', handleWorkspaceModeChange);
    return () => {
      window.removeEventListener('workspace-mode-changed', handleWorkspaceModeChange);
      window.removeEventListener('storage', handleWorkspaceModeChange);
    };
  }, []);

  const effectiveWorkspaceMode = getEffectiveWorkspaceMode({
    authUser: user,
    searchParams: new URLSearchParams(location.search),
    storedMode,
  });
  const routeContext = getEvidenceRouteContext({
    authUser: user,
    searchParams: new URLSearchParams(location.search),
    storedMode,
  });
  const uploadedEvidenceSearch = routeContext.isUploadedContext ? buildEvidenceRouteSearch(routeContext) : '';
  const uploadedTechnique = routeContext.technique ?? 'xrd';
  const useUserWorkspaceNav = effectiveWorkspaceMode === 'user';
  const demoModeSuffix = effectiveWorkspaceMode === 'demo_explicit' ? '&mode=demo' : '';
  const demoModeOnlySuffix = effectiveWorkspaceMode === 'demo_explicit' ? '?mode=demo' : '';
  const projectContext = useProjectContext();
  const selectedProjectQuery = projectContext?.server && projectContext.selectedProjectId ? `?project=${encodeURIComponent(projectContext.selectedProjectId)}` : '';
  const projectRouteId = !useUserWorkspaceNav ? location.pathname.match(/^\/project\/([^/]+)/)?.[1] : undefined;
  const requestedProjectId = new URLSearchParams(location.search).get('project') ?? (projectRouteId ? decodeURIComponent(projectRouteId) : null);
  const activeProjectId = resolveNavigationProjectId(requestedProjectId);
  const demoProjectQuery = activeProjectId
    ? `?project=${encodeURIComponent(activeProjectId)}${demoModeSuffix}`
    : demoModeOnlySuffix;

  const mainNavItems: NavItem[] = uploadedEvidenceSearch ? [
    { label: 'Dashboard', icon: LayoutDashboard, path: `/dashboard${selectedProjectQuery}`, match: ['/', '/dashboard'] },
    {
      label: 'Workspace',
      icon: FlaskConical,
      path: `/workspace?${uploadedEvidenceSearch}`,
      match: ['/workspace', '/analysis'],
    },
    { label: 'Agent workspace', icon: Bot, path: `/demo/agent?${uploadedEvidenceSearch}`, match: ['/demo/agent', '/agent'] },
    { label: 'Notebook lab', icon: BookOpen, path: `/notebook?${uploadedEvidenceSearch}&template=research`, match: ['/notebook'] },
    { label: 'Reports', icon: FileText, path: `/report?${uploadedEvidenceSearch}&template=xrd-summary`, match: ['/reports', '/report'] },
    { label: 'History', icon: History, path: `/history?${uploadedEvidenceSearch}`, match: ['/history'] },
    { label: 'Settings', icon: Settings, path: '/settings', match: ['/settings'] },
  ] : [
    { label: 'Dashboard', icon: LayoutDashboard, path: `/dashboard${selectedProjectQuery}`, match: ['/', '/dashboard'] },
    {
      label: 'Workspace',
      icon: FlaskConical,
      path: useUserWorkspaceNav ? `/workspace${selectedProjectQuery}` : `/workspace${demoProjectQuery}`,
      match: ['/workspace', '/analysis'],
    },
    { label: 'Agent workspace', icon: Bot, path: useUserWorkspaceNav ? '/agent' : `/demo/agent${demoProjectQuery}`, match: ['/demo/agent', '/agent'] },
    { label: 'Notebook lab', icon: BookOpen, path: useUserWorkspaceNav ? '/notebook' : `/notebook${demoProjectQuery}`, match: ['/notebook'] },
    { label: 'Reports', icon: FileText, path: useUserWorkspaceNav ? '/reports' : `/reports${demoProjectQuery}`, match: ['/reports'] },
    { label: 'History', icon: History, path: useUserWorkspaceNav ? '/history' : `/history${demoModeOnlySuffix}`, match: ['/history'] },
    { label: 'Settings', icon: Settings, path: '/settings', match: ['/settings'] },
  ];

  const isActiveItem = (item: NavItem) => {
    const pathname = location.pathname;
    return item.match.some((prefix) => {
      if (prefix === '/') return pathname === '/';
      return pathname === prefix || pathname.startsWith(`${prefix}/`);
    });
  };

  const renderNavItems = (
    items: NavItem[],
  ) => (
    <div className="space-y-1">
      {items.map((item, i) => {
        const active = isActiveItem(item);
        if (!useUserWorkspaceNav && requestedProjectId && !activeProjectId && ['/workspace', '/demo/agent', '/notebook', '/reports'].some(prefix => item.path.startsWith(prefix))) return <button key={`${item.label}-${i}`} type="button" disabled aria-label={`${item.label} unavailable for this project`} className="flex h-[38px] w-full items-center gap-2.5 rounded px-2.5 text-left text-[13px] text-text-muted opacity-50"><item.icon size={18}/><span className={isSidebarCollapsed ? 'sr-only' : ''}>{item.label}</span></button>;
        return (
          <Link
            key={`${item.label}-${i}`}
            to={item.path}
            aria-label={item.label}
            className={cn(
              "group flex h-[38px] items-center rounded-[5px] text-[13px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
              isSidebarCollapsed ? "justify-center px-0" : "justify-start gap-2.5 px-2.5",
              active
                ? "bg-[#2f66e9] text-white"
                : "text-[#475467] hover:bg-[#f1f5f9] hover:text-[#101828]"
            )}
          >
            <item.icon size={isSidebarCollapsed ? 20 : 18} />
            <span className={cn(isSidebarCollapsed ? "sr-only" : "inline")}>{item.label}</span>
            <div aria-hidden="true" className={cn(
              "pointer-events-none fixed left-14 z-50 hidden max-w-[220px] rounded-md bg-[#1f2330] px-2.5 py-2 text-xs font-medium text-white shadow-md",
              isSidebarCollapsed ? "group-hover:block group-focus-visible:block" : "max-[1100px]:group-hover:block max-[1100px]:group-focus-visible:block"
            )}>{item.label}</div>
          </Link>
        );
      })}
    </div>
  );

  const handleSignOut = async () => {
    if (!await signOut()) return;
    clearWorkspaceMode();
    setIsProfileOpen(false);
    navigate('/dashboard', { replace: true });
  };

  return (
    <div className="flex h-screen bg-background overflow-hidden text-text-main">
      {/* Sidebar */}
      <aside
        className={cn(
          "workspace-app-sidebar flex shrink-0 flex-col border-r border-[#dbe3ef] bg-white text-[#101828] transition-[width] duration-200",
          isSidebarCollapsed ? "w-14" : "w-[210px] max-[1100px]:w-14"
        )}
      >
        <div
          className={cn(
            "flex h-12 shrink-0 items-center border-b border-[#dbe3ef] px-2",
            isSidebarCollapsed ? "justify-center" : "justify-between"
          )}
        >
          <Link
            to="/"
            className={cn(
              "flex items-center rounded-md transition-colors hover:bg-slate-50",
              isSidebarCollapsed ? "h-9 w-9 justify-center" : "min-w-0 gap-2 px-1.5 py-1"
            )}
            title={isSidebarCollapsed ? "DIFARYX" : undefined}
          >
            <img
              src="/favicon.ico"
              alt=""
              className="h-[25px] w-[25px] shrink-0 rounded-[5px] object-cover"
            />
            {!isSidebarCollapsed && <span className="truncate text-[15px] font-extrabold tracking-[-0.035em] text-[#101828] max-[1100px]:hidden">DIFARYX</span>}
          </Link>
          {!isSidebarCollapsed && (
            <button
              type="button"
              onClick={() => handleToggleSidebar(true)}
              className="tip inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-950 max-[1100px]:hidden"
              aria-label="Collapse sidebar"
              data-tip="Collapse sidebar"
            >
              <PanelLeftClose size={17} />
            </button>
          )}
        </div>
        <nav className={cn("flex-1 overflow-y-auto py-2.5", isSidebarCollapsed ? "px-2" : "px-2.5")}>
          {renderNavItems(mainNavItems)}
        </nav>
        {isSidebarCollapsed && (
          <div className="border-t border-[#dbe3ef] p-2">
            <button
              type="button"
              onClick={() => handleToggleSidebar(false)}
              className="tip flex h-9 w-full items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-950"
              aria-label="Expand sidebar"
              data-tip="Expand sidebar"
            >
              <PanelLeftOpen size={18} />
            </button>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="z-40 flex h-12 shrink-0 items-center justify-between border-b border-[#dbe3ef] bg-white px-3 md:px-4">
          <div className="hidden min-w-0 flex-[0_1_420px] sm:block">
            {!hideSearch && (search || !projectRouteId) && <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#667085]" size={15} />
              <input
                type="text" 
                placeholder={search?.placeholder ?? 'Search projects, patterns, or tags...'}
                aria-label={search?.label ?? 'Search'}
                value={search?.value}
                onChange={search ? event => search.onChange(event.target.value) : undefined}
                className="h-8 w-full rounded-[5px] border border-[#d6e0ed] bg-[#f2f6fb] pl-8 pr-3 text-[12px] font-medium text-[#101828] outline-none transition-colors placeholder:text-[#98a2b3] focus:border-primary focus:ring-2 focus:ring-primary/10"
              />
            </div>}
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50/90 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
              Public beta
            </span>
            {effectiveWorkspaceMode === 'user' && authStatus === 'authenticated' && import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server' && (
              <span className="hidden sm:inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                Authenticated workspace
              </span>
            )}
          </div>
          <div className="relative flex items-center gap-3 ml-3">
            {authError && <span role="alert" className="text-xs text-red-700">{authError}</span>}
            {!isAuthenticated && !demoSession ? (
              <Link
                to="/signin"
                state={{ from: location }}
                className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-bold text-text-main transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
              >
                Sign in
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setIsProfileOpen((open) => !open)}
                  className="tip flex h-8 items-center gap-1.5 rounded-[18px] border border-[#8fb3ff] bg-[#eef5ff] px-1.5 pr-2 text-[#2f66e9] transition-colors hover:bg-[#e3efff]"
                  aria-label="Open profile menu"
                  aria-expanded={isProfileOpen}
                  data-tip="Account menu"
                >
                  {user?.picture ? (
                    <img src={user.picture} alt={user.name ?? user.email ?? 'Account'} className="h-6 w-6 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/20">
                      <User size={14} />
                    </span>
                  )}
                  <ChevronDown size={13} />
                </button>
                {isProfileOpen && (
                  <div className="absolute right-0 top-10 z-50 w-64 rounded-lg border border-border bg-white p-2 shadow-xl shadow-slate-900/10">
                    <div className="rounded-md border border-border bg-background px-3 py-2">
                      <p className="text-sm font-bold text-text-main">{user?.name ?? 'Researcher'}</p>
                      <p className="mt-0.5 truncate text-xs text-text-muted">{user?.email ?? ''}</p>
                      {user?.organization && (
                        <p className="mt-1 text-[11px] font-semibold text-primary">{user.organization}</p>
                      )}
                    </div>
                    <div className="mt-2 space-y-1">
                      <Link
                        to="/settings"
                        onClick={() => setIsProfileOpen(false)}
                        className="flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium text-text-main hover:bg-surface-hover"
                      >
                        <Settings size={15} /> Profile settings
                      </Link>
                      <Link
                        to="/signin"
                        onClick={() => setIsProfileOpen(false)}
                        className="flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium text-text-main hover:bg-surface-hover"
                      >
                        <User size={15} /> Switch account
                      </Link>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="flex h-9 w-full items-center gap-2 rounded-md px-3 text-left text-sm font-medium text-red-600 hover:bg-red-50"
                      >
                        <LogOut size={15} /> Sign out
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}
