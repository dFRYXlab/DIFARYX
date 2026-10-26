import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, ChevronDown, FolderKanban } from 'lucide-react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { Graph } from '../components/ui/Graph';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';
import { ServerProjectRecords } from '../components/workspace/ServerProjectRecords';
import { ProjectNavigation } from '../components/workspace/ProjectNavigation';
import { ActivityTimelineWidget } from '../components/dashboard/ActivityTimelineWidget';
import { DemoProject, Technique, getProject, getDefaultTechnique, getTechniqueLabels, getProjectInsight, makeTechniquePattern } from '../data/demoProjects';
import { demoProjectRegistry, normalizeRegistryProjectId } from '../data/demoProjectRegistry';
import { getProjectEvidenceEntries } from '../data/analysisSessions';
import { formatClaimStatus, sanitizeScientificWording } from '../utils/claimBoundaryPresentation';

// Concise presentation of the curated examples' objectives. Original text stays in Details.
const exampleObjectives: Record<string, string> = {
  'cu-fe2o4-spinel': 'Assess the CuFe₂O₄ phase assignment and its validation limits.',
  'cufe2o4-sba15': 'Compare XRD, XPS, FTIR and Raman evidence to assess CuFe₂O₄ dispersion on SBA-15.',
  nife2o4: 'Assess NiFe₂O₄ as a control sample for the ferrite study.',
  cofe2o4: 'Compare XRD and XPS evidence for cobalt ferrite phase and surface chemistry.',
  'fe3o4-nanoparticles': 'Compare FTIR and Raman evidence for iron oxide nanoparticles and remaining phase ambiguity.',
};
const plainExampleNote = (text: string) => text.replace(/^(?:Validation Boundary|Cross-Technique Fusion|XRD|XPS|FTIR|Raman)(?: Science)? Skill:\s*/, '');
const detailsClass = 'group min-w-0 border-t border-border px-1 py-4 text-sm open:col-span-full';
const summaryClass = 'cursor-pointer rounded py-1 font-medium text-text-main outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2';

