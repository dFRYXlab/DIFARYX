import React from 'react';
import { Link } from 'react-router-dom';
import { EmptyStateCard } from '../ui/EmptyStateCard';

export function WorkflowUnavailable({ title, description, projectId }: {
  title: string; description: string; projectId?: string | null;
}) {
  return <div className="h-full overflow-y-auto bg-background p-6">
    <div className="mx-auto max-w-xl space-y-4">
      <EmptyStateCard type="not_executed" title={title} description={description} className="[&_h4]:normal-case [&_h4]:tracking-normal [&_h4]:text-base [&_p]:text-sm [&_p]:max-w-none [&_p]:text-slate-700" />
      <p className="text-sm text-slate-700">Demo records are local to this browser. A saved processing run, a saved notebook entry and scientific validation are separate states.</p>
      <Link className="inline-flex rounded-md border border-primary px-3 py-2 text-sm font-semibold text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        to={`/history?mode=demo${projectId ? `&project=${encodeURIComponent(projectId)}` : ''}`}>Browse existing history</Link>
    </div>
  </div>;
}
