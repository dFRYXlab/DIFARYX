import { describe, expect, it } from 'vitest';
import type { XrdDetectedPeak, XrdPhaseCandidate } from '../types';
import { annotateXrdCandidateMatches } from '../peakAnnotations';

describe('annotateXrdCandidateMatches', () => {
  it('labels only detected peaks linked to the leading reference candidate', () => {
    const detectedPeaks = [
      { id: 'observed-311', position: 35.5, label: 'Peak at 35.5°' },
      { id: 'observed-220', position: 30.1, label: 'Peak at 30.1°' },
      { id: 'observed-400', position: 43.2, label: 'Peak at 43.2°' },
      { id: 'unmatched', position: 42.0, label: 'Peak at 42.0°' },
    ] as XrdDetectedPeak[];
    const candidate = {
      phase: { name: 'Copper Ferrite (Cubic)', crystalSystem: 'cubic' },
      score: 0.7,
      matches: [
        {
          observedPeak: { id: 'observed-311', classification: 'sharp' },
          referencePeak: { hkl: '(311)' },
        },
        { observedPeak: { id: 'observed-220', classification: 'sharp' }, referencePeak: { hkl: '(220)' } },
        { observedPeak: { id: 'observed-400', classification: 'sharp' }, referencePeak: { hkl: '(400)' } },
      ],
    } as XrdPhaseCandidate;

    const annotated = annotateXrdCandidateMatches(detectedPeaks, candidate);

    expect(annotated[0].assignment).toBe('Candidate match: Copper Ferrite (Cubic) (311)');
    expect(annotated[0].label).toContain('Candidate match:');
    expect(annotated[1].assignment).toBe('Candidate match: Copper Ferrite (Cubic) (220)');
    expect(annotated[2].assignment).toBe('Candidate match: Copper Ferrite (Cubic) (400)');
    expect(annotated[3].assignment).toBeUndefined();
    expect(annotated[3].label).toBe('Peak at 42.0°');
  });

  it('leaves every peak unassigned when no candidate match exists', () => {
    const detectedPeaks = [
      { id: 'observed', position: 20, label: 'Peak at 20.0°' },
    ] as XrdDetectedPeak[];

    expect(annotateXrdCandidateMatches(detectedPeaks)[0].assignment).toBeUndefined();
  });

  it('does not assign peaks from a low-confidence single-reflection candidate', () => {
    const detectedPeaks = [
      { id: 'broad-halo', position: 22.5, label: 'Broad feature at 22.5°', classification: 'broad' },
    ] as XrdDetectedPeak[];
    const candidate = {
      phase: { name: 'SBA-15 Amorphous Silica', crystalSystem: 'amorphous' },
      score: 0.662,
      matches: [{
        observedPeak: { id: 'broad-halo', classification: 'broad' },
        referencePeak: { hkl: 'broad-halo' },
      }],
    } as XrdPhaseCandidate;

    expect(annotateXrdCandidateMatches(detectedPeaks, candidate)[0].assignment).toBeUndefined();
  });
});
