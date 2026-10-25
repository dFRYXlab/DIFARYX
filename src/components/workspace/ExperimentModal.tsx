import React, { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronRight, FilePlus2, LockKeyhole, Upload, X } from 'lucide-react';
import { Button } from '../ui/Button';
import {
  DEFAULT_PROJECT_ID,
  DemoDataset,
  DemoExperiment,
  DemoProject,
  Technique,
  demoProjects,
  getProject,
  normalizeTechnique,
} from '../../data/demoProjects';
import {
  ExperimentConditionLock,
  createDraftExperimentConditionLock,
  getConditionBoundaryNotes,
  lockExperimentConditions,
  unlockExperimentConditions,
  readLocalConditionRecords,
  saveLocalConditionExperiment,
} from '../../data/experimentConditionLock';
import { getRegistryProject } from '../../data/demoProjectRegistry';
import { experimentSourceBoundary, parseExperimentFile, prepareExperimentDataset, type ExperimentFileSource } from './experimentModalSource';
import { recordNamespace } from '../../utils/recordNamespace';
import { scientificOrganizationId, usesServerScientificAuthority } from '../../services/api/scientificRecords';
import { makeRequest } from '../../services/api/client';
import { createExperiment, updateExperiment, pendingExperiment, experimentProjection, experimentCreated, experimentSaveNotice, type ExperimentCreated, type ServerExperiment } from '../../services/api/experiments';
import { getDataset } from '../../data/demoProjects';

interface ExperimentModalProps {
  open: boolean;
  defaultProjectId?: string;
  initialMode?: ModeId;
  onClose: () => void;
  onCreated: (outcome: ExperimentCreated) => void | Promise<void>;
  initialExperiment?: DemoExperiment;
  serverExperiment?: ServerExperiment;
  onUpdated?: () => void | Promise<void>;
}

type StepId = 'project' | 'mode' | 'data' | 'conditions' | 'review';
type ProjectSource = 'existing' | 'new';
type DatasetSource = 'bundled' | 'upload' | 'later' | 'existing';
type DatasetRole = 'primary' | 'supporting' | 'replicate' | 'validation';
type ModeId = 'research' | 'rd' | 'analytical';

const STEPS: Array<{ id: StepId; number: number; label: string }> = [
  { id: 'project', number: 1, label: 'Project' },
  { id: 'mode', number: 2, label: 'Mode' },
  { id: 'data', number: 3, label: 'Data' },
  { id: 'conditions', number: 4, label: 'Conditions' },
  { id: 'review', number: 5, label: 'Review' },
];

const conditionTechniques: Technique[] = ['XRD', 'XPS', 'FTIR', 'Raman'];

const MODE_OPTIONS: Record<ModeId, { label: string; desc: string; expectedOutput: string }> = {
  research: {
    label: 'Research Mode',
    desc: 'Discussion-ready scientific interpretation with validation boundaries.',
    expectedOutput: 'Discussion-ready scientific interpretation',
  },
  rd: {
    label: 'R&D Mode',
    desc: 'Technical decision memo for development and next-action review.',
    expectedOutput: 'Technical decision memo',
  },
  analytical: {
    label: 'Analytical Mode',
    desc: 'Analytical report and QA/QC status for a bounded method scope.',
    expectedOutput: 'Analytical report / QA-QC status',
  },
};

const MODE_FIELDS: Record<ModeId, Array<{ key: string; label: string; placeholder: string }>> = {
  research: [
    { key: 'scientificQuestion', label: 'Scientific question', placeholder: 'What material claim should this evidence evaluate?' },
    { key: 'hypothesis', label: 'Hypothesis', placeholder: 'Working interpretation, pending validation' },
    { key: 'evidenceObjective', label: 'Evidence objective', placeholder: 'Signal evidence needed before discussion' },
    { key: 'publicationClaimScope', label: 'Publication claim scope', placeholder: 'Publication-level claims remain validation-limited' },
  ],
  rd: [
    { key: 'developmentGoal', label: 'Development goal', placeholder: 'Process, formulation, or performance target' },
    { key: 'decisionCriterion', label: 'Decision criterion', placeholder: 'What would move this run forward?' },
    { key: 'technicalRisk', label: 'Technical risk', placeholder: 'Known risk, uncertainty, or blocked claim' },
    { key: 'nextActionFormat', label: 'Next action format', placeholder: 'Memo, follow-up experiment, or design review' },
  ],
  analytical: [
    { key: 'sampleType', label: 'Sample type', placeholder: 'Batch, control, unknown, replicate, or support sample' },
    { key: 'methodSop', label: 'Method / SOP', placeholder: 'User-provided method or pending SOP reference' },
    { key: 'acceptanceCriteria', label: 'Acceptance criteria', placeholder: 'Bounded acceptance or review criteria' },
    { key: 'qaqcRequirement', label: 'QA/QC requirement', placeholder: 'Replicate, calibration, control, or reviewer check' },
  ],
};

const TECHNIQUE_PRESETS: Record<Technique, { measurement: string[]; processing: string[]; validation: string[]; boundary: string }> = {
  XRD: {
    measurement: ['radiation/source', 'scan range', 'step size'],
    processing: ['baseline correction', 'peak detection'],
    validation: ['reference validation', 'refinement required'],
    boundary: 'Phase evidence remains validation-limited until reference validation and refinement are reviewed.',
  },
  XPS: {
    measurement: ['calibration reference', 'charge correction', 'core levels'],
    processing: ['deconvolution required'],
    validation: ['surface-sensitive boundary'],
    boundary: 'XPS is surface-sensitive and does not establish bulk composition alone.',
  },
  FTIR: {
    measurement: ['acquisition mode', 'wavenumber range', 'ATR/transmission'],
    processing: ['baseline correction'],
    validation: ['band assignment scope'],
    boundary: 'FTIR provides qualitative bonding or functional-group context.',
  },
  Raman: {
    measurement: ['laser wavelength', 'power', 'integration time'],
    processing: ['fluorescence/noise note'],
    validation: ['mode assignment scope'],
    boundary: 'Raman supports local vibrational context and requires crystallographic validation for phase claims.',
  },
};

function createModeSetupState(): Record<ModeId, Record<string, string>> {
  return {
    research: Object.fromEntries(MODE_FIELDS.research.map((field) => [field.key, ''])),
    rd: Object.fromEntries(MODE_FIELDS.rd.map((field) => [field.key, ''])),
    analytical: Object.fromEntries(MODE_FIELDS.analytical.map((field) => [field.key, ''])),
  };
}

function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'project';
}

function makeLocalProjectId(name = 'project') {
  return `local-${slugify(name)}-${Date.now().toString(36)}`;
}

function getTemplateProjectPeaks() {
  return [
    { position: 18.4, intensity: 34, label: '(111)' },
    { position: 30.2, intensity: 52, label: '(220)' },
    { position: 35.6, intensity: 92, label: '(311)' },
    { position: 43.3, intensity: 55, label: '(400)' },
    { position: 57.2, intensity: 42, label: '(511)' },
  ];
}

function ConditionGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-background/70 p-3">
      <div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-text-main">{title}</div>
      <div className="grid gap-2">{children}</div>
    </div>
  );
}

function ConditionInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-[11px] font-semibold text-text-muted">
      {label}
      <input
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        placeholder="user-provided or pending confirmation"
        className="mt-1 w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-text-main placeholder:text-text-muted/50 focus:border-primary focus:outline-none"
      />
    </label>
  );
}

function ConditionCheckbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-2 text-[11px] font-semibold text-text-muted">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-3.5 w-3.5 accent-primary"
      />
      {label}
    </label>
  );
}

function TextInput({
  label,
  value,
  onChange,
  required,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="text-xs font-semibold text-text-muted">
      {label}
      <input
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-main placeholder:text-text-muted/50 focus:border-primary focus:outline-none"
      />
    </label>
  );
}

function TextAreaInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="text-xs font-semibold text-text-muted">
      {label}
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="mt-1 h-20 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-main placeholder:text-text-muted/50 focus:border-primary focus:outline-none"
      />
    </label>
  );
}

function SummaryRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">{label}</div>
      <div className="mt-1 text-sm font-semibold text-text-main">{value}</div>
    </div>
  );
}

import { useProjectContext } from '../../contexts/ProjectContext';
import { ProjectContextStatus } from './ProjectContextStatus';
import { serverProjectProjection } from '../../services/api/scientificRecords';
import type { ProjectResponse } from '../../services/api/types';

