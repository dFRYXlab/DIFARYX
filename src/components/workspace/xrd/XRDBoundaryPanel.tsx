/**
 * XRD Boundary Panel (Phase R1A extraction)
 *
 * Displays XRD claim boundary parameters and controls.
 *
 * Receives props only; does not read localStorage.
 */

import React from 'react';

interface XRDBoundaryPanelProps {
  hasResult?: boolean;
  sourceUnavailable?: boolean;
  allowIdentityClaim?: boolean;
  allowPhasePurityClaim?: boolean;
  boundaryNotes?: string[];
}

export function XRDBoundaryPanel({hasResult = false, sourceUnavailable = false, allowIdentityClaim = false, allowPhasePurityClaim = false, boundaryNotes = []}: XRDBoundaryPanelProps) {
  return <section className="space-y-3 text-xs" aria-label="Scientific claim boundaries">
    <h2 className="text-sm font-semibold">Claims not established</h2>
    <p role="status" className="border-l-2 border-amber-400 pl-2 text-amber-950">{sourceUnavailable ? 'Source unavailable.' : hasResult ? 'Recorded features and candidate screening only.' : 'Raw source only; no computed evidence.'}</p>
    <dl className="divide-y divide-border">{[['Phase identity','Not validated'],['Phase purity','Not established'],['Quantitative fractions','Unavailable'],['Fitted size / strain','Unavailable'],['Calibrated confidence','Unavailable'],['Human approval','Not recorded']].map(([label,status]) => <div key={label} className="flex items-start justify-between gap-3 py-2"><dt>{label}</dt><dd className="font-medium text-text-muted">{status}</dd></div>)}</dl>
    {boundaryNotes.length > 0 && <section className="border-t border-border pt-3"><h3 className="mb-2 font-semibold">Applicable restrictions</h3><div className="divide-y divide-border/60">{boundaryNotes.map(note => <p key={note} className="py-2 text-amber-950">{note}</p>)}</div></section>}
    <details className="border-t border-border pt-2"><summary className="cursor-pointer font-medium">Claim-request settings</summary><dl className="mt-2 space-y-2"><div className="flex justify-between gap-2"><dt>Identity request</dt><dd>{allowIdentityClaim ? 'Enabled' : 'Disabled'}</dd></div><div className="flex justify-between gap-2"><dt>Purity request</dt><dd>{allowPhasePurityClaim ? 'Enabled' : 'Disabled'}</dd></div></dl><p className="mt-2 text-text-muted">Request flags are not validation or reviewer authority.</p></details>
  </section>;
}
