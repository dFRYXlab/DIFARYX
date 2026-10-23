import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { demoProjects } from '../../../data/demoProjects';
import { parseUploadedSignalText } from '../../../data/uploadedSignalRuns';
import { parseSignalFile, uploadRawData } from '../../../services/uploadService';
import { setRecordScope } from '../../../utils/recordNamespace';
import { parseExperimentFile, prepareExperimentDataset } from '../experimentModalSource';

const effects = vi.hoisted(() => ({ generate: vi.fn(), localSave: vi.fn(), intake: vi.fn() }));
vi.mock('../../../data/demoProjects', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../data/demoProjects')>();
  return { ...actual, makeTechniquePattern: effects.generate, saveDataset: effects.localSave };
});
vi.mock('../../../services/scientificSourceIntake', () => ({ ingestScientificSource: effects.intake }));
vi.mock('../../../utils/featureToggle', () => ({ isRealBackendEnabled: () => false }));

const points = Array.from({length:10}, (_,i)=>({x:10+i,y:100+i}));
const text = points.map(point=>`${point.x},${point.y}`).join('\n');
const project = { ...demoProjects[0], id:'project-a', name:'Actual project A', material:'User context' };
const options = () => ({ server:true, projectSource:'existing' as const, source:'upload' as const,
  project, technique:'XRD' as const, uploaded:null, fileName:'filename-only.csv', sampleName:'Actual sample',
  title:'Actual experiment', materialSystem:'User context', notes:'Explicit context', assertCurrent:vi.fn() });

beforeEach(() => {
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');
  vi.stubGlobal('crypto',webcrypto);
  setRecordScope({userId:'a',organizationId:'org-a'});
  effects.generate.mockReset().mockReturnValue([{x:1,y:2}]);
  effects.localSave.mockReset().mockImplementation(dataset=>dataset);
  effects.intake.mockReset().mockImplementation(async run=>({run:{...run,id:'server-dataset-a',projectId:'project-a'}}));
});
afterEach(() => { setRecordScope(null); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('ExperimentModal source integrity', () => {
  it.each(['bundled','later'] as const)('does not generate or save User %s measurements', async source => {
    await expect(prepareExperimentDataset({...options(),source})).rejects.toThrow(source==='bundled'?'Demo':'No scientific source');
    expect(effects.generate).not.toHaveBeenCalled(); expect(effects.localSave).not.toHaveBeenCalled(); expect(effects.intake).not.toHaveBeenCalled();
  });
  it('does not treat filename metadata as ingested bytes', async () => {
    await expect(prepareExperimentDataset(options())).rejects.toThrow('Filename metadata');
    expect(effects.intake).not.toHaveBeenCalled(); expect(effects.generate).not.toHaveBeenCalled();
  });
  it('preserves explicit Demo generation with visible origin in saved metadata', async () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');
    const dataset=await prepareExperimentDataset({...options(),server:false,source:'bundled'});
    expect(effects.generate).toHaveBeenCalledOnce(); expect(effects.localSave).toHaveBeenCalledOnce();
    expect(dataset.metadata.notes).toContain('DEMO: generated example'); expect(dataset.detectedFeatures).toEqual([]);
    expect(dataset.savedRuns).toEqual([]); expect(effects.intake).not.toHaveBeenCalled();
  });
  it('does not manufacture a missing Demo source for add-later', async () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');
    await expect(prepareExperimentDataset({...options(),server:false,source:'later'})).rejects.toThrow('No scientific source');
    expect(effects.generate).not.toHaveBeenCalled(); expect(effects.localSave).not.toHaveBeenCalled();
  });
  it('uses canonical User intake with exact source identity and coordinate order', async () => {
    const unsorted=[{x:20,y:4},{x:10,y:8},{x:20,y:9},...points];
    const file=new File([unsorted.map(p=>`${p.x},${p.y}`).join('\n')],'actual-xrd.csv');
    const uploaded=await parseExperimentFile(file,'XRD',project.id);
    const dataset=await prepareExperimentDataset({...options(),uploaded});
    expect(effects.intake.mock.calls[0][1]).toBe(file); expect(effects.intake.mock.calls[0][2]).toBe(project.id);
    expect(effects.intake.mock.calls[0][0].points).toEqual(unsorted);
    expect(effects.intake.mock.calls[0][0].extractedFeatures).toEqual([]);
    expect(effects.intake.mock.calls[0][0].evidenceQuality.canInterpret).toBe(false);
    expect(dataset.id).toBe('server-dataset-a'); expect(dataset.fileName).toBe(file.name);
    expect(dataset.dataPoints).toEqual(unsorted); expect(dataset.metadata.notes).toContain(uploaded.sha256);
    expect(dataset.detectedFeatures).toEqual([]); expect(effects.localSave).not.toHaveBeenCalled(); expect(effects.generate).not.toHaveBeenCalled();
  });
  it('rejects a foreign source/project and account before intake', async () => {
    const uploaded=await parseExperimentFile(new File([text],'xrd.csv'),'XRD','foreign-project');
    await expect(prepareExperimentDataset({...options(),uploaded})).rejects.toThrow('this project');
    const own=await parseExperimentFile(new File([text],'xrd.csv'),'XRD',project.id);
    setRecordScope({userId:'b',organizationId:'org-b'});
    await expect(prepareExperimentDataset({...options(),uploaded:own})).rejects.toThrow('this project');
    expect(effects.intake).not.toHaveBeenCalled();
  });
  it('rejects organization switch and foreign identity during canonical acknowledgement', async () => {
    const uploaded=await parseExperimentFile(new File([text],'xrd.csv'),'XRD',project.id);
    effects.intake.mockImplementationOnce(async run=>{setRecordScope({userId:'a',organizationId:'other-org'});return{run};});
    await expect(prepareExperimentDataset({...options(),uploaded})).rejects.toThrow('previous account or organization');
    setRecordScope({userId:'a',organizationId:'org-a'});
    effects.intake.mockImplementationOnce(async run=>({run:{...run,projectId:'foreign'}}));
    await expect(prepareExperimentDataset({...options(),uploaded})).rejects.toThrow('does not match');
  });
  it('rejects stale project authority and User local-project creation before saving', async () => {
    const uploaded=await parseExperimentFile(new File([text],'xrd.csv'),'XRD',project.id);
    await expect(prepareExperimentDataset({...options(),uploaded,assertCurrent:()=>{throw new Error('Project unauthorized');}})).rejects.toThrow('unauthorized');
    await expect(prepareExperimentDataset({...options(),uploaded,projectSource:'new'})).rejects.toThrow('authorized server project');
    expect(effects.intake).not.toHaveBeenCalled();
  });
  it('revalidates genuine bytes at save instead of trusting a fabricated preview', async () => {
    const uploaded=await parseExperimentFile(new File([text],'xrd.csv'),'XRD',project.id);
    const invalid=new File([`${text}\n20,,999`],'xrd.csv');
    await expect(prepareExperimentDataset({...options(),uploaded:{...uploaded,file:invalid}})).rejects.toThrow();
    expect(effects.intake).not.toHaveBeenCalled();
  });
  it('requires an acknowledged server Dataset identity instead of manufacturing one', async () => {
    const uploaded=await parseExperimentFile(new File([text],'xrd.csv'),'XRD',project.id);
    effects.intake.mockImplementationOnce(async run=>({run}));
    await expect(prepareExperimentDataset({...options(),uploaded})).rejects.toThrow('does not match');
    expect(effects.localSave).not.toHaveBeenCalled();
  });
});