export function ExperimentModal(props: ExperimentModalProps) {
  // A closed dialog must not initialize project-dependent draft state.
  if (!props.open) return null;
  return <OpenExperimentModal {...props} />;
}

function OpenExperimentModal(props: ExperimentModalProps) {
  const context = useProjectContext();
  const id = context?.server ? context.selectedProjectId : props.defaultProjectId ?? DEFAULT_PROJECT_ID;
  const selected = id ? (context?.server
    ? context.projects.find(project => project.id === id)
    : getProject(id)) : null;
  let ownershipReady = !usesServerScientificAuthority();
  if (usesServerScientificAuthority() && context?.server && selected) {
    try {
      ownershipReady = scientificOrganizationId() === context.organization.activeOrganizationId
        && (selected as ProjectResponse).organizationId === context.organization.activeOrganizationId;
    } catch { /* Missing verified scope remains unavailable, never Demo authority. */ }
  }
  if (!ownershipReady || !selected || (props.initialExperiment && props.initialExperiment.projectId!==id)
    || (props.serverExperiment && (props.serverExperiment.projectId !== id || props.serverExperiment.organizationId !== scientificOrganizationId()))
    || (usesServerScientificAuthority() && (!context?.server || context.status !== 'PROJECT_SELECTED'))) return <div role="dialog" aria-modal="true" aria-label="Experiment project required" className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center">
    <div className="bg-white rounded-lg p-6 max-w-lg"><h2>Project required for this experiment</h2>
      <p>Select an available authorized project before configuring its experiment. No default project has been substituted.</p>
      <ProjectContextStatus /><button onClick={props.onClose}>Close</button></div>
  </div>;
  const initialProject = context?.server ? serverProjectProjection(selected as ProjectResponse) : selected as DemoProject;
  return <ExperimentModalContent key={`${recordNamespace()}:${id}:${props.serverExperiment?.experimentId ?? props.initialExperiment?.id ?? 'new'}`} {...props} defaultProjectId={id!} initialProject={initialProject} />;
}

