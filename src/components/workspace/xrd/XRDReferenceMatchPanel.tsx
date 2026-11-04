import { PeriodicTablePicker } from '../PeriodicTablePicker';
/**
 * XRD Reference Match Panel (Phase R1C extraction)
 *
 * Displays XRD reference candidate matching controls and parameters.
 *
 * Receives props only; does not read localStorage or call backend.
 */

import React from 'react';
import { FileText } from 'lucide-react';

interface XRDReferenceMatchPanelProps {
  referenceSetId?: string;
  knownElements?: string;
  declaredPhases?: string;
  onKnownElementsChange?: (value: string) => void;
  onDeclaredPhasesChange?: (value: string) => void;
  // Reference match parameters
  enabled: boolean;
  matchMode: string;
  referenceSource: string;
  candidatePhaseIds: string[];
  toleranceTwoTheta: number;
  minMatchedPeaks: number;
  minCoverageRatio: number;
  minScore: number;
  useRelativeIntensity: boolean;
  intensityToleranceRatio: number;
  allowUnknownSearch: boolean;
  allowIdentityClaim?: boolean;
  allowPhasePurityClaim?: boolean;
  requireReferenceSetForMatch?: boolean;
  requireSampleContextForTargetedMatch?: boolean;
  
  // Options
  matchModeOptions: Array<{ value: string; label: string }>;
  referenceSourceOptions: Array<{ value: string; label: string }>;
  analysisMode: string;
  analysisModeOptions: Array<{ value: string; label: string }>;
  
  // Callbacks
  onEnabledChange: (enabled: boolean) => void;
  onMatchModeChange: (matchMode: string) => void;
  onReferenceSourceChange: (referenceSource: string) => void;
  onAnalysisModeChange: (analysisMode: string) => void;
  onCandidatePhaseIdsChange: (candidatePhaseIds: string) => void;
  onToleranceTwoThetaChange: (toleranceTwoTheta: number) => void;
  onMinMatchedPeaksChange: (minMatchedPeaks: number) => void;
  onMinCoverageRatioChange: (minCoverageRatio: number) => void;
  onMinScoreChange: (minScore: number) => void;
  onUseRelativeIntensityChange: (useRelativeIntensity: boolean) => void;
  onIntensityToleranceRatioChange: (intensityToleranceRatio: number) => void;
  onAllowUnknownSearchChange: (allowUnknownSearch: boolean) => void;
  onRequireReferenceSetForMatchChange?: (value: boolean) => void;
  onRequireSampleContextForTargetedMatchChange?: (value: boolean) => void;
}

function Panel({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-text-muted">{icon}</span>
        <h3 className="text-sm font-semibold text-text-main">{title}</h3>
      </div>
      <div className="space-y-4 text-xs leading-relaxed">{children}</div>
    </section>
  );
}

function XRDStatusText({ tone, children }: { tone: 'neutral' | 'info' | 'warning'; children: React.ReactNode }) {
  const bgClass = {
    neutral: 'bg-slate-50 border-slate-200 text-slate-700',
    info: 'bg-blue-50 border-blue-200 text-blue-700',
    warning: 'bg-amber-50 border-amber-200 text-amber-700',
  }[tone];

  return (
    <p className={`rounded border px-2 py-1.5 text-xs leading-relaxed ${bgClass}`}>
      {children}
    </p>
  );
}

function XRDToggleField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex min-h-8 cursor-pointer items-center justify-between gap-3 text-xs">
      <span className="font-semibold text-text-muted">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 cursor-pointer rounded border-border text-primary focus:ring-1 focus:ring-primary"
      />
    </label>
  );
}

function XRDSelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-semibold text-text-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded border border-border bg-surface h-8 px-2 text-sm text-text-main focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function XRDTextField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-semibold text-text-muted">{label}</span>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="rounded border border-border bg-surface h-8 px-2 text-sm text-text-main placeholder:text-text-muted/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
      />
    </label>
  );
}

function XRDNumberField({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="flex items-center justify-between gap-2 font-semibold text-text-muted">
        {label}
        {unit && <span className="font-normal">{unit}</span>}
      </span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="rounded border border-border bg-surface h-8 px-2 text-sm text-text-main focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
      />
    </label>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-baseline justify-between gap-2 text-xs">
      <span className="font-semibold text-text-muted">{label}</span>
      <span className="font-mono text-text-main">{value}</span>
    </div>
  );
}

