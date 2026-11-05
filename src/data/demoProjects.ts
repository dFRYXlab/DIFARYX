import { getRecordStorage, scopedRecordKey } from '../utils/recordNamespace';
import { cachedServerProject } from './canonicalScientificCache';
import type { ExperimentConditionLock } from './experimentConditionLock';
import { identifyMaterialFeatures } from '../hooks/useX7UniversalHook';
import { resolveXpsProcessingAlgorithmVersion } from './xpsDemoData';

export type Technique = 'XRD' | 'XPS' | 'FTIR' | 'Raman';

export interface DemoPeak {
  position: number;
  intensity: number;
  label: string;
  /** Recorded peak width; absent on historical records that did not persist it. */
  fwhm?: number;
}

export type ClaimStatus = 'strongly_supported' | 'supported' | 'partial' | 'inconclusive' | 'contradicted';

function formatClaimStatusLabel(status: ClaimStatus): string {
  if (status === 'strongly_supported') return 'Reference-supported phase indication';
  if (status === 'supported') return 'Validation-limited scientific claim';
  if (status === 'partial') return 'Complementary evidence required';
  if (status === 'inconclusive') return 'Validation-limited scientific claim (Inconclusive)';
  return 'Claim boundary';
}
export type ValidationState = 'complete' | 'partial' | 'requires_validation';
export type EvidenceRole = 'primary' | 'supporting' | 'context';

export interface DemoHistoryEntry {
  id: string;
  run: string;
  technique: string;
  claimStatus: ClaimStatus;
  status: string;
  date: string;
  action: 'workspace' | 'notebook' | 'agent';
}

export interface TechniqueMetadata {
  key: Technique;
  label: string;
  role: string;
  status: 'ready' | 'pending' | 'processing';
  dataAvailable: boolean;
}

export interface ValidationGap {
  id: string;
  description: string;
  severity: 'critical' | 'moderate' | 'low';
  suggestedResolution: string;
}

export interface NextDecision {
  id: string;
  label: string;
  description: string;
  urgency: 'high' | 'medium' | 'low';
  linkedTechnique?: Technique;
}

export interface EvidenceSource {
  technique: Technique;
  datasetId: string;
  datasetLabel: string;
  description: string;
  available: boolean;
}

export type JobType = 'research' | 'rnd' | 'analytical';

export interface DemoProject {
  id: string;
  name: string;
  material: string;
  objective: string;
  jobType?: JobType;
  techniques: Technique[];
  techniqueMetadata: TechniqueMetadata[];
  evidenceSources: EvidenceSource[];
  status: string;
  claimStatus: ClaimStatus;
  validationState: ValidationState;
  phase: string;
  lastUpdated: string;
  createdDate: string;
  summary: string;
  xrdPeaks: DemoPeak[];
  evidence: string[];
  validationGaps: ValidationGap[];
  nextDecisions: NextDecision[];
  recommendations: string[];
  reportReadiness: {
    notebookReady: boolean;
    exportReady: boolean;
    readinessPercent: number;
    label: string;
  };
  notebook: {
    title: string;
    pipeline: string[];
    peakDetection: string;
    phaseIdentification: string;
  };
  history: DemoHistoryEntry[];
  workspace: 'xrd' | 'multi';
}

export interface AgentRunResult {
  projectId: string;
  projectName: string;
  material: string;
  selectedDatasets: Technique[];
  decision: string;
  claimStatus: ClaimStatus;
  validationState: ValidationState;
  evidence: string[];
  warnings: string[];
  recommendations: string[];
  detectedPeaks: DemoPeak[];
  pipeline: string[];
  generatedAt: string;
  summary: string;
}

export interface SpectrumPoint {
  x: number;
  y: number;
}

export interface DatasetMetadata {
  experimentTitle: string;
  sampleName: string;
  materialSystem: string;
  operator: string;
  date: string;
  notes: string;
}

export interface Evidence {
  id: string;
  technique: Technique;
  datasetId: string;
  claim: string;
  evidenceRole: EvidenceRole;
  support: string;
  limitations?: string;
}

export interface DemoDataset {
  canonicalResult?: import('./canonicalScientificCache').CanonicalResultReference;
  id: string;
  projectId: string;
  technique: Technique;
  fileName: string;
  sampleName: string;
  xLabel: string;
  yLabel: string;
  dataPoints: SpectrumPoint[];
  metadata: DatasetMetadata;
  processingState: {
    imported: boolean;
    baseline: boolean;
    smoothing: boolean;
    normalize: boolean;
    cropMin?: number;
    cropMax?: number;
  };
  detectedFeatures: DemoPeak[];
  evidence: Evidence[];
  savedRuns: string[];
}

export interface DemoExperiment {
  id: string;
  projectId: string;
  projectSource?: 'existing' | 'new';
  projectName?: string;
  researchDomain?: string;
  projectObjective?: string;
  techniqueScope?: Technique[];
  templateMode?: 'research' | 'rd' | 'analytical';
  modeSetup?: Record<string, string>;
  datasetSource?: 'bundled' | 'upload' | 'later';
  datasetRole?: 'primary' | 'supporting' | 'replicate' | 'validation';
  expectedOutput?: string;
  title: string;
  sampleName: string;
  materialSystem: string;
  technique: Technique;
  fileName: string;
  operator: string;
  date: string;
  notes: string;
  datasetIds: string[];
  conditionLock?: ExperimentConditionLock;
}

export interface ProcessingRun {
  canonicalResult?: import('./canonicalScientificCache').CanonicalResultReference;
  id: string;
  datasetId: string;
  projectId: string;
  technique: Technique;
  timestamp: string;
  parameters: Record<string, string | number | boolean>;
  outputData: SpectrumPoint[];
  detectedFeatures: DemoPeak[];
  evidence: Evidence[];
  matchResult?: {
    phase: string;
    claimStatus: ClaimStatus;
    matchedPeaks: number;
    missingPeaks: string[];
    unexplainedPeaks: string[];
    caveat: string;
  };
  log: string[];
  /** Optional processing algorithm version. Present on new runs; missing on historical runs. */
  processingAlgorithmVersion?: string;

  // Background method execution provenance (XPS-C2B-3B)
  /** Background method requested by user/parameters. */
  requestedBackgroundMethod?: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  /** Background method that effectively executed (may differ if fallback occurred). */
  effectiveBackgroundMethod?: 'Shirley' | 'Linear' | 'Tougaard' | 'None';
  /** Whether the requested background method converged. */
  backgroundConverged?: boolean;
  /** Iterations actually executed by the background method. */
  backgroundIterations?: number;
  /** Convergence status of the background method. */
  backgroundStatus?: 'CONVERGED' | 'DEGRADED_FALLBACK';
  /** Reason for fallback if applicable (e.g., 'SHIRLEY_NON_CONVERGENCE'). */
  fallbackReason?: string;
}

/**
 * Resolves processing algorithm version for a ProcessingRun.
 * If the run is XPS and processingAlgorithmVersion is missing, interprets it as legacy v1 ('xps-processing-v1').
 * If the run is non-XPS and version is missing, returns undefined (never assigns XPS version to XRD/FTIR/Raman).
 * Crucially, this read-time resolver does NOT mutate the run object or write to storage.
 */
export function resolveProcessingRunAlgorithmVersion(
  run?: Pick<ProcessingRun, 'technique' | 'processingAlgorithmVersion'> | null
): string | undefined {
  if (!run) return undefined;
  if (run.processingAlgorithmVersion) return run.processingAlgorithmVersion;
  if (run.technique === 'XPS') return resolveXpsProcessingAlgorithmVersion(undefined);
  return undefined;
}

export type NotebookMode = 'research' | 'rd' | 'analytical';

export type WorkflowStatus = 'setup_ready' | 'evidence_ready';

export interface ProjectNotebook {
  id: string;
  title: string;
  objective: string;
  mode: NotebookMode;
  createdDate: string;
  lastUpdated: string;
  workflowStatus?: WorkflowStatus;
  setupFields?: Record<string, string>;
  initialDataImport?: {
    skipped: boolean;
    files: Array<{
      name: string;
      type: string;
      status: 'attached' | 'pending-parse';
    }>;
    destination: 'project' | 'first-row';
  };
}

export interface WizardHistoryEntry {
  id: string;
  notebookId: string;
  projectTitle: string;
  mode: NotebookMode;
  workflowStatus: WorkflowStatus;
  date: string;
  action: 'notebook';
}

export const DEFAULT_PROJECT_ID = 'cu-fe2o4-spinel';

