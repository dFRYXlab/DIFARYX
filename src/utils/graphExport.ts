/**
 * Graph Export Utility for DIFARYX
 * 
 * Provides functionality to export Recharts-based scientific graphs
 * as PNG and SVG formats with proper scientific metadata in filenames.
 */

import type { PeakMarker, OverlaySeries } from '../components/ui/Graph';

export type GraphExportFormat = 'png' | 'svg';

export interface GraphExportOptions {
  technique: 'xrd' | 'xps' | 'ftir' | 'raman';
  regionContext: string;
  identity?: {
    projectId?: string;
    sampleId?: string;
    datasetId?: string;
    datasetInstanceId?: string;
  };
  data?: Array<{ x: number; y: number }>;
  peakMarkers?: PeakMarker[];
  overlaySeries?: OverlaySeries[];
  baselineData?: Array<{ x: number; y: number }>;
  title?: string;
  xAxisLabel?: string;
  yAxisLabel?: string;
}

/**
 * Generates a stable, meaningful filename for graph exports
 * Pattern: XPS_<project-or-sample>_<dataset>_<Survey-or-region>_<timestamp>
 */
function safeIdentity(value: string): string {
  return value.replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').replace(/\s+/g, '-');
}

export function generateGraphFilename(options: GraphExportOptions): string {
  const { technique, regionContext, identity } = options;
  
  const parts: string[] = ['DIFARYX', technique.toUpperCase()];
  
  if (identity?.projectId) {
    parts.push(`proj-${safeIdentity(identity.projectId)}`);
  }
  if (identity?.sampleId) {
    parts.push(`sample-${safeIdentity(identity.sampleId).slice(0, 80)}`);
  }
  if (identity?.datasetId) {
    parts.push(`dataset-${safeIdentity(identity.datasetId)}`);
  }
  if (identity?.datasetInstanceId) {
    parts.push(`inst-${safeIdentity(identity.datasetInstanceId)}`);
  }
  
  // Region context (sanitized)
  const regionSanitized = regionContext
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  if (regionSanitized) {
    parts.push(`region-${regionSanitized}`);
  }
  
  // Timestamp for uniqueness
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  parts.push(timestamp);
  
  return parts.join('_');
}

/**
 * Downloads a blob as a file
 */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 400);
}

/**
 * Exports a rendered graph element to PNG using html2canvas
 * This captures the actual rendered chart with correct axis orientation
 * XPS binding-energy orientation is preserved because we capture the DOM as-rendered
 */
export async function exportGraphAsPng(
  chartElement: HTMLElement,
  filename: string
): Promise<void> {
  const html2canvas = (await import('html2canvas')).default;
  
  // Clone the element to avoid affecting the original
  const clone = chartElement.cloneNode(true) as HTMLElement;
  clone.style.position = 'absolute';
  clone.style.left = '-9999px';
  clone.style.top = '0';
  clone.style.width = `${chartElement.scrollWidth}px`;
  clone.style.height = `${chartElement.scrollHeight}px`;
  clone.style.overflow = 'visible';
  clone.style.maxHeight = 'none';
  clone.style.boxShadow = 'none';
  document.body.appendChild(clone);
  
  try {
    const canvas = await html2canvas(clone, {
      scale: 2, // High DPI for scientific graphs
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: clone.scrollWidth,
      height: clone.scrollHeight,
      windowWidth: clone.scrollWidth,
      windowHeight: clone.scrollHeight,
    });
    
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/png');
    });
    
    if (blob) {
      downloadBlob(blob, `${filename}.png`);
    } else {
      throw new Error('PNG export failed: canvas.toBlob returned null');
    }
  } finally {
    document.body.removeChild(clone);
  }
}

/**
 * SVG export status - reports whether clean SVG export is available
 * The current Recharts architecture does not expose clean SVG serialization
 * of the rendered chart DOM without a full re-render, so we report unavailable.
 */
export const SVG_EXPORT_AVAILABLE = false;

/**
 * Exports the currently rendered graph - SVG_UNAVAILABLE variant
 * Use exportGraph which will fall back appropriately
 */
export function exportGraphAsSvg(): { success: boolean; reason: string } {
  return { success: false, reason: 'SVG_UNAVAILABLE' };
}

/**
 * Main export function - exports graph as PNG (preferred) 
 * Falls back to data-based SVG if no chart element provided
 */
export async function exportGraph(
  chartElement: HTMLElement | null,
  options: GraphExportOptions,
  format: GraphExportFormat = 'png'
): Promise<{ success: boolean; format: GraphExportFormat; filename: string; reason?: string }> {
  const filename = generateGraphFilename(options);
  
  if (format === 'png' && chartElement) {
    await exportGraphAsPng(chartElement, filename);
    return { success: true, format: 'png', filename: `${filename}.png` };
  } else if (format === 'svg') {
    // SVG not cleanly available from current Recharts DOM
    // Return status for caller to handle
    return { success: false, format: 'svg', filename: '', reason: 'SVG_UNAVAILABLE' };
  } else {
    // No chart element available for PNG
    return { success: false, format: 'png', filename: '', reason: 'NO_CHART_ELEMENT' };
  }
}
