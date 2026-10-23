import React from 'react';
import type { FtirInvestigationParams } from '../../services/ftirInvestigation';

/** Native controls select existing runner methods; scientific validation stays in the runner. */
export function FtirParameters({ value, onChange, disabled }: { value: FtirInvestigationParams; onChange: (next: FtirInvestigationParams) => void; disabled: boolean }) {
  const cls = 'h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-[11px] text-slate-800 focus:outline-blue-600 disabled:bg-slate-50';
  const select = (key: 'baselineMethod' | 'smoothingMethod' | 'normalization', label: string, fallback: string, choices: string[]) => <label className="block text-[10px] text-slate-700">{label}<select aria-label={`FTIR ${label.toLowerCase()}`} className={cls} value={value[key] ?? ''} onChange={e => { const next = { ...value }; if (e.target.value) Object.assign(next, { [key]: e.target.value }); else delete next[key]; onChange(next); }}><option value="">Runner default ({fallback})</option>{choices.map(c => <option key={c}>{c}</option>)}</select></label>;
  const number = (key: keyof FtirInvestigationParams, label: string, fallback: number | undefined, min: number, max: number, step: number | "any") => <label className="block text-[10px] text-slate-700">{label}<input aria-label={`FTIR ${label.toLowerCase()}`} className={cls} type="number" min={min} max={max} step={step} placeholder={fallback === undefined ? 'Full source range' : `Default: ${fallback}`} value={value[key] ?? ''} onChange={e => { const next = { ...value }; if (e.target.value === '') delete next[key]; else Object.assign(next, { [key]: e.currentTarget.valueAsNumber }); onChange(next); }} /></label>;
  return <fieldset disabled={disabled} className="space-y-3 border-t border-slate-200 pt-3"><legend className="text-[11px] font-semibold text-slate-800">FTIR band processing</legend>
    {select('baselineMethod', 'Baseline method', 'Rubberband', ['Rubberband', 'Polynomial', 'Rolling Ball', 'None'])}
    {value.baselineMethod === 'Polynomial' && <>{number('polynomialOrder', 'Polynomial order', 3, 1, 8, 1)}{number('baselineIterations', 'Baseline iterations', 20, 1, 100, 1)}</>}
    {select('smoothingMethod', 'Smoothing method', 'Savitzky-Golay', ['Savitzky-Golay', 'Moving Average', 'None'])}
    {value.smoothingMethod !== 'None' && <>{number('smoothingWindowSize', 'Smoothing window', 9, 3, 25, 2)}{(!value.smoothingMethod || value.smoothingMethod === 'Savitzky-Golay') && number('smoothingPolynomialOrder', 'Smoothing polynomial order', 2, 1, 24, 1)}</>}
    {select('normalization', 'Normalization', 'None', ['None', 'Min-max', 'Area', 'Vector'])}
    {number('bandProminence', 'Relative band prominence', 0.1, 0, 1, 0.01)}
    {number('bandMinDistance', 'Minimum band distance (cm⁻¹)', 20, 1, 50, 1)}
    <details><summary className="text-[10px] text-slate-700">Range and detection settings</summary><div className="space-y-3 pt-2">{number('bandMinHeight', 'Relative minimum height', 0.05, 0, 1, 0.01)}{number('wavenumberMin', 'Minimum wavenumber (cm⁻¹)', undefined, 0, 100000, 'any')}{number('wavenumberMax', 'Maximum wavenumber (cm⁻¹)', undefined, 0, 100000, 'any')}</div></details>
    <p className="text-[10px] leading-4 text-slate-700">Blank controls send no override. Current runner defaults: Rubberband; Savitzky-Golay window 9, polynomial order 2; normalization None; prominence 0.1; distance 20 cm⁻¹; height 0.05. Applied values are recorded only after execution.</p>
    <p className="text-[10px] leading-4 text-slate-700">Source metadata determines %T or absorbance. %T is converted to absorbance before processing. Savitzky-Golay requires uniform sampling; invalid settings fail without substitution. ALS and Linear are unavailable. Area normalization does not measure band areas. Scientific validation: NOT_RUN.</p>
  </fieldset>;
}