export const LOCAL_EXPERIMENTS_KEY = 'difaryx-demo-experiments';
const LOCAL_DATASETS_KEY = 'difaryx-demo-datasets';
const LOCAL_RUNS_KEY = 'difaryx-demo-processing-runs';
const LOCAL_EVIDENCE_KEY = 'difaryx-demo-evidence';
const LOCAL_PROJECT_NOTEBOOKS_KEY = 'difaryx-demo-project-notebooks';
const LOCAL_WIZARD_HISTORY_KEY = 'difaryx-wizard-history';

export const demoProjects: DemoProject[] = [
  {
    id: 'cu-fe2o4-spinel',
    name: 'CuFe₂O₄ Spinel',
    material: 'Copper ferrite spinel',
    objective: 'Evaluate CuFe₂O₄ spinel reference-supported phase indication and identify validation limits of the bulk phase assignment.',
    jobType: 'research',
    techniques: ['XRD', 'Raman'],
    techniqueMetadata: [
      { key: 'XRD', label: 'XRD', role: 'Bulk phase', status: 'ready', dataAvailable: true },
      { key: 'Raman', label: 'Raman', role: 'Lattice mode', status: 'ready', dataAvailable: true },
    ],
    evidenceSources: [
      { technique: 'XRD', datasetId: 'xrd-cufe2o4-clean', datasetLabel: 'CuFe₂O₄ clean XRD', description: 'XRD Science Skill: Eight diffraction reflections at 18.3–62.7° 2θ match CuFe₂O₄ spinel reference positions; strongest reflection at 35.5° (311).', available: true },
      { technique: 'Raman', datasetId: 'raman-cufe2o4-demo', datasetLabel: 'CuFe₂O₄ Raman spectrum', description: 'Raman Science Skill: A1g mode near 690 cm⁻¹ and T2g features support local spinel symmetry assignment.', available: true },
    ],
    status: 'Report Ready',
    claimStatus: 'strongly_supported',
    validationState: 'complete',
    phase: 'CuFe₂O₄ copper ferrite phase',
    lastUpdated: '2 hours ago',
    createdDate: '2026-04-29',
    summary:
      'XRD Science Skill execution identified 8 diffraction peaks. The observed pattern provides a reference-supported phase indication for CuFe₂O₄ spinel, but represents a validation-limited scientific claim pending surface oxidation-state checks.',
    xrdPeaks: [
      { position: 18.3, intensity: 22, label: '(111)' },
      { position: 30.1, intensity: 58, label: '(220)' },
      { position: 35.5, intensity: 100, label: '(311)' },
      { position: 37.1, intensity: 10, label: '(222)' },
      { position: 43.2, intensity: 47, label: '(400)' },
      { position: 53.6, intensity: 29, label: '(422)' },
      { position: 57.1, intensity: 39, label: '(511)' },
      { position: 62.7, intensity: 46, label: '(440)' },
    ],
    evidence: [
      'XRD Science Skill: Reflections near 30.1 deg, 35.5 deg, and 43.2 deg 2theta align with spinel ferrite reference peaks.',
      'Raman Science Skill: A1g/T2g vibrational features support local spinel symmetry.',
      'Cross-Technique Fusion Skill: Peak width and unresolved weak reflections indicate validation-limited scientific claim; complementary evidence is required.',
    ],
    validationGaps: [
      {
        id: 'gap-cu-surface',
        description: 'Validation Boundary Skill: Surface oxidation state not confirmed by surface-sensitive technique (XPS).',
        severity: 'moderate',
        suggestedResolution: 'Run XPS Science Skill survey to confirm Cu²⁺/Fe³⁺ oxidation envelope.',
      },
      {
        id: 'gap-cu-phase-purity',
        description: 'Validation Boundary Skill: Phase purity claims limited by unresolved weak reflections.',
        severity: 'low',
        suggestedResolution: 'High-resolution XRD scan or Rietveld refinement to resolve minor phases.',
      },
    ],
    nextDecisions: [
      {
        id: 'dec-cu-xps',
        label: 'Run XPS surface analysis',
        description: 'Resolve surface oxidation state to address the validation-limited scientific claim.',
        urgency: 'medium',
        linkedTechnique: 'XPS',
      },
      {
        id: 'dec-cu-export',
        label: 'Export notebook report',
        description: 'Phase assignment is reference-supported; export with validation boundaries noted.',
        urgency: 'low',
      },
    ],
    recommendations: [
      'Review synthesis conditions before exporting report.',
      'Run multi-tech correlation if surface oxidation state needs confirmation.',
    ],
    reportReadiness: {
      notebookReady: true,
      exportReady: true,
      readinessPercent: 85,
      label: 'Report-ready with validation boundaries',
    },
    notebook: {
      title: 'Exp-042: CuFe₂O₄ Spinel Phase Confirmation',
      pipeline: [
        'XRD Science Skill: Imported XRD scan and normalized intensity baseline.',
        'XRD Science Skill: Detected local maxima and filtered instrument noise.',
        'XRD Science Skill: Matched observed reflections against ferrite reference phases.',
        'Evidence-to-Report Skill: Generated evidence-linked phase interpretation.',
      ],
      peakDetection:
        '9 diffraction peaks detected across 17.1-61.6 degrees 2theta after baseline correction.',
      phaseIdentification:
        'XRD Science Skill execution identified 9 diffraction peaks. The observed pattern provides a reference-supported phase indication for CuFe₂O₄ spinel, representing a validation-limited scientific claim pending complementary surface and chemical evidence.',
    },
    history: [
      {
        id: 'hist-cu-xrd',
        run: 'XRD Science Skill execution',
        technique: 'XRD',
        claimStatus: 'strongly_supported',
        status: 'Report Ready',
        date: '2026-04-29 07:25',
        action: 'workspace',
      },
      {
        id: 'hist-cu-agent',
        run: 'Agent decision run',
        technique: 'Agent Mode',
        claimStatus: 'strongly_supported',
        status: 'Report-ready discussion',
        date: '2026-04-29 07:36',
        action: 'agent',
      },
      {
        id: 'hist-cu-report',
        run: 'Notebook report generated',
        technique: 'Notebook',
        claimStatus: 'strongly_supported',
        status: 'Export Ready',
        date: '2026-04-29 07:42',
        action: 'notebook',
      },
    ],
    workspace: 'xrd',
  },
  {
    id: 'cufe2o4-sba15',
    name: 'CuFe₂O₄/SBA-15',
    material: 'Copper ferrite on mesoporous silica',
    objective: 'Apply Cross-Technique Fusion Skill to correlate multi-technique evidence and evaluate CuFe₂O₄ dispersion on mesoporous SBA-15 support.',
    jobType: 'rnd',
    techniques: ['XRD', 'XPS', 'FTIR', 'Raman'],
    techniqueMetadata: [
      { key: 'XRD', label: 'XRD', role: 'Bulk phase', status: 'ready', dataAvailable: true },
      { key: 'XPS', label: 'XPS', role: 'Surface state', status: 'ready', dataAvailable: true },
      { key: 'FTIR', label: 'FTIR', role: 'Bonding context', status: 'ready', dataAvailable: true },
      { key: 'Raman', label: 'Raman', role: 'Lattice mode', status: 'ready', dataAvailable: true },
    ],
    evidenceSources: [
      { technique: 'XRD', datasetId: 'xrd-cufe2o4-sba15-demo', datasetLabel: 'CuFe₂O₄/SBA-15 XRD', description: 'XRD Science Skill: CuFe₂O₄-assigned reflections at 30.1°, 35.5°, and 43.2° 2θ remain visible in the SBA-15 supported sample.', available: true },
      { technique: 'XPS', datasetId: 'cufe2o4-sba15-xps-demo', datasetLabel: 'CuFe₂O₄/SBA-15 XPS', description: 'XPS Science Skill: Cu 2p and Fe 2p binding energies indicate mixed-oxide surface state; oxidation-state assignment requires peak fitting.', available: true },
      { technique: 'FTIR', datasetId: 'cufe2o4-sba15-ftir-demo', datasetLabel: 'CuFe₂O₄/SBA-15 FTIR', description: 'FTIR sample context: Si–O–Si stretching bands at ~1080 cm⁻¹ are consistent with a silica matrix; FTIR alone does not establish SBA-15 mesostructure. Metal–oxygen bands provide contextual evidence.', available: true },
      { technique: 'Raman', datasetId: 'cufe2o4-sba15-raman-demo', datasetLabel: 'CuFe₂O₄/SBA-15 Raman', description: 'Raman Science Skill: Ferrite-like A1g/T2g modes support local spinel symmetry; intensity reduced relative to unsupported bulk.', available: true },
    ],
    status: 'In Progress',
    claimStatus: 'supported',
    validationState: 'partial',
    phase: 'CuFe₂O₄ dispersed on mesoporous SBA-15',
    lastUpdated: '5 hours ago',
    createdDate: '2026-04-28',
    summary:
      'Cross-Technique Fusion Skill: Processed evidence supports CuFe₂O₄ spinel reflections in the supported sample, consistent with dispersed copper ferrite. Phase distribution, loading uniformity, surface oxidation state, and support interaction represent validation-limited scientific claims requiring complementary evidence.',
    xrdPeaks: [
      { position: 20.9, intensity: 24, label: 'SBA shoulder' },
      { position: 30.1, intensity: 44, label: '(220)' },
      { position: 35.5, intensity: 77, label: '(311)' },
      { position: 43.2, intensity: 49, label: '(400)' },
      { position: 57.1, intensity: 38, label: '(511)' },
    ],
    evidence: [
      'XRD Science Skill: Reflections assigned to CuFe₂O₄ remain visible in the supported sample, providing bulk phase indication.',
      'Raman Science Skill: Vibrational modes provide local symmetry indications.',
      'FTIR Science Skill: Silica support features define matrix context but do not independently support phase purity.',
    ],
    validationGaps: [
      {
        id: 'gap-sba-loading',
        description: 'Validation Boundary Skill: Ferrite loading uniformity on SBA-15 support is not quantified.',
        severity: 'critical',
        suggestedResolution: 'Quantify Cu/Fe ratio from XPS survey scan and compare with nominal loading.',
      },
      {
        id: 'gap-sba-dispersion',
        description: 'Validation Boundary Skill: Phase distribution across mesoporous support is not mapped.',
        severity: 'moderate',
        suggestedResolution: 'Run TEM-EDX or synchrotron XRD for spatial phase distribution.',
      },
      {
        id: 'gap-sba-surface',
        description: 'Validation Boundary Skill: Surface oxidation state of supported ferrite remains unresolved.',
        severity: 'moderate',
        suggestedResolution: 'XPS high-resolution scan of Cu 2p and Fe 2p regions.',
      },
    ],
    nextDecisions: [
      {
        id: 'dec-sba-xps',
        label: 'Complete XPS Cu/Fe ratio quantification',
        description: 'Evaluate loading uniformity to address the primary validation boundary.',
        urgency: 'high',
        linkedTechnique: 'XPS',
      },
      {
        id: 'dec-sba-ftir',
        label: 'Compare FTIR silica bands',
        description: 'Verify support matrix features to complement phase indication.',
        urgency: 'medium',
        linkedTechnique: 'FTIR',
      },
    ],
    recommendations: [
      'Quantify Cu/Fe ratio from XPS survey scan.',
      'Compare FTIR silica bands before report export.',
    ],
    reportReadiness: {
      notebookReady: true,
      exportReady: false,
      readinessPercent: 55,
      label: 'In progress — validation gaps remain',
    },
    notebook: {
      title: 'Exp-044: CuFe₂O₄/SBA-15 Multi-Tech Correlation',
      pipeline: [
        'Cross-Technique Fusion Skill: Loaded XRD, XPS, and FTIR datasets under one project context.',
        'Cross-Technique Fusion Skill: Aligned surface-state evidence with bulk phase indicators.',
        'Cross-Technique Fusion Skill: Compared metal-oxygen bands against SBA-15 support signatures.',
        'Evidence-to-Report Skill: Prepared multi-tech fusion summary for review.',
      ],
      peakDetection:
        '5 ferrite-related reflections detected with broad SBA-15 support contribution.',
      phaseIdentification:
        'Cross-Technique Fusion Skill: XRD, Raman, and FTIR evidence correlated. Observed signals provide a validation-limited scientific claim of dispersed copper ferrite on SBA-15, with significant validation gaps in loading uniformity and surface states.',
    },
    history: [
      {
        id: 'hist-sba-multi',
        run: 'Cross-Technique Fusion Skill execution',
        technique: 'XRD + XPS + FTIR',
        claimStatus: 'supported',
        status: 'In Progress',
        date: '2026-04-28 16:18',
        action: 'workspace',
      },
    ],
    workspace: 'multi',
  },
  {
    id: 'nife2o4',
    name: 'NiFe₂O₄',
    material: 'Nickel ferrite spinel',
    objective: 'Apply XRD Science Skill to evaluate NiFe₂O₄ spinel phase indication as a control sample for the ferrite research program.',
    jobType: 'analytical',
    techniques: ['XRD'],
    techniqueMetadata: [
      { key: 'XRD', label: 'XRD', role: 'Bulk phase', status: 'ready', dataAvailable: true },
    ],
    evidenceSources: [
      { technique: 'XRD', datasetId: 'xrd-nife2o4-control', datasetLabel: 'NiFe₂O₄ control XRD', description: 'XRD Science Skill: Six reflections at 18.4°, 30.3°, 35.7°, 43.4°, 57.4°, and 63.0° 2θ match nickel ferrite spinel reference; no dominant secondary phase detected.', available: true },
    ],
    status: 'Report Ready',
    claimStatus: 'supported',
    validationState: 'complete',
    phase: 'Spinel nickel ferrite',
    lastUpdated: '1 day ago',
    createdDate: '2026-04-27',
    summary: 'XRD pattern consistent with spinel nickel ferrite reference-supported phase indication.',
    xrdPeaks: [
      { position: 18.4, intensity: 34, label: '(111)' },
      { position: 30.3, intensity: 48, label: '(220)' },
      { position: 35.7, intensity: 92, label: '(311)' },
      { position: 43.4, intensity: 55, label: '(400)' },
      { position: 57.4, intensity: 41, label: '(511)' },
      { position: 63.0, intensity: 44, label: '(440)' },
    ],
    evidence: [
      'XRD Science Skill: Major XRD reflections align with nickel ferrite spinel.',
      'Validation Boundary Skill: No dominant secondary oxide peak detected in the working window; complementary evidence required for purity.',
    ],
    validationGaps: [
      {
        id: 'gap-ni-raman',
        description: 'Validation Boundary Skill: No Raman confirmation of vibrational fingerprint.',
        severity: 'low',
        suggestedResolution: 'Run Raman Science Skill measurement to confirm lattice mode assignment.',
      },
    ],
    nextDecisions: [
      {
        id: 'dec-ni-export',
        label: 'Export control report',
        description: 'Phase assignment is reference-supported; export as reference control.',
        urgency: 'low',
      },
      {
        id: 'dec-ni-raman',
        label: 'Run Raman confirmation',
        description: 'Optional: confirm with vibrational spectroscopy.',
        urgency: 'low',
        linkedTechnique: 'Raman',
      },
    ],
    recommendations: ['Export report or run Raman confirmation.'],
    reportReadiness: {
      notebookReady: true,
      exportReady: true,
      readinessPercent: 90,
      label: 'Report-ready as control sample',
    },
    notebook: {
      title: 'Exp-041: NiFe₂O₄ Control Sample',
      pipeline: [
        'XRD Science Skill: Imported XRD control scan.',
        'XRD Science Skill: Detected spinel reflections.',
        'XRD Science Skill: Compared against nickel ferrite reference library.',
      ],
      peakDetection: '6 major reflections detected after background subtraction.',
      phaseIdentification: 'XRD Science Skill: Pattern is consistent with spinel nickel ferrite reference-supported phase indication, representing a validation-limited scientific claim until complementary lattice/surface features are evaluated.',
    },
    history: [
      {
        id: 'hist-ni-xrd',
        run: 'XRD Science Skill execution',
        technique: 'XRD',
        claimStatus: 'supported',
        status: 'Report Ready',
        date: '2026-04-27 14:05',
        action: 'workspace',
      },
    ],
    workspace: 'xrd',
  },
  {
    id: 'cofe2o4',
    name: 'CoFe₂O₄',
    material: 'Cobalt ferrite spinel',
    objective: 'Evaluate cobalt ferrite spinel phase indication and surface chemistry via XRD and XPS Science Skills.',
    jobType: 'research',
    techniques: ['XRD', 'XPS'],
    techniqueMetadata: [
      { key: 'XRD', label: 'XRD', role: 'Bulk phase', status: 'ready', dataAvailable: true },
      { key: 'XPS', label: 'XPS', role: 'Surface state', status: 'ready', dataAvailable: true },
    ],
    evidenceSources: [
      { technique: 'XRD', datasetId: 'xrd-cofe2o4-control', datasetLabel: 'CoFe₂O₄ control XRD', description: 'XRD Science Skill: Six cobalt ferrite spinel reflections at 18.2°, 30.0°, 35.4°, 43.1°, 57.0°, and 62.6° 2θ; strongest peak at 35.4° (311).', available: true },
      { technique: 'XPS', datasetId: 'cofe2o4-xps-demo', datasetLabel: 'CoFe₂O₄ XPS survey', description: 'XPS Science Skill: Co 2p and Fe 2p binding energies consistent with Co²⁺/Co³⁺ and Fe³⁺; peak fitting required before archival claims.', available: true },
    ],
    status: 'Report Ready',
    claimStatus: 'strongly_supported',
    validationState: 'complete',
    phase: 'Cobalt ferrite spinel phase',
    lastUpdated: '2 days ago',
    createdDate: '2026-04-26',
    summary: 'XRD and XPS Science Skills provide reference-supported phase indication for cobalt ferrite spinel.',
    xrdPeaks: [
      { position: 18.2, intensity: 32, label: '(111)' },
      { position: 30.0, intensity: 46, label: '(220)' },
      { position: 35.4, intensity: 94, label: '(311)' },
      { position: 43.1, intensity: 58, label: '(400)' },
      { position: 57.0, intensity: 42, label: '(511)' },
      { position: 62.6, intensity: 47, label: '(440)' },
    ],
    evidence: [
      'XRD Science Skill: Confirms bulk cobalt ferrite spinel reflections.',
      'XPS Science Skill: Supports expected cobalt and iron oxidation-state envelope; surface-sensitive claims remain validation-limited.',
    ],
    validationGaps: [
      {
        id: 'gap-co-xps-fit',
        description: 'Validation Boundary Skill: XPS oxidation-state envelope fit is not fully resolved.',
        severity: 'moderate',
        suggestedResolution: 'Review and refine XPS peak fitting for Co 2p and Fe 2p regions.',
      },
    ],
    nextDecisions: [
      {
        id: 'dec-co-review',
        label: 'Review XPS oxidation-state fit',
        description: 'Refine surface chemistry evidence to support the scientific claim.',
        urgency: 'medium',
        linkedTechnique: 'XPS',
      },
      {
        id: 'dec-co-export',
        label: 'Export notebook report',
        description: 'Phase and surface evidence are strong; export with notes.',
        urgency: 'low',
      },
    ],
    recommendations: ['Review XPS oxidation-state fit before archiving.'],
    reportReadiness: {
      notebookReady: true,
      exportReady: true,
      readinessPercent: 80,
      label: 'Report-ready with fit review pending',
    },
    notebook: {
      title: 'Exp-039: CoFe₂O₄ Spinel Verification',
      pipeline: [
        'XRD + XPS Science Skills: Processed XRD scan and XPS survey.',
        'XRD Science Skill: Matched ferrite phase pattern.',
        'Cross-Technique Fusion Skill: Linked surface chemistry evidence to phase result.',
      ],
      peakDetection: '6 ferrite reflections detected in the XRD pattern.',
      phaseIdentification: 'XRD + XPS Science Skills: Combined bulk and surface evidence provides reference-supported phase indication. Status: validation-limited scientific claim pending peak fitting refinement.',
    },
    history: [
      {
        id: 'hist-co-xrd',
        run: 'XRD + XPS Science Skills review',
        technique: 'XRD + XPS',
        claimStatus: 'strongly_supported',
        status: 'Report Ready',
        date: '2026-04-26 11:20',
        action: 'workspace',
      },
    ],
    workspace: 'xrd',
  },
  {
    id: 'fe3o4-nanoparticles',
    name: 'Fe₃O₄ Nanoparticles',
    material: 'Iron oxide nanoparticles',
    objective: 'Apply FTIR and Raman Science Skills to examine iron oxide nanoparticle vibrational fingerprints and identify phase ambiguity.',
    jobType: 'rnd',
    techniques: ['FTIR', 'Raman'],
    techniqueMetadata: [
      { key: 'FTIR', label: 'FTIR', role: 'Bonding context', status: 'ready', dataAvailable: true },
      { key: 'Raman', label: 'Raman', role: 'Lattice mode', status: 'ready', dataAvailable: true },
    ],
    evidenceSources: [
      { technique: 'FTIR', datasetId: 'ftir-fe3o4-nanoparticles-demo', datasetLabel: 'Fe₃O₄ nanoparticle FTIR', description: 'FTIR Science Skill: Fe–O stretching band near 580 cm⁻¹ indicates iron oxide lattice vibration; surface hydroxyl contribution visible near 3400 cm⁻¹.', available: true },
      { technique: 'Raman', datasetId: 'raman-fe3o4-nanoparticles-demo', datasetLabel: 'Fe₃O₄ nanoparticle Raman', description: 'Raman Science Skill: A1g mode near 670 cm⁻¹ suggests magnetite-like local symmetry; XRD confirmation needed to resolve phase ambiguity.', available: true },
    ],
    status: 'In Progress',
    claimStatus: 'partial',
    validationState: 'requires_validation',
    phase: 'Iron oxide nanoparticle signatures',
    lastUpdated: '1 week ago',
    createdDate: '2026-04-22',
    summary:
      'FTIR and Raman Science Skills suggest iron oxide nanoparticle signatures with surface hydroxyl contribution, representing a validation-limited scientific claim.',
    xrdPeaks: [
      { position: 30.2, intensity: 39, label: '(220)' },
      { position: 35.5, intensity: 82, label: '(311)' },
      { position: 43.2, intensity: 45, label: '(400)' },
      { position: 57.1, intensity: 34, label: '(511)' },
      { position: 62.7, intensity: 38, label: '(440)' },
    ],
    evidence: [
      'FTIR Science Skill: Metal-oxygen band indicates iron oxide lattice vibration.',
      'Raman Science Skill: Band pattern suggests magnetite-like nanoparticle signatures.',
      'Validation Boundary Skill: Surface hydroxyl contribution remains visible in FTIR; complementary bulk XRD is required.',
    ],
    validationGaps: [
      {
        id: 'gap-fe-xrd',
        description: 'Validation Boundary Skill: No XRD data to distinguish Fe₃O₄ from gamma-Fe₂O₃.',
        severity: 'critical',
        suggestedResolution: 'Run XRD Science Skill measurement on nanoparticle sample.',
      },
      {
        id: 'gap-fe-size',
        description: 'Validation Boundary Skill: Particle size distribution is not characterized.',
        severity: 'moderate',
        suggestedResolution: 'TEM or DLS measurement for size distribution.',
      },
    ],
    nextDecisions: [
      {
        id: 'dec-fe-xrd',
        label: 'Run XRD phase confirmation',
        description: 'Critical: XRD Science Skill needed to resolve phase ambiguity between magnetite and maghemite.',
        urgency: 'high',
        linkedTechnique: 'XRD',
      },
      {
        id: 'dec-fe-tem',
        label: 'Characterize particle size',
        description: 'Size distribution needed to complement the vibrational phase indication.',
        urgency: 'medium',
      },
    ],
    recommendations: ['Run XRD phase confirmation to resolve magnetite/maghemite phase ambiguity.'],
    reportReadiness: {
      notebookReady: false,
      exportReady: false,
      readinessPercent: 30,
      label: 'Requires processing — evidence gaps remain',
    },
    notebook: {
      title: 'Exp-040: Fe₃O₄ Nanoparticle Surface Signature',
      pipeline: [
        'FTIR/Raman Science Skills: Imported FTIR and Raman spectra.',
        'FTIR/Raman Science Skills: Marked metal-oxygen and hydroxyl bands.',
        'Cross-Technique Fusion Skill: Compared Raman bands with iron oxide nanoparticle references.',
      ],
      peakDetection: 'Raman and FTIR bands suggest iron oxide nanoparticle signatures.',
      phaseIdentification:
        'FTIR + Raman Science Skills: Iron oxide vibrational features are detected. Assignment remains validation-limited due to phase ambiguity; complementary bulk diffraction evidence is required.',
    },
    history: [
      {
        id: 'hist-fe-ftir',
        run: 'FTIR/Raman Science Skills review',
        technique: 'FTIR + Raman',
        claimStatus: 'partial',
        status: 'In Progress',
        date: '2026-04-22 09:15',
        action: 'workspace',
      },
    ],
    workspace: 'multi',
  },
];

