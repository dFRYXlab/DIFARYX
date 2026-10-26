import React from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../ui/Button';

/** One project navigation surface; unsupported contexts never acquire demo destinations. */
export function ProjectNavigation({ projectId, evidenceProjectId = projectId, current, supported,
  analysisPath, onNavigate }: {
  projectId: string;
  evidenceProjectId?: string;
  current: 'overview' | 'evidence';
  supported: boolean;
  analysisPath?: string | null;
  onNavigate?: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  const query = `project=${encodeURIComponent(projectId)}`;
  const items = [
    { key: 'overview', label: 'Overview', to: supported ? `/project/${encodeURIComponent(projectId)}` : null },
    { key: 'evidence', label: 'Evidence registry', to: `/project/${encodeURIComponent(evidenceProjectId)}/evidence` },
    { key: 'analysis', label: 'Analysis', to: supported ? `/workspace?${query}` : analysisPath },
    { key: 'notebook', label: 'Notebook', to: supported ? `/notebook?${query}` : null },
    { key: 'agent', label: 'Agent', to: supported ? `/demo/agent?${query}` : null },
    { key: 'reports', label: 'Reports', to: supported ? `/reports?${query}` : null },
  ];
  return <>
    <nav aria-label="Project sections" className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-border">
      {items.map(item => item.to ? <Link key={item.key} to={item.to} onClick={onNavigate}
        aria-current={item.key === current ? 'page' : undefined}
        className={cn('inline-flex min-h-10 items-center border-b-2 py-2 text-sm', item.key === current
          ? 'border-primary font-semibold text-primary' : 'border-transparent text-text-muted hover:text-text-main',
          item.key === 'analysis' && 'font-semibold text-primary')}>
        {item.label}
      </Link> : <button key={item.key} type="button" disabled className="min-h-10 py-2 text-sm text-text-muted opacity-50"
        aria-describedby="project-section-unavailable">{item.label} (unavailable)</button>)}
    </nav>
    {items.some(item => !item.to) && <p id="project-section-unavailable" className="text-xs text-text-muted">Some sections are unavailable for this project.</p>}
  </>;
}
