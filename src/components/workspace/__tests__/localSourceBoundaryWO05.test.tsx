import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash,webcrypto} from 'node:crypto';
import {ScientificRecordBoundary} from '../ScientificRecordBoundary';
import {cacheCanonicalDataset,cachedCanonicalDataset,clearCanonicalReadCache} from '../../../data/canonicalScientificCache';
const hooks=vi.hoisted(()=>({states:[]as any[],effects:[]as Array<()=>unknown>,index:0,search:'?source=user_uploaded&upload=source&run=exact-old-run'}));
vi.mock('react',async original=>({...await original<any>(),useState:(initial:any)=>{const index=hooks.index++;if(!(index in hooks.states))hooks.states[index]=initial;return [hooks.states[index],(next:any)=>{hooks.states[index]=typeof next==='function'?next(hooks.states[index]):next;}];},useEffect:(effect:()=>unknown)=>hooks.effects.push(effect)}));
vi.mock('react-router-dom',async original=>({...await original<any>(),useLocation:()=>({pathname:'/workspace/xrd',search:hooks.search})}));
vi.mock('../../../contexts/AuthContext',()=>({useAuth:()=>({user:null})}));
vi.mock('../../../contexts/OrganizationContext',()=>({useOrganization:()=>({activeOrganizationId:null})}));
vi.mock('../../../contexts/ProjectContext',()=>({useProjectContext:()=>null}));
const bytes=new TextEncoder().encode('2theta,intensity\n10,1\n20,2\n').buffer;
const source=(id='source')=>({datasetInstanceId:id,projectId:null,fileName:'synthetic.xy',technique:'XRD',contentSha256:createHash('sha256').update(new Uint8Array(bytes)).digest('hex'),contentIdentityStatus:'VERIFIED_SOURCE_BYTES',sourceBytesRetained:true,originalSourceBlob:bytes.slice(0),byteLength:bytes.byteLength,rawPoints:[{x:10,y:1},{x:20,y:2}],lockedContext:{xAxisLabel:'2theta',yAxisLabel:'Intensity'},extractedFeatures:[],evidenceQuality:{state:'ready'},claimBoundary:[],availability:'AVAILABLE',fidelity:'FULL_RESOLUTION'}as any);
function database(records:any[]){
 const request=(value:any)=>{const q:any={result:value};queueMicrotask(()=>q.onsuccess?.());return q;};
 return {open:()=>request({transaction:()=>({objectStore:()=>({get:(id:string)=>request(records.find(r=>r.datasetInstanceId===id)),getAll:()=>request(records)})}),close:()=>{}})};
}
function render(runEffects=true){hooks.index=0;hooks.effects=[];const tree=ScientificRecordBoundary({children:'SCIENTIFIC_VIEW'});if(runEffects)hooks.effects.forEach(effect=>effect());return tree;}
async function settle(){for(let i=0;i<12&&!hooks.states[0]&&!hooks.states[1];i++)await new Promise(resolve=>setTimeout(resolve,5));}
beforeEach(()=>{vi.stubEnv('VITE_WORKSPACE_DATA_MODE','demo');vi.stubGlobal('crypto',webcrypto);clearCanonicalReadCache();hooks.states=[];hooks.search='?source=user_uploaded&upload=source&run=exact-old-run';});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();clearCanonicalReadCache();});
describe('WO05 selected local source is a fresh retained-byte read barrier',()=>{
 it.each(['changed','missing-bytes','stale-flag','missing-record'])('blocks %s source even with a previously verified cached projection',async mode=>{
  const cached=source();cacheCanonicalDataset(cached);const changed=bytes.slice(0);new Uint8Array(changed)[0]^=1;
  const stored=mode==='missing-record'?[]:[{...source(),originalSourceBlob:mode==='missing-bytes'?null:changed,...(mode==='stale-flag'?{contentIdentityStatus:'SOURCE_BYTES_UNAVAILABLE'}:{})}];
  vi.stubGlobal('indexedDB',database(stored));render();await settle();expect(hooks.states[0]).toBe('');expect(hooks.states[1]).toContain('No replacement scientific data');expect(render(false).props.role).toBe('alert');expect(cachedCanonicalDataset('source')).toBeNull();
 });
 it('releases a verified selected source without rejecting unrelated catalog corruption',async()=>{
  const healthy=source(),other={...source('other'),contentSha256:'0'.repeat(64)};vi.stubGlobal('indexedDB',database([healthy,other]));render();await settle();expect(hooks.states[0]).toBe('demo:source:exact-old-run');expect(hooks.states[1]).toBeNull();expect(render(false).props.children).toBe('SCIENTIFIC_VIEW');expect(cachedCanonicalDataset('source')).toEqual(healthy);
 });
});
