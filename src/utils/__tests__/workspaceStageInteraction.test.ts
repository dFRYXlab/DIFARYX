import { describe, expect, it } from 'vitest';
import { getTechniqueWorkspaceConfig } from '../../data/techniqueWorkspaceContent';
import { xrdStagePanelIds, xrdStagePresentation } from '../workspaceStageInteraction';
describe('XRD UI state projection, without execution authority', () => {
 it('keeps the existing XRD navigator consistent with smoothing before baseline correction', () => {
  expect(getTechniqueWorkspaceConfig('xrd').pipeline.slice(0,4).map(step => step.id)).toEqual(['calibration','smooth','baseline','peaks']);
 });
 it('does not claim that configuration or selection executes an operation', () => {
  expect(xrdStagePresentation('baseline','active').label).toBe('Configured');
  expect(xrdStagePresentation('baseline','pending').label).toBe('Not run');
  expect(xrdStagePresentation('baseline','done').label).toBe('Processed');
 });
 it('never upgrades a context, fitting or refinement flag into computed output', () => {
  for(const state of ['active','done','pending','optional']) {
   expect(xrdStagePresentation('calibration',state).label).toBe('Context');
   expect(xrdStagePresentation('fit',state).label).toBe('Unavailable');
   expect(xrdStagePresentation('refinement',state).label).toBe('Unavailable');
  }
 });
 it('fails closed on unknown stages and defaults to source/range rather than the whole catalog', () => {
  expect(xrdStagePanelIds('unknown')).toEqual([]);
  expect(xrdStagePanelIds(null)).toEqual(['range_radiation']);
 });
});
