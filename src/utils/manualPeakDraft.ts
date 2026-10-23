export interface ManualPeakDraft { isManual: boolean; peaks: Array<{ position: number; intensity: number; label: string }> }
export function loadManualPeakDraft(storage: Pick<Storage, 'getItem'>, key: string): ManualPeakDraft {
  const empty = { isManual: false, peaks: [] };
  try {
    const raw = storage.getItem(key);
    if (!raw) return empty;
    const value = JSON.parse(raw);
    if (typeof value?.isManual !== 'boolean' || !Array.isArray(value.peaks)
      || !value.peaks.every((p: ManualPeakDraft['peaks'][number]) => Number.isFinite(p?.position)
        && Number.isFinite(p?.intensity) && typeof p?.label === 'string')) return empty;
    return { isManual: value.isManual, peaks: value.peaks.map((p: ManualPeakDraft['peaks'][number]) => ({ ...p })) };
  } catch { return empty; }
}