export function XRDReferenceMatchPanel({
  referenceSetId, knownElements = '', declaredPhases = '', onKnownElementsChange, onDeclaredPhasesChange,
  enabled,
  matchMode,
  referenceSource,
  candidatePhaseIds,
  toleranceTwoTheta,
  minMatchedPeaks,
  minCoverageRatio,
  minScore,
  useRelativeIntensity,
  intensityToleranceRatio,
  allowUnknownSearch,
  allowIdentityClaim,
  allowPhasePurityClaim,
  matchModeOptions,
  referenceSourceOptions,
  analysisMode,
  analysisModeOptions,
  onEnabledChange,
  onMatchModeChange,
  onReferenceSourceChange,
  onAnalysisModeChange,
  onCandidatePhaseIdsChange,
  onToleranceTwoThetaChange,
  onMinMatchedPeaksChange,
  onMinCoverageRatioChange,
  onMinScoreChange,
  onUseRelativeIntensityChange,
  onIntensityToleranceRatioChange,
  onAllowUnknownSearchChange,
  requireReferenceSetForMatch,
  requireSampleContextForTargetedMatch,
  onRequireReferenceSetForMatchChange,
  onRequireSampleContextForTargetedMatchChange,
}: XRDReferenceMatchPanelProps) {
  return (
    <Panel title="Matching configuration" icon={<FileText size={14} />}>
      <p className="text-xs text-text-muted">Candidate screening only; no phase identity or purity validation.</p>
      <XRDToggleField label="Enable reference matching" checked={enabled} onChange={onEnabledChange}/>
      <fieldset className="grid grid-cols-2 gap-3"><legend className="mb-2 font-semibold text-text-main">Candidate search</legend>
        <div className="col-span-2"><XRDSelectField label="Reference source" value={referenceSource} options={referenceSourceOptions} onChange={onReferenceSourceChange}/></div>
        <div className="col-span-2"><XRDTextField label="Candidate phase IDs" value={(candidatePhaseIds || []).join(', ')} onChange={onCandidatePhaseIdsChange} placeholder="Empty searches all bundled entries"/></div>
      </fieldset>
      <fieldset className="grid grid-cols-2 gap-3 border-t border-border pt-3"><legend className="pr-2 font-semibold text-text-main">Position criteria</legend>
          <XRDNumberField label="Position tolerance" value={toleranceTwoTheta} min={0} step={0.01} unit="° 2θ" onChange={onToleranceTwoThetaChange}/>
          <XRDNumberField label="Minimum matched peaks" value={minMatchedPeaks} min={3} step={1} onChange={onMinMatchedPeaksChange}/>
          <XRDNumberField label="Minimum coverage" value={minCoverageRatio} min={0} max={1} step={0.05} onChange={onMinCoverageRatioChange}/>
          <XRDNumberField label="Minimum score" value={minScore} min={0} max={1} step={0.05} onChange={onMinScoreChange}/>
      </fieldset>
      <details className="border-t border-border pt-3">
        <summary className="cursor-pointer font-medium focus-visible:outline focus-visible:outline-primary">Declared sample context</summary>
        <div className="mt-3 space-y-3">
          {onKnownElementsChange && <PeriodicTablePicker label="Declared elements" value={knownElements} onChange={onKnownElementsChange} placeholder="Choose elements"/>}
          {onDeclaredPhasesChange && <XRDTextField label="Declared phases" value={declaredPhases} onChange={onDeclaredPhasesChange} placeholder="User hypothesis, e.g. CuFe2O4"/>}
          <p className="text-text-muted">Declarations inform context/readiness; they do not filter browser candidates. Candidate phase IDs do.</p>
        </div>
      </details>
      <details className="border-t border-border pt-3">
        <summary className="cursor-pointer font-medium focus-visible:outline focus-visible:outline-primary">Additional matching settings</summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="col-span-2"><XRDToggleField label="Relative-intensity comparison (unavailable)" checked={useRelativeIntensity} onChange={onUseRelativeIntensityChange}/>{useRelativeIntensity && <p role="status">Browser processing cannot use intensity-ratio matching. Turn it off to run a supported configuration.</p>}</div>
          {useRelativeIntensity && <XRDNumberField label="Intensity tolerance" value={intensityToleranceRatio} min={0} step={0.05} onChange={onIntensityToleranceRatioChange}/>}
          <div className="col-span-2"><XRDSelectField label="Search intent" value={matchMode} options={matchModeOptions} onChange={onMatchModeChange}/></div>
          <div className="col-span-2"><XRDSelectField label="Application context" value={analysisMode} options={analysisModeOptions} onChange={onAnalysisModeChange}/></div>
          {onRequireReferenceSetForMatchChange && <div className="col-span-2"><XRDToggleField label="Require reference set" checked={Boolean(requireReferenceSetForMatch)} onChange={onRequireReferenceSetForMatchChange}/></div>}
          {onRequireSampleContextForTargetedMatchChange && <div className="col-span-2"><XRDToggleField label="Require declared context" checked={Boolean(requireSampleContextForTargetedMatch)} onChange={onRequireSampleContextForTargetedMatchChange}/></div>}
          <div className="col-span-2"><XRDToggleField label="Unknown-search metadata" checked={allowUnknownSearch} onChange={onAllowUnknownSearchChange}/><p className="mt-2 text-xs text-text-muted">Search intent, application context, readiness checks and unknown-search metadata do not select a different browser algorithm. Candidate phase IDs and the numeric criteria above are passed to the runner. Non-curated sources remain subject to preflight.</p></div>
          <details className="col-span-2 text-xs"><summary className="cursor-pointer font-medium">Reference set metadata</summary><p className="mt-2 break-words">{referenceSetId || 'Not recorded'}. This label does not select a separate browser catalogue or verify reference provenance.</p></details>
        </div>
      </details>
    </Panel>
  );
}