export function getProject(projectId?: string | null): DemoProject | null {
  if (import.meta.env?.VITE_WORKSPACE_DATA_MODE === 'server') return cachedServerProject(projectId);
  const demoProject = import.meta.env?.VITE_WORKSPACE_DATA_MODE === 'server' ? undefined :
    demoProjects.find((project) => project.id === projectId);
  if (demoProject) return demoProject;

  const localExperiment = getLocalExperiments().find((experiment) => experiment.projectId === projectId);
  if (localExperiment?.projectSource === 'new') {
    const techniqueScope = localExperiment.techniqueScope?.length
      ? localExperiment.techniqueScope
      : [localExperiment.technique];

    // Generate techniqueMetadata from techniqueScope
    const techniqueMetadata: TechniqueMetadata[] = techniqueScope.map((tech) => ({
      key: tech,
      label: tech,
      role: tech === 'XRD' ? 'Bulk phase' : tech === 'Raman' ? 'Lattice mode' : tech === 'XPS' ? 'Surface state' : 'Bonding context',
      status: 'ready' as const,
      dataAvailable: true,
    }));

    return {
      id: localExperiment.projectId,
      name: localExperiment.projectName ?? localExperiment.sampleName,
      material: localExperiment.materialSystem,
      techniques: techniqueScope,
      techniqueMetadata,
      objective: localExperiment.projectObjective ?? 'Process and interpret the imported dataset.',
      status: 'Demo dataset ready',
      claimStatus: 'partial',
      validationState: 'requires_validation',
      phase: localExperiment.materialSystem,
      lastUpdated: 'local draft',
      createdDate: localExperiment.date,
      summary: localExperiment.projectObjective ?? localExperiment.notes,
      xrdPeaks: [
        { position: 18.4, intensity: 34, label: '(111)' },
        { position: 30.2, intensity: 52, label: '(220)' },
        { position: 35.6, intensity: 92, label: '(311)' },
        { position: 43.3, intensity: 55, label: '(400)' },
        { position: 57.2, intensity: 42, label: '(511)' },
      ],
      evidenceSources: [
        ...techniqueScope.map((tech) => ({
          technique: tech,
          datasetId: `local-${tech.toLowerCase()}-demo`,
          datasetLabel: `${localExperiment.projectName ?? localExperiment.sampleName} ${tech}`,
          description: `Local ${tech} dataset is ready for processing.`,
          available: true,
        })),
      ],
      evidence: ['Local project dataset is ready for processing; interpretation requires validation.'],
      validationGaps: [
        {
          id: 'gap-local-processing',
          description: 'No processed evidence available yet.',
          severity: 'critical',
          suggestedResolution: 'Process the imported dataset in the workspace.',
        },
      ],
      nextDecisions: [
        {
          id: 'dec-local-process',
          label: 'Process dataset',
          description: 'Run workspace processing to generate evidence.',
          urgency: 'high',
        },
      ],
      recommendations: ['Process the selected signal before review or export.'],
      reportReadiness: {
        notebookReady: false,
        exportReady: false,
        readinessPercent: 10,
        label: 'Requires processing',
      },
      notebook: {
        title: localExperiment.title,
        pipeline: ['Project created locally.', 'Dataset source selected.', 'Experiment conditions locked by user.'],
        peakDetection: 'Feature detection is pending workspace processing.',
        phaseIdentification: 'No material-specific claim is generated before processing evidence is reviewed.',
      },
      history: [],
      workspace: techniqueScope.length > 1 ? 'multi' : 'xrd',
    } satisfies DemoProject;
  }

  /* Fallback: find any local experiment for this project, or return the first demo project
     ONLY when no projectId is provided (e.g. default project landing). */
  if (!projectId) return demoProjects[0];
  return null;
}

