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
  return <section className="space-y-4 text-xs leading-relaxed" aria-label="Scientific claim boundaries">
    <h2 className="text-sm font-semibold">Claims not established</h2>
    <p role="status" className="border-l-2 border-amber-400 pl-3 text-amber-950">{sourceUnavailable ? 'Source unavailable.' : hasResult ? 'Recorded features and candidate screening only.' : 'Raw source only; no computed evidence.'}</p>
    <dl aria-label="Claim dispositions" className="divide-y divide-border">{[['Phase identity','Not validated'],['Phase purity','Not established'],['Quantitative fractions','Unavailable'],['Fitted size / strain','Unavailable'],['Calibrated confidence','Unavailable'],['Human approval','Not recorded']].map(([label,status]) => <div key={label} className="grid min-h-8 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-2"><dt className="text-text-main">{label}</dt><dd className="text-right font-medium text-text-muted">{status}</dd></div>)}</dl>
    {boundaryNotes.length > 0 && <section className="border-t border-border pt-3"><h3 className="mb-2 font-semibold text-text-main">Applicable restrictions</h3><ul className="space-y-2 pl-4 marker:text-text-muted list-disc">{boundaryNotes.map(note => <li key={note} className="text-amber-950">{note}</li>)}</ul></section>}
    <details className="border-t border-border pt-3"><summary className="cursor-pointer font-medium focus-visible:outline focus-visible:outline-primary">Claim-request settings</summary><dl className="mt-3 space-y-2"><div className="flex justify-between gap-2"><dt>Identity request</dt><dd>{allowIdentityClaim ? 'Enabled' : 'Disabled'}</dd></div><div className="flex justify-between gap-2"><dt>Purity request</dt><dd>{allowPhasePurityClaim ? 'Enabled' : 'Disabled'}</dd></div></dl><p className="mt-2 text-text-muted">Request flags are not validation or reviewer authority.</p></details>
  </section>;
}
