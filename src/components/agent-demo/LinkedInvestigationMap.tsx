import React from 'react';
import type { AgentRunSession } from '../../types/canonicalScientificRun';
import { buildInvestigationMap, type InvestigationSelection } from './investigationModel';

export function LinkedInvestigationMap({ session, selection, onSelect }: {
  session: AgentRunSession; selection: InvestigationSelection | null; onSelect: (selection: InvestigationSelection) => void;
}) {
  const { nodes, edges } = buildInvestigationMap(session);
  const columns = [0, 1, 2, 3, 4].map(column => nodes.filter(n => n.column === column));
  const height = Math.max(...columns.map(c => c.length)) * 62 + 50;
  const positions = new Map(nodes.map(n => [n.id, { x: n.column * 188 + 12, y: columns[n.column].indexOf(n) * 62 + 32 }]));
  const connected = new Set(edges.filter(e => e.from === selection?.id || e.to === selection?.id).flatMap(e => [e.from, e.to]));
  return <section className="agent-map" aria-label="Linked investigation map">
    <p className="agent-muted">Select an object to inspect it. Solid links are recorded evidence relationships; dashed links are context. Unrecorded relationships are not drawn.</p>
    <div className="agent-map-scroll" tabIndex={0} aria-label="Scrollable investigation map">
      <div className="agent-map-plane" style={{ width: 940, height }}>
        <svg width="940" height={height} aria-hidden="true">
          {edges.map((edge, i) => {
            const a = positions.get(edge.from)!; const b = positions.get(edge.to)!;
            const active = selection?.id === edge.from || selection?.id === edge.to;
            return <path key={i} d={`M${a.x + 160},${a.y + 22} C${a.x + 182},${a.y + 22} ${b.x - 22},${b.y + 22} ${b.x},${b.y + 22}`} fill="none" stroke={active ? '#2563eb' : '#cbd5e1'} strokeWidth={active ? 2 : 1} strokeDasharray={edge.contextual ? '4 4' : undefined}><title>{edge.label}</title></path>;
          })}
        </svg>
        {nodes.map(node => {
          const p = positions.get(node.id)!;
          return <button key={node.id} type="button" className={`agent-map-node ${selection?.id === node.id ? 'is-selected' : ''} ${connected.has(node.id) ? 'is-related' : ''}`} style={{ left: p.x, top: p.y }} aria-pressed={selection?.id === node.id} onClick={() => onSelect(node)} title={node.id}>
            <span>{node.kind}</span><strong>{node.label}</strong>
          </button>;
        })}
      </div>
    </div>
    {selection && <ul className="agent-map-links" aria-label="Recorded relationships for selection">
      {edges.filter(e => e.from === selection.id || e.to === selection.id).map((e, i) => <li key={i}>{nodes.find(n => n.id === e.from)?.label} <span>— {e.label.toLowerCase()} →</span> {nodes.find(n => n.id === e.to)?.label}</li>)}
    </ul>}
  </section>;
}
