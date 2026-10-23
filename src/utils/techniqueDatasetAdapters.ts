/**
 * Technique Dataset Adapters
 *
 * Pure structural reshapes that convert a generic DemoDataset (from
 * demoProjects.ts) to the typed dataset shapes expected by each technique's
 * processing runner.
 *
 * Rules:
 *  - No scientific logic lives here — all processing is in the runners.
 *  - When dataPoints is empty, signal arrays are empty; callers must guard
 *    before invoking the runners (Q1: skip runner, fall back to detectedFeatures).
 *  - XPS: explicitly labeled binding energy (eV); preserve monotonic acquisition.
 *    The runner uses a descending numerical view and restores acquisition order.
 *  - FTIR: copy explicitly labeled absorbance or percent transmittance into
 *    separate input fields; the runner performs any conversion.
 */

import type { DemoDataset } from '../data/demoProjects';
import type { RamanDataset } from '../data/ramanDemoData';
import type { XpsDataset } from '../data/xpsDemoData';
import type { FtirDataset } from '../data/ftirDemoData';
import { assertVibrationalAxes } from './vibrationalProcessing';
import { assertXpsSourceAxes, assertXpsSourcePoints } from './xpsSourceInput';
import { ftirSignalFromSource } from './ftirSignalRepresentation';

// ---------------------------------------------------------------------------
// Raman
// ---------------------------------------------------------------------------

/**
 * Map a DemoDataset to the RamanDataset shape.
 *   x → ramanShift (cm⁻¹)
 *   y → intensity (a.u.)
 *
 * Returns a dataset with empty signal arrays when dataPoints is empty.
 * Callers should check `signal.ramanShift.length > 0` before running.
 */
export function demoDatasetToRamanDataset(dataset: DemoDataset): RamanDataset {
  assertVibrationalAxes(dataset.xLabel, dataset.yLabel, 'raman');
  return {
    id: dataset.id,
    label: dataset.fileName,
    sampleName: dataset.sampleName,
    fileName: dataset.fileName,
    signal: {
      ramanShift: dataset.dataPoints.map((p) => p.x),
      intensity: dataset.dataPoints.map((p) => p.y),
    },
    baseline: [],
    peaks: [],
  };
}

// ---------------------------------------------------------------------------
// XPS
// ---------------------------------------------------------------------------

/**
 * Map a DemoDataset to the XpsDataset shape.
 *   x → bindingEnergy (eV)
 *   y → intensity (counts)
 *
 * Explicit metadata establishes binding energy in eV and intensity units.
 * Both monotonic acquisition directions are preserved; display orientation is separate.
 */
export function demoDatasetToXpsDataset(dataset: DemoDataset): XpsDataset {
  assertXpsSourceAxes(dataset.xLabel, dataset.yLabel);
  assertXpsSourcePoints(dataset.dataPoints);
  const orderedPoints = dataset.dataPoints; // preserve acquisition; runner orients a derived view

  return {
    id: dataset.id,
    label: dataset.fileName,
    region: 'Survey',
    sampleName: dataset.sampleName,
    fileName: dataset.fileName,
    signal: {
      bindingEnergy: orderedPoints.map((p) => p.x),
      intensity: orderedPoints.map((p) => p.y),
    },
    baseline: [],
    peaks: [],
    matches: [],
  };
}

// ---------------------------------------------------------------------------
// FTIR
// ---------------------------------------------------------------------------

/**
 * Map a DemoDataset to the FtirDataset shape.
 *   x → wavenumber (cm⁻¹, high-to-low FTIR convention preserved as-is)
 *   y → the source representation explicitly established by its axis label.
 */
export function demoDatasetToFtirDataset(dataset: DemoDataset): FtirDataset {
  assertVibrationalAxes(dataset.xLabel, dataset.yLabel, 'ftir');
  return {
    id: dataset.id,
    label: dataset.fileName,
    sampleName: dataset.sampleName,
    fileName: dataset.fileName,
    signal: ftirSignalFromSource(dataset.dataPoints, dataset.yLabel),
    baseline: [],
    bands: [],
    matches: [],
  };
}
