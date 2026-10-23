import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getDataset, type ProcessingRun } from '../../data/demoProjects';
import type { NotebookEntry } from '../../data/workflowPipeline';
import type { AnalysisSession } from '../../data/analysisSessions';
import { beginNotebookAuthoring, researcherObservations, saveNotebookAuthoring, type NotebookAuthoringDraft } from '../../utils/notebookAuthoring';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { formatScientificMeasurement, formatScientificTimestamp, MEASUREMENT_DISPLAY_NOTE } from '../../utils/scientificPresentation';

export function TechniqueRunNotebook({ run, entry, session }: { run: ProcessingRun; entry: NotebookEntry | null; session: AnalysisSession | null }) {
  const [saved, setSaved] = useState(entry);
  const [draft, setDraft] = useState<NotebookAuthoringDraft | null>(null);
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const dataset = getDataset(run.datasetId)!;
  const query = new URLSearchParams({ mode: 'demo', project: run.projectId, dataset: run.datasetId, run: run.id });
  if (session) query.set('analysis', session.analysisId);
  const unit = run.technique === 'XPS' ? 'eV' : run.technique === 'XRD' ? '° 2θ' : 'cm⁻¹';
  const reportQuery = new URLSearchParams(query);
  if (saved) { reportQuery.set('entry', saved.id); reportQuery.set('template', saved.reportTemplate); }
  const notebookQuery = new URLSearchParams(reportQuery);
  if (saved) notebookQuery.set('template', saved.templateMode);

  function add() {
    try {
      const next = beginNotebookAuthoring(run, saved, session);
      setDraft(next); setSaved(next.base); setNotes(researcherObservations(next.entry));
      setError(''); setMessage(next.base ? 'Existing saved entry opened. Researcher content has been preserved.' : 'Unsaved draft created. Only Save Entry stores this notebook.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The notebook could not be opened.'); }
  }
  function save() {
    if (!draft) return;
    try {
      const next = saveNotebookAuthoring(draft, notes);
      setSaved(next); setDraft(null); setError('');
      setMessage('Saved locally. Storage readback verified. Reopen this entry from History or its exact link.');
    } catch (cause) {
      setError(`Save failed. ${cause instanceof Error ? cause.message : 'Storage did not acknowledge the entry.'} Your unsaved draft remains open.`);
    }
  }

  return <div className="h-full overflow-y-auto bg-slate-50 p-6 text-slate-900">
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">Notebook Lab</h1>
        <p className="mt-2 text-sm font-medium">{draft ? 'Unsaved draft' : saved ? 'Saved local entry' : 'No authored entry'} · Demo · Scientific validation not established</p>
        <p className="mt-1 text-sm text-slate-700">{saved ? 'Review this saved entry or choose Edit observations to open an unsaved edit. Changes are stored only by Save Entry.' : 'A saved ProcessingRun is available. Add it explicitly to author a notebook entry. Saving processing output does not create a notebook entry.'}</p>
      </header>
      <Card className="bg-white p-5">
        <h2 className="text-lg font-semibold">Source and provenance</h2>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 break-words">
          <div><dt className="font-semibold">Project</dt><dd>{run.projectId}</dd></div>
          <div><dt className="font-semibold">Dataset</dt><dd>{run.datasetId}</dd></div>
          <div><dt className="font-semibold">Source file</dt><dd>{dataset.fileName}</dd></div>
          <div><dt className="font-semibold">Primary processing run</dt><dd>{run.id}</dd></div>
          <div><dt className="font-semibold">Processing time</dt><dd><time dateTime={run.timestamp} title={run.timestamp}>{formatScientificTimestamp(run.timestamp)}</time></dd></div>
          <div><dt className="font-semibold">Analysis session</dt><dd>{session?.analysisId ?? 'Not available'}</dd></div>
          <div><dt className="font-semibold">Algorithm version</dt><dd>{run.processingAlgorithmVersion ?? 'Not recorded'}</dd></div>
        </dl>
        <p className="mt-3 text-sm text-slate-700">This entry attaches one exact run. Notes do not validate its measurements. Authenticated canonical commitment is unavailable in Demo.</p>
        <Link className="mt-3 inline-block text-sm text-blue-700 underline focus-visible:outline focus-visible:outline-2" to={`/workspace/${run.technique.toLowerCase()}?${query}`}>Open exact result and graph</Link>
        <details className="mt-4 text-sm"><summary className="cursor-pointer font-semibold">Recorded parameters and evidence</summary>
          <ul className="mt-2 space-y-1">{Object.entries(run.parameters).map(([key, value]) => <li key={key}>{key}: {String(value)}</li>)}</ul>
          {run.evidence.length ? run.evidence.map((item, index) => <p className="mt-2" key={index}>{item.claim}: {item.support}{item.limitations && ` Limitation: ${item.limitations}`}</p>) : <p>No evidence objects were recorded for this run.</p>}
          <p className="mt-2">Uncertainty: no independent uncertainty record is attached to this run.</p>
        </details>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><caption className="pb-2 text-left font-semibold">Recorded measurements (read-only)</caption>
          <thead><tr><th className="p-2">Feature</th><th className="p-2">Position ({unit})</th><th className="p-2">Intensity (recorded scale)</th><th className="p-2">FWHM ({unit})</th></tr></thead>
          <tbody>{run.detectedFeatures.map((feature, index) => <tr className="border-t" key={index}><td className="p-2">{feature.label}</td><td className="p-2">{formatScientificMeasurement(feature.position)}</td><td className="p-2">{formatScientificMeasurement(feature.intensity)}</td><td className="p-2">{formatScientificMeasurement(feature.fwhm)}</td></tr>)}</tbody>
        </table>{!run.detectedFeatures.length && <p>No numerical features were recorded.</p>}</div>
        <p className="mt-2 text-sm text-slate-700">{MEASUREMENT_DISPLAY_NOTE}</p>
      </Card>
      <Card className="bg-white p-5">
        <h2 className="text-lg font-semibold">{draft ? 'Unsaved notebook draft' : saved ? saved.title : 'No authored notebook entry'}</h2>
        {(draft || saved) && <dl className="mt-3 space-y-1 text-sm break-words"><div><dt className="inline font-semibold">Entry: </dt><dd className="inline">{(draft?.entry ?? saved)!.id}</dd></div><div><dt className="inline font-semibold">Notebook authoring time: </dt><dd className="inline"><time dateTime={(draft?.entry ?? saved)!.createdAt} title={(draft?.entry ?? saved)!.createdAt}>{formatScientificTimestamp((draft?.entry ?? saved)!.createdAt)}</time></dd></div></dl>}
        <p className="mt-3 text-sm">Researcher observations are unvalidated authored notes, separate from recorded scientific measurements. No author identity or experimental observations are supplied automatically.</p>
        {draft ? <div className="mt-4">
          <label className="block text-sm font-semibold" htmlFor="researcher-observations">Researcher observations (unvalidated)</label>
          <textarea id="researcher-observations" className="mt-2 min-h-32 w-full rounded-md border border-slate-400 bg-white p-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700" value={notes} onChange={event => setNotes(event.target.value)} />
          <p className="mt-2 text-sm text-amber-800">Unsaved draft. Report preview is unavailable until you save or cancel.</p>
          <div className="mt-3 flex flex-wrap gap-3"><Button onClick={save}>Save Entry</Button><Button variant="outline" onClick={() => { setDraft(null); setNotes(''); setError(''); setMessage('Draft cancelled. No entry was saved or changed.'); }}>Cancel edits</Button></div>
        </div> : <div className="mt-4">
          {saved && <div className="mb-4"><h3 className="text-sm font-semibold">Saved researcher observations (unvalidated)</h3><p className="mt-2 whitespace-pre-wrap text-sm">{researcherObservations(saved) || 'No researcher observations saved.'}</p></div>}
          <Button onClick={add}>{saved ? 'Edit observations' : 'Add to Notebook'}</Button>
          {saved && <p className="mt-2 text-sm font-medium">Saved locally. Editing opens an unsaved draft of this same entry.</p>}
        </div>}
        <p role="status" className="mt-3 text-sm text-slate-700">{message}</p>
        {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
        {saved && !draft && <div className="mt-4 flex flex-wrap gap-4 text-sm"><Link className="text-blue-700 underline" to={`/notebook?${notebookQuery}`}>Reopen saved entry</Link><Link className="text-blue-700 underline" to={`/reports?${reportQuery}`}>Open report preview</Link></div>}
      </Card>
      <Link className="inline-block text-sm text-blue-700 underline" to={`/history?mode=demo&project=${run.projectId}`}>Return to project history</Link>
    </div>
  </div>;
}
