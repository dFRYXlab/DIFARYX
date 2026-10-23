import React from 'react';
import { X, FileText } from 'lucide-react';
import { RawFileUpload } from './RawFileUpload';
import { type UploadedSignalRun } from '../../data/uploadedSignalRuns';
import type { UploadProgress } from '../../services/uploadService';

interface RawFileUploadModalProps {
  open: boolean;
  onClose: () => void;
  technique?: string;
  // DATA-R1B-2: file is threaded through for canonical ingest with exact source bytes.
  onUploadSuccess: (run: UploadedSignalRun, file: File, onProgress?: UploadProgress, signal?: AbortSignal) => void | Promise<void>;
  projectId?: string | null;
}

export function RawFileUploadModal({ open, onClose, technique, onUploadSuccess, projectId }: RawFileUploadModalProps) {
  if (!open) return null;

  const handleUploadSuccess = async (run: UploadedSignalRun, file: File, onProgress?: UploadProgress, signal?: AbortSignal) => {
    await onUploadSuccess(run, file, onProgress, signal);
    if (signal?.aborted) return;
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg flex flex-col rounded-xl border border-border bg-surface shadow-2xl animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="rounded-md bg-primary/10 p-1.5 text-primary">
              <FileText size={16} />
            </div>
            <h2 className="text-sm font-bold text-text-main">
              Upload Signal Evidence
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-text-muted hover:bg-surface-hover hover:text-text-main transition-colors focus:outline-none"
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 flex-1 min-h-[300px]">
          <p className="text-xs text-text-muted mb-4 leading-relaxed">
            Import an experimental raw data file. DIFARYX reads the filename, headers, axis range, and numeric signal to identify the technique before creating the analysis context.
          </p>
          <div className="mb-4 flex items-center justify-between rounded-md border border-blue-100 bg-blue-50/60 px-3 py-2 text-[10px]">
            <span className="font-semibold text-blue-950">Technique detection</span>
            <span className="font-medium text-blue-800">Automatic from file evidence</span>
          </div>

          <RawFileUpload technique={technique} projectId={projectId} onUploadSuccess={handleUploadSuccess} />
        </div>

        {/* Modal Footer */}
        <div className="border-t border-border px-4 py-3 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-transparent px-4 text-xs font-semibold text-text-main hover:bg-surface-hover transition-colors focus:outline-none"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
