import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash,webcrypto} from 'node:crypto';
import {cacheCanonicalDataset,cachedCanonicalDataset,clearCanonicalReadCache} from '../../data/canonicalScientificCache';
import {getCanonicalDatasetRecord} from '../indexedDbStorage';
import type {CanonicalDatasetRecord,Technique} from '../../data/uploadedSignalRuns';
const bytes=new TextEncoder().encode('x,y\n10.123456789,0\n35.5123456789,87.654321987\n80,-2.3456789\n').buffer;
function record(id='source',technique:Technique='XRD'):CanonicalDatasetRecord{return {
 datasetInstanceId:id,projectId:'wo05-synthetic-project',sampleId:null,sampleName:'Synthetic source integrity test',
 contentSha256:createHash('sha256').update(new Uint8Array(bytes)).digest('hex'),contentIdentityStatus:'VERIFIED_SOURCE_BYTES',
 fidelity:'FULL_RESOLUTION',availability:'AVAILABLE',parserContractVersion:'DATA-R1B-v1',fileName:'wo05-source.csv',byteLength:bytes.byteLength,
 technique,sourceBytesRetained:true,originalSourceBlob:bytes.slice(0),rawPoints:[{x:10.123456789,y:0},{x:35.5123456789,y:87.654321987},{x:80,y:-2.3456789}],
 lockedContext:{sampleIdentity:'Synthetic test',technique,sourceDataset:'wo05-source.csv',xAxisLabel:'Native X',yAxisLabel:'Native Y',referenceScope:'None',claimBoundary:'UI persistence test only',confirmedAt:'2026-10-30T00:00:00Z'},
 extractedFeatures:[],evidenceQuality:{state:'ready',label:'Synthetic test',canInterpret:false,messages:[]},claimBoundary:['Synthetic storage fixture only'],createdAt:'2026-10-30T00:00:00Z',updatedAt:'2026-10-30T00:00:00Z'};}
beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');vi.stubGlobal('crypto',webcrypto);clearCanonicalReadCache();});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();clearCanonicalReadCache();});
describe('WO05 actual canonical source read boundary',()=>{
 it.each<Technique>(['XRD','XPS','FTIR','Raman'])('retains exact %s native pairs, byte hash and zero-feature state on verified read',async technique=>{
  const source=record('source',technique);cacheCanonicalDataset(source);expect(await getCanonicalDatasetRecord(source.datasetInstanceId)).toEqual(source);
  expect(source.rawPoints?.[1]).toEqual({x:35.5123456789,y:87.654321987});expect(source.extractedFeatures).toEqual([]);
 });
 it('rejects a claimed verified hash that differs from retained source bytes',async()=>{
  cacheCanonicalDataset({...record(),contentSha256:'0'.repeat(64)});
  await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/source.*(hash|checksum)|integrity/i);
 });
 it('rejects verified-source metadata with missing retained bytes',async()=>{
  cacheCanonicalDataset({...record(),originalSourceBlob:null,sourceBytesRetained:false});
  await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/source.*(bytes|integrity)/i);
 });
 it('rejects a verified byte-length mismatch',async()=>{
  cacheCanonicalDataset({...record(),byteLength:bytes.byteLength+1});
  await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/source.*(length|integrity)/i);
 });
 it('preserves unrelated valid data when rejecting a corrupted projection',async()=>{
  const valid=record('valid');cacheCanonicalDataset(valid);cacheCanonicalDataset({...record('bad'),contentSha256:'f'.repeat(64)});
  await expect(getCanonicalDatasetRecord('bad')).rejects.toThrow();expect(await getCanonicalDatasetRecord('valid')).toEqual(valid);
 });
 it('does not invent verified bytes or hash for explicitly legacy/unavailable source identity',async()=>{
  const legacy={...record(),contentIdentityStatus:'SOURCE_BYTES_UNAVAILABLE' as const,contentSha256:null,sourceBytesRetained:false,originalSourceBlob:null};
  cacheCanonicalDataset(legacy);expect(await getCanonicalDatasetRecord('source')).toEqual(legacy);expect(legacy.contentSha256).toBeNull();
 });
 it('supports retained Blob bytes without changing their scientific array',async()=>{
  const source={...record(),originalSourceBlob:new Blob([bytes])};cacheCanonicalDataset(source);const reopened=await getCanonicalDatasetRecord('source');
  expect(reopened?.contentSha256).toBe(source.contentSha256);expect(reopened?.rawPoints).toEqual(source.rawPoints);
 });
 it('rejects changed bytes with unchanged length and stale VERIFIED_SOURCE_BYTES metadata',async()=>{
  const changed=bytes.slice(0);new Uint8Array(changed)[0]^=1;cacheCanonicalDataset({...record(),originalSourceBlob:changed});
  await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/hash|integrity/i);
 });
 it('rejects a cached projection whose dataset identity changed after it was cached',async()=>{
  const source=record();cacheCanonicalDataset(source);(source as {datasetInstanceId:string}).datasetInstanceId='foreign-source';
  await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/dataset.*identity|source.*identity/i);
 });
 it('fails closed on a retained-source read failure and leaves the stored source object unchanged',async()=>{
  const blob=new Blob([bytes]);vi.spyOn(blob,'arrayBuffer').mockRejectedValue(new Error('Synthetic source read interruption'));
  const source={...record(),originalSourceBlob:blob};cacheCanonicalDataset(source);
  await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/bytes.*read|integrity/i);expect(source.originalSourceBlob).toBe(blob);
 });
 it('does not trust a verified flag when bytes are missing even if retention metadata says true',async()=>{
  cacheCanonicalDataset({...record(),sourceBytesRetained:true,originalSourceBlob:null});
  await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/bytes|integrity/i);
 });
 it('does not bypass an existing expected hash through stale downgraded verification metadata',async()=>{
  const changed=bytes.slice(0);new Uint8Array(changed)[0]^=1;cacheCanonicalDataset({...record(),contentIdentityStatus:'SOURCE_BYTES_UNAVAILABLE',originalSourceBlob:changed});
  await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/hash|integrity/i);
 });
 it('rejects a verified-source claim without an authoritative expected hash',async()=>{
  cacheCanonicalDataset({...record(),contentSha256:null});await expect(getCanonicalDatasetRecord('source')).rejects.toThrow(/hash|integrity/i);
 });
});