function readLocalList<T>(key: string): T[] {
  if (typeof localStorage === 'undefined') return [];

  try {
    const raw = getRecordStorage().getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocalList<T>(key: string, value: T[]) {
  if (typeof localStorage === 'undefined') return;
  getRecordStorage().setItem(key, JSON.stringify(value));
}

function makeId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function titleCaseTechnique(technique: Technique) {
  if (technique === 'FTIR') return 'FTIR';
  if (technique === 'XPS') return 'XPS';
  if (technique === 'XRD') return 'XRD';
  return 'Raman';
}

export function normalizeTechnique(value?: string | null): Technique {
  const normalized = value?.toLowerCase();
  if (normalized === 'xps') return 'XPS';
  if (normalized === 'ftir') return 'FTIR';
  if (normalized === 'raman') return 'Raman';
  return 'XRD';
}

export function getDefaultTechnique(project: DemoProject): Technique {
  return project.techniques.includes('XRD') ? 'XRD' : project.techniques[0] ?? 'XRD';
}

export function getMultiTechEntryTechnique(project: DemoProject): Technique {
  return project.techniques.find((technique) => technique !== 'XRD') ?? getDefaultTechnique(project);
}

export function getWorkspaceRoute(
  project: DemoProject,
  technique: Technique | string = getDefaultTechnique(project),
  dataset?: DemoDataset | string | null,
) {
  const selectedTechnique = normalizeTechnique(String(technique));
  const params = new URLSearchParams({ project: project.id });
  const datasetId = typeof dataset === 'string' ? dataset : dataset?.id;

  if (datasetId) params.set('dataset', datasetId);

  return `/workspace/${selectedTechnique.toLowerCase()}?${params.toString()}`;
}

export function getWorkspacePath(project: DemoProject) {
  return project.workspace === 'multi' ? `/workspace/multi?project=${project.id}` : getWorkspaceRoute(project);
}

export function getNotebookPath(project: DemoProject) {
  return `/notebook?project=${project.id}`;
}

export function getAgentPath(project: DemoProject) {
  return `/demo/agent?project=${project.id}`;
}

export function getProjectInsight(project: DemoProject) {
  const confidenceLevel = project.claimStatus === 'strongly_supported' ? 'high' :
    project.claimStatus === 'supported' ? 'medium' : 'low';
  return {
    primaryResult: project.phase,
    confidenceScore: project.claimStatus === 'strongly_supported' ? 0.92 :
      project.claimStatus === 'supported' ? 0.74 : 0.45,
    confidenceLevel,
    claimStatus: project.claimStatus,
    validationState: project.validationState,
    interpretation: project.summary,
    keyEvidence: project.evidence,
    warnings: project.status === 'In Progress'
      ? ['XRD provides bulk-averaged structural evidence. Surface-sensitive and phase-purity claims remain validation-limited.']
      : ['XRD provides bulk-averaged structural evidence. Surface-sensitive and phase-purity claims remain validation-limited.'],
    recommendedNextStep: project.recommendations,
  };
}

export function getTechniqueEvidence(project: DemoProject, selectedDatasets: Technique[]) {
  const selected = new Set(selectedDatasets);
  const evidence: string[] = [];

  if (selected.has('XRD')) {
    evidence.push(
      `${project.xrdPeaks.length} XRD peaks matched the ${project.phase} reference pattern.`,
    );
  }

  if (selected.has('Raman')) {
    const ramanEvidence = project.evidence.find((item) => item.toLowerCase().includes('raman'));
    evidence.push(ramanEvidence ?? 'Raman fingerprint supports the assigned ferrite structure.');
  }

  if (selected.has('XPS')) {
    const xpsEvidence = project.evidence.find((item) => item.toLowerCase().includes('xps'));
    evidence.push(xpsEvidence ?? 'XPS oxidation-state envelope is consistent with the selected material system.');
  }

  if (selected.has('FTIR')) {
    const ftirEvidence = project.evidence.find((item) => item.toLowerCase().includes('ftir'));
    evidence.push(ftirEvidence ?? 'FTIR metal-oxygen band supports the ferrite bonding environment.');
  }

  selectedDatasets.forEach((technique) => {
    getSavedEvidence(project.id, technique).forEach((item) => {
      evidence.push(`${technique}: ${item.claim}`);
    });
  });

  if (evidence.length === 0) {
    evidence.push('No datasets selected; the agent cannot build an evidence-linked decision.');
  }

  return evidence;
}

/**
 * Derive claim status based on evidence relationships (NO NUMERIC THRESHOLDS)
 */
export function deriveClaimStatus(
  project: DemoProject,
  selectedDatasets: Technique[]
): ClaimStatus {
  if (selectedDatasets.length === 0) {
    return 'inconclusive';
  }

  const selected = new Set(selectedDatasets);
  const primaryEvidence: Technique[] = [];
  const supportingEvidence: Technique[] = [];

  // Classify evidence by role
  selectedDatasets.forEach((technique) => {
    if (technique === 'XRD') {
      primaryEvidence.push(technique);
    } else if (technique === 'XPS' || technique === 'FTIR' || technique === 'Raman') {
      supportingEvidence.push(technique);
    }
  });

  // Reasoning rules based on evidence relationships
  // Rule 1: Multiple primary + supporting evidence = well-supported
  if (primaryEvidence.length >= 1 && supportingEvidence.length >= 2) {
    return 'strongly_supported';
  }

  // Rule 2: Primary evidence with at least one supporting = supported
  if (primaryEvidence.length >= 1 && supportingEvidence.length >= 1) {
    return 'supported';
  }

  // Rule 3: Primary evidence alone = supported (but note missing techniques)
  if (primaryEvidence.length >= 1) {
    const missingCoreTechniques = project.techniques.filter((t) => !selected.has(t));
    if (missingCoreTechniques.length > 0) {
      return 'supported';
    }
    return 'supported';
  }

  // Rule 4: Only supporting evidence (no primary) = partial
  if (supportingEvidence.length >= 2) {
    return 'partial';
  }

  // Rule 5: Single supporting technique = inconclusive
  if (supportingEvidence.length === 1) {
    return 'inconclusive';
  }

  return 'inconclusive';
}

/**
 * Derive validation state based on evidence completeness
 */
export function deriveValidationState(
  project: DemoProject,
  selectedDatasets: Technique[]
): ValidationState {
  if (selectedDatasets.length === 0) {
    return 'requires_validation';
  }

  const selected = new Set(selectedDatasets);
  const missingCoreTechniques = project.techniques.filter((t) => !selected.has(t));

  // Complete: all project techniques included
  if (missingCoreTechniques.length === 0) {
    return 'complete';
  }

  // Partial: some techniques included but not all
  if (selectedDatasets.length >= 2) {
    return 'partial';
  }

  // Requires validation: only one technique or missing critical evidence
  return 'requires_validation';
}

export function buildAgentRun(project: DemoProject, selectedDatasets: Technique[]): AgentRunResult {
  const claimStatus = deriveClaimStatus(project, selectedDatasets);
  const validationState = deriveValidationState(project, selectedDatasets);
  const evidence = getTechniqueEvidence(project, selectedDatasets);
  const warnings: string[] = [];
  const missingCoreTechniques = project.techniques.filter((technique) => !selectedDatasets.includes(technique));

  if (selectedDatasets.length === 0) {
    warnings.push('No dataset is selected, so evidence strength is reduced and the decision is evidence-limited.');
  }

  if (selectedDatasets.length === 1 && selectedDatasets.includes('XRD')) {
    warnings.push('XRD-only evidence strength is lower because surface and vibrational evidence were excluded.');
  }

  if (missingCoreTechniques.length > 0) {
    warnings.push(`Missing project evidence: ${missingCoreTechniques.join(', ')} dataset not included.`);
  }

  if (project.id === 'cufe2o4-sba15' && (!selectedDatasets.includes('XPS') || !selectedDatasets.includes('FTIR'))) {
    warnings.push('CuFe₂O₄/SBA-15 benefits from XPS and FTIR correlation before stronger reporting.');
  }

  const datasetPhrase = selectedDatasets.length > 0 ? selectedDatasets.join(' + ') : 'no selected datasets';

  return {
    projectId: project.id,
    projectName: project.name,
    material: project.material,
    selectedDatasets,
    decision: `${project.phase} — supported assignment from ${datasetPhrase}`,
    claimStatus,
    validationState,
    evidence,
    warnings,
    recommendations: project.recommendations,
    detectedPeaks: selectedDatasets.includes('XRD') ? project.xrdPeaks : [],
    pipeline: [
      `Loaded project context for ${project.name}.`,
      `Selected datasets: ${datasetPhrase}.`,
      selectedDatasets.includes('XRD')
        ? `Detected ${project.xrdPeaks.length} diffraction peaks and matched the reference phase.`
        : 'Skipped XRD peak matching because XRD was not selected.',
      'Fused selected technique evidence into a traceable decision.',
      `Evidence assessment: ${formatClaimStatusLabel(claimStatus)}.`,
    ],
    generatedAt: new Date().toISOString(),
    summary: `${project.summary} Processing run used ${datasetPhrase} with evidence status: ${formatClaimStatusLabel(claimStatus)}.`,
  };
}

export function generateNotebookSections(project: DemoProject, runResult?: AgentRunResult | null) {
  const result = runResult ?? buildAgentRun(project, project.techniques);

  return {
    title: project.notebook.title,
    summary: result.summary,
    decision: result.decision,
    claimStatus: result.claimStatus,
    validationState: result.validationState,
    evidence: result.evidence,
    warnings: result.warnings,
    recommendations: result.recommendations,
    processingPipeline: result.pipeline,
    peakDetection:
      result.detectedPeaks.length > 0
        ? `${result.detectedPeaks.length} diffraction peaks used in the generated run.`
        : project.notebook.peakDetection,
    phaseInterpretation: `${project.phase}. ${formatClaimStatusLabel(result.claimStatus)} from ${result.selectedDatasets.join(' + ') || 'no selected datasets'}.`,
  };
}

export function saveAgentRunResult(result: AgentRunResult) {
  getRecordStorage().setItem(`difaryx-agent-run:${result.projectId}`, JSON.stringify(result));
}

export function loadAgentRunResult(projectId: string): AgentRunResult | null {
  const raw = getRecordStorage().getItem(`difaryx-agent-run:${projectId}`);
  if (!raw) return null;

  try {
    return JSON.parse(raw) as AgentRunResult;
  } catch {
    return null;
  }
}

function gaussian(x: number, center: number, width: number) {
  const scaled = (x - center) / width;
  return Math.exp(-0.5 * scaled * scaled);
}

function pseudoVoigt(x: number, center: number, fwhm: number, mixing = 0.45, tailFactor = 0.22) {
  const width = fwhm / 2.355;
  const scaled = (x - center) / width;
  const g = Math.exp(-0.5 * scaled * scaled);
  const l = 1 / (1 + scaled * scaled);
  let val = mixing * l + (1 - mixing) * g;
  if (tailFactor > 0 && x > center) {
    val *= Math.exp(-tailFactor * scaled);
  }
  return val;
}

function fnv1a(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeXrdPattern(project: DemoProject) {
  const seed = fnv1a(`difaryx-xrd-demo-v1:${project.id || 'default'}`);
  const prng = mulberry32(seed);

  return Array.from({ length: 420 }, (_, index) => {
    const x = 10 + (70 * index) / 419;
    const baseline = 8 + 2.2 * Math.exp(-(x - 10) / 35);
    const peakSignal = project.xrdPeaks.reduce(
      (sum, peak) => sum + peak.intensity * gaussian(x, peak.position, 0.19 + peak.intensity / 850),
      0,
    );
    const u1 = Math.max(1e-15, prng());
    const u2 = prng();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    const noise = z * 0.35;
    return {
      x: Number(x.toFixed(2)),
      y: Number(Math.max(0, baseline + peakSignal + noise).toFixed(3)),
    };
  });
}

export function makeBaselinePattern(project: DemoProject) {
  return makeXrdPattern(project).map((point) => ({
    x: point.x,
    y: Number((7.8 + 2.1 * Math.exp(-(point.x - 10) / 35)).toFixed(3)),
  }));
}

function makeXpsPattern(project: DemoProject) {
  const seed = fnv1a(`difaryx-xps-demo-v1:${project.id || 'default'}`);
  const prng = mulberry32(seed);

  const centers = project.material.toLowerCase().includes('cobalt')
    ? [
        { c: 531, h: 66, w: 7.5 },
        { c: 710, h: 72, w: 8.8 },
        { c: 724, h: 51, w: 9.3 },
        { c: 780, h: 60, w: 9.5 },
        { c: 796, h: 43, w: 10.8 },
      ]
    : [
        { c: 531, h: 68, w: 7.4 },
        { c: 710, h: 78, w: 8.8 },
        { c: 724, h: 52, w: 9.5 },
        { c: 933, h: 55, w: 8.8 },
        { c: 953, h: 38, w: 10.5 },
      ];

  return Array.from({ length: 520 }, (_, index) => {
    const x = Number(((1200 * index) / 519).toFixed(1));
    const background = 24 + 18 * Math.exp(-x / 520);
    const signal = centers.reduce((sum, peak) => sum + peak.h * pseudoVoigt(x, peak.c, peak.w, 0.45, 0.22), background);
    const u1 = Math.max(1e-15, prng());
    const u2 = prng();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    const noise = z * 0.45;
    return { x, y: Number(Math.max(0, signal + noise).toFixed(3)) };
  });
}

function makeFtirPattern(project: DemoProject) {
  const seed = fnv1a(`difaryx-ftir-demo-v1:${project.id || 'default'}`);
  const prng = mulberry32(seed);

  const supportBand = project.material.toLowerCase().includes('silica')
    ? { c: 1080, h: 28, w: 80 }
    : { c: 620, h: 20, w: 48 };
  const bands = [
    { c: 3420, h: 14, w: 160 },
    { c: 1625, h: 10, w: 70 },
    supportBand,
    { c: 580, h: 18, w: 42 },
  ];

  return Array.from({ length: 520 }, (_, index) => {
    const x = Number((400 + ((4000 - 400) * index) / 519).toFixed(1));
    const background = 94 - 1.5 * ((x - 400) / 3600);
    const signal = bands.reduce((sum, band) => sum - band.h * gaussian(x, band.c, band.w), background);
    const u1 = Math.max(1e-15, prng());
    const u2 = prng();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    const noise = z * 0.25;
    return { x, y: Number(Math.max(20, signal + noise).toFixed(3)) };
  });
}

function makeRamanPattern(project: DemoProject) {
  const seed = fnv1a(`difaryx-raman-demo-v1:${project.id || 'default'}`);
  const prng = mulberry32(seed);

  const mainMode = project.material.toLowerCase().includes('iron oxide') ? 670 : 690;
  const peaks = [
    { c: 220, h: 12, w: 13 },
    { c: 382, h: 20, w: 17 },
    { c: 585, h: 40, w: 18 },
    { c: mainMode, h: 72, w: 21 },
    { c: 960, h: 24, w: 24 },
    { c: 1348, h: 30, w: 36 },
  ];

  return Array.from({ length: 520 }, (_, index) => {
    const x = Number((100 + ((3200 - 100) * index) / 519).toFixed(1));
    const background = 7 + 16 * Math.exp(-(x - 100) / 1650);
    const signal = peaks.reduce((sum, peak) => sum + peak.h * gaussian(x, peak.c, peak.w), background);
    const u1 = Math.max(1e-15, prng());
    const u2 = prng();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    const noise = z * 0.35;
    return { x, y: Number(Math.max(0, signal + noise).toFixed(3)) };
  });
}

export function makeTechniquePattern(project: DemoProject, technique: Technique): SpectrumPoint[] {
  if (technique === 'XPS') return makeXpsPattern(project);
  if (technique === 'FTIR') return makeFtirPattern(project);
  if (technique === 'Raman') return makeRamanPattern(project);
  return makeXrdPattern(project);
}

export function getTechniqueLabels(technique: Technique) {
  if (technique === 'XPS') {
    return { xLabel: 'Binding energy (eV)', yLabel: 'Counts (a.u.)' };
  }
  if (technique === 'FTIR') {
    return { xLabel: 'Wavenumber (cm-1)', yLabel: 'Transmittance (%)' };
  }
  if (technique === 'Raman') {
    return { xLabel: 'Raman shift (cm-1)', yLabel: 'Intensity (a.u.)' };
  }
  return { xLabel: '2theta (deg)', yLabel: 'Intensity (a.u.)' };
}

export function getBuiltInDatasets(project: DemoProject): DemoDataset[] {
  return project.techniques.map((technique) => {
    const labels = getTechniqueLabels(technique);
    const datasetId = `${project.id}-${technique.toLowerCase()}-demo`;

    return {
      id: datasetId,
      projectId: project.id,
      technique,
      fileName: `${project.id}_${technique.toLowerCase()}_demo.xy`,
      sampleName: project.name,
      xLabel: labels.xLabel,
      yLabel: labels.yLabel,
      dataPoints: makeTechniquePattern(project, technique),
      metadata: {
        experimentTitle: project.notebook.title,
        sampleName: project.name,
        materialSystem: project.material,
        operator: 'DIFARYX demo',
        date: project.createdDate,
        notes: project.summary,
      },
      processingState: {
        imported: false,
        baseline: false,
        smoothing: false,
        normalize: false,
      },
      detectedFeatures: technique === 'XRD' ? project.xrdPeaks : [],
      evidence: [],
      savedRuns: [],
    };
  });
}

export function getLocalExperiments(projectId?: string) {
  const experiments = readLocalList<DemoExperiment>(LOCAL_EXPERIMENTS_KEY);
  return projectId ? experiments.filter((experiment) => experiment.projectId === projectId) : experiments;
}

export function getLocalDatasets(projectId?: string) {
  const datasets = readLocalList<DemoDataset>(LOCAL_DATASETS_KEY);
  return projectId ? datasets.filter((dataset) => dataset.projectId === projectId) : datasets;
}

function applyManualFtirPeaksToDataset(dataset: DemoDataset): DemoDataset {
  if (dataset.technique === 'FTIR' && typeof window !== 'undefined') {
    const key = `difaryx-manual-peaks:ftir:${dataset.projectId || dataset.id || 'standalone'}`;
    const stored = getRecordStorage().getItem(key);
    if (stored) {
      try {
        const config = JSON.parse(stored);
        if (config.isManual && Array.isArray(config.peaks)) {
          const industryFilter = getRecordStorage().getItem('difaryx_selected_industry_mode') || 'All';
          const matched = identifyMaterialFeatures(
            config.peaks.map((p: any) => ({ position: p.position, intensity: p.intensity })),
            'FTIR',
            industryFilter
          );

          dataset.detectedFeatures = config.peaks.map((p: any, idx: number) => {
            const match = matched[idx];
            const label = (match && match.assignment !== 'Unassigned') ? match.assignment : (p.label || 'Manual Peak');
            return {
              position: p.position,
              intensity: p.intensity,
              label: `${label} (${match?.confidence ?? 100}%)`,
            };
          });
        }
      } catch (err) {
        console.warn('Failed to parse manual peaks for dataset:', err);
      }
    }
  }
  return dataset;
}

export function getProjectDatasets(projectId: string) {
  const project = getProject(projectId);
  const datasets = !project || import.meta.env?.VITE_WORKSPACE_DATA_MODE === 'server' ? getLocalDatasets(projectId) :
    [...getBuiltInDatasets(project), ...getLocalDatasets(projectId)];
  return datasets.map(applyManualFtirPeaksToDataset);
}

export function getDatasetsByTechnique(projectId: string, technique: Technique) {
  return getProjectDatasets(projectId).filter((dataset) => dataset.technique === technique);
}

/**
 * Historical XPS dataset ID compatibility map.
 * Preserves exact reopen and reporting for accepted C1 records containing pre-canonical IDs
 * without rewriting persisted ProcessingRun records.
 */
export const HISTORICAL_XPS_DATASET_COMPATIBILITY_MAP: Record<string, string> = {
  'xps-cufe2o4-sba15-demo': 'cufe2o4-sba15-xps-demo',
  'xps-cofe2o4-demo': 'cofe2o4-xps-demo',
};

export function resolveProjectXpsDataset(
  project: DemoProject | any | null | undefined,
  explicitDatasetId?: string | null,
): DemoDataset | null {
  if (!project) return null;

  const rawProject = project._raw ?? project;
  const xpsSource = rawProject.evidenceSources?.find((s: any) => s.technique === 'XPS');

  const rawTargetId = explicitDatasetId ?? xpsSource?.datasetId;
  if (!rawTargetId) return null;

  const targetId = HISTORICAL_XPS_DATASET_COMPATIBILITY_MAP[rawTargetId] ?? rawTargetId;

  const candidates = getDatasetsByTechnique(rawProject.id, 'XPS');
  const matched = candidates.find((ds) => ds.id === targetId);
  if (matched) return matched;

  const direct = getDataset(targetId);
  if (direct && direct.technique === 'XPS' && direct.projectId === rawProject.id) {
    return direct;
  }

  // FAIL CLOSED: No silent index-0 fallback!
  return null;
}

export function getDataset(datasetId?: string | null) {
  if (!datasetId) return null;
  const normalizedId = HISTORICAL_XPS_DATASET_COMPATIBILITY_MAP[datasetId] ?? datasetId;

  const localDataset = getLocalDatasets().find((dataset) => dataset.id === normalizedId || dataset.id === datasetId);
  if (localDataset) return applyManualFtirPeaksToDataset(localDataset);

  if (import.meta.env?.VITE_WORKSPACE_DATA_MODE === 'server') return null;

  for (const project of demoProjects) {
    const dataset = getProjectDatasets(project.id).find((item) => item.id === normalizedId || item.id === datasetId);
    if (dataset) return applyManualFtirPeaksToDataset(dataset);
  }

  return null;
}

export function saveExperiment(experiment: Omit<DemoExperiment, 'id'> & { id?: string }) {
  const experiments = getLocalExperiments();
  const nextExperiment: DemoExperiment = {
    ...experiment,
    id: experiment.id ?? makeId('experiment'),
  };
  writeLocalList(
    LOCAL_EXPERIMENTS_KEY,
    [...experiments.filter((item) => item.id !== nextExperiment.id), nextExperiment],
  );
  return nextExperiment;
}

export function saveDataset(dataset: Omit<DemoDataset, 'id' | 'evidence' | 'savedRuns'> & Partial<Pick<DemoDataset, 'id' | 'evidence' | 'savedRuns'>>) {
  const datasets = getLocalDatasets();
  const nextDataset: DemoDataset = {
    ...dataset,
    id: dataset.id ?? makeId('dataset'),
    evidence: dataset.evidence ?? [],
    savedRuns: dataset.savedRuns ?? [],
  };
  writeLocalList(
    LOCAL_DATASETS_KEY,
    [...datasets.filter((item) => item.id !== nextDataset.id), nextDataset],
  );
  return nextDataset;
}

export function getProcessingRuns(datasetId?: string, options?: { strict?: boolean }) {
  const runs = options?.strict
    ? JSON.parse(localStorage.getItem(scopedRecordKey(LOCAL_RUNS_KEY)) ?? '[]') as ProcessingRun[]
    : readLocalList<ProcessingRun>(LOCAL_RUNS_KEY);
  if (options?.strict && (!Array.isArray(runs) || runs.some(run => !run || !run.id || !run.datasetId || !run.projectId
    || !['XRD', 'XPS', 'FTIR', 'Raman'].includes(run.technique) || !Array.isArray(run.detectedFeatures))
    || new Set(runs.map(run => run.id)).size !== runs.length)) throw new Error('Saved processing catalog is invalid');
  return datasetId ? runs.filter((run) => run.datasetId === datasetId) : runs;
}

export function getProcessingRun(runId?: string | null) {
  if (!runId) return null;
  return getProcessingRuns().find((run) => run.id === runId) ?? null;
}

export function getLatestProcessingRun(datasetId?: string | null) {
  if (!datasetId) return null;
  const runs = getProcessingRuns(datasetId);
  return runs.length > 0 ? runs[runs.length - 1] : null;
}

export function saveProcessingRun(run: Omit<ProcessingRun, 'id' | 'timestamp'> & Partial<Pick<ProcessingRun, 'id' | 'timestamp'>>) {
  const runs = getProcessingRuns(undefined, { strict: true });
  const nextRun: ProcessingRun = {
    ...run,
    id: run.id ?? makeId('run'),
    timestamp: run.timestamp ?? new Date().toISOString(),
  };
  writeLocalList(LOCAL_RUNS_KEY, [...runs.filter((item) => item.id !== nextRun.id), nextRun]);
  const acknowledged = getProcessingRuns(undefined, { strict: true }).find(item => item.id === nextRun.id);
  if (JSON.stringify(acknowledged) !== JSON.stringify(nextRun)) throw new Error('Local scientific result storage did not acknowledge the save');
  return nextRun;
}

export function getSavedEvidence(projectId?: string, technique?: Technique) {
  const evidence = readLocalList<Evidence>(LOCAL_EVIDENCE_KEY);
  return evidence.filter((item) => {
    const dataset = getDataset(item.datasetId);
    const projectMatches = projectId ? dataset?.projectId === projectId : true;
    const techniqueMatches = technique ? item.technique === technique : true;
    return projectMatches && techniqueMatches;
  });
}

export function saveEvidence(evidence: Omit<Evidence, 'id'> & { id?: string }) {
  const raw = getRecordStorage().getItem(LOCAL_EVIDENCE_KEY);
  if (raw !== null && !Array.isArray(JSON.parse(raw))) throw new Error('Local evidence catalog is invalid; existing records were not replaced');
  const evidenceList = readLocalList<Evidence>(LOCAL_EVIDENCE_KEY);
  const nextEvidence: Evidence = {
    ...evidence,
    id: evidence.id ?? makeId('evidence'),
  };
  writeLocalList(
    LOCAL_EVIDENCE_KEY,
    [...evidenceList.filter((item) => item.id !== nextEvidence.id), nextEvidence],
  );
  const acknowledged = readLocalList<Evidence>(LOCAL_EVIDENCE_KEY).find(item => item.id === nextEvidence.id);
  if (JSON.stringify(acknowledged) !== JSON.stringify(nextEvidence)) throw new Error('Local scientific evidence storage did not acknowledge the save');
  return nextEvidence;
}

export function getAllHistoryEntries() {
  const demoEntries = demoProjects.flatMap((project) =>
    project.history.map((entry) => ({
      ...entry,
      projectId: project.id,
      projectName: project.name,
      workspacePath: getWorkspacePath(project),
      notebookPath: getNotebookPath(project),
      agentPath: getAgentPath(project),
    })),
  );

  const wizardEntries = getWizardHistoryEntries().map((entry) => ({
    id: entry.id,
    run: entry.projectTitle,
    technique: 'Notebook',
    claimStatus: 'partial' as ClaimStatus,
    status: entry.workflowStatus === 'evidence_ready' ? 'Evidence ready' : 'Setup ready',
    date: entry.date,
    action: entry.action,
    projectId: entry.notebookId,
    projectName: entry.projectTitle,
    workspacePath: `/notebook?project=${entry.notebookId}`,
    notebookPath: `/notebook?project=${entry.notebookId}`,
    agentPath: `/demo/agent?project=${entry.notebookId}`,
  }));

  return [...demoEntries, ...wizardEntries];
}

// Project Notebook functions
export function getLocalProjectNotebooks() {
  return readLocalList<ProjectNotebook>(LOCAL_PROJECT_NOTEBOOKS_KEY);
}

export function saveProjectNotebook(notebook: Omit<ProjectNotebook, 'id' | 'createdDate' | 'lastUpdated'> & Partial<Pick<ProjectNotebook, 'id' | 'createdDate' | 'lastUpdated'>>) {
  const notebooks = getLocalProjectNotebooks();
  const now = new Date().toISOString();

  const hasEvidence =
    notebook.initialDataImport !== undefined &&
    !notebook.initialDataImport.skipped &&
    notebook.initialDataImport.files.length >= 1;

  const workflowStatus: WorkflowStatus = hasEvidence ? 'evidence_ready' : 'setup_ready';

  const nextNotebook: ProjectNotebook = {
    ...notebook,
    id: notebook.id ?? makeId('notebook'),
    createdDate: notebook.createdDate ?? now,
    lastUpdated: notebook.lastUpdated ?? now,
    workflowStatus,
  };
  writeLocalList(
    LOCAL_PROJECT_NOTEBOOKS_KEY,
    [...notebooks.filter((item) => item.id !== nextNotebook.id), nextNotebook],
  );
  return nextNotebook;
}

export function getWizardHistoryEntries(): WizardHistoryEntry[] {
  return readLocalList<WizardHistoryEntry>(LOCAL_WIZARD_HISTORY_KEY);
}

export function saveWizardHistoryEntry(notebook: ProjectNotebook): void {
  const entries = getWizardHistoryEntries();
  const entry: WizardHistoryEntry = {
    id: makeId('wizard-hist'),
    notebookId: notebook.id,
    projectTitle: notebook.title,
    mode: notebook.mode,
    workflowStatus: notebook.workflowStatus ?? 'setup_ready',
    date: notebook.createdDate,
    action: 'notebook',
  };
  writeLocalList(LOCAL_WIZARD_HISTORY_KEY, [...entries, entry]);
}

export function deleteProjectNotebook(notebookId: string): void {
  const notebooks = getLocalProjectNotebooks();
  writeLocalList(LOCAL_PROJECT_NOTEBOOKS_KEY, notebooks.filter((nb) => nb.id !== notebookId));
  // Also remove associated wizard history entries
  const historyEntries = getWizardHistoryEntries();
  writeLocalList(LOCAL_WIZARD_HISTORY_KEY, historyEntries.filter((e) => e.notebookId !== notebookId));
}

export function getNotebookTypeBadge(mode: NotebookMode): string {
  if (mode === 'research') return 'PROJECT · RESEARCH';
  if (mode === 'rd') return 'PROJECT · R&D';
  return 'ANALYTICAL JOB';
}

export function getNotebookActionLabel(mode: NotebookMode): string {
  if (mode === 'research') return 'Add Exp';
  if (mode === 'rd') return 'Add Trial';
  return 'Add Run';
}

export function isNotebookSetupComplete(notebook: ProjectNotebook): boolean {
  if (!notebook.setupFields) return false;
  
  const fields = Object.values(notebook.setupFields);
  return fields.length > 0 && fields.some(value => value && value.trim());
}
