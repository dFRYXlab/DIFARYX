import * as kernels from './runner';
import type { XrdProcessingParams } from './runner';
import type { XrdAgentInput, XrdDetectedPeak, XrdPoint, XrdPreprocessedPoint } from './types';

export type XrdStageId = 'range' | 'smooth' | 'baseline' | 'normalization' | 'peaks';
type Immutable<T> = T extends object ? { readonly [K in keyof T]: Immutable<T[K]> } : T;
type Parameters = Record<string, string | number | null>;
export interface XrdStageSource {
  technique: 'XRD';
  projectId: string;
  revision: string;
  /** SHA-256 of JSON.stringify(input.dataPoints), in original source order; not a raw-file checksum. */
  sourceHash: string;
  /** Internal coordinate contract, declared by the caller; no inference/conversion from a free-form axis label. */
  units: { x: 'degree_2theta'; y: string };
  input: XrdAgentInput;
}
interface RangeOutput { selectedPoints: XrdPoint[] }
interface SmoothOutput extends RangeOutput { smoothedPoints: XrdPoint[] }
interface BaselineOutput extends SmoothOutput { baseline: XrdPoint[]; corrected: number[] }
interface Payloads {
  range: RangeOutput;
  smooth: SmoothOutput;
  baseline: BaselineOutput;
  normalization: { preprocessedData: XrdPreprocessedPoint[] };
  peaks: { detectedPeaks: XrdDetectedPeak[] };
}
export interface XrdStageSuccess<S extends XrdStageId = XrdStageId> {
  ok: true;
  stageId: S;
  attemptId: string;
  executionId: string;
  disposition: 'completed' | 'not_applied';
  source: Immutable<Omit<XrdStageSource, 'input'> & { datasetId: string; sampleName: string; sourceLabel?: string }>;
  sourceHash: string;
  inputHash: string;
  upstream: Immutable<{ stageId: XrdStageId; attemptId: string; executionId: string; outputHash: string }> | null;
  requestedParameters: Immutable<XrdProcessingParams>;
  effectiveParameters: Immutable<Parameters>;
  fixedSettings: Immutable<Parameters>;
  provenance: { readonly algorithmVersion: string; readonly softwareCommit: string; readonly protocol: 'xrd-transient-stage-v1' };
  output: Immutable<Payloads[S]>;
  outputHash: string;
  limitations: readonly string[];
}
export interface XrdStageFailure {
  ok: false;
  stageId: string;
  attemptId: string;
  executionId: string;
  disposition: 'rejected' | 'failed';
  executed: boolean;
  sourceHash: string | null;
  inputHash: string | null;
  upstream: XrdStageSuccess['upstream'];
  requestedParameters: Immutable<XrdProcessingParams> | null;
  effectiveParameters: Immutable<Parameters> | null;
  fixedSettings: Immutable<Parameters>;
  provenance: { readonly algorithmVersion: string; readonly softwareCommit: string } | null;
  error: string;
}
export interface XrdStageRequest<S extends XrdStageId = XrdStageId> {
  stageId: S;
  attemptId: string;
  source: XrdStageSource;
  parameters: XrdProcessingParams;
  softwareCommit: string;
  upstream?: XrdStageSuccess;
}
export type XrdStageOutcome<S extends XrdStageId = XrdStageId> = XrdStageSuccess<S> | XrdStageFailure;

const order: XrdStageId[] = ['range', 'smooth', 'baseline', 'normalization', 'peaks'];
const algorithmVersion = 'xrd-browser-workspace-3';
// Weak, session-local receipts reject fabricated/cloned/foreign stamps; not a record store or authorization service.
const receipts = new WeakMap<object, { sourceKey: string; dependencies: Partial<Record<XrdStageId, string>> }>();

