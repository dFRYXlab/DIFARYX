import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseUploadedSignalText } from '../../data/uploadedSignalRuns';
import { parseSignalFile, readSignalFileText, uploadRawData } from '../uploadService';
import { parseExperimentFile } from '../../components/workspace/experimentModalSource';
import { setRecordScope } from '../../utils/recordNamespace';
import * as toggle from '../../utils/featureToggle';
import { computeSha256FromBlob } from '../../utils/cryptoSha256';
const pairs = Array.from({length:12},(_,i)=>({x:10+i,y:100+i}));
const rows = (separator=',') => pairs.map(p=>`${p.x}${separator}${p.y}`).join('\n');
beforeEach(()=>{vi.stubGlobal('crypto',webcrypto);vi.stubEnv('VITE_WORKSPACE_DATA_MODE','server');setRecordScope({userId:'a',organizationId:'org-a'});vi.spyOn(toggle,'isRealBackendEnabled').mockReturnValue(false);});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.unstubAllGlobals();setRecordScope(null);});
describe('primary/modal/optional entry parser equivalence with real File bytes',()=>{
  it.each(['csv','txt','xy','dat'])('preserves %s bytes, hash and exact coordinates',async extension=>{
    const separator=extension==='txt'?' ':extension==='dat'?';':extension==='xy'?'\t':',';
    const content='# actual supplied text\n2theta'+separator+'intensity\n'+rows(separator);
    const file=new File([content],`sample.${extension}`);
    const primary=parseUploadedSignalText(file.name,content);expect(primary.ok).toBe(true);
    const modal=await parseExperimentFile(file,'XRD','project');
    const direct=await parseSignalFile(file,'XRD');const optional=await uploadRawData(file,'XRD');
    expect(modal.points).toEqual(pairs);expect(direct.points).toEqual(pairs);expect(optional.points).toEqual(pairs);
    expect(modal.file).toBe(file);expect(modal.sha256).toBe(await computeSha256FromBlob(file));expect(optional.datasetSha256).toBe(modal.sha256);
  });
  it.each(['','10','10,broken\n'+rows(),'NaN,1\n'+rows(),'1e999,1e999\n'+rows(),rows()+'\nnot,numeric',rows()+'\n10,',rows().split('\n').slice(0,9).join('\n')])('rejects invalid source identically (%s)',async text=>{
    const file=new File([text],'xrd.csv');expect(parseUploadedSignalText(file.name,text).ok).toBe(false);
    await expect(parseExperimentFile(file,'XRD','project')).rejects.toThrow();await expect(uploadRawData(file,'XRD')).rejects.toThrow();
  });
  it('retains duplicate/unsorted coordinates and does not shift a measurement',async()=>{
    const points=[pairs[5],pairs[1],pairs[1],...pairs];const file=new File([points.map(p=>`${p.x},${p.y}`).join('\n')],'xrd.csv');
    expect((await parseExperimentFile(file,'XRD','project')).points).toEqual(points);expect((await uploadRawData(file,'XRD')).points).toEqual(points);
  });
  it('rejects invalid UTF-8 and source/technique mismatch without a backend call',async()=>{
    const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
    await expect(uploadRawData(new File([new Uint8Array([255,254])],'xrd.csv'),'XRD')).rejects.toThrow('UTF-8');
    await expect(parseExperimentFile(new File([rows()],'xrd.csv'),'XPS','project')).rejects.toThrow('mismatch');expect(fetch).not.toHaveBeenCalled();
  });
});
describe('truthful backend output and cancellation',()=>{
  it('accepts only backend coordinates identical to source order',async()=>{
    vi.spyOn(toggle,'isRealBackendEnabled').mockReturnValue(true);
    const file=new File([rows()],'xrd.csv');const hash=await computeSha256FromBlob(file);
    const fetch=vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>({points:pairs,datasetSha256:hash,technique:'XRD'})});vi.stubGlobal('fetch',fetch);
    expect((await uploadRawData(file,'XRD')).parserExecution?.origin).toBe('backend');
    fetch.mockResolvedValue({ok:true,status:200,json:async()=>({points:[...pairs].reverse(),datasetSha256:hash})});
    const fallback=await uploadRawData(file,'XRD');expect(fallback.parserExecution?.origin).toBe('local_fallback');expect(fallback.points).toEqual(pairs);
  });
  it('passes the inferred technique to backend instead of an unsupported auto label',async()=>{
    vi.spyOn(toggle,'isRealBackendEnabled').mockReturnValue(true);
    const fetch=vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>({points:pairs,technique:'XRD'})});vi.stubGlobal('fetch',fetch);
    const result=await uploadRawData(new File([rows()],'xrd.csv'));
    expect(fetch.mock.calls[0][1].body.get('technique')).toBe('xrd');
    expect(result.parserExecution?.origin).toBe('backend');
  });
  it.each(['wrong-hash','http','malformed-json','wrong-technique','missing-coordinates'])('reports %s fallback without losing source identity',async mode=>{
    vi.spyOn(toggle,'isRealBackendEnabled').mockReturnValue(true);const file=new File([rows()],'xrd.csv');
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:mode!=='http',status:503,json:async()=>{if(mode==='malformed-json')throw new SyntaxError('broken');return {points:mode==='missing-coordinates'?[]:pairs,datasetSha256:mode==='wrong-hash'?'f'.repeat(64):undefined,technique:mode==='wrong-technique'?'XPS':undefined};}}));
    const run=await uploadRawData(file,'XRD');expect(run.parserExecution?.origin).toBe('local_fallback');expect(run.datasetSha256).toBe(await computeSha256FromBlob(file));expect(run.points).toEqual(pairs);
  });
  it('cancels a pending read without parsing, transport or fallback',async()=>{
    const controller=new AbortController();const file={arrayBuffer:()=>new Promise<ArrayBuffer>(()=>{}),name:'xrd.csv'} as File;
    const read=readSignalFileText(file,controller.signal);controller.abort();await expect(read).rejects.toMatchObject({name:'AbortError'});
  });
  it('reports a backend response-body timeout as local fallback',async()=>{
    vi.spyOn(toggle,'isRealBackendEnabled').mockReturnValue(true);
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,status:200,json:()=>new Promise(()=>{})}));
    vi.useFakeTimers();
    try {
      const pending=uploadRawData(new File([rows()],'xrd.csv'),'XRD');
      // Source hashing uses the real crypto thread; allow it to reach fetch first.
      await vi.waitFor(()=>expect(fetch).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(16000);
      const result=await pending;
      expect(result.parserExecution?.origin).toBe('local_fallback');
      expect(result.points).toEqual(pairs);
    } finally { vi.useRealTimers(); }
  });
  it('cancels backend transfer without local substitution',async()=>{
    vi.spyOn(toggle,'isRealBackendEnabled').mockReturnValue(true);const controller=new AbortController();
    vi.stubGlobal('fetch',vi.fn((_url,options)=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError'))))));
    const pending=uploadRawData(new File([rows()],'xrd.csv'),'XRD',undefined,controller.signal);
    await vi.waitFor(()=>expect(fetch).toHaveBeenCalled());controller.abort();await expect(pending).rejects.toMatchObject({name:'AbortError'});
  });
});