export default function ProjectDetail() {
  const { projectId } = useParams<{ projectId: string }>();
  if (import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server') return <ServerProjectRecords projectId={projectId} />;
  const id = normalizeRegistryProjectId(projectId);
  const project = id ? getProject(id) : null;
  if (!project) return <DashboardLayout><div className="flex h-full flex-col items-center justify-center gap-4 p-6">
    <EmptyStateCard type="generic" title="Project not found" description="This project is unavailable. Choose a project from the dashboard." />
    <Link to="/dashboard" className="text-sm text-primary">Back to dashboard</Link>
  </div></DashboardLayout>;
  return <DemoProjectOverview key={project.id} project={project} />;
}

function ExampleSpectrum({ project }: { project: DemoProject }) {
  const [technique, setTechnique] = useState<Technique>(getDefaultTechnique(project));
  const labels = getTechniqueLabels(technique);
  const data = makeTechniquePattern(project, technique);
  const source = project.evidenceSources.find(item => item.technique === technique);
  return <div className="mt-4 space-y-3">
    <p className="text-xs text-amber-800">Generated example data. This preview does not run analysis.</p>
    <label className="block text-xs">Technique
      <select aria-label="Example technique" value={technique} onChange={event => setTechnique(event.target.value as Technique)} className="ml-3 rounded border border-border bg-white p-2">
        {project.techniques.map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    {source && <p className="break-words font-medium">{source.datasetLabel}</p>}
    <div className="h-[260px] min-w-0">{data ? <Graph type={technique.toLowerCase() as any} height="100%" showBackground={false} showCalculated={false} showResidual={false} showLegend={false} externalData={data} xAxisLabel={labels.xLabel} yAxisLabel={labels.yLabel} /> : <p>Example data unavailable.</p>}</div>
    {project.xrdPeaks.length > 0 && <div className="overflow-x-auto">
      <h3 className="mb-2 font-medium">Example XRD peaks</h3>
      <table className="w-full text-left text-xs"><thead><tr><th className="py-2">Position (2θ)</th><th>Intensity</th><th>Label</th></tr></thead>
        <tbody>{project.xrdPeaks.map((peak, index) => <tr key={index} className="border-t border-border"><td className="py-2">{peak.position}</td><td>{peak.intensity}</td><td>{peak.label}</td></tr>)}</tbody>
      </table>
    </div>}
  </div>;
}

function DemoProjectOverview({ project }: { project: DemoProject }) {
  const [showExamples, setShowExamples] = useState(false);
  const supported = demoProjectRegistry.some(item => item.id === project.id);
  const entries = getProjectEvidenceEntries(project.id);
  const insight = getProjectInsight(project);
  const urgency = { high: 0, medium: 1, low: 2 };
  // Sorting a presentation copy must not mutate the shared project or its decision order.
  const decisions = [...project.nextDecisions].sort((a, b) => urgency[a.urgency] - urgency[b.urgency]);
  const next = decisions[0];
  // Demo status mixes workflow/report copy; an export checklist is not lifecycle or scientific approval.
  const exportChecklist = project.reportReadiness.exportReady ? 'Ready' : 'Not ready';
  return <DashboardLayout>
    <div className="h-full overflow-y-auto bg-white">
      <div className="mx-auto max-w-7xl px-5 pb-8 pt-5 md:px-8 md:pt-6">
        <Link to="/dashboard" className="mb-5 inline-flex items-center gap-1.5 rounded text-xs text-text-muted hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><ArrowLeft size={13} />Dashboard</Link>
        <header>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-soft/70 text-primary"><FolderKanban size={23} strokeWidth={1.5} /></span>
            <h1 className="min-w-0 break-words text-[28px] font-semibold leading-tight tracking-tight text-text-main">{project.name}</h1>
            <span className="inline-flex items-center gap-1.5 text-xs text-text-muted"><span className="h-1.5 w-1.5 rounded-full bg-primary/70" />Demo export checklist: {exportChecklist}</span>
          </div>
          <p role="note" className="mb-4 mt-3 max-w-3xl text-xs leading-relaxed text-amber-800">Demo project. Generated spectra and example summaries; scientific validation and reviewer approval are not established here.</p>
          <ProjectNavigation projectId={project.id} current="overview" supported={supported} />
        </header>
        <div className="grid items-start gap-7 py-7 md:grid-cols-[minmax(0,1fr)_260px] lg:grid-cols-[minmax(0,1fr)_288px] lg:gap-9">
          <div className="min-w-0">
            <section className="mb-7"><h2 className="mb-2 text-xs font-medium text-text-muted">Research objective</h2><p className="max-w-3xl text-[15px] leading-7 text-text-main">{supported ? exampleObjectives[project.id] ?? project.objective : project.objective}</p></section>
            <section aria-label="Data overview">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2.5"><h2 className="text-base font-semibold tracking-tight">Evidence overview</h2><span className="text-xs text-text-muted">{entries.length} sources listed</span></div>
                {supported && <Link to={`/project/${encodeURIComponent(project.id)}/evidence`} className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-primary hover:bg-blue-soft/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">Evidence registry <ArrowRight size={13} /></Link>}
              </div>
              <div className="overflow-hidden rounded-xl border border-border">
                {project.techniques.map(technique => {
                  const sources = entries.filter(entry => entry.technique === technique.toLowerCase());
                  return <div key={technique} className="grid grid-cols-[54px_minmax(0,1fr)_auto] items-center gap-3 border-b border-border px-4 py-3.5 last:border-b-0">
                    <span className="text-xs font-semibold text-text-main">{technique}</span>
                    <span className="min-w-0 break-words text-[13px] font-medium leading-5 text-text-main">{sources[0]?.fileName || 'No listed source'}</span>
                    <span className="whitespace-nowrap text-[11px] text-text-muted">{sources.length} {sources.length === 1 ? 'source' : 'sources'}</span>
                  </div>;
                })}
                {project.techniques.length === 0 && <p className="p-4 text-sm text-text-muted">No techniques are listed for this project.</p>}
              </div>
            </section>
          </div>
          <aside className="min-w-0 overflow-hidden rounded-xl border border-border bg-soft/50" aria-label="Current work and validation">
            <section className="border-b border-border bg-blue-soft/30 p-4 lg:p-5">
              <h2 className="mb-2 text-xs font-medium text-text-muted">Next step</h2><p className="text-[15px] font-semibold leading-6 text-text-main">{next?.label || 'Inspect the available evidence.'}</p>
              {supported && entries.length > 0 && <Link to={`/project/${encodeURIComponent(project.id)}/evidence`} className="mt-4 inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-white transition-colors hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Inspect evidence <ArrowRight size={14} /></Link>}
            </section>
            {project.validationGaps.length > 0 && <section aria-label="Validation and limitations" className="p-4 lg:p-5">
              <div className="mb-4 flex items-center gap-2"><AlertTriangle size={15} className="shrink-0 text-amber-700" /><h2 className="text-xs font-semibold text-text-main">Validation needed</h2><span className="ml-auto text-[11px] text-text-muted">{project.validationGaps.length} gaps</span></div>
              <ul className="space-y-3.5 text-xs leading-5">{project.validationGaps.map(gap => <li key={gap.id} className="border-l-2 border-amber-300 pl-3">
                <p className={gap.severity === 'critical' ? 'text-amber-900' : 'text-text-main'}>{gap.severity === 'critical' && <strong>Critical: </strong>}{plainExampleNote(gap.description)}</p>
              </li>)}</ul>
              <details className="group mt-4 border-t border-border pt-2"><summary className="flex min-h-8 cursor-pointer list-none items-center justify-between rounded text-xs font-medium text-text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">Suggested checks<ChevronDown size={13} className="transition-transform group-open:rotate-180" /></summary><ul className="mt-2 space-y-3 text-xs leading-5 text-text-muted">{project.validationGaps.map(gap => <li key={gap.id}>{plainExampleNote(gap.suggestedResolution)}</li>)}</ul></details>
            </section>}
          </aside>
        </div>
        <div className="grid gap-x-8 md:grid-cols-2">
          <details className={detailsClass}><summary className={summaryClass}>Project details</summary>
            <dl className="mt-4 grid gap-4 break-words text-xs sm:grid-cols-2">
              {Object.entries({ 'Original research objective': project.objective, Material: project.material, Phase: project.phase, 'Project ID': project.id, Created: project.createdDate, Updated: project.lastUpdated }).map(([label, value]) => <div key={label}><dt className="text-text-muted">{label}</dt><dd className="mt-1 leading-relaxed">{value}</dd></div>)}
            </dl>
            <div className="mt-4 text-xs"><h3 className="font-medium">Demo report notes</h3><p className="mt-1">{project.reportReadiness.label}</p><p className="mt-1 text-text-muted">Example checklist, not scientific validation: notebook {project.reportReadiness.notebookReady ? 'available' : 'pending'}; export {project.reportReadiness.exportReady ? 'available' : 'pending'}.</p></div>
          </details>
          <details className={detailsClass}><summary className={summaryClass}>Scientific context and interpretation</summary>
            <div className="mt-4 space-y-4 text-sm leading-relaxed">
              <p>{project.summary}</p>
              <dl className="grid gap-3 text-xs sm:grid-cols-2"><div><dt className="text-text-muted">Example interpretation</dt><dd>{sanitizeScientificWording(insight.primaryResult)}</dd></div><div><dt className="text-text-muted">Claim boundary</dt><dd>{formatClaimStatus(insight.claimStatus)}</dd></div><div><dt className="text-text-muted">Demo validation note</dt><dd>{insight.validationState.replace(/_/g, ' ')}</dd></div></dl>
              <h3 className="font-medium">Supporting context</h3><ul className="list-inside list-disc space-y-2 text-xs">{project.evidence.map((text, index) => <li key={index}>{text}</li>)}</ul>
              <h3 className="font-medium">Source descriptions</h3><dl className="space-y-3 text-xs">{project.evidenceSources.map(source => <div key={`${source.technique}-${source.datasetId}`}><dt className="font-medium">{source.datasetLabel}</dt><dd className="mt-1">{source.description}</dd></div>)}</dl>
              <h3 className="font-medium">Further decisions</h3><ul className="space-y-3 text-xs">{decisions.map(decision => <li key={decision.id}><p className="font-medium">{decision.label}</p><p>{decision.description}</p></li>)}</ul>
              {project.recommendations.length > 0 && <><h3 className="font-medium">Further checks</h3><ul className="list-inside list-disc space-y-1 text-xs">{project.recommendations.map((note, index) => <li key={index}>{note}</li>)}</ul></>}
            </div>
          </details>
          <details className={detailsClass} onToggle={event => setShowExamples(event.currentTarget.open)}><summary className={summaryClass}>Example spectra and peak list</summary>{showExamples && <ExampleSpectrum project={project} />}</details>
          <details className={detailsClass}><summary className={summaryClass}>Notebook and history</summary>
            <div className="mt-4 space-y-4 text-xs">
              <h3 className="text-sm font-medium">{project.notebook.title}</h3><p>{project.notebook.peakDetection}</p><ol className="list-inside list-decimal space-y-1">{project.notebook.pipeline.map((step, index) => <li key={index}>{step}</li>)}</ol>
              <h3 className="font-medium">Example history</h3><div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th className="py-2">Run</th><th>Technique</th><th>Claim boundary</th><th>Date</th></tr></thead><tbody>{project.history.map(entry => <tr key={entry.id} className="border-t border-border"><td className="py-2">{entry.run}</td><td>{entry.technique}</td><td>{formatClaimStatus(entry.claimStatus)}</td><td>{entry.date}</td></tr>)}</tbody></table></div>
              <ActivityTimelineWidget projectId={project.id} />
            </div>
          </details>
        </div>
      </div>
    </div>
  </DashboardLayout>;
}
