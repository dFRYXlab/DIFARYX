import type { XrdDetectedPeak, XrdPhaseCandidate } from './types';

export type AnnotatedXrdPeak = XrdDetectedPeak & {
  assignment?: string;
};

/**
 * Annotate only peaks that the XRD reference matcher linked to the leading
 * candidate. Unmatched peaks stay observations and are never assigned through
 * the generic material taxonomy.
 */
export function annotateXrdCandidateMatches(
  detectedPeaks: XrdDetectedPeak[],
  candidate?: XrdPhaseCandidate,
): AnnotatedXrdPeak[] {
  const candidateIsAssignable =
    candidate !== undefined &&
    candidate.score >= 0.65 &&
    candidate.phase.crystalSystem !== 'amorphous' &&
    new Set(
      candidate.matches
        .filter((match) => match.observedPeak.classification === 'sharp')
        .map((match) => match.observedPeak.id),
    ).size >= 3;
  const matchesByObservedPeakId = new Map(
    (candidateIsAssignable ? candidate.matches : []).map((match) => [match.observedPeak.id, match] as const),
  );

  return detectedPeaks.map((peak) => {
    const match = matchesByObservedPeakId.get(peak.id);
    if (!candidateIsAssignable || !candidate || !match) {
      return { ...peak, assignment: undefined };
    }

    const assignment = `Candidate match: ${candidate.phase.name} ${match.referencePeak.hkl}`;
    return { ...peak, label: assignment, assignment };
  });
}
