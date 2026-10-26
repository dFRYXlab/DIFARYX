import React, { useEffect, useRef } from 'react';
import { ArrowRight, FileUp, FlaskConical, FolderPlus, X } from 'lucide-react';

interface CreateMenuProps {
  open: boolean;
  onClose: () => void;
  onSelectOption: (option: 'project' | 'experiment' | 'import') => void;
}

const actions = [
  { id: 'project', label: 'New project', description: 'Organize samples and experiments.', icon: FolderPlus },
  { id: 'experiment', label: 'Quick experiment', description: 'Set up one experiment.', icon: FlaskConical },
  { id: 'import', label: 'Import data', description: 'Open a supported data file.', icon: FileUp },
] as const;

export function CreateMenu(props: CreateMenuProps) {
  return props.open ? <CreateMenuContent {...props} /> : null;
}

function CreateMenuContent({ onClose, onSelectOption }: CreateMenuProps) {
  const panel = useRef<HTMLDivElement>(null);
  const selected = useRef(false);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLButtonElement>('[data-first-action]')?.focus();
    return () => { if (!selected.current && previous?.isConnected) previous.focus(); };
  }, []);
  const choose = (option: 'project' | 'experiment' | 'import') => {
    selected.current = true;
    onSelectOption(option);
    onClose();
    requestAnimationFrame(() => {
      const destination = document.querySelector<HTMLElement>('[role="dialog"], .fixed.inset-0');
      destination?.querySelector<HTMLElement>('button, input, select')?.focus();
    });
  };
  const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
    if (event.key !== 'Tab') return;
    const buttons = panel.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])');
    if (!buttons?.length) return;
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]" onClick={onClose}>
    <div ref={panel} role="dialog" aria-modal="true" aria-label="Create new" onKeyDown={handleKeyDown} onClick={event => event.stopPropagation()}
      className="w-full max-w-[480px] overflow-hidden rounded-2xl border border-white/70 bg-white shadow-2xl">
      <div className="flex items-center justify-between px-6 pb-4 pt-6">
        <h2 className="text-xl font-semibold tracking-tight text-text-main">Create new</h2>
        <button type="button" onClick={onClose} aria-label="Close create menu" className="flex h-8 w-8 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><X size={17} /></button>
      </div>
      <div className="px-3 pb-3">
        {actions.map(({ id, label, description, icon: Icon }, index) => <button key={id} type="button" data-first-action={index === 0 ? '' : undefined} onClick={() => choose(id)}
          className="group flex min-h-[76px] w-full items-center gap-3.5 rounded-xl px-3 text-left transition-colors hover:bg-blue-soft/60 focus-visible:bg-blue-soft/60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-soft text-primary transition-colors group-hover:bg-white group-focus-visible:bg-white"><Icon size={20} strokeWidth={1.7} /></span>
          <div className="min-w-0 flex-1"><h3 className="text-sm font-semibold text-text-main">{label}</h3><p className="mt-0.5 text-xs text-text-muted">{description}</p></div>
          <ArrowRight size={16} className="text-text-dim transition-transform group-hover:translate-x-0.5 group-hover:text-primary group-focus-visible:text-primary" />
        </button>)}
      </div>
    </div>
  </div>;
}