function freeze<T>(value: T): Immutable<T> {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value as Immutable<T>;
}
/** Finite source arrays retain the existing source-hash definition. Nonfinite requested values stay distinct. */
export async function hashXrdStageValue(value: unknown): Promise<string> {
  const text = JSON.stringify(value, (_key, item) => typeof item === 'number' && !Number.isFinite(item)
    ? { nonfinite: String(item) } : item);
  if (text === undefined) throw new Error('A stage hash requires an explicit value.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function projection(stage: XrdStageId, p: XrdProcessingParams): Parameters {
  switch (stage) {
    case 'range': return { twoThetaMin: p.twoThetaMin ?? null, twoThetaMax: p.twoThetaMax ?? null };
    case 'smooth': {
      if (!['none', 'moving_average', 'savitzky_golay'].includes(p.smoothingMethod)) throw new Error('Select an explicit supported smoothing method; no replacement was applied.');
      return p.smoothingMethod === 'none' ? { method: 'none' } : { method: p.smoothingMethod,
        radius: p.smoothingRadius ?? 2,
        ...(p.smoothingMethod === 'savitzky_golay' ? { polynomialOrder: p.smoothingPolynomialOrder ?? 3 } : {}) };
    }
    case 'baseline': {
      if (!['none', 'polynomial', 'rolling_ball'].includes(p.baselineMethod)) throw new Error('Select an explicit supported baseline method; no replacement was applied.');
      return p.baselineMethod === 'polynomial' ? { method: 'polynomial', polynomialOrder: 3, iterations: 10 }
        : p.baselineMethod === 'rolling_ball' ? { method: 'rolling_ball', windowPoints: 80 } : { method: 'none' };
    }
    case 'normalization': return { method: 'max', denominatorFloor: 1, scale: 100, outputDecimals: 3 };
    case 'peaks': return { minHeight: p.minHeight ?? 'noise-derived', minProminence: p.minProminence ?? 'noise-derived',
      minDistance: p.minDistance ?? 0.44, maxPeakCount: p.maxPeakCount ?? null, wavelengthAngstrom: p.wavelengthAngstrom ?? 1.5406 };
  }
}

/** Executes one internal transient operation. Callers must separately enforce live Workspace authorization/ownership. */
export async function executeXrdStage<S extends XrdStageId>(request: XrdStageRequest<S>): Promise<XrdStageOutcome<S>> {
  const executionId = globalThis.crypto.randomUUID();
  let sourceHash: string | null = null, inputHash: string | null = null;
  let requestedParameters: XrdProcessingParams | null = null;
  let effectiveSnapshot: Parameters | null = null;
  let fixedSettings: Parameters = {};
  let acceptedUpstream: XrdStageSuccess['upstream'] = null;
  let executed = false;
  try {
    if (!order.includes(request.stageId)) throw new Error('This stage is unavailable; no operation was executed.');
    if (!request.attemptId?.trim()) throw new Error('A stage attempt identity is required.');
    if (!/^[a-f0-9]{40}$/.test(request.softwareCommit)) throw new Error('An exact software commit is required.');
    const source = structuredClone(request.source), p = structuredClone(request.parameters);
    requestedParameters = p;
    if (!p || typeof p !== 'object') throw new Error('An explicit parameter snapshot is required.');
    if (!source || source.technique !== 'XRD' || !source.projectId?.trim() || !source.revision?.trim()
      || !source.input?.datasetId?.trim() || source.units?.x !== 'degree_2theta' || !source.units?.y?.trim()
      || !Array.isArray(source.input.dataPoints)) throw new Error('The internal XRD source context is missing or incompatible.');
    sourceHash = await hashXrdStageValue(source.input.dataPoints);
    if (sourceHash !== source.sourceHash) throw new Error('The source changed or its hash does not match the internal source context.');
    if (p.algorithmVersion !== algorithmVersion) throw new Error('An explicit supported algorithm version is required.');
    const { input, ...identity } = source;
    const sourceIdentity = { ...identity, datasetId: input.datasetId, sampleName: input.sampleName, sourceLabel: input.sourceLabel };
    const sourceKey = await hashXrdStageValue(sourceIdentity);
    const index = order.indexOf(request.stageId);
    const upstream = request.upstream;
    let dependencies: Partial<Record<XrdStageId, string>> = {};
    if (index === 0 && upstream) throw new Error('Range admission does not consume an upstream operation.');
    if (index > 0) {
      const receipt = upstream && receipts.get(upstream);
      if (!receipt || !upstream.ok || upstream.stageId !== order[index - 1]) throw new Error('The exact upstream operation is missing, unissued or incompatible.');
      if (receipt.sourceKey !== sourceKey || upstream.provenance.softwareCommit !== request.softwareCommit)
        throw new Error('The upstream operation belongs to a stale, foreign or different source/software context.');
      if (await hashXrdStageValue(upstream.output) !== upstream.outputHash) throw new Error('The upstream output hash does not match.');
      acceptedUpstream = { stageId: upstream.stageId, attemptId: upstream.attemptId, executionId: upstream.executionId, outputHash: upstream.outputHash };
      for (const stage of order.slice(0, index)) {
        const error = kernels.getXrdStageParameterError(stage, p);
        if (error) throw new Error(error);
        if (receipt.dependencies[stage] !== await hashXrdStageValue(projection(stage, p)))
          throw new Error('Upstream parameters changed; execute the affected predecessor explicitly.');
      }
      dependencies = { ...receipt.dependencies };
    }
    const error = kernels.getXrdStageParameterError(request.stageId, p);
    if (error) throw new Error(error);
    let effectiveParameters = projection(request.stageId, p);
    effectiveSnapshot = effectiveParameters;
    dependencies[request.stageId] = await hashXrdStageValue(effectiveParameters);
    // Read an issued immutable output, then clone only for the existing mutable-array kernel signatures.
    const prior = upstream ? structuredClone(upstream.output) : null;
    inputHash = await hashXrdStageValue(prior ?? source.input);
    let output: Payloads[XrdStageId];
    switch (request.stageId) {
      case 'range': {
        const validation = kernels.validate_xrd_input(kernels.selectedXrdInput(input, p));
        if (!validation.ok) throw new Error(validation.errors.join(' '));
        fixedSettings = { minimumNumericPoints: 80, sourceOrder: 'original source immutable; selected view sorted by x' };
        executed = true;
        output = { selectedPoints: kernels.selectedXrdProcessingPoints(input.dataPoints, p) };
        break;
      }
      case 'smooth': {
        const selected = prior as RangeOutput;
        const sourceError = kernels.getXrdPreprocessingSourceError(selected.selectedPoints, p);
        if (sourceError) throw new Error(sourceError);
        fixedSettings = p.smoothingMethod === 'savitzky_golay'
          ? { windowUnit: 'points', precision: 'unrounded', sgSpacingRelativeTolerance: 1e-4, sgSpacingAbsoluteFloor: 1e-8 }
          : { windowUnit: 'points', precision: 'unrounded' };
        executed = true;
        output = { ...selected, smoothedPoints: kernels.smoothXrdProcessingPoints(selected.selectedPoints, p) };
        break;
      }
      case 'baseline': {
        const smoothed = prior as SmoothOutput;
        fixedSettings = { precision: 'unrounded', correction: 'max(0, smoothed - reconstructed baseline)' };
        executed = true;
        output = { ...smoothed, ...kernels.correctXrdProcessingBaseline(smoothed.smoothedPoints, p) };
        break;
      }
      case 'normalization': {
        const corrected = prior as BaselineOutput;
        fixedSettings = { normalization: '(corrected / max(...corrected, 1)) * 100', outputDecimals: 3 };
        executed = true;
        output = { preprocessedData: kernels.normalizeXrdProcessingPoints(corrected.selectedPoints, corrected.smoothedPoints, corrected.baseline, corrected.corrected) };
        break;
      }
      case 'peaks': {
        const normalized = prior as Payloads['normalization'];
        fixedSettings = { measurement: 'processed-trace half-height FWHM, not a profile fit',
          heightNoiseMultiplier: 4, heightFloor: 5.5, prominenceNoiseMultiplier: 3.5, prominenceFloor: 3.2 };
        executed = true;
        const detection = kernels.detectXrdProcessingPeaks(normalized.preprocessedData, p);
        output = { detectedPeaks: detection.peaks };
        effectiveParameters = { ...effectiveParameters, ...detection.effectiveParameters,
          wavelengthAngstrom: p.wavelengthAngstrom ?? 1.5406 };
        effectiveSnapshot = effectiveParameters;
        break;
      }
    }
    const result = freeze({ ok: true as const, stageId: request.stageId, attemptId: request.attemptId, executionId,
      disposition: (effectiveParameters.method === 'none' ? 'not_applied' : 'completed') as 'not_applied' | 'completed',
      source: sourceIdentity, sourceHash, inputHash,
      upstream: upstream ? { stageId: upstream.stageId, attemptId: upstream.attemptId, executionId: upstream.executionId, outputHash: upstream.outputHash } : null,
      requestedParameters: p, effectiveParameters, fixedSettings,
      provenance: { algorithmVersion, softwareCommit: request.softwareCommit, protocol: 'xrd-transient-stage-v1' as const },
      output, outputHash: await hashXrdStageValue(output),
      limitations: ['Transient numerical inspection only; not a saved Result, scientific validation or human review.',
        ...(request.stageId === 'baseline' && p.baselineMethod === 'none'
          ? ['Baseline estimation was not applied. The existing nonnegative correction still clamps signed negative intensities; this is not an identity transform for those points.'] : [])],
    }) as unknown as XrdStageSuccess<S>;
    receipts.set(result, { sourceKey, dependencies });
    return result;
  } catch (error) {
    return freeze({ ok: false as const, stageId: request.stageId, attemptId: request.attemptId, executionId,
      disposition: executed ? 'failed' as const : 'rejected' as const, executed, sourceHash, inputHash,
      upstream: acceptedUpstream, requestedParameters, effectiveParameters: effectiveSnapshot, fixedSettings,
      provenance: request.softwareCommit ? { algorithmVersion, softwareCommit: request.softwareCommit } : null,
      error: error instanceof Error ? error.message : 'Stage execution failed.' });
  }
}
