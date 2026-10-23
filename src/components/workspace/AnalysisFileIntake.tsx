import { useNavigate } from 'react-router-dom';
import { useRef } from 'react';
import { useProjectContext } from '../../contexts/ProjectContext';
import { ProjectContextStatus } from './ProjectContextStatus';
import { RawFileUpload } from './RawFileUpload';
import { ingestScientificSource } from '../../services/scientificSourceIntake';
import { usesServerScientificAuthority } from '../../services/api/scientificRecords';
import { createAnalysisSession, saveAnalysisSession, type AnalysisTechnique } from '../../data/analysisSessions';

export function AnalysisFileIntake({ technique }: { technique?: string }) {
  const context = useProjectContext();
  const currentProject = useRef(context?.selectedProjectId); currentProject.current = context?.selectedProjectId;
  const navigate = useNavigate();
  const server = usesServerScientificAuthority();
  return <div><ProjectContextStatus />
    {server && !context?.selectedProject ? <p>Select an authorized project before importing a source file.</p> :
      <RawFileUpload technique={technique} projectId={context?.selectedProjectId} onUploadSuccess={async (parsed, file, progress, signal) => {
        const projectId = context?.selectedProject?.id;
        const { run } = await ingestScientificSource(parsed, file, projectId, progress, signal);
        if (signal?.aborted || currentProject.current !== projectId) throw new DOMException('Intake context changed', 'AbortError');
        const technique = run.technique.toLowerCase() as AnalysisTechnique;
        const draft = createAnalysisSession(technique, file.name);
        const session = saveAnalysisSession({ ...draft, source: 'user_uploaded', uploadedRunId: run.id,
          projectId, projectName: context?.selectedProject?.title, status: 'draft',
          processingState: 'Source saved; no persisted processing Result selected',
          processingLog: [run.parserExecution?.message ?? 'Parser origin unavailable', `Source dataset: ${run.id}`, 'Scientific validation has not run.'] });
        const params = new URLSearchParams({ source: 'user_uploaded', upload: run.id, sessionId: session.analysisId });
        if (projectId) params.set('project', projectId);
        navigate(`/workspace/${technique}?${params}`);
      }} />}
  </div>;
}
