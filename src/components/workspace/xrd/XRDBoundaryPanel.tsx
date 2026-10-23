/**
 * XRD Boundary Panel (Phase R1A extraction)
 *
 * Displays XRD claim boundary parameters and controls.
 *
 * Receives props only; does not read localStorage.
 */

import React from 'react';
import { Lock } from 'lucide-react';

interface XRDBoundaryPanelProps {
  allowIdentityClaim?: boolean;
  allowPhasePurityClaim?: boolean;
  boundaryNotes?: string[];
}

function Panel({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-sm border border-border bg-surface">
      <div className="flex items-center gap-1.5 border-b border-border px-2 py-1.5">
        <span className="text-text-muted">{icon}</span>
        <h3 className="text-xs font-bold uppercase tracking-wide text-text-muted">{title}</h3>
      </div>
      <div className="space-y-2 px-2 py-2 text-[11px] leading-relaxed">{children}</div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-baseline justify-between gap-2 text-[10px]">
      <span className="font-semibold text-text-muted">{label}</span>
      <span className="font-mono text-text-main">{value}</span>
    </div>
  );
}

export function XRDBoundaryPanel({
  allowIdentityClaim = false,
  allowPhasePurityClaim = false,
  boundaryNotes = [],
}: XRDBoundaryPanelProps) {
  // Filter out canonical notes that merely restate identity confirmation or phase purity confirmation
  const nonRedundantNotes = boundaryNotes.filter(
    (note) => !/identity confirmation/i.test(note) && !/phase purity/i.test(note)
  );

  return (
    <Panel title="Technical Boundary" icon={<Lock size={13} />}>
      <div className="space-y-1">
        <Metric label="Chemical identity confirmation" value={allowIdentityClaim ? 'Enabled' : 'Blocked'} />
        <Metric label="Phase purity confirmation" value={allowPhasePurityClaim ? 'Enabled' : 'Blocked'} />
      </div>

      {nonRedundantNotes.length > 0 && (
        <div className="mt-2 space-y-1">
          <p className="text-[9px] font-bold uppercase tracking-wide text-text-muted">Boundary notes</p>
          <ul className="space-y-0.5 text-[10px] leading-relaxed text-text-muted">
            {nonRedundantNotes.map((note) => (
              <li key={note}>- {note}</li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