describe('modal/primary parser equivalence', () => {
  const valid=[...points.map(p=>`${p.x},${p.y}`)];
  const cases:[string,string,boolean][]=[
    ...['csv','txt','xy','dat'].map(ext=>[`xrd.${ext}`,valid.join('\n'),true] as [string,string,boolean]),
    ['xrd.txt',`# comment\n2theta intensity\n${valid.join('\n').replaceAll(',',' ')}`,true],
    ['xrd.csv',`${valid.join('\n')}\n20,bad`,false],
    ['xrd.csv',`${valid.join('\n')}\n20,,999`,false],
    ['xrd.csv','',false],['xrd.csv',valid.slice(0,9).join('\n'),false],
    ['xrd.xy',`20 4\n10 8\n20 9\n${valid.join('\n')}`,true],
    ['xrd.dat',valid.map((_,i)=>String(i)).join('\n'),false],
  ];
  it.each(cases)('equivalent outcomes for %s input %s', async(name,bytes,accepted)=>{
    const file=new File([new TextEncoder().encode(bytes)],name);
    const primary=parseUploadedSignalText(name,bytes);
    expect(primary.ok).toBe(accepted);
    if (accepted && primary.ok) {
      expect((await parseExperimentFile(file,'XRD',project.id)).points).toEqual(primary.points);
      expect((await parseSignalFile(file,'XRD')).points).toEqual(primary.points);
      await expect(uploadRawData(file,'XRD')).resolves.toMatchObject({fileName:name});
    } else {
      await expect(parseExperimentFile(file,'XRD',project.id)).rejects.toThrow();
      await expect(uploadRawData(file,'XRD')).rejects.toThrow();
    }
  });
  it('rejects unsupported UTF-8 encoding at both entry points', async()=>{
    const file=new File([new Uint8Array([0xff,0xfe,0x00])],'xrd.txt');
    await expect(parseExperimentFile(file,'XRD',project.id)).rejects.toThrow('UTF-8');
    await expect(uploadRawData(file,'XRD')).rejects.toThrow('UTF-8');
  });
  it('uses the same existing technique mismatch boundary', async()=>{
    const file=new File([text],'xrd.csv');
    await expect(parseExperimentFile(file,'Raman',project.id)).rejects.toThrow('mismatch');
    await expect(uploadRawData(file,'Raman')).rejects.toThrow('mismatch');
  });
});
