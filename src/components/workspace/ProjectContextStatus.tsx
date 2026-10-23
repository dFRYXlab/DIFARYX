import { Link } from 'react-router-dom';
import { useProjectContext } from '../../contexts/ProjectContext';
import { scientificDisplayState } from '../../contexts/projectContextModel';

/** Shared presentation of the single authorized project context, without demo projections. */
export function ProjectContextStatus() {
  const context = useProjectContext();
  if (!context?.server) return null;
  const { status, selectedProject, organization } = context;
  return <section className="rounded-md border border-slate-200 bg-white p-3 text-xs" aria-label="Current project context">
    <label>Organization <select aria-label="Organization" value={organization.activeOrganizationId ?? ''}
      onChange={event => context.switchOrganization(event.target.value)} className="m-2 rounded border p-1">
      <option value="" disabled>Select organization</option>
      {organization.organizations.map(org => <option key={org.id} value={org.id}>{org.displayName}</option>)}
    </select></label>
    {status === 'LOADING' && <p role="status">Loading authorized projects…</p>}
    {status === 'ERROR' && <div role="alert"><p>Project catalog unavailable. No cached project is being used.</p><p>{context.error?.message}</p>
      <button className="underline" onClick={() => organization.error ? organization.refresh() : context.retry()}>Retry project catalog</button></div>}
    {status === 'NO_PROJECTS' && <p>No projects found. NO PROJECT.</p>}
    {status === 'STALE_SELECTION' && <p role="status">Previous project selection is unavailable or unauthorized. It has been cleared. Select an authorized project to continue.</p>}
    {status === 'PROJECTS_AVAILABLE_NONE_SELECTED' && <p>Projects available. No project selected.</p>}
    {!['LOADING', 'ERROR'].includes(status) && context.projects.length > 0 && <label>Selected project <select aria-label="Selected project"
      value={selectedProject?.id ?? ''} onChange={event => context.selectProject(event.target.value || null)} className="m-2 rounded border p-1">
      <option value="">No project selected</option>
      {context.projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
    </select></label>}
    {selectedProject && <><p>Current project: <strong>{selectedProject.title}</strong></p>
      <p role="status">{scientificDisplayState({ projectId: selectedProject.id, datasets: context.datasets, loading: context.scienceLoading, error: Boolean(context.scienceError) })}</p>
      {context.scienceLoading && <p>Loading dataset and saved-result state…</p>}
      {context.scienceError && <p role="alert">{context.scienceError} <button className="underline" onClick={context.retryScience}>Retry scientific state</button></p>}
      {!context.scienceLoading && !context.scienceError && context.datasets.map(dataset => <p key={dataset.id}>
        {dataset.displayFilename}: {scientificDisplayState({ projectId: selectedProject.id, datasets: [dataset] })}
        {dataset.result?.featureCount !== undefined && ` · ${dataset.result.featureCount} persisted features`}
      </p>)}
      <Link className="underline" to={`/workspace/analysis?project=${encodeURIComponent(selectedProject.id)}`}>Open selected Workspace</Link>
    </>}
  </section>;
}
