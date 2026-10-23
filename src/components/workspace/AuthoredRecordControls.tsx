import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cachedAuthoredRecords, cachedAuthoredRecord, type AuthoredRecordType, type ServerAuthoredRecord } from '../../data/authoredRecordCache';
import { saveProjectAuthoredRecord, authoredRecordRoute } from '../../services/api/authoredRecords';
import { usesServerScientificAuthority } from '../../services/api/scientificRecords';
import type { CanonicalResultReference } from '../../data/canonicalScientificCache';
import { exportDemoArtifact } from '../../utils/demoExport';

// PostgreSQL JSONB does not preserve object-key order; that is not an authored edit.
function payloadSignature(payload: Record<string, any>) {
  return JSON.stringify(payload, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
}

/** Small persistence/discovery controls on existing surfaces; no local ownership fallback. */
export function AuthoredRecordDiscovery({ kind, projectId }: { kind: AuthoredRecordType; projectId?: string }) {
  if (!usesServerScientificAuthority()) return null;
  const records = cachedAuthoredRecords(kind).filter(record => !projectId || record.projectId === projectId);
  return <section aria-label={`Saved project ${kind} records`} className="border rounded p-3 my-3 text-sm">
    <p>Saved project {kind} records: {records.length}</p>
    {records.map(record => <p key={record.recordId}><Link className="text-blue-700 underline" to={authoredRecordRoute(record)}>{record.title}</Link></p>)}
  </section>;
}

export function AuthoredDraftSave({ kind, payload, reference, linkedClientRecordId }: {
  kind: 'notebook' | 'report'; payload: Record<string, any>; reference?: CanonicalResultReference; linkedClientRecordId?: string;
}) {
  const existing = cachedAuthoredRecord(payload.id, kind);
  const [state, setState] = useState<'idle'|'saving'|'saved'|'failed'>(existing ? 'saved' : 'idle');
  const [message, setMessage] = useState('');
  const [savedPayload, setSavedPayload] = useState(existing ? payloadSignature(existing.payload) : '');
  const version = useRef(existing?.version);
  const saving = useRef(false);
  const alive = useRef(true);
  const completePayload = { ...payload, projectId: reference?.projectId, canonicalResult: reference };
  const draftMatchesSave = savedPayload === payloadSignature(completePayload);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  if (!usesServerScientificAuthority()) return null;
  async function save() {
    if (!reference || saving.current) return;
    saving.current = true;
    setState('saving');
    try {
      const saved = await saveProjectAuthoredRecord({ kind, clientRecordId: payload.id, projectId: reference.projectId,
        title: payload.title, payload: completePayload,
        refs: [reference], expectedVersion: version.current ?? null, linkedClientRecordId });
      version.current = saved.version;
      if (!alive.current) return;
      setSavedPayload(payloadSignature(saved.payload));
      setState('saved'); setMessage('Saved to project');
    } catch {
      if (!alive.current) return;
      setState('failed'); setMessage('NOT saved to project. Local draft retained; previous server version remains authoritative. Retry or reload after a version conflict.');
    } finally {
      saving.current = false;
    }
  }
  return <div className="border rounded p-3 my-3 text-sm">
    <button disabled={!reference || state==='saving'} onClick={save} className="text-blue-700 underline">
      {state === 'saving' ? 'Saving to project…' : `Save ${kind} to project`}
    </button>
    <p role={state==='failed'?'alert':'status'}>{state==='failed' ? message : state==='saving' ? 'Saving…' : state==='saved' && draftMatchesSave ? 'Saved project record' : reference ? 'Unsaved draft' : 'Save a canonical scientific result first'}</p>
  </div>;
}

export function SavedAuthoredRecordView({ record }: { record: ServerAuthoredRecord }) {
  const sections = record.payload.sections as Array<{ heading: string; lines: string[] }> ?? [];
  const ref = record.sourceRefs[0];
  return <main className="p-6 overflow-y-auto">
    <h1 className="text-xl font-semibold">{record.title}</h1>
    <p className="text-sm">Project record {record.recordId} · version {record.version} · saved {record.updatedAt}</p>
    <p className="text-sm">Canonical result {ref.resultId} · run {ref.runId} · {ref.featureCount} complete features · validation {ref.validationStatus}</p>
    <Link className="text-blue-700 underline" to={`/workspace/${String(record.payload.technique ?? 'xrd').toLowerCase()}?project=${record.projectId}&source=user_uploaded&upload=${ref.datasetId}&canonicalRun=${ref.runId}`}>Open exact scientific source</Link>
    {sections.map((section,index) => <section key={index} className="border-t py-3"><h2>{section.heading}</h2>{section.lines.map((line,i)=><p key={i}>{line}</p>)}</section>)}
    {record.recordType==='report' && (['md', 'pdf', 'docx'] as const).map(format => <button key={format} className="text-blue-700 underline mr-3" onClick={()=>exportDemoArtifact(format,{
      filenameBase:`difaryx-report-${record.recordId}`,title:record.title,sections,
    })}>Export {format.toUpperCase()}</button>)}
    <AuthoredDraftSave kind={record.recordType==='report'?'report':'notebook'} payload={record.payload} reference={ref}
      linkedClientRecordId={record.recordType === 'report' ? record.payload.notebookEntryId : record.payload.agentInvestigationId} />
    <AuthoredRecordDiscovery kind={record.recordType} projectId={record.projectId}/>
  </main>;
}
