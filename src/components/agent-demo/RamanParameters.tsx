import React from 'react';
import type { RamanInvestigationParams } from '../../services/ramanInvestigation';

/** Explicit overrides only. Existing runner remains the parameter-validation authority. */
export function RamanParameters({ value, onChange, disabled }: { value: RamanInvestigationParams; onChange: (next: RamanInvestigationParams) => void; disabled: boolean }) {
  const cls = 'h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-[11px] text-slate-800 focus:outline-blue-600 disabled:bg-slate-50';
  const select = (key: 'baselineMethod' | 'smoothingMethod', label: string, fallback: string, choices: string[]) => <label className="block text-[10px] text-slate-700">{label}<select aria-label={`Raman ${label.toLowerCase()}`} className={cls} value={value[key] ?? ''} onChange={e => { const next = { ...value }; if (e.target.value) Object.assign(next, { [key]: e.target.value }); else delete next[key]; onChange(next); }}><option value="">Runner default ({fallback})</option>{choices.map(c => <option key={c}>{c}</option>)}</select></label>;
  const number = (key: keyof RamanInvestigationParams, label: string, fallback: number, min: number, max: number, step: number) => <label className="block text-[10px] text-slate-700">{label}<input aria-label={`Raman ${label.toLowerCase()}`} className={cls} type="number" min={min} max={max} step={step} placeholder={`Default: ${fallback}`} value={value[key] ?? ''} onChange={e => { const next = { ...value }; if (e.target.value === '') delete next[key]; else Object.assign(next, { [key]: e.currentTarget.valueAsNumber }); onChange(next); }} /></label>;
  return <fieldset disabled={disabled} className="space-y-3 border-t border-slate-200 pt-3"><legend className="text-[11px] font-semibold text-slate-800">Raman peak processing</legend>
    {select('baselineMethod', 'Baseline method', 'Polynomial', ['Polynomial', 'Rubberband', 'Rolling Ball', 'None'])}
    {(!value.baselineMethod || value.baselineMethod === 'Polynomial') && <>{number('polynomialOrder', 'Polynomial order', 3, 1, 8, 1)}{number('baselineIterations', 'Baseline iterations', 10, 1, 100, 1)}</>}
    {select('smoothingMethod', 'Smoothing method', 'Moving Average', ['Moving Average', 'Savitzky-Golay', 'None'])}
    {value.smoothingMethod !== 'None' && <>{number('smoothingWindowSize', 'Smoothing window', 9, 3, 25, 2)}{value.smoothingMethod === 'Savitzky-Golay' && number('smoothingPolynomialOrder', 'Smoothing polynomial order', 2, 1, 24, 1)}</>}
    {number('peakProminence', 'Relative peak prominence', 0.12, 0, 1, 0.01)}
    {number('peakMinDistance', 'Minimum peak distance (cm⁻¹)', 25, 1, 50, 1)}
    {number('peakMinHeight', 'Relative minimum height', 0.10, 0, 1, 0.01)}
    <p className="text-[10px] leading-4 text-slate-700">Blank controls send no override. Runner defaults: Polynomial order 3, iterations 10; Moving Average window 9; prominence 0.12; distance 25 cm⁻¹; height 0.10. Applied values are recorded after execution.</p>
    <p className="text-[10px] leading-4 text-slate-700">The existing single-spectrum five-point spike filter always runs. This is not multiple-accumulation cosmic-ray verification. ALS, Linear, fitting, calibration, normalization and library selection are unavailable. Invalid settings fail without substitution. Scientific validation: NOT_RUN.</p>
  </fieldset>;
}
