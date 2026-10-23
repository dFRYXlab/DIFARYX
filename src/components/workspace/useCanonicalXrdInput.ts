import { useMemo } from 'react';
import type { DatasetFidelity, UploadedSignalPoint } from '../../data/uploadedSignalRuns';
import { prepareCanonicalForProcessing } from '../../utils/processingInputPreparation';

/** Processing identity follows canonical source identity, never persisted display results. */
export function useCanonicalXrdInput(
  technique: string,
  uploadedRunId: string | null,
  available: boolean,
  ownerId: string | null,
  rawPoints: ReadonlyArray<UploadedSignalPoint> | null,
  fidelity: DatasetFidelity | null,
): UploadedSignalPoint[] {
  return useMemo(() => {
    if (technique !== 'xrd' || !uploadedRunId || !available ||
        ownerId !== uploadedRunId || rawPoints === null || fidelity === null) return [];
    return prepareCanonicalForProcessing({ technique: 'XRD', rawPoints, fidelity }).points;
  }, [technique, uploadedRunId, available, ownerId, rawPoints, fidelity]);
}
