import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisFileIntake } from '../AnalysisFileIntake';
import { RawFileUpload } from '../RawFileUpload';
import { ingestScientificSource } from '../../../services/scientificSourceIntake';
import { saveAnalysisSession } from '../../../data/analysisSessions';

// Actual caller and lifecycle callbacks; native storage/retry is exercised in the browser.
const state = vi.hoisted(() => ({ context: null as any, server: false, refs: [] as any[], index: 0, navigate: vi.fn() }));
vi.mock('react', async original => ({ ...await original<any>(), useRef: (value: any) => {
  const i = state.index++; return state.refs[i] ?? (state.refs[i] = { current: value });
} }));
vi.mock('react-router-dom', () => ({ useNavigate: () => state.navigate }));
vi.mock('../../../contexts/ProjectContext', () => ({ useProjectContext: () => state.context }));
vi.mock('../../../services/api/scientificRecords', () => ({ usesServerScientificAuthority: () => state.server }));
vi.mock('../../../services/scientificSourceIntake', () => ({ ingestScientificSource: vi.fn() }));
vi.mock('../../../data/analysisSessions', () => ({ createAnalysisSession: vi.fn(() => ({ analysisId: 'session-1', processingLog: [] })), saveAnalysisSession: vi.fn(value => value) }));
vi.mock('../RawFileUpload', () => ({ RawFileUpload: () => null }));
vi.mock('../ProjectContextStatus', () => ({ ProjectContextStatus: () => null }));

const file = () => new File(['2theta,intensity\n10,1\n20,2\n'], 'synthetic.csv');
const run = (technique = 'XRD') => ({ id: 'source-exact', technique, parserExecution: { message: 'Synthetic local parse' } } as any);
const context = (id: string | null) => ({ selectedProjectId: id, selectedProject: id ? { id, title: 'Synthetic ' + id } : null });
function render() { state.index = 0; return AnalysisFileIntake({}).props.children[1]; }
beforeEach(() => {
  vi.clearAllMocks(); state.context = context(null); state.server = false; state.refs = [];
  vi.mocked(ingestScientificSource).mockImplementation(async source => ({ run: source, rawPoints: [], ingestResult: { ok: true } }));
  vi.mocked(saveAnalysisSession).mockImplementation(value => value);
});
afterEach(() => vi.restoreAllMocks());

describe('Analysis intake selected context closure', () => {
  it.each(['XRD', 'XPS', 'FTIR', 'Raman'])('completes standalone %s with one normalized null Project identity', async technique => {
    const upload = render(); expect(upload.type).toBe(RawFileUpload); expect(upload.props.projectId).toBeNull();
    const source = run(technique), bytes = file();
    await upload.props.onUploadSuccess(source, bytes);
    expect(ingestScientificSource).toHaveBeenCalledWith(source, bytes, null, undefined, undefined);
    const url = new URL(state.navigate.mock.calls[0][0], 'https://synthetic.invalid');
    expect(url.pathname).toBe('/workspace/' + technique.toLowerCase());
    expect(url.searchParams.get('upload')).toBe(source.id); expect(url.searchParams.has('project')).toBe(false);
  });
  it('uses the exact authorized Project for intake, session and navigation', async () => {
    state.server = true; state.context = context('project-a');
    const upload = render(), source = run(), bytes = file(); await upload.props.onUploadSuccess(source, bytes);
    expect(upload.props.projectId).toBe('project-a'); expect(ingestScientificSource).toHaveBeenCalledWith(source, bytes, 'project-a', undefined, undefined);
    expect(vi.mocked(saveAnalysisSession).mock.calls[0][0].projectId).toBe('project-a');
    expect(state.navigate.mock.calls[0][0]).toContain('project=project-a');
  });
  it.each([null, 'project-b'])('rejects a stale callback before intake when Project A changes to %s', async next => {
    state.context = context('project-a'); const upload = render(); state.context = context(next); render();
    await expect(upload.props.onUploadSuccess(run(), file())).rejects.toThrow('Intake context changed');
    expect(ingestScientificSource).not.toHaveBeenCalled(); expect(saveAnalysisSession).not.toHaveBeenCalled(); expect(state.navigate).not.toHaveBeenCalled();
  });
  it('rejects a genuine switch while canonical intake is pending without saving a foreign session', async () => {
    state.context = context('project-a'); const upload = render(); let finish: (value: any) => void;
    vi.mocked(ingestScientificSource).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = upload.props.onUploadSuccess(run(), file()); state.context = context('project-b'); render(); finish!({ run: run(), rawPoints: [], ingestResult: { ok: true } });
    await expect(pending).rejects.toThrow('Intake context changed'); expect(saveAnalysisSession).not.toHaveBeenCalled(); expect(state.navigate).not.toHaveBeenCalled();
  });
  it('rejects an already cancelled operation before canonical intake', async () => {
    const upload = render(), controller = new AbortController(); controller.abort();
    await expect(upload.props.onUploadSuccess(run(), file(), undefined, controller.signal)).rejects.toThrow('Intake context changed');
    expect(ingestScientificSource).not.toHaveBeenCalled(); expect(state.navigate).not.toHaveBeenCalled();
  });
  it('retains exact acknowledged source arguments for completion retry after session failure', async () => {
    const upload = render(), source = run(), bytes = file();
    vi.mocked(saveAnalysisSession).mockImplementationOnce(() => { throw new Error('Synthetic session write failure'); });
    await expect(upload.props.onUploadSuccess(source, bytes)).rejects.toThrow('Synthetic session write failure'); expect(state.navigate).not.toHaveBeenCalled();
    await upload.props.onUploadSuccess(source, bytes);
    expect(vi.mocked(ingestScientificSource).mock.calls.map(c => c.slice(0, 3))).toEqual([[source, bytes, null], [source, bytes, null]]);
    expect(state.navigate).toHaveBeenCalledTimes(1);
  });
  it('does not render a server upload action without a selected authorized Project', () => {
    state.server = true; expect(render().type).not.toBe(RawFileUpload); expect(ingestScientificSource).not.toHaveBeenCalled();
  });
});
