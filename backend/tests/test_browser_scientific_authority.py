"""Route/LocalObjectStore boundary tests with mocked SQL; NOT real PostgreSQL acceptance."""
import hashlib
import asyncio
import json
from types import SimpleNamespace
from contextlib import asynccontextmanager
from uuid import uuid4
from unittest.mock import AsyncMock
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from api.routes import scientific_records as records
from api.storage.local_adapter import LocalObjectStore
from api.auth.dependencies import get_active_organization

class SqlResult:
    def __init__(self, value=None): self.value = value
    def scalar(self): return self.value
    def mappings(self): return self
    def first(self): return self.value
    def all(self): return self.value or []

@pytest.mark.parametrize('field,value', [('projectId', 'wrong-project'), ('id', 'wrong-dataset'),
    ('datasetSha256', '0' * 64), ('technique', 'xps')])
def test_batch2_rejects_false_source_context(environment, field, value):
    state = environment
    state.payload['sourceContext'][field] = value
    response = state.client.post(f'/api/v1/datasets/{state.dataset}/processing-results', json=state.payload)
    assert response.status_code == 409
    assert state.inserts == []

@pytest.fixture
def environment(tmp_path, monkeypatch):
    org, user, project, dataset = (uuid4() for _ in range(4))
    context = SimpleNamespace(active_organization_id=org, active_user_id=user, active_role='owner')
    source = b'2theta,intensity\n10,1\n20,8\n'
    source_hash = hashlib.sha256(source).hexdigest()
    store = LocalObjectStore(tmp_path)
    async def write_source():
        async def chunks(): yield source
        staged = await store.stream_write('datasets/source', chunks(), len(source))
        await store.promote_staging(staged.staging_key, 'datasets/source')
    asyncio.run(write_source())
    state = SimpleNamespace(context=context, dataset=dataset, project=project, source_object_id=uuid4(), store=store, storage_path=tmp_path, row=None, inserts=[], denied=False, fail=False)
    async def execute(statement, parameters=None):
        sql = str(statement)
        if 'SELECT id FROM science.analysis_runs' in sql: return SqlResult(state.row['run_id'] if state.row else None)
        if 'SELECT r.id AS run_id' in sql: return SqlResult(state.row)
        if 'INSERT INTO science.analysis_runs' in sql:
            if state.fail: raise RuntimeError('Injected SQL failure')
            state.inserts.append(parameters)
        if 'INSERT INTO science.analysis_artifacts' in sql:
            run = state.inserts[-1]
            state.row = dict(run_id=run['id'],dataset_id=dataset,project_id=project,request_sha256=run['hash'],
                result_id=parameters['id'],object_key=parameters['key'],content_hash_sha256=parameters['hash'],size_bytes=parameters['size'],
                organization_id=org,submitted_by=user,technique='xrd',input_parameters=json.loads(run['parameters']),
                worker_version=run['version'],client_execution_id=run['execution'],run_status='completed',run_metadata=json.loads(run['metadata']),
                artifact_metadata=json.loads(parameters['metadata']),artifact_kind='stage_result',content_type='application/json',
                dataset_project_id=project,dataset_technique='xrd',source_object_id=state.source_object_id,source_sha256=source_hash)
        return SqlResult()
    session = SimpleNamespace(execute=execute)
    @asynccontextmanager
    async def uow(*args): yield session
    monkeypatch.setattr(records, 'UnitOfWork', uow)
    monkeypatch.setattr(records, 'get_object_store', lambda: store)
    async def dataset_read(*args):
        return None if state.denied else dict(id=dataset,project_id=project,technique='xrd',dataset_status='pending_validation')
    monkeypatch.setattr(records.DatasetRepository, 'get_dataset', dataset_read)
    monkeypatch.setattr(records.ProjectRepository, 'get_project', AsyncMock(return_value={'my_project_role':'lead'}))
    monkeypatch.setattr(records.DatasetObjectRepository, 'get_dataset_object', AsyncMock(return_value={
        'id': state.source_object_id, 'object_key': 'datasets/source', 'authoritative_sha256':source_hash,'byte_size':len(source)}))
    monkeypatch.setattr(records.ProjectService, 'append_audit_event', AsyncMock())
    app = FastAPI()
    app.include_router(records.router, prefix='/api/v1')
    app.dependency_overrides[get_active_organization] = lambda: context
    state.client = TestClient(app, raise_server_exceptions=False)
    state.payload = dict(clientExecutionId=str(uuid4()),sourceSha256=source_hash,executionKind='initial',parameters={'minProminence':1},
        features=[dict(id=f'peak-{i}',label=f'Peak {i}',position=10+i,intensity=i+1,prominence=1) for i in range(59)],
        outputPoints=[dict(x=10,y=1)],sourceContext={'fileName':'fixture.xy'})
    return state

