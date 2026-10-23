import React from 'react';
import { Lock } from 'lucide-react';
import { formatTechniqueLimitation } from '../../../utils/claimBoundaryPresentation';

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

export function RamanBoundaryPanel() {
  const rawLimitation = formatTechniqueLimitation('Raman');
  const limitation =
    rawLimitation === 'Raman provides localized evidence and requires complementary validation.'
      ? 'Raman probes local vibrational modes/symmetry and requires crystallographic validation to assign phase purity.'
      : rawLimitation;

  return (
    <Panel title="Technical Boundary" icon={<Lock size={13} />}>
      <p className="text-[11px] leading-relaxed text-text-muted">
        {limitation}
      </p>
    </Panel>
  );
}