function ExperimentModalContent({ open, defaultProjectId = DEFAULT_PROJECT_ID, initialMode = 'research', onClose, onCreated, onUpdated, initialExperiment, serverExperiment, initialProject }: ExperimentModalProps & { initialProject: DemoProject }) {
  const context = useProjectContext();
  const availableProjects = context?.server ? context.projects.map(serverProjectProjection) : demoProjects;
  const resolveProject = (id: string) => availableProjects.find(project => project.id === id) ?? null;
  const [activeStep, setActiveStep] = useState<StepId>('project');
  const [projectSource, setProjectSource] = useState<ProjectSource>('existing');
  const [projectId, setProjectId] = useState(defaultProjectId);
  const selectedProject = resolveProject(projectId) ?? initialProject;
  const [localProjectId, setLocalProjectId] = useState(() => makeLocalProjectId());
  const [newProject, setNewProject] = useState({
    projectName: '',
    materialSystem: '',
    researchDomain: '',
    projectObjective: '',
    techniqueScope: ['XRD'] as Technique[],
  });
  const [projectCreateError, setProjectCreateError] = useState('');
  const projectCreateInFlight = useRef(false);
  const [technique, setTechnique] = useState<Technique>(selectedProject.techniques[0] ?? 'XRD');
  const [datasetSource, setDatasetSource] = useState<DatasetSource>(context?.server ? 'upload' : 'bundled');
  const [datasetRole, setDatasetRole] = useState<DatasetRole>('primary');
  const [parsedUpload, setParsedUpload] = useState<ExperimentFileSource | null>(null);
  const [uploadMessage, setUploadMessage] = useState('');
  const [parsePending, setParsePending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [storedExperiment, setStoredExperiment] = useState(serverExperiment);
  const editing = Boolean(serverExperiment || initialExperiment);
  const [selectedDatasetId, setSelectedDatasetId] = useState(serverExperiment?.datasetId ?? initialExperiment?.datasetIds[0] ?? '');
  const pendingSource=useRef<{datasetId:string|null;hash:string|null} | null>(null);
  const [datasetCatalog, setDatasetCatalog] = useState<Array<{id:string;displayFilename:string;technique:string}>>([]);
  const [datasetError, setDatasetError] = useState('');
  const [datasetRetry, setDatasetRetry] = useState(0);
  const sourceSaved = useRef<{dataset:DemoDataset;source:ExperimentFileSource;owner:string} | null>(null);
  const acknowledged = useRef<ExperimentCreated | 'updated' | null>(null);
  const localCreateAttempt = useRef<{ owner: string; input: DemoExperiment } | null>(null);
  const [localCreatePending, setLocalCreatePending] = useState(false);
  const parseAttempt = useRef(0);
  const saveInFlight = useRef(false);
  const sourceOperation = useRef<AbortController | null>(null);
  useEffect(() => () => { sourceOperation.current?.abort(); parseAttempt.current += 1; }, []);
  const currentDraft = useRef({ projectId: defaultProjectId, technique, context });
  const [templateMode, setTemplateMode] = useState<ModeId>(initialMode);
  const [modeSetup, setModeSetup] = useState<Record<ModeId, Record<string, string>>>(() => createModeSetupState());
  const [conditionLock, setConditionLock] = useState<ExperimentConditionLock>(() => createDraftExperimentConditionLock());
  const [form, setForm] = useState({
    experimentTitle: `${selectedProject.name} follow-up`,
    sampleName: selectedProject.name,
    materialSystem: selectedProject.material,
    fileName: `${selectedProject.id}_${technique.toLowerCase()}_experiment.xy`,
    notes: context?.server ? 'Experiment context; scientific validation has not run.' : 'Created in the DIFARYX frontend demo.',
  });

  useEffect(() => {
    if (!open) return;
    const nextProject = resolveProject(defaultProjectId);
    if (!nextProject) return;
    const nextTechnique = nextProject.techniques[0] ?? 'XRD';
    setActiveStep('project');
    setProjectSource('existing');
    setProjectId(nextProject.id);
    setLocalProjectId(makeLocalProjectId());
    setNewProject({
      projectName: '',
      materialSystem: '',
      researchDomain: '',
      projectObjective: '',
      techniqueScope: ['XRD'],
    });
    setTechnique(nextTechnique);
    setDatasetSource(context?.server ? 'upload' : 'bundled');
    setDatasetRole('primary');
    setForm({
      experimentTitle: `${nextProject.name} follow-up`,
      sampleName: nextProject.name,
      materialSystem: nextProject.material,
      fileName: `${nextProject.id}_${nextTechnique.toLowerCase()}_experiment.xy`,
      notes: context?.server ? 'Experiment context; scientific validation has not run.' : 'Created in the DIFARYX frontend demo.',
    });
    setParsedUpload(null);
    setUploadMessage('');
    setTemplateMode(initialMode);
    setModeSetup(createModeSetupState());
    setConditionLock(createDraftExperimentConditionLock());
  }, [defaultProjectId, open, initialMode]);

  useEffect(() => {
    if (!open) return;
    try {
      const pending = context?.server && !editing ? pendingExperiment(defaultProjectId) : null;
      if (pending) pendingSource.current={datasetId:pending.datasetId,hash:pending.sourceSha256};
      const existing = serverExperiment ? experimentProjection(serverExperiment) : initialExperiment;
      const metadata = existing ?? pending?.metadata;
      if (!metadata) return;
      setTechnique(metadata.technique);
      setForm({experimentTitle:metadata.title,sampleName:metadata.sampleName,materialSystem:metadata.materialSystem,
        fileName:existing?.fileName ?? '',notes:metadata.notes});
      setTemplateMode(metadata.templateMode ?? 'research');
      setNewProject(current=>({...current,projectObjective:serverExperiment?.metadata.objective ?? pending?.metadata.objective ?? existing?.projectObjective ?? ''}));
      setModeSetup(current=>({...current,[metadata.templateMode ?? 'research']:metadata.modeSetup ?? {}}));
      setDatasetRole(metadata.datasetRole ?? 'primary');
      const id = serverExperiment?.datasetId ?? existing?.datasetIds[0] ?? pending?.datasetId;
      setSelectedDatasetId(id ?? '');
      setDatasetSource(id ? 'existing' : 'later');
      setConditionLock(existing?.conditionLock ?? pending?.conditions ?? createDraftExperimentConditionLock());
      setActiveStep(editing ? 'conditions' : 'project');
    } catch(error) {setSaveError(error instanceof Error ? error.message : 'Pending save is unavailable');}
  },[open,defaultProjectId,serverExperiment?.experimentId,initialExperiment?.id]);

  useEffect(() => {
    if (!context?.server || !open) return;
    const controller=new AbortController();const owner=recordNamespace();
    setDatasetCatalog([]);setDatasetError('');
    (async()=>{
      try {
        const datasets:Array<{id:string;displayFilename:string;technique:string}>=[];let cursor:string|null=null;
        do {
          const page=await makeRequest(`/api/v1/datasets?project_id=${encodeURIComponent(projectId)}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
            {organizationId:scientificOrganizationId(),signal:controller.signal});
          if (!Array.isArray(page.items)) throw new Error('Invalid Dataset catalog');
          for (const dataset of page.items) {
            if (dataset.projectId!==projectId || dataset.organizationId!==scientificOrganizationId()) throw new Error('Dataset ownership mismatch');
            if (dataset.originalObjectId && !['invalid','quarantined','cancelled','expired','failed'].includes(dataset.datasetStatus)) datasets.push(dataset);
          }
          cursor=page.nextCursor ?? null;
        } while(cursor);
        if (!controller.signal.aborted && recordNamespace()===owner) setDatasetCatalog(datasets);
      } catch(error) {if (!controller.signal.aborted && recordNamespace()===owner) setDatasetError(error instanceof Error ? error.message : 'Dataset catalog unavailable');}
    })();
    return ()=>controller.abort();
  },[context?.server,open,projectId,datasetRetry]);

  const activeTechniqueScope = projectSource === 'new'
    ? newProject.techniqueScope
    : context?.server ? ['XRD','XPS','FTIR','Raman'] as Technique[] : selectedProject.techniques;

  const activeProject: DemoProject = useMemo(() => {
    if (projectSource === 'existing') return selectedProject;

    const projectName = newProject.projectName.trim() || 'New local project';
    const materialSystem = newProject.materialSystem.trim() || 'User-provided material system';
    const techniqueScope = newProject.techniqueScope.length ? newProject.techniqueScope : [technique];

    return {
      id: localProjectId,
      name: projectName,
      material: materialSystem,
      objective: newProject.projectObjective || 'Local project created from the New Experiment workflow.',
      techniques: techniqueScope,
      techniqueMetadata: techniqueScope.map((item) => ({
        key: item,
        label: item,
        role: item === technique ? 'primary' : 'supporting',
        status: item === technique ? 'ready' : 'pending',
        dataAvailable: item === technique,
      })),
      evidenceSources: [],
      status: 'Demo dataset ready',
      claimStatus: 'partial',
      validationState: 'requires_validation',
      phase: materialSystem,
      lastUpdated: 'local draft',
      createdDate: new Date().toISOString().slice(0, 10),
      summary: newProject.projectObjective || 'Local project created from the New Experiment workflow.',
      xrdPeaks: getTemplateProjectPeaks(),
      evidence: ['Dataset is ready for processing; interpretation requires validation.'],
      validationGaps: [
        {
          id: `${localProjectId}-initial-validation`,
          description: 'Process experimental evidence before making a material claim.',
          severity: 'moderate',
          suggestedResolution: 'Run the selected technique workspace and review extracted evidence.',
        },
      ],
      nextDecisions: [],
      recommendations: ['Process the selected signal before review or export.'],
      reportReadiness: {
        notebookReady: false,
        exportReady: false,
        readinessPercent: 25,
        label: 'Setup ready',
      },
      notebook: {
        title: `${projectName} experiment record`,
        pipeline: ['Project created locally.', 'Dataset source selected.', 'Experiment conditions locked by user.'],
        peakDetection: 'Feature detection is pending workspace processing.',
        phaseIdentification: 'No material-specific claim is generated before processing evidence is reviewed.',
      },
      history: [],
      workspace: techniqueScope.length > 1 ? 'multi' : 'xrd',
    };
  }, [localProjectId, newProject.materialSystem, newProject.projectName, newProject.projectObjective, newProject.techniqueScope, projectSource, selectedProject, technique]);
  const storageState = useMemo(() => context?.server ? {status:'missing' as const,experiments:[]} : readLocalConditionRecords(activeProject.id), [activeProject.id,context?.server]);
  currentDraft.current = { projectId: activeProject.id, technique, context };
  const sourceBoundary = datasetSource === 'existing' || (datasetSource === 'later' && (!context?.server || projectSource === 'existing'))
    ? null : experimentSourceBoundary(Boolean(context?.server), projectSource, datasetSource);

  const effectiveProjectName = projectSource === 'new'
    ? newProject.projectName.trim() || 'New local project'
    : selectedProject.name;
  const effectiveMaterialSystem = projectSource === 'new'
    ? newProject.materialSystem.trim()
    : form.materialSystem.trim();
  const effectiveSampleName = projectSource === 'new'
    ? newProject.projectName.trim() || form.sampleName.trim()
    : form.sampleName.trim();
  const effectiveExperimentTitle = projectSource === 'new'
    ? form.experimentTitle.trim() || `${effectiveProjectName} initial run`
    : form.experimentTitle.trim();

  const selectedPreset = TECHNIQUE_PRESETS[technique];
  const stepIndex = STEPS.findIndex((step) => step.id === activeStep);

  const handleProjectChange = (nextProjectId: string) => {
    if (editing) return;
    const nextProject = resolveProject(nextProjectId);
    if (!nextProject) return;
    const nextTechnique = nextProject.techniques[0] ?? 'XRD';
    setProjectId(nextProject.id);
    setTechnique(nextTechnique);
    setForm((current) => ({
      ...current,
      experimentTitle: `${nextProject.name} follow-up`,
      sampleName: nextProject.name,
      materialSystem: nextProject.material,
      fileName: `${nextProject.id}_${nextTechnique.toLowerCase()}_experiment.xy`,
    }));
    // Auto-fill project objective from demo project summary if available
    if (nextProject.summary && projectSource === 'existing') {
      setNewProject((current) => ({
        ...current,
        projectObjective: nextProject.summary,
      }));
    }
    setParsedUpload(null);
    parseAttempt.current += 1;
    setParsePending(false);
    setUploadMessage('');
    setConditionLock(createDraftExperimentConditionLock());
  };

  const handleProjectSourceChange = (source: ProjectSource) => {
    if (editing) return;
    setProjectSource(source);
    setConditionLock(createDraftExperimentConditionLock());
    setParsedUpload(null);
    parseAttempt.current += 1;
    setParsePending(false);
    if (source === 'existing') {
      handleProjectChange(projectId);
      return;
    }

    const nextTechnique = newProject.techniqueScope[0] ?? 'XRD';
    setTechnique(nextTechnique);
    setForm((current) => ({
      ...current,
      experimentTitle: newProject.projectName ? `${newProject.projectName} initial run` : 'New project initial run',
      sampleName: newProject.projectName,
      materialSystem: newProject.materialSystem,
      fileName: `${localProjectId}_${nextTechnique.toLowerCase()}_experiment.xy`,
    }));
  };

  const handleTechniqueChange = (value: string) => {
    const nextTechnique = normalizeTechnique(value);
    setTechnique(nextTechnique);
    setParsedUpload(null);
    parseAttempt.current += 1;
    setParsePending(false);
    setForm((current) => ({
      ...current,
      fileName: `${activeProject.id}_${nextTechnique.toLowerCase()}_experiment.xy`,
    }));
    setConditionLock((current) => ({
      ...current,
      userConfirmed: false,
      lockedAt: undefined,
      completenessStatus: 'draft',
    }));
  };

  const updateNewProjectField = (field: keyof Omit<typeof newProject, 'techniqueScope'>, value: string) => {
    setNewProject((current) => ({ ...current, [field]: value }));
    if (field === 'projectName') {
      setForm((current) => ({
        ...current,
        experimentTitle: current.experimentTitle === 'New project initial run' || !current.experimentTitle
          ? `${value || 'New project'} initial run`
          : current.experimentTitle,
        sampleName: value,
      }));
    }
    if (field === 'materialSystem') {
      setForm((current) => ({ ...current, materialSystem: value }));
    }
  };

  const useDemoStarter = () => {
    const starterProject = getRegistryProject('fe3o4-nanoparticles');
    const starterTechnique = technique || starterProject._raw.techniques[0] || 'FTIR';
    const starterValues = {
      projectName: starterProject.title,
      materialSystem: starterProject.materialSystem,
      researchDomain: starterProject.jobType === 'rd' ? 'R&D characterization' : `${starterProject.jobType} characterization`,
      projectObjective: starterProject.objective,
      techniqueScope: starterProject._raw.techniques,
    };
    setNewProject(starterValues);
    setTechnique(starterTechnique);
    setForm((current) => ({
      ...current,
      experimentTitle: `${starterValues.projectName} initial run`,
      sampleName: starterValues.projectName,
      materialSystem: starterValues.materialSystem,
      fileName: `${localProjectId}_${starterTechnique.toLowerCase()}_experiment.xy`,
    }));
  };

  const toggleNewProjectTechnique = (item: Technique) => {
    setNewProject((current) => {
      const exists = current.techniqueScope.includes(item);
      const nextScope = exists
        ? current.techniqueScope.filter((tech) => tech !== item)
        : [...current.techniqueScope, item];
      const safeScope = nextScope.length ? nextScope : [item];

      if (!safeScope.includes(technique)) {
        setTechnique(safeScope[0]);
        setForm((formState) => ({
          ...formState,
          fileName: `${localProjectId}_${safeScope[0].toLowerCase()}_experiment.xy`,
        }));
      }

      return { ...current, techniqueScope: safeScope };
    });
    setConditionLock(createDraftExperimentConditionLock());
  };

  const createServerProject = async () => {
    if (!context?.server || editing || projectCreateInFlight.current) return;
    const title = newProject.projectName.trim();
    if (!title) { setProjectCreateError('Project name is required.'); return; }
    projectCreateInFlight.current = true;
    setProjectCreateError('');
    try {
      // This action saves only the existing Project contract, never an Experiment/source.
      const project = await context.createProject({ title, description: newProject.projectObjective.trim() || undefined });
      setProjectId(project.id);
      setProjectSource('existing');
      setParsedUpload(null);
      setConditionLock(createDraftExperimentConditionLock());
    } catch (error) {
      setProjectCreateError(error instanceof Error ? error.message : 'Project Create acknowledgement was not received.');
    } finally { projectCreateInFlight.current = false; }
  };

  const updateModeSetup = (mode: ModeId, field: string, value: string) => {
    setModeSetup((current) => ({
      ...current,
      [mode]: {
        ...current[mode],
        [field]: value,
      },
    }));
  };

  const updateConditionGroup = <
    Group extends 'synthesisConditions' | 'measurementConditions' | 'processingConditions',
    Field extends keyof NonNullable<ExperimentConditionLock[Group]>,
  >(
    group: Group,
    field: Field,
    value: string,
  ) => {
    setConditionLock((current) => ({
      ...current,
      [group]: {
        ...(current[group] ?? {}),
        [field]: value,
      },
      userConfirmed: false,
      lockedAt: undefined,
      completenessStatus: 'draft',
    }));
  };

  const updateValidationCondition = (
    field: 'replicateRequired' | 'referenceValidationRequired' | 'refinementRequired' | 'publicationClaimAllowed',
    value: boolean,
  ) => {
    setConditionLock((current) => ({
      ...current,
      validationConditions: {
        ...(current.validationConditions ?? { crossTechniqueRequired: [] }),
        [field]: value,
      },
      userConfirmed: false,
      lockedAt: undefined,
      completenessStatus: 'draft',
    }));
  };

  const toggleCrossTechniqueRequirement = (nextTechnique: string) => {
    setConditionLock((current) => {
      const currentRequired = current.validationConditions?.crossTechniqueRequired ?? [];
      const nextRequired = currentRequired.includes(nextTechnique)
        ? currentRequired.filter((item) => item !== nextTechnique)
        : [...currentRequired, nextTechnique];

      return {
        ...current,
        validationConditions: {
          ...(current.validationConditions ?? {}),
          crossTechniqueRequired: nextRequired,
        },
        userConfirmed: false,
        lockedAt: undefined,
        completenessStatus: 'draft',
      };
    });
  };

  const handleLockConditions = () => {
    setConditionLock((current) => lockExperimentConditions(current));
  };

  const handleDatasetSourceChange = (source: DatasetSource) => {
    setDatasetSource(source);
    if (source==='later') setForm(current=>({...current,fileName:''}));
    setConditionLock(current => unlockExperimentConditions(current));
    setSaveError('');
    if (source !== 'upload') {
      parseAttempt.current += 1;
      setParsePending(false);
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    handleDatasetSourceChange('upload');
    sourceOperation.current?.abort();
    const controller = new AbortController(); sourceOperation.current = controller;
    setParsedUpload(null);
    setParsePending(true);
    const attempt = ++parseAttempt.current;
    const sourceProjectId = activeProject.id;
    const sourceTechnique = technique;
    try {
      const parsed = await parseExperimentFile(file, sourceTechnique, sourceProjectId, controller.signal);
      if (attempt !== parseAttempt.current || currentDraft.current.projectId !== sourceProjectId || currentDraft.current.technique !== sourceTechnique) return;
      setParsedUpload(parsed);
      setForm((current) => ({ ...current, fileName: file.name }));
      setUploadMessage(`${parsed.points.length} coordinate pairs parsed locally from ${file.name}. Source bytes are not saved by condition confirmation. Scientific validation has not run.`);
    } catch (err: any) {
      if (attempt !== parseAttempt.current) return;
      setParsedUpload(null);
      setForm((current) => ({ ...current, fileName: file.name }));
      setUploadMessage(err?.message || 'Could not parse that file. At least 10 valid coordinate pairs required.');
    } finally {
      if (attempt === parseAttempt.current) setParsePending(false);
    }
  };

  const projectReady = projectSource === 'existing'
    ? Boolean(projectId && effectiveExperimentTitle && effectiveSampleName && effectiveMaterialSystem)
    : Boolean(
      newProject.projectName.trim() &&
      newProject.materialSystem.trim() &&
      newProject.researchDomain.trim() &&
      newProject.projectObjective.trim() &&
      newProject.techniqueScope.length > 0,
    );
  const modeReady = Boolean(templateMode);
  const uploadValid = datasetSource === 'upload' ? Boolean(parsedUpload && parsedUpload.points.length >= 10) : true;
  const dataReady = Boolean(datasetRole && uploadValid && (datasetSource === 'later' || datasetSource === 'existing' ? datasetSource === 'later' || selectedDatasetId : form.fileName.trim()));
  const conditionsReady = Boolean(conditionLock);
  const readyToCreate = projectReady && modeReady && dataReady && conditionsReady && !parsePending;

  // Build specific missing field checklist
  const missingItems: string[] = [];
  if (!projectReady) {
    if (projectSource === 'existing') {
      if (!effectiveExperimentTitle) missingItems.push('Add experiment title');
      if (!effectiveSampleName) missingItems.push('Add sample name');
      if (!effectiveMaterialSystem) missingItems.push('Add material system');
    } else {
      if (!newProject.projectName.trim()) missingItems.push('Add project name');
      if (!newProject.materialSystem.trim()) missingItems.push('Add material system');
      if (!newProject.researchDomain.trim()) missingItems.push('Add research domain');
      if (!newProject.projectObjective.trim()) missingItems.push('Add project objective');
      if (newProject.techniqueScope.length === 0) missingItems.push('Select at least one technique');
    }
  }
  if (!modeReady) missingItems.push('Select a workflow mode');
  if (!dataReady) {
    if (!datasetSource) missingItems.push('Select a data source');
    if (!form.fileName.trim()) missingItems.push('Add dataset/file name');
    if (!datasetRole) missingItems.push('Select dataset role');
    if (datasetSource === 'upload' && (!parsedUpload || parsedUpload.points.length < 10)) {
      missingItems.push('Valid uploaded dataset (at least 10 coordinate pairs required)');
    }
  }
  if (!conditionsReady) missingItems.push('Lock experiment conditions');

  const goToNextStep = () => {
    const nextStep = STEPS[Math.min(STEPS.length - 1, stepIndex + 1)];
    setActiveStep(nextStep.id);
  };

  const goToPreviousStep = () => {
    const previousStep = STEPS[Math.max(0, stepIndex - 1)];
    setActiveStep(previousStep.id);
  };

  const buildNotes = () => {
    const setupLines = MODE_FIELDS[templateMode]
      .map((field) => {
        const value = modeSetup[templateMode][field.key]?.trim();
        return value ? `${field.label}: ${value}` : '';
      })
      .filter(Boolean);

    return [
      form.notes.trim(),
      `Mode: ${MODE_OPTIONS[templateMode].label}.`,
      `Dataset source: ${datasetSource}; role: ${datasetRole}.`,
      projectSource === 'new' ? `New project domain: ${newProject.researchDomain}. Objective: ${newProject.projectObjective}.` : '',
      setupLines.length ? `Mode setup: ${setupLines.join(' | ')}` : 'Mode setup fields pending user detail.',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleSave = async () => {
    if (activeStep !== 'review' || sourceBoundary || (!readyToCreate && !acknowledged.current) || saveInFlight.current) return;

    if (datasetSource === 'upload' && (!parsedUpload || parsedUpload.points.length < 10)) {
      return;
    }

    const savedProjectId = activeProject.id;
    const savedFileName = form.fileName.trim() || `${savedProjectId}_${technique.toLowerCase()}_experiment.xy`;
    const savedSampleName = effectiveSampleName || effectiveProjectName;
    const savedMaterialSystem = effectiveMaterialSystem || activeProject.material;
    const savedTitle = effectiveExperimentTitle || `${effectiveProjectName} experiment run`;

    saveInFlight.current = true;
    const sourceController = new AbortController(); sourceOperation.current = sourceController;
    setSaving(true);
    setSaveError('');
    let savedDataset: DemoDataset | null = null;
    let conditionSaved = false;
    try {
      const owner = recordNamespace();
      const assertCurrent = () => {
        if (sourceController.signal.aborted) throw new DOMException('Scientific source intake cancelled; reconcile any acknowledged source in the original project.', 'AbortError');
        const current = currentDraft.current;
        if (recordNamespace() !== owner || current.projectId !== savedProjectId || current.technique !== technique) {
          throw new Error('Project, technique or organization changed. Reconcile any in-flight save in its original context.');
        }
        if (context?.server && (!current.context?.server || current.context.status !== 'PROJECT_SELECTED' || current.context.error
          || current.context.organization.activeOrganizationId !== scientificOrganizationId()
          || !current.context.projects.some(project => project.id === savedProjectId && project.organizationId === scientificOrganizationId()))) {
          throw new Error('This project is not in the current authorized organization catalog.');
        }
      };
      assertCurrent();
      if (!context?.server && !editing && localCreateAttempt.current && !acknowledged.current) {
        const attempt = localCreateAttempt.current;
        if (attempt.owner !== owner || attempt.input.projectId !== savedProjectId || attempt.input.technique !== technique) {
          throw new Error('The original local Create belongs to a different context. Reconcile it before another save.');
        }
        const restored = saveLocalConditionExperiment(attempt.input, { reconcileCreate: true });
        assertCurrent();
        acknowledged.current = experimentCreated({ experimentId: restored.id, projectId: restored.projectId, datasetId: restored.datasetIds[0] ?? null }, 'demo_local');
      }
      if (!acknowledged.current) {
        if (context?.server && !editing) {
          const pending=pendingExperiment(savedProjectId);
          if (pending?.datasetId && datasetSource==='upload' && sourceSaved.current?.source!==parsedUpload) {
            throw new Error(`Dataset ${pending.datasetId} already belongs to an unresolved Create. Reopen the pending draft to reconcile before another upload.`);
          }
        }
        if (!context?.server) {
          const localState=readLocalConditionRecords();
          if (localState.status==='unavailable') throw new Error(`Condition storage is unavailable: ${localState.error}`);
        }
        let datasetId: string | null = datasetSource === 'existing' ? selectedDatasetId || null : null;
        if (editing && datasetSource==='later') datasetId=storedExperiment?.datasetId ?? initialExperiment?.datasetIds[0] ?? null;
        if (datasetSource === 'upload' || datasetSource === 'bundled') {
          if (datasetSource === 'upload' && sourceSaved.current?.source === parsedUpload && sourceSaved.current.owner === owner) {
            savedDataset=sourceSaved.current.dataset;
          } else {
            savedDataset = await prepareExperimentDataset({server:Boolean(context?.server),projectSource,source:datasetSource,
              project:activeProject,technique,uploaded:parsedUpload,fileName:savedFileName,sampleName:savedSampleName,
              title:savedTitle,materialSystem:savedMaterialSystem,notes:buildNotes(),assertCurrent,signal:sourceController.signal,
              onProgress: (stage, run) => {
                if (sourceController.signal.aborted) return;
                setUploadMessage(stage === 'SAVED' && run ? `Source ${run.id} saved; Experiment association is still pending. Scientific processing was not started by this intake.` : `Source intake: ${stage}`);
              }});
            if (datasetSource==='upload' && parsedUpload) sourceSaved.current={dataset:savedDataset,source:parsedUpload,owner};
          }
          datasetId=savedDataset.id;
        }
        assertCurrent();
        if (context?.server) {
          const input={metadata:{title:savedTitle,technique,objective:newProject.projectObjective,
            sampleName:savedSampleName,materialSystem:savedMaterialSystem,notes:form.notes,templateMode,modeSetup:modeSetup[templateMode],datasetRole},
            conditions:conditionLock,datasetId,sourceSha256:datasetSource==='upload' ? parsedUpload?.sha256 ?? null
              : pendingSource.current?.datasetId===datasetId ? pendingSource.current.hash : null};
          const saved=storedExperiment ? await updateExperiment(storedExperiment,input) : await createExperiment(savedProjectId,input);
          assertCurrent();
          setStoredExperiment(saved);setConditionLock(saved.conditions);
          acknowledged.current=editing ? 'updated' : experimentCreated(saved,'server');
        } else {
          const dataset= savedDataset ?? (datasetId ? getDataset(datasetId) : null);
          if (datasetId && (!dataset || dataset.projectId!==savedProjectId || dataset.technique!==technique)) throw new Error('Demo Dataset is not in this Experiment context');
          const input: Omit<DemoExperiment, 'id'> & { id?: string } = {
      id:initialExperiment?.id,
      projectId: savedProjectId,
      projectSource,
      projectName: effectiveProjectName,
      researchDomain: projectSource === 'new' ? newProject.researchDomain : undefined,
      projectObjective: projectSource === 'new' ? newProject.projectObjective : undefined,
      techniqueScope: activeTechniqueScope,
      templateMode,
      modeSetup: modeSetup[templateMode],
      datasetSource:datasetSource==='existing' ? initialExperiment?.datasetSource ?? 'upload' : datasetSource,
      datasetRole,
      expectedOutput: MODE_OPTIONS[templateMode].expectedOutput,
      title: savedTitle,
      sampleName: savedSampleName,
      materialSystem: savedMaterialSystem,
      technique,
      fileName: dataset?.fileName ?? '',
      operator: context?.server ? 'Not recorded' : 'Demo scientist',
      date: new Date().toISOString().slice(0, 10),
      notes: editing ? buildNotes() : dataset?.metadata.notes ?? buildNotes(),
      datasetIds: datasetId ? initialExperiment?.datasetIds.includes(datasetId) ? initialExperiment.datasetIds : [datasetId] : [],
      conditionLock,
          };
          if (!editing) {
            localCreateAttempt.current = { owner, input: { ...input, id: crypto.randomUUID() } };
            setLocalCreatePending(true);
          }
          const experiment = saveLocalConditionExperiment(localCreateAttempt.current?.input ?? input,
            editing ? undefined : { reconcileCreate: true });
          acknowledged.current=editing ? 'updated' : experimentCreated({experimentId:experiment.id,projectId:experiment.projectId,datasetId},'demo_local');
        }
      }
      conditionSaved = true;
      if (acknowledged.current==='updated') await onUpdated?.();
      else await onCreated(acknowledged.current!);
      onClose();
    } catch (error) {
      if(context?.server && !editing && !acknowledged.current) {
        try {const pending=pendingExperiment(savedProjectId);if(pending) pendingSource.current={datasetId:pending.datasetId,hash:pending.sourceSha256};}
        catch { /* Preserve the original failure; corrupt retry state already requires reconciliation. */ }
      }
      setSaveError(`${conditionSaved ? 'Experiment save was acknowledged; display refresh failed. Retry completion without saving again. ' : savedDataset ? `Dataset ${savedDataset.id} was saved, but Experiment association/save was not acknowledged. Retry reuses this Dataset; it remains available in the project catalog. ` : context?.server ? 'No Experiment-save acknowledgement received. Reconcile the server record before retrying when commit state is unknown. ' : ''}${error instanceof Error ? error.message : (error as {message?:string})?.message ?? 'Experiment save was not acknowledged. Reconcile before another Create.'}`);
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  if (!open) return null;

  const renderProjectStep = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        {(['existing', 'new'] as ProjectSource[]).map((source) => (
          <button
            key={source}
            type="button"
            onClick={() => handleProjectSourceChange(source)}
            className={`rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-colors ${
              projectSource === source
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-surface text-text-muted hover:border-primary/40 hover:text-text-main'
            }`}
          >
            {source === 'existing' ? 'Existing project' : 'New project'}
            <div className="mt-1 text-[11px] font-medium opacity-75">
              {source === 'existing' ? context?.server ? 'Use authorized server project context' : 'Use curated Demo project context'
                : context?.server ? 'Save an authorized server Project first' : 'Create a local project record'}
            </div>
          </button>
        ))}
      </div>

      {projectSource === 'existing' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="text-xs font-semibold text-text-muted md:col-span-2">
            Project
            <select
              aria-label="Project"
              value={projectId}
              onChange={(event) => handleProjectChange(event.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-main focus:border-primary focus:outline-none"
            >
              {availableProjects.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          <TextInput label="Experiment title" required value={form.experimentTitle} onChange={(value) => setForm((current) => ({ ...current, experimentTitle: value }))} />
          <TextInput label="Sample name" required value={form.sampleName} onChange={(value) => setForm((current) => ({ ...current, sampleName: value }))} />
          <TextInput label="Material system" required value={form.materialSystem} onChange={(value) => setForm((current) => ({ ...current, materialSystem: value }))} />
          <SummaryRow label="Default technique" value={selectedProject.techniques[0] ?? 'XRD'} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {context?.server && <div className="md:col-span-2">
            <p className="text-xs">Save the Project to the authorized server catalog first. This saves its name and objective only; sample, material and technique belong to the separately saved Experiment. No Experiment, Dataset or processing Result is created by this action.</p>
            <Button type="button" onClick={createServerProject} disabled={context.isCreatePending}>
              {context.isCreatePending ? 'Saving Project…' : 'Create server Project and select it'}
            </Button>
            {projectCreateError && <p role="alert">{projectCreateError}</p>}
          </div>}
          <div className="md:col-span-2 flex items-center justify-between rounded-md border border-primary/20 bg-primary/5 px-3 py-2">
            <p className="text-xs text-text-muted">Start with demo values for quick setup</p>
            <Button type="button" variant="outline" size="sm" onClick={useDemoStarter}>
              Use registry demo starter
            </Button>
          </div>
          <TextInput label="Project name" required value={newProject.projectName} onChange={(value) => updateNewProjectField('projectName', value)} placeholder="e.g. Ferrite catalyst screen" />
          <TextInput label="Material system" required value={newProject.materialSystem} onChange={(value) => updateNewProjectField('materialSystem', value)} placeholder="user-provided material system" />
          <TextInput label="Research domain" required value={newProject.researchDomain} onChange={(value) => updateNewProjectField('researchDomain', value)} placeholder="materials, catalysis, QC, battery, etc." />
          <TextInput label="Project objective" required value={newProject.projectObjective} onChange={(value) => updateNewProjectField('projectObjective', value)} placeholder="bounded objective for this run" />
          <div className="md:col-span-2 rounded-lg border border-border bg-surface p-3">
            <div className="text-xs font-semibold text-text-muted">Default technique scope</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {conditionTechniques.map((item) => (
                <label key={item} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-text-muted">
                  <input
                    type="checkbox"
                    checked={newProject.techniqueScope.includes(item)}
                    onChange={() => toggleNewProjectTechnique(item)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  {item}
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const renderModeStep = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {(Object.entries(MODE_OPTIONS) as Array<[ModeId, typeof MODE_OPTIONS[ModeId]]>).map(([id, option]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTemplateMode(id)}
            className={`rounded-lg border p-3 text-left transition-colors ${
              templateMode === id
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-surface text-text-muted hover:border-primary/40 hover:text-text-main'
            }`}
          >
            <div className="flex items-center gap-1.5 text-sm font-bold">
              {templateMode === id && <CheckCircle2 size={14} />}
              {option.label}
            </div>
            <p className="mt-2 text-xs leading-relaxed">{option.desc}</p>
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-border bg-surface p-4">
        <div className="text-xs font-bold uppercase tracking-wider text-text-main">
          {MODE_OPTIONS[templateMode].label} setup
        </div>
        <p className="mt-1 text-xs text-text-muted">
          These user-provided setup notes are preserved for handoff. Blank fields remain pending confirmation.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {MODE_FIELDS[templateMode].map((field) => (
            <TextInput
              key={field.key}
              label={field.label}
              value={modeSetup[templateMode][field.key] ?? ''}
              onChange={(value) => updateModeSetup(templateMode, field.key, value)}
              placeholder={field.placeholder}
            />
          ))}
        </div>
      </div>

      <TextAreaInput
        label="Run notes"
        value={form.notes}
        onChange={(value) => setForm((current) => ({ ...current, notes: value }))}
        placeholder="User-confirmed context, limitation, or handoff notes"
      />
    </div>
  );

  const renderDataStep = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {([
          ['bundled', 'Use bundled demo dataset', 'Ready for processing in the local demo.'],
          ['upload', 'Upload new dataset', 'Read and validate supplied file bytes; process in workspace.'],
          ['later', 'Add Dataset later', 'Save the Experiment without scientific data; attach a genuine Dataset later.'],
          ...(context?.server || initialExperiment?.datasetIds.length ? [['existing', 'Select existing Dataset', 'Attach an existing source in this project.']] : []),
        ] as Array<[DatasetSource, string, string]>).map(([id, title, desc]) => (
          <button
            key={id}
            type="button"
            onClick={() => handleDatasetSourceChange(id)}
            className={`rounded-lg border p-3 text-left transition-colors ${
              datasetSource === id
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-surface text-text-muted hover:border-primary/40 hover:text-text-main'
            }`}
          >
            <div className="text-sm font-bold">{title}</div>
            <p className="mt-1 text-xs leading-relaxed">{desc}</p>
          </button>
        ))}
      </div>

      {datasetSource==='existing' && <label className="block text-xs font-semibold text-text-muted">Existing project Dataset
        <select aria-label="Existing project Dataset" value={selectedDatasetId} onChange={event=>setSelectedDatasetId(event.target.value)} className="mt-1 w-full rounded border border-border bg-surface p-2">
          <option value="">Select Dataset</option>
          {context?.server ? datasetCatalog.filter(item=>item.technique.toLowerCase()===technique.toLowerCase()).map(item=><option key={item.id} value={item.id}>{item.displayFilename} · {item.id}</option>)
            : initialExperiment?.datasetIds.map(id=><option key={id} value={id}>{getDataset(id)?.fileName ?? id}</option>)}
        </select>
        {datasetError && <span role="alert">{datasetError} <button type="button" onClick={()=>setDatasetRetry(value=>value+1)}>Retry Dataset catalog</button></span>}
      </label>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="text-xs font-semibold text-text-muted">
          Technique
          <select
            aria-label="Technique"
            value={technique}
            onChange={(event) => handleTechniqueChange(event.target.value)}
            className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-main focus:border-primary focus:outline-none"
          >
            {activeTechniqueScope.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </label>

        <label className="text-xs font-semibold text-text-muted">
          Dataset role
          <select
            value={datasetRole}
            onChange={(event) => setDatasetRole(event.target.value as DatasetRole)}
            className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-main focus:border-primary focus:outline-none"
          >
            <option value="primary">primary</option>
            <option value="supporting">supporting</option>
            <option value="replicate">replicate</option>
            <option value="validation">validation</option>
          </select>
        </label>

        <TextInput label="Dataset / file name" required value={form.fileName} onChange={(value) => setForm((current) => ({ ...current, fileName: value }))} />

        <label className="text-xs font-semibold text-text-muted">
          Upload input
          <input
            aria-label="Add dataset"
            type="file"
            accept=".txt,.csv,.xy,.dat"
            onChange={handleUpload}
            className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-muted file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-2 file:py-1 file:text-primary"
          />
        </label>
      </div>

      <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-xs text-text-muted">
        <div className="flex items-center gap-2 font-semibold text-primary">
          <Upload size={14} /> Dataset source
        </div>
        <p className="mt-1">
          {uploadMessage || (datasetSource === 'bundled'
            ? context?.server ? 'Bundled spectra are Demo examples. Supply a real file for User measurements.' : `DEMO: a generated ${technique} example spectrum will be used. It is not an acquired measurement.`
            : datasetSource === 'upload'
              ? 'Select actual CSV/TXT/XY/DAT bytes. A filename alone does not supply a scientific source.'
              : datasetSource === 'existing'
                ? 'This Dataset reference is verified against the authorized project and source bytes before saving. Attachment does not run scientific processing.'
                : editing && (storedExperiment?.datasetId || initialExperiment?.datasetIds.length)
                  ? 'The existing Dataset association is retained. Add later does not delete or detach its source.'
              : 'No scientific source is supplied. No Dataset or observations will be generated.')}
        </p>
      </div>
    </div>
  );

  const renderConditionsStep = () => (
    <section className="space-y-4">
      <div className="rounded-lg border border-border bg-surface p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <LockKeyhole size={16} className="text-primary" />
              <h3 className="text-sm font-bold text-text-main">Experiment Condition Lock</h3>
              <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                {conditionLock.userConfirmed ? 'Condition review confirmed' : 'Draft condition'} · {acknowledged.current ? 'save acknowledged' : 'form changes require save acknowledgement'}
              </span>
              {conditionLock.userConfirmed && (
                <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-600">
                  Local confirmation
                </span>
              )}
            </div>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-text-muted">
              These edits remain in memory until Save Experiment is acknowledged. Confirmation records your review,
              not scientific validation. Editing invalidates previous confirmation.
              {context?.server ? ' User Experiments are saved to the authorized project on the server.' : ' Demo Experiments persist only in this browser.'}
            </p>
          </div>
          <Button type="button" variant={conditionLock.userConfirmed ? 'secondary' : 'primary'} size="sm" onClick={handleLockConditions} className="gap-2 shrink-0">
            <LockKeyhole size={14} /> {conditionLock.userConfirmed ? 'Condition review confirmed' : context?.server ? 'Confirm condition review' : 'Confirm local experiment conditions'}
          </Button>
        </div>
        {conditionLock.userConfirmed && (
          <div className="mt-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-700">
              <CheckCircle2 size={14} />
              Conditions locally confirmed
            </div>
            <div className="mt-1 text-xs text-emerald-600">
              Form review confirmed • Save acknowledges this draft • Scientific validation has not run
            </div>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
        <div className="text-[10px] font-bold uppercase tracking-wider text-primary">{technique} condition preset</div>
        <div className="mt-2 grid grid-cols-1 gap-2 text-xs text-text-muted md:grid-cols-3">
          <SummaryRow label="Measurement" value={selectedPreset.measurement.join(', ')} />
          <SummaryRow label="Processing" value={selectedPreset.processing.join(', ')} />
          <SummaryRow label="Validation" value={selectedPreset.validation.join(', ')} />
        </div>
        <p className="mt-2 text-xs text-text-muted">{selectedPreset.boundary}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <ConditionGroup title="Measurement (required for this run)">
          <ConditionInput label="Instrument" value={conditionLock.measurementConditions?.instrument} onChange={(value) => updateConditionGroup('measurementConditions', 'instrument', value)} />
          <ConditionInput label="Radiation / source" value={conditionLock.measurementConditions?.radiationOrSource} onChange={(value) => updateConditionGroup('measurementConditions', 'radiationOrSource', value)} />
          <ConditionInput label={technique === 'FTIR' ? 'Wavenumber range' : technique === 'Raman' ? 'Raman shift range' : technique === 'XPS' ? 'Core levels / scan range' : 'Scan range'} value={conditionLock.measurementConditions?.scanRange} onChange={(value) => updateConditionGroup('measurementConditions', 'scanRange', value)} />
          <ConditionInput label={technique === 'Raman' ? 'Laser power / step size' : 'Step size'} value={conditionLock.measurementConditions?.stepSize} onChange={(value) => updateConditionGroup('measurementConditions', 'stepSize', value)} />
          <ConditionInput label={technique === 'Raman' ? 'Integration time / scan rate' : 'Scan rate'} value={conditionLock.measurementConditions?.scanRate} onChange={(value) => updateConditionGroup('measurementConditions', 'scanRate', value)} />
          <ConditionInput label={technique === 'XPS' ? 'Calibration reference / charge correction' : 'Calibration reference'} value={conditionLock.measurementConditions?.calibrationReference} onChange={(value) => updateConditionGroup('measurementConditions', 'calibrationReference', value)} />
          <ConditionInput label={technique === 'FTIR' ? 'ATR / transmission mode' : 'Acquisition mode'} value={conditionLock.measurementConditions?.acquisitionMode} onChange={(value) => updateConditionGroup('measurementConditions', 'acquisitionMode', value)} />
        </ConditionGroup>

        <ConditionGroup title="Processing (required for this run)">
          <ConditionInput label="Baseline correction" value={conditionLock.processingConditions?.baselineCorrection} onChange={(value) => updateConditionGroup('processingConditions', 'baselineCorrection', value)} />
          <ConditionInput label="Smoothing" value={conditionLock.processingConditions?.smoothing} onChange={(value) => updateConditionGroup('processingConditions', 'smoothing', value)} />
          <ConditionInput label="Normalization" value={conditionLock.processingConditions?.normalization} onChange={(value) => updateConditionGroup('processingConditions', 'normalization', value)} />
          <ConditionInput label={technique === 'FTIR' ? 'Band detection / assignment' : technique === 'Raman' ? 'Mode detection / assignment' : 'Peak detection'} value={conditionLock.processingConditions?.peakDetection} onChange={(value) => updateConditionGroup('processingConditions', 'peakDetection', value)} />
          <ConditionInput label={technique === 'XPS' ? 'Deconvolution / fitting model' : 'Fitting model'} value={conditionLock.processingConditions?.fittingModel} onChange={(value) => updateConditionGroup('processingConditions', 'fittingModel', value)} />
          <ConditionInput label="Reference database" value={conditionLock.processingConditions?.referenceDatabase} onChange={(value) => updateConditionGroup('processingConditions', 'referenceDatabase', value)} />
        </ConditionGroup>

        <ConditionGroup title="Validation requirements">
          <ConditionCheckbox label="Replicate required" checked={Boolean(conditionLock.validationConditions?.replicateRequired)} onChange={(checked) => updateValidationCondition('replicateRequired', checked)} />
          <ConditionCheckbox label="Reference validation required" checked={Boolean(conditionLock.validationConditions?.referenceValidationRequired)} onChange={(checked) => updateValidationCondition('referenceValidationRequired', checked)} />
          <ConditionCheckbox label="Refinement required" checked={Boolean(conditionLock.validationConditions?.refinementRequired)} onChange={(checked) => updateValidationCondition('refinementRequired', checked)} />
          <ConditionCheckbox label="Publication-level claim allowed after validation" checked={Boolean(conditionLock.validationConditions?.publicationClaimAllowed)} onChange={(checked) => updateValidationCondition('publicationClaimAllowed', checked)} />
          <div className="pt-1">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">Cross-technique validation required</div>
            <div className="flex flex-wrap gap-2">
              {conditionTechniques.map((item) => (
                <label key={item} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold text-text-muted">
                  <input
                    type="checkbox"
                    checked={Boolean(conditionLock.validationConditions?.crossTechniqueRequired?.includes(item))}
                    onChange={() => toggleCrossTechniqueRequirement(item)}
                    className="h-3 w-3 accent-primary"
                  />
                  {item}
                </label>
              ))}
            </div>
          </div>
        </ConditionGroup>

        <details className="rounded-md border border-border bg-background/70 p-3">
          <summary className="cursor-pointer text-[10px] font-bold uppercase tracking-wide text-text-main">Optional sample preparation details</summary>
          <div className="mt-3 grid gap-2">
            <ConditionInput label="Synthesis method" value={conditionLock.synthesisConditions?.method} onChange={(value) => updateConditionGroup('synthesisConditions', 'method', value)} />
            <ConditionInput label="Precursor ratio" value={conditionLock.synthesisConditions?.precursorRatio} onChange={(value) => updateConditionGroup('synthesisConditions', 'precursorRatio', value)} />
            <ConditionInput label="Solvent" value={conditionLock.synthesisConditions?.solvent} onChange={(value) => updateConditionGroup('synthesisConditions', 'solvent', value)} />
            <ConditionInput label="pH" value={conditionLock.synthesisConditions?.pH} onChange={(value) => updateConditionGroup('synthesisConditions', 'pH', value)} />
            <ConditionInput label="Temperature" value={conditionLock.synthesisConditions?.temperature} onChange={(value) => updateConditionGroup('synthesisConditions', 'temperature', value)} />
            <ConditionInput label="Time" value={conditionLock.synthesisConditions?.time} onChange={(value) => updateConditionGroup('synthesisConditions', 'time', value)} />
            <ConditionInput label="Calcination temperature" value={conditionLock.synthesisConditions?.calcinationTemperature} onChange={(value) => updateConditionGroup('synthesisConditions', 'calcinationTemperature', value)} />
            <ConditionInput label="Calcination time" value={conditionLock.synthesisConditions?.calcinationTime} onChange={(value) => updateConditionGroup('synthesisConditions', 'calcinationTime', value)} />
            <ConditionInput label="Atmosphere" value={conditionLock.synthesisConditions?.atmosphere} onChange={(value) => updateConditionGroup('synthesisConditions', 'atmosphere', value)} />
            <ConditionInput label="Post-treatment" value={conditionLock.synthesisConditions?.postTreatment} onChange={(value) => updateConditionGroup('synthesisConditions', 'postTreatment', value)} />
          </div>
        </details>
      </div>

      <div className="rounded-md border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-text-muted">
        <div className="font-semibold text-amber-700">Condition-aware claim boundary</div>
        <ul className="mt-2 space-y-1">
          {getConditionBoundaryNotes(conditionLock, activeTechniqueScope).slice(0, 4).map((note) => (
            <li key={note}>- {note}</li>
          ))}
        </ul>
      </div>
    </section>
  );

  const renderReviewStep = () => {
    // Determine scientific context display
    const scientificContext = projectSource === 'new'
      ? newProject.projectObjective || 'Project objective pending'
      : selectedProject.summary || (context?.server ? 'No scientific context recorded' : 'Demo context');

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <SummaryRow label="Project" value={effectiveProjectName} />
          <SummaryRow label="Project type" value={projectSource === 'new' ? context?.server ? 'Unsaved Project draft — save to server first' : 'New local project draft' : context?.server ? 'Authorized server project' : 'Existing Demo project'} />
          <SummaryRow label="Mode" value={MODE_OPTIONS[templateMode].label} />
          <SummaryRow label="Technique" value={technique} />
          <SummaryRow label="Dataset source" value={`${datasetSource} / ${datasetRole}`} />
          <SummaryRow label="Condition state" value={conditionLock.userConfirmed ? 'Review confirmed in draft; save pending' : 'Draft · review not confirmed'} />
          <SummaryRow label="Scientific context" value={scientificContext} />
          <SummaryRow label="Intended later output" value={MODE_OPTIONS[templateMode].expectedOutput} />
        </div>

        {conditionLock.userConfirmed && (
          <div className="rounded-lg border border-border bg-surface p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Claim boundary</div>
            <div className="mt-2 space-y-1 text-xs text-text-muted">
              <div><span className="font-semibold">Claim boundary:</span> validation-limited</div>
              <div><span className="font-semibold">Blocked claims:</span> publication-level phase claim unless validation requirements are satisfied</div>
            </div>
            <ul className="mt-2 space-y-1 text-xs text-text-muted">
              {getConditionBoundaryNotes(conditionLock, activeTechniqueScope).slice(0, 3).map((note) => (
                <li key={note}>- {note}</li>
              ))}
            </ul>
          </div>
        )}

        {missingItems.length > 0 || sourceBoundary ? (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-amber-600/30 bg-amber-600/10 px-3 py-1 text-xs font-bold uppercase tracking-wide text-amber-800">
              Create blocked
            </div>
            <ul className="space-y-1 text-xs text-amber-800">
              {missingItems.map((item) => <li key={item}>- {item}</li>)}
              {sourceBoundary && <li>{sourceBoundary}</li>}
            </ul>
          </div>
        ) : (
          <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3">
            <div className="mb-2 text-sm font-bold text-emerald-700">Ready to save Experiment context</div>
            <p className="text-xs text-emerald-600">
              Metadata and conditions can be saved. Dataset attachment, processing and scientific validation are separate actions.
            </p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/50 px-4 backdrop-blur-sm">
      <form onSubmit={(event) => event.preventDefault()} role="dialog" aria-modal="true" aria-label={editing ? 'Edit Experiment' : 'New Experiment'} className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-xl border border-border bg-background shadow-2xl">
        <div className="flex items-start justify-between border-b border-border p-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">DIFARYX experiment setup</p>
            <h2 className="mt-1 text-lg font-bold text-text-main">{editing ? 'Edit Experiment' : 'New Experiment'}</h2>
            <p className="mt-1 text-xs text-text-muted">Project - Mode - Data - Conditions - Review & Save</p>
            <p className="mt-1 text-xs text-text-muted">Workflow mode: {MODE_OPTIONS[templateMode].label} · Project: {effectiveProjectName}</p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border text-text-muted hover:bg-surface-hover hover:text-text-main"
            aria-label="Close new experiment form"
          >
            <X size={16} />
          </button>
        </div>

        <fieldset disabled={saving || localCreatePending || Boolean(acknowledged.current)} className="contents">
        <div className="border-b border-border px-5 py-3">
          <div className="grid grid-cols-5 gap-2">
            {STEPS.map((step, index) => {
              const active = activeStep === step.id;
              const completed = index < stepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setActiveStep(step.id)}
                  className={`flex min-w-0 items-center justify-center gap-1.5 rounded-md border px-2 py-2 text-[11px] font-bold transition-colors ${
                    active
                      ? 'border-primary bg-primary/10 text-primary'
                      : completed
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                        : 'border-border bg-surface text-text-muted hover:border-primary/40 hover:text-text-main'
                  }`}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[10px]">
                    {completed ? <CheckCircle2 size={12} /> : step.number}
                  </span>
                  <span className="truncate">{step.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {sourceBoundary && <p role="status" className="mb-3 text-xs text-amber-800">{sourceBoundary}</p>}
          {context?.server ? <p className="mb-3 text-xs text-text-muted">{experimentSaveNotice(storedExperiment,Boolean(pendingSource.current),Boolean(acknowledged.current))}</p> : storageState.status === 'unavailable'
            ? <p role="alert" className="mb-3 text-xs text-red-700">Saved local conditions are unavailable: {storageState.error}. Existing records have not been replaced.</p>
            : <p className="mb-3 text-xs text-text-muted">{storageState.experiments.some(experiment => experiment.conditionLock)
              ? editing ? 'Existing Demo Experiment restored from this browser. Changes are saved only on acknowledgement.' : 'Persisted local condition records exist for this project. This new draft does not overwrite them.'
              : 'No saved local condition record is available for this project. This draft is not persisted.'}</p>}
          {saveError && <p role="alert" className="mb-3 text-xs text-red-700">{saveError}</p>}
          {localCreatePending && !acknowledged.current && <p role="status" className="mb-3 text-xs text-text-muted">The original Create identity and content are retained. Retry reconciles that attempt before writing. Closing this dialog does not undo a save; inspect saved Experiments before starting another Create.</p>}
          {activeStep === 'project' && renderProjectStep()}
          {activeStep === 'mode' && renderModeStep()}
          {activeStep === 'data' && renderDataStep()}
          {activeStep === 'conditions' && renderConditionsStep()}
          {activeStep === 'review' && renderReviewStep()}
        </div>

        </fieldset>
        <div className="flex items-center justify-between gap-3 border-t border-border p-5">
          <div className="max-w-md text-xs text-text-muted">
            {saving ? 'Saving Experiment; waiting for persistence acknowledgement…' : sourceBoundary ? sourceBoundary : readyToCreate ? (
              'Ready to save Experiment context. Processing is a separate action.'
            ) : activeStep === 'project' ? (
              context?.server ? 'Define conditions for an authorized server project.' : 'Define project context or select an existing demo project.'
            ) : activeStep === 'mode' ? (
              'Choose how DIFARYX should structure interpretation and output.'
            ) : activeStep === 'data' ? (
              'Select bundled data, upload a file, or attach support later.'
            ) : activeStep === 'conditions' ? (
              'Lock conditions before creating the experiment run.'
            ) : activeStep === 'review' ? (
              'Review project, mode, data, condition lock, and claim boundary before creating the run.'
            ) : (
              missingItems[0] ?? 'Complete each setup step before creating the run.'
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="button" variant="outline" onClick={goToPreviousStep} disabled={stepIndex === 0 || saving || localCreatePending || Boolean(acknowledged.current)}>Back</Button>
            {activeStep === 'review' ? (
              <Button key="save" type="button" onClick={handleSave} className="gap-2" disabled={Boolean(sourceBoundary) || (!readyToCreate && !acknowledged.current) || saving}>
                <FilePlus2 size={16} /> {acknowledged.current ? 'Retry completion' : localCreatePending ? 'Retry Experiment save' : editing ? 'Save Experiment revision' : 'Create Experiment'}
              </Button>
            ) : (
              <Button key="next" type="button" className="gap-2" onClick={goToNextStep} disabled={saving}>
                Next <ChevronRight size={14} />
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
