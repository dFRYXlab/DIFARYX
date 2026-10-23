import React, { useState, useRef, useEffect } from 'react';
import { Upload, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { uploadRawData, type UploadProgress, type UploadStage } from '../../services/uploadService';
import { usesServerScientificAuthority } from '../../services/api/scientificRecords';
import { type UploadedSignalRun } from '../../data/uploadedSignalRuns';
import { recordNamespace } from '../../utils/recordNamespace';
import { useProjectContext } from '../../contexts/ProjectContext';
import { SourceUploadError } from '../../services/api/scientificRecords';

interface RawFileUploadProps {
  technique?: string;
  // DATA-R1B-2: file is passed alongside run so the caller can perform
  // canonical ingest (persistCanonicalUploadedDataset) with exact source bytes.
  onUploadSuccess: (run: UploadedSignalRun, file: File, onProgress?: UploadProgress, signal?: AbortSignal) => void | Promise<void>;
  projectId?: string | null;
  className?: string;
}

export function RawFileUpload({ technique, onUploadSuccess, projectId, className = '' }: RawFileUploadProps) {
  const context = useProjectContext();
  const server = usesServerScientificAuthority();
  let owner = 'unavailable';
  try { owner = recordNamespace(); } catch { /* The existing project boundary stays visible. */ }
  const contextKey = `${owner}:${context?.selectedProjectId ?? projectId ?? ''}:${technique ?? ''}`;
  const currentContext = useRef(contextKey); currentContext.current = contextKey;
  const operation = useRef<AbortController | null>(null);
  const acknowledged = useRef<UploadedSignalRun | null>(null);
  const lastFile = useRef<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stage, setStage] = useState<UploadStage>('READING');
  const [parserNotice, setParserNotice] = useState('');
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [retryStartsNewAttempt, setRetryStartsNewAttempt] = useState(false);
  const [success, setSuccess] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  useEffect(() => {
    setSuccess(false); setError(null); setRetryStartsNewAttempt(false); acknowledged.current = null; lastFile.current = null;
    return () => operation.current?.abort();
  }, [contextKey]);

  const inputRef = useRef<HTMLInputElement | null>(null);

  const acceptedExtensions = '.csv, .txt, .xy, .dat';

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const processFile = async (file: File, retry = false) => {
    if (inFlight.current) return;
    if (server && (!context?.selectedProject || (projectId && projectId !== context.selectedProject.id))) {
      setError('Select the current authorized project before uploading.'); return;
    }
    const startedContext = contextKey;
    const controller = new AbortController(); operation.current = controller;
    const current = () => !controller.signal.aborted && currentContext.current === startedContext;
    if (!retry || lastFile.current !== file) acknowledged.current = null;
    lastFile.current = file;
    inFlight.current = true;
    setUploading(true);
    setStage('READING');
    setParserNotice('');
    setError(null);
    setRetryStartsNewAttempt(false);
    setSuccess(false);
    setFileName(file.name);

    try {
      const progress: UploadProgress = (next, saved) => {
        if (!current()) return;
        if (next === 'SAVED' && saved) acknowledged.current = saved;
        setStage(next);
      };
      const run = acknowledged.current ?? await uploadRawData(file, technique, progress, controller.signal);
      if (!current()) return;
      setParserNotice(run.parserExecution?.message ?? 'Parser execution origin unavailable.');
      await onUploadSuccess(run, file, progress, controller.signal);
      if (!current()) return;
      if (!acknowledged.current) throw new Error('No canonical source save was acknowledged by this intake action.');
      setStage('SAVED');
      setSuccess(true);
    } catch (err: any) {
      if (currentContext.current !== startedContext) return;
      const saved = acknowledged.current;
      setRetryStartsNewAttempt(err instanceof SourceUploadError && err.retryStartsNewAttempt);
      setStage(saved ? 'SAVED' : err instanceof SourceUploadError ? err.stage : controller.signal.aborted ? 'CANCELLED' : 'FAILED');
      setError(saved ? `Source ${saved.id} was saved, but the following action did not complete: ${err.message ?? 'display refresh failed'}. Retry completion will reuse this source.`
        : controller.signal.aborted ? 'Intake cancelled. A server transfer may still exist; retry the same file to reconcile its identity.' : err.message || 'File intake failed before success was acknowledged.');
      console.error('[raw-file-upload] Processing failed:', err);
    } finally {
      inFlight.current = false;
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      void processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      void processFile(e.target.files[0]);
      e.target.value = '';
    }
  };

  const onBrowseClick = () => {
    inputRef.current?.click();
  };

  const visibleParserNotice = stage === 'SAVED' && acknowledged.current
    ? parserNotice.replace('source is not saved yet.', server ? 'source saved to project.' : 'source saved locally.')
    : parserNotice;

  return (
    <div className={`w-full ${className}`}>
      <div
        onDragEnter={handleDrag}
        onDragOver={handleDrag}
        onDragLeave={handleDrag}
        onDrop={handleDrop}
        className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-all ${
          dragActive
            ? 'border-primary bg-primary/5 scale-[0.99] backdrop-blur-sm'
            : 'border-border bg-surface/40 hover:border-primary/50 hover:bg-surface-hover/20'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          id="raw-file-upload-input-auto"
          accept={acceptedExtensions}
          onChange={handleFileInput}
          disabled={uploading}
          className="hidden"
        />

        {!uploading && !success && (
          <div className="flex flex-col items-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-blue-500/10 text-primary transition-transform duration-300 hover:scale-105">
              <Upload size={24} />
            </div>

            <button
              type="button"
              onClick={onBrowseClick}
              className="text-sm font-bold text-text-main hover:text-primary transition-colors focus:outline-none"
            >
              Drag &amp; drop file here or <span className="text-primary underline">browse</span>
            </button>

            <p className="mt-2 text-xs text-text-muted">
              Supported signal formats: {acceptedExtensions}
            </p>

            <p className="mt-4 text-[10px] max-w-xs text-text-dim leading-relaxed">
              DIFARYX interprets uploaded signal features as validation-limited. Absolute structural characteristics require additional complementary analysis.
            </p>
          </div>
        )}

        {uploading && (
          <div className="flex flex-col items-center w-full max-w-xs">
            <Loader2 size={32} className="text-primary animate-spin mb-3" />
            <p className="text-sm font-semibold text-text-main">File intake: {fileName}</p>
            <p role="status" className="text-xs text-text-muted mt-1">{stage}</p>
            <button type="button" className="mt-2 text-xs underline" onClick={() => {
              operation.current?.abort(); setSuccess(false);
              setStage(acknowledged.current ? 'SAVED' : 'CANCELLED');
              setError(acknowledged.current ? `Source ${acknowledged.current.id} was acknowledged; the following action was cancelled. Retry completion reuses this source.`
                : 'Intake cancelled. A server transfer may still exist; retry the same file to reconcile its identity.');
            }}>Cancel intake</button>
          </div>
        )}

        {success && (
          <div className="flex flex-col items-center">
            <CheckCircle2 size={32} className="text-emerald-500 mb-3 animate-bounce" />
            <p className="text-sm font-semibold text-text-main">{usesServerScientificAuthority() ? 'Source saved to project' : 'Source saved locally'}</p>
            <p className="text-xs text-emerald-600/80 mt-1">File {fileName} intake completed.</p>
            <p className="text-[10px] text-text-dim mt-2 max-w-xs">
              File intake does not establish scientific validation.
            </p>
          </div>
        )}

        {visibleParserNotice && <p role="status" className="mt-3 text-xs text-text-muted">{visibleParserNotice}</p>}
        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50/50 p-3 text-left w-full">
            <AlertCircle size={16} className="text-red-500 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-red-800">{stage === 'SAVED' ? 'Source saved · next action incomplete' : stage === 'COMPLETION_UNKNOWN' ? 'Server completion unknown' : stage === 'CANCELLED' ? 'Intake cancelled' : 'File intake failed'}</p>
              <p className="text-[11px] text-red-700 leading-snug mt-0.5">{error}</p>
              <button
                type="button"
                onClick={() => lastFile.current && void processFile(lastFile.current, true)}
                className="text-[10px] font-bold text-red-800 underline mt-1 hover:text-red-900 block focus:outline-none"
              >
                {acknowledged.current ? 'Retry completion' : retryStartsNewAttempt ? 'Start new attempt with this file' : 'Retry same file'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
