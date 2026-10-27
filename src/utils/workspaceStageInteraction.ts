/** UI projection only: selecting/configuring a stage never executes it. */
export function xrdStagePanelIds(stageId: string | null): readonly string[] {
  switch (stageId) {
    case null: case 'calibration': return ['range_radiation'];
    case 'baseline': return ['baseline'];
    case 'smooth': return ['smooth'];
    case 'peaks': return ['peaks'];
    case 'fit': return ['fit'];
    case 'match': return ['match_ref', 'local_ref'];
    default: return [];
  }
}
export function xrdStagePresentation(stageId: string, legacyState: string) {
  if (stageId === 'fit' || stageId === 'refinement') return { label: 'Unavailable', tone: 'muted' } as const;
  if (stageId === 'calibration') return { label: 'Context', tone: 'muted' } as const;
  if (legacyState === 'done') return { label: 'Processed', tone: 'processed' } as const;
  if (legacyState === 'active') return { label: 'Configured', tone: 'configured' } as const;
  return { label: 'Not run', tone: 'muted' } as const;
}
