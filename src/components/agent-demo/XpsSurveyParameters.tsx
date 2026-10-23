import React from 'react';
import { getCanonicalParameterDefinitions } from '../../data/parameterDefinitions';
import type { XpsSurveyParams } from '../../services/xpsSurveyInvestigation';

const definitions = getCanonicalParameterDefinitions('xps');
const background = definitions.find(p => p.id === 'backgroundMethod')!;
const smoothing = definitions.find(p => p.id === 'smoothingMethod')!;

export function selectXpsBackground(value: XpsSurveyParams, choice: string): XpsSurveyParams {
  const next = { ...value };
  if (choice) next.backgroundMethod = choice as XpsSurveyParams['backgroundMethod']; else delete next.backgroundMethod;
  return next;
}
export function selectXpsSmoothing(value: XpsSurveyParams, choice: string): XpsSurveyParams {
  const next = { ...value };
  if (!choice) { delete next.smoothingMethod; delete next.smoothingWindowSize; }
  else { next.smoothingMethod = choice as XpsSurveyParams['smoothingMethod']; next.smoothingWindowSize = choice === 'None' ? 1 : 5; }
  return next;
}

/** Current runner default disclosure, not an executed snapshot or scientific validator. */
export function XpsSurveyParameters({ value, onChange, disabled }: {
  value: XpsSurveyParams; onChange: (value: XpsSurveyParams) => void; disabled: boolean;
}) {
  const window = value.smoothingWindowSize ?? (value.smoothingMethod === 'None' ? 1 : 5);
  const method = window === 1 ? 'None' : 'Moving Average';
  const controlClass = 'h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-[11px] text-slate-800 disabled:bg-slate-50';
  return <fieldset disabled={disabled} className="space-y-3 border-t border-slate-200 pt-3">
    <legend className="text-[11px] font-semibold text-slate-800">XPS Survey processing</legend>
    <label className="block text-[10px] text-slate-700">Background method
      <select aria-label="XPS background method" className={controlClass} value={value.backgroundMethod ?? ''} onChange={event => onChange(selectXpsBackground(value, event.target.value))}>
        <option value="">Runner default ({String(background.defaultValue)})</option>
        {background.options.map(option => <option key={option} value={option} disabled={option === 'Tougaard'}>{option}{option === 'Tougaard' ? ' (unavailable)' : ''}</option>)}
      </select>
    </label>
    <label className="block text-[10px] text-slate-700">Smoothing method
      <select aria-label="XPS smoothing method" className={controlClass} value={value.smoothingMethod ?? ''} onChange={event => onChange(selectXpsSmoothing(value, event.target.value))}>
        <option value="">Runner default (Moving Average, window 5)</option>
        {smoothing.options.map(option => <option key={option} value={option} disabled={option === 'Savitzky-Golay'}>{option}{option === 'Savitzky-Golay' ? ' (unavailable)' : ''}</option>)}
      </select>
    </label>
    <label className="block text-[10px] text-slate-700">Smoothing window (points)
      <input aria-label="XPS smoothing window" className={controlClass} type="number" min={1} max={101} step={2} value={window}
        disabled={disabled || value.smoothingMethod !== 'Moving Average'} onChange={event => onChange({ ...value, smoothingWindowSize: event.currentTarget.valueAsNumber })} />
    </label>
    <p className="text-[10px] leading-4 text-slate-700">Selected background: {value.backgroundMethod ?? 'Runner default: Shirley'}. Effective smoothing: {method}, window {window}. Energy shift: 0 eV (fixed for Survey).</p>
    {value.backgroundMethod === 'None' && <p className="text-[10px] leading-4 text-amber-900">No background subtraction selected. Computed peaks are screening features, not confirmed elements.</p>}
    <p className="text-[10px] leading-4 text-slate-600">Runner default sends no override. Current defaults: Shirley, 50 background iterations, Moving Average window 5, noise multiplier 5, minimum peak distance 0.5 eV. Applied values are recorded after execution. Shirley nonconvergence stops processing.</p>
  </fieldset>;
}
