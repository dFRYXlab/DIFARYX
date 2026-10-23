import { getTechniqueLabels, makeTechniquePattern, saveDataset, type DemoDataset, type DemoProject, type Technique } from '../../data/demoProjects';
import { type UploadedSignalPoint, type UploadedSignalRun } from '../../data/uploadedSignalRuns';
import { parseSignalFile, assertUploadActive, type UploadProgress } from '../../services/uploadService';
import { ingestScientificSource } from '../../services/scientificSourceIntake';
import { usesServerScientificAuthority } from '../../services/api/scientificRecords';
import { computeSha256FromBlob } from '../../utils/cryptoSha256';
import { recordNamespace } from '../../utils/recordNamespace';

export interface ExperimentFileSource {
  file: File;
  fileName: string;
  points: UploadedSignalPoint[];
  technique: Technique;
  projectId: string;
  owner: string;
  sha256: string;
  xLabel: string;
  yLabel: string;
}

/** The modal consumes the established file parser and retains the genuine source. */
export async function parseExperimentFile(file: File, technique: Technique, projectId: string, signal?: AbortSignal): Promise<ExperimentFileSource> {
  const owner = recordNamespace();
  const parsed = await parseSignalFile(file, technique, signal);
  const sha256 = await computeSha256FromBlob(file);
  assertUploadActive(signal);
  if (recordNamespace() !== owner) throw new Error('The file belongs to a previous account or organization. Select it again.');
  return { file, fileName: file.name, points: parsed.points, technique, projectId, owner, sha256,
    xLabel: parsed.axisDefaults.xAxisLabel, yLabel: parsed.axisDefaults.yAxisLabel };
}

export function experimentSourceBoundary(server: boolean, projectSource: 'existing' | 'new', source: 'bundled' | 'upload' | 'later') {
  if (server && projectSource === 'new') return 'A local project draft is not an authorized server project. Create/select the project through the existing server project action first.';
  if (server && source === 'bundled') return 'Bundled spectra are generated Demo examples. User measurements require a genuine supplied file; no Demo Dataset will be saved.';
  if (source === 'later') return 'No scientific source is supplied. Conditions can be confirmed in memory, but this Dataset-required creation action cannot yet save a source-free experiment. No Dataset will be manufactured.';
  return null;
}

export async function prepareExperimentDataset(input: {
  server: boolean;
  projectSource: 'existing' | 'new';
  source: 'bundled' | 'upload' | 'later';
  project: DemoProject;
  technique: Technique;
  uploaded: ExperimentFileSource | null;
  fileName: string;
  sampleName: string;
  title: string;
  materialSystem: string;
  notes: string;
  assertCurrent: () => void;
  signal?: AbortSignal;
  onProgress?: UploadProgress;
}): Promise<DemoDataset> {
  if (input.server !== usesServerScientificAuthority()) throw new Error('Experiment source mode changed. Reopen the form in the current workspace.');
  const boundary = experimentSourceBoundary(input.server, input.projectSource, input.source);
  if (boundary) throw new Error(boundary);
  const owner = recordNamespace();
  const assertCurrent = () => {
    assertUploadActive(input.signal);
    if (recordNamespace() !== owner) throw new Error('Experiment source belongs to a previous account or organization');
    input.assertCurrent();
  };
  assertCurrent();
  let points: UploadedSignalPoint[];
  let id: string | undefined;
  let fileName = input.fileName;
  let xLabel: string;
  let yLabel: string;
  let sourceNote: string;
  if (input.source === 'upload') {
    const source = input.uploaded;
    if (!source?.file || source.file.name !== source.fileName || source.owner !== recordNamespace()
      || source.projectId !== input.project.id || source.technique !== input.technique) {
      throw new Error('A valid file for this project, organization and technique is required. Filename metadata is not an ingested source.');
    }
    // Validate again at the save boundary; stale filename or cached preview cannot replace bytes.
    const exact = await parseExperimentFile(source.file, input.technique, input.project.id, input.signal);
    if (exact.sha256 !== source.sha256) throw new Error('Source identity changed. Select the file again.');
    assertCurrent();
    points = exact.points; fileName = exact.fileName; xLabel = exact.xLabel; yLabel = exact.yLabel;
    sourceNote = `Supplied source: ${fileName}; SHA-256: ${exact.sha256}. Scientific validation has not run.`;
    if (input.server) {
      // Only describe the parsed source here. Feature extraction belongs to processing.
      const createdAt = new Date().toISOString();
      const run: UploadedSignalRun = { id: `uploaded-${crypto.randomUUID()}`, sourceType: 'uploaded', fileName,
        technique: input.technique, sampleIdentity: input.sampleName, xAxisLabel: xLabel, yAxisLabel: yLabel, points,
        extractedFeatures: [], evidenceQuality: { state: 'ready', label: 'Not processed', canInterpret: false,
          messages: ['Source parsed; scientific processing and validation have not run.'] },
        claimBoundary: ['No scientific conclusion is supported by condition confirmation alone.'],
        lockedContext: { sampleIdentity: input.sampleName, technique: input.technique, sourceDataset: fileName,
          xAxisLabel: xLabel, yAxisLabel: yLabel, referenceScope: 'Not evaluated',
          claimBoundary: 'Scientific processing and validation have not run', confirmedAt: createdAt },
        createdAt, datasetSha256: exact.sha256 };
      const ingested = await ingestScientificSource(run, exact.file, input.project.id, input.onProgress, input.signal);
      assertCurrent();
      if (!ingested.run.id || ingested.run.id === run.id || ingested.run.projectId !== input.project.id || ingested.run.datasetSha256 !== exact.sha256) {
        throw new Error('The saved scientific source does not match this project and file.');
      }
      id = ingested.run.id;
    }
  } else {
    // This branch is explicit Demo generation only, after both source/mode gates.
    points = makeTechniquePattern(input.project, input.technique);
    const labels = getTechniqueLabels(input.technique); xLabel = labels.xLabel; yLabel = labels.yLabel;
    sourceNote = 'DEMO: generated example spectrum, not an experimentally acquired measurement.';
  }
  assertCurrent();
  const dataset = { id: id ?? crypto.randomUUID(), projectId: input.project.id, technique: input.technique,
    fileName, sampleName: input.sampleName, xLabel, yLabel, dataPoints: points,
    metadata: { experimentTitle: input.title, sampleName: input.sampleName, materialSystem: input.materialSystem,
      operator: input.server ? 'Not recorded' : 'Demo scientist', date: new Date().toISOString().slice(0,10),
      notes: `${input.notes}\n${sourceNote}` },
    processingState: { imported: input.source === 'upload', baseline: false, smoothing: false, normalize: false },
    detectedFeatures: [], evidence: [], savedRuns: [] } satisfies DemoDataset;
  // In User mode the existing canonical intake owns the Dataset; this is only its return projection.
  return input.server ? dataset : saveDataset(dataset);
}
