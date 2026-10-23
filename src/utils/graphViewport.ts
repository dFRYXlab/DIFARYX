export type GraphViewportAction = 'zoomIn' | 'zoomOut' | 'panLeft' | 'panRight' | 'reset';

/** View-only coordinates. Source arrays and scientific measurements are never transformed. */
export function nextGraphViewport(full: [number, number], current: [number, number] | null,
  action: GraphViewportAction, reversed = false): [number, number] | null {
  if (action === 'reset' || !full.every(Number.isFinite) || full[1] <= full[0]) return null;
  const fullSpan = full[1] - full[0];
  const [start, end] = current ?? full;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  let span = Math.min(fullSpan, Math.max(fullSpan / 80, end - start));
  let requestedStart = start;
  if (action === 'zoomIn' || action === 'zoomOut') {
    span = Math.min(fullSpan, Math.max(fullSpan / 80, span * (action === 'zoomIn' ? 0.8 : 1.25)));
    requestedStart = (start + end - span) / 2;
  } else {
    requestedStart += span * 0.15 * (action === 'panLeft' ? -1 : 1) * (reversed ? -1 : 1);
  }
  const boundedStart = Math.max(full[0], Math.min(full[1] - span, requestedStart));
  return [boundedStart, boundedStart + span];
}
