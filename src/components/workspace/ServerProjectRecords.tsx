import React from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../layout/DashboardLayout';
import { Card } from '../ui/Card';
import { Graph } from '../ui/Graph';
import { useProjectContext } from '../../contexts/ProjectContext';
import { loadProjectScientificRecords, type ProjectScientificRecords } from '../../services/api/scientificRecords';
import { scientificDisplayState } from '../../contexts/projectContextModel';

/** Project Detail/Evidence read existing server records. No seed projection or processing. */
export function ServerProjectRecords({ projectId, evidence = false }: { projectId?: string; evidence?: boolean }) {
  const context = useProjectContext();
  const organizationId = context?.organization.activeOrganizationId;
  const key = `${organizationId ?? ''}:${projectId ?? ''}`;
  const [state, setState] = React.useState<{ key: string; data?: ProjectScientificRecords; error?: string }>({ key: '' });
  const [retry, setRetry] = React.useState(0);
  const [selection, setSelection] = React.useState('');
  React.useEffect(() => {
    const controller = new AbortController();
    setState({ key });
    if (!projectId || !organizationId) return () => controller.abort();
    loadProjectScientificRecords(projectId, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, error: error instanceof Error ? error.message
        : typeof error?.message === 'string' ? `${error.errorCode ? `${error.errorCode}: ` : ''}${error.message}` : 'Project records could not be loaded' });
    });
    return () => controller.abort();
  }, [key, retry, projectId, organizationId]);
  const current = state.key === key ? state : { key };
  const data = current.data;
  const visibleError = current.error ?? (!organizationId ? context?.organization.error?.message : undefined);
  const selected = data?.datasets.find(item => item.dataset.id === selection) ?? data?.datasets[0];
  const result = selected?.results[0];
  const projectQuery = `project=${encodeURIComponent(projectId ?? '')}`;
  const workspace = selected
    ? `/workspace/${selected.dataset.technique}?${projectQuery}&source=user_uploaded&upload=${selected.dataset.id}${result ? `&canonicalRun=${result.runId}` : ''}`
    : `/workspace/analysis?${projectQuery}`;
  return <DashboardLayout><div className="p-6 h-full overflow-y-auto space-y-4">
    <Link to="/dashboard" className="text-primary text-sm">Back to Dashboard</Link>
    {visibleError ? <Card className="p-5"><p role="alert">{visibleError}</p><button type="button" onClick={() => { if (!organizationId) context?.organization.refresh(); setRetry(value => value + 1); }}>Retry project records</button></Card>
      : !data ? <p role="status">{projectId ? 'Loading authorized project records…' : 'No project selected.'}</p>
      : <>
        <header><h1 className="text-2xl font-bold">{data.project.title}</h1><p className="text-xs text-text-muted">Created {data.project.createdAt} · Updated {data.project.updatedAt}</p></header>
        <nav className="flex gap-4 flex-wrap text-sm text-primary" aria-label="Project sections">
          <Link to={`/project/${projectId}`}>Overview</Link><Link to={`/project/${projectId}/evidence`}>Evidence Registry</Link>
          <Link to={workspace}>Analysis</Link><Link to={`/notebook?${projectQuery}`}>Notebook</Link>
          <Link to={`/agent?${projectQuery}`}>Agent &amp; Gaps</Link><Link to={`/reports?${projectQuery}`}>Reports</Link>
        </nav>
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6"><div className="xl:col-span-2 space-y-6">
          <Card className="p-5"><h2 className="font-bold">Research Objective</h2><p>{data.project.description || 'No objective recorded.'}</p></Card>
          <Card className="p-5"><h2 className="font-bold">{evidence ? 'Result-scoped evidence' : 'Evidence Sources'}</h2>
            <p className="text-xs text-text-muted">Datasets and immutable processing Results belong to this authorized project. Processing is not scientific validation.</p>
            {!data.datasets.length && <p>PROJECT EXISTS, NO DATASET — no spectrum or scientific result is available.</p>}
            {data.datasets.length > 0 && <label className="block my-3">Dataset <select aria-label="Project dataset" value={selected?.dataset.id ?? ''} onChange={event => setSelection(event.target.value)}>
              {data.datasets.map(({ dataset }) => <option key={dataset.id} value={dataset.id}>{dataset.displayFilename}</option>)}
            </select></label>}
            {selected && <><p className="text-sm">Source: {selected.dataset.displayFilename} · Dataset: {selected.dataset.id}</p>
              <p>File state: {selected.dataset.datasetStatus}</p>
              {selected.dataset.objectPresent === false && <p>Source file unavailable — no replacement measurements were generated.</p>}
              {!result && <p>{scientificDisplayState({ projectId: data.project.id, datasets: [{ ...selected.dataset,
                datasetStatus: selected.dataset.objectPresent === false ? 'unavailable' : selected.dataset.datasetStatus }] })} — no persisted Result exists.</p>}
              {result && <><p>PERSISTED RESULT EXISTS · Run: {result.runId} · Result: {result.resultId}</p>
                <p>Validation: {result.validationStatus} · {result.featureCount} persisted features</p>
                <p className="break-all text-xs">Source SHA-256: {result.sourceSha256}</p>
                {!evidence && (result.outputPoints.length > 0 ? <Graph type={selected.dataset.technique as 'xrd' | 'xps' | 'ftir' | 'raman'} height="300" externalData={result.outputPoints}
                  showBackground={false} showCalculated={false} showResidual={false} showLegend={false}
                  xAxisLabel={result.sourceContext.xAxisLabel ?? 'X (unit not recorded)'} yAxisLabel={result.sourceContext.yAxisLabel ?? 'Y (unit not recorded)'} />
                  : <p>No plotted output points were stored in this Result.</p>)}
              </>}
            </>}
            {evidence && <><p className="mt-3 text-xs">Feature identifiers are addressable inside their Result only. They are not independent EvidenceObjects. Authored interpretations have their own provenance.</p>
              {!data.datasets.some(item => item.results.some(record => record.features.length)) && <p>No Result-scoped observations are available. No seeded evidence was substituted.</p>}
              <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>Dataset / Run / Result</th><th>Result-scoped feature</th><th>Observation</th><th>Validation</th></tr></thead>
                <tbody>{data.datasets.flatMap(({ dataset, results }) => results.flatMap(record => record.features.map((feature, index) =>
                  <tr key={`${record.resultId}:${index}`}><td><Link to={`/workspace/${dataset.technique}?${projectQuery}&source=user_uploaded&upload=${dataset.id}&canonicalRun=${record.runId}`}>{dataset.displayFilename}</Link><p>Dataset: {dataset.id}</p><p>Run: {record.runId}</p><p>Result: {record.resultId}</p></td>
                    <td>{record.evidenceIds?.[index] ?? `${record.resultId} / feature ${index}`}<p>{feature.id}</p></td><td>{feature.label}: {feature.position} ({record.sourceContext.xAxisLabel ?? 'axis unit not recorded'}); intensity {feature.intensity}</td><td>{record.validationStatus}</td></tr>)))}</tbody></table></div>
            </>}
          </Card>
          <Card className="p-5"><h2 className="font-bold">Agent Reasoning</h2><p>No reasoning or confidence is inferred from project metadata.</p><Link to={`/agent?${projectQuery}`} className="text-primary">Run Agent</Link></Card>
        </div><aside className="space-y-6">
          <Card className="p-5"><h2 className="font-bold">Quick Actions</h2><div className="flex flex-col gap-2 text-primary"><Link to={workspace}>Analyze Evidence</Link><Link to={`/agent?${projectQuery}`}>Run Agent</Link><Link to={`/notebook?${projectQuery}`}>Open Notebook</Link></div></Card>
          <Card className="p-5"><h2 className="font-bold">Report Readiness</h2><p>Not evaluated from project metadata. Review the report and its recorded sources.</p><Link to={`/reports?${projectQuery}`}>Open Reports</Link></Card>
          <Card className="p-5"><h2 className="font-bold">Provenance Timeline</h2>{data.datasets.flatMap(item => item.results.map(record => <p className="text-xs break-all" key={record.resultId}>{record.createdAt} — Result {record.resultId}</p>))}<p className="text-xs">Only persisted processing records are listed here.</p></Card>
          <Card className="p-5"><h2 className="font-bold">Notebook Preview</h2><p>Open authored notebook records to inspect their content and provenance.</p><Link to={`/notebook?${projectQuery}`}>Open full notebook</Link></Card>
        </aside></div>
      </>}
  </div></DashboardLayout>;
}