def test_complete_result_and_idempotent_identity(environment):
    e = environment
    first = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload)
    assert first.status_code == 201
    result = first.json()
    assert result['featureCount'] == len(e.payload['features']) == len(result['features'])
    assert len(result['evidenceIds']) == result['featureCount']
    assert result['createdBy'] == str(e.context.active_user_id)
    second = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload)
    assert second.status_code == 201 and second.json()['resultId'] == result['resultId']
    assert len(e.inserts) == 1
    read = e.client.get(f"/api/v1/processing-results/{result['runId']}")
    assert read.status_code == 200 and read.json() == result
    e.payload['parameters']['minProminence'] = 2
    assert e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).status_code == 409

def test_cross_project_denial_and_reviewer_write_denial(environment):
    e = environment
    e.denied = True
    assert e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).status_code == 404
    assert e.client.get(f'/api/v1/datasets/{e.dataset}/source').status_code == 404
    e.denied = False
    e.context.active_role = 'viewer'
    records.ProjectRepository.get_project.return_value = {'my_project_role':'reviewer'}
    assert e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).status_code == 403

def test_source_mismatch_and_malformed_numbers_fail_closed(environment):
    e = environment
    e.payload['sourceSha256'] = '0'*64
    assert e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).status_code == 409
    e.payload['features'][0]['position'] = 'not-a-number'
    assert e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).status_code == 422

def test_sql_failure_is_not_acknowledged_as_saved(environment):
    e = environment
    e.fail = True
    assert e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).status_code == 500
    assert e.row is None

def test_result_request_size_limit(environment, monkeypatch):
    monkeypatch.setattr(records, 'MAX_RESULT_BYTES', 10)
    e = environment
    assert e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).status_code == 413

def test_checksum_corruption_is_not_served(environment):
    e = environment
    saved = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).json()
    e.row['content_hash_sha256'] = '0'*64
    assert e.client.get(f"/api/v1/processing-results/{saved['runId']}").status_code == 409

def test_authorized_source_bytes_and_storage_restart(environment, monkeypatch):
    e = environment
    original = e.client.get(f'/api/v1/datasets/{e.dataset}/source')
    assert original.status_code == 200
    assert hashlib.sha256(original.content).hexdigest() == e.payload['sourceSha256']
    assert original.headers['cache-control'] == 'no-store'
    saved = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload).json()
    # Fresh adapter instance over the same isolated disk; SQL remains a test double.
    replacement = LocalObjectStore(e.storage_path)
    monkeypatch.setattr(records, 'get_object_store', lambda: replacement)
    restored = e.client.get(f"/api/v1/processing-results/{saved['runId']}")
    assert restored.status_code == 200 and restored.json()['features'] == e.payload['features']

def test_anonymous_route_has_no_legacy_fallback():
    app = FastAPI()
    app.include_router(records.router,prefix='/api/v1')
    client = TestClient(app)
    assert client.get(f'/api/v1/datasets/{uuid4()}/processing-results').status_code == 401


def test_missing_source_is_explicit_unavailable_not_generic_success(environment, monkeypatch):
    e = environment
    class MissingStore:
        async def get_object(self, key):
            raise FileNotFoundError(key)
            yield b''
    monkeypatch.setattr(records, 'get_object_store', lambda: MissingStore())
    response = e.client.get(f'/api/v1/datasets/{e.dataset}/source')
    assert response.status_code == 409
    assert 'unavailable' in response.json()['detail']
