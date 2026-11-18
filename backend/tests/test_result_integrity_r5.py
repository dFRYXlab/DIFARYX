"""R5 integrity boundaries on disposable stores and mocked SQL, never live rows."""
import hashlib,json
import asyncio
from copy import deepcopy
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import pytest
from test_browser_scientific_authority import SqlResult, environment, records

def saved(environment):
    e=environment
    response=e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload)
    assert response.status_code==201
    return e,response.json()

def replace_disposable_object(e,value):
    data=value if isinstance(value,bytes) else json.dumps(value,separators=(',',':')).encode()
    path=e.store._final_path(e.row['object_key'])
    path.write_bytes(data)
    e.row['content_hash_sha256']=hashlib.sha256(data).hexdigest()
    e.row['size_bytes']=len(data)

@pytest.mark.parametrize('field,value',[
    ('organizationId','00000000-0000-4000-8000-000000000001'),
    ('projectId','00000000-0000-4000-8000-000000000001'),
    ('datasetId','00000000-0000-4000-8000-000000000001'),
    ('runId','00000000-0000-4000-8000-000000000001'),
    ('resultId','00000000-0000-4000-8000-000000000001'),
    ('sourceSha256','0'*64),('featureCount',1),('validationStatus','passed'),
    ('parameters',{'fabricated':True}),('outputPoints',[{'x':'invalid','y':1}]),
])
def test_stored_result_provenance_and_shape_fail_closed(environment,field,value):
    e,p=saved(environment);p[field]=value;replace_disposable_object(e,p)
    response=e.client.get(f"/api/v1/processing-results/{e.row['run_id']}")
    assert response.status_code==409,response.text

@pytest.mark.parametrize('value',[b'{',{},[]])
def test_malformed_or_missing_result_contract_is_truthful(environment,value):
    e,p=saved(environment);replace_disposable_object(e,value)
    response=e.client.get(f"/api/v1/processing-results/{e.row['run_id']}")
    assert response.status_code==409,response.text

def test_recorded_size_mismatch_is_not_valid_integrity(environment):
    e,p=saved(environment);e.row['size_bytes']+=1
    response=e.client.get(f"/api/v1/processing-results/{e.row['run_id']}")
    assert response.status_code==409

def test_missing_result_object_fails_closed_without_replacement(environment):
    e,p=saved(environment)
    e.store._final_path(e.row['object_key']).unlink()  # Disposable test store only.
    response=e.client.get(f"/api/v1/processing-results/{e.row['run_id']}")
    assert response.status_code==409 and 'unavailable' in response.text

def test_missing_original_bytes_cannot_acknowledge_processing(environment):
    e=environment
    e.store._final_path('datasets/source').unlink()  # Disposable test store only.
    response=e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results',json=e.payload)
    assert response.status_code==409 and e.row is None and not e.inserts

def test_valid_json_changed_output_cannot_match_the_original_execution(environment):
    e,p=saved(environment);p['outputPoints'][0]['y']=12345;replace_disposable_object(e,p)
    assert e.client.get(f"/api/v1/processing-results/{e.row['run_id']}").status_code==409

def test_artifact_metadata_cannot_disagree_with_the_canonical_run(environment):
    e,p=saved(environment);e.row['artifact_metadata']={'validationStatus':'passed'}
    assert e.client.get(f"/api/v1/processing-results/{e.row['run_id']}").status_code==409

@pytest.mark.parametrize('metadata',[None,[],1])
def test_invalid_artifact_metadata_shape_is_explicitly_unavailable(environment,metadata):
    e,p=saved(environment);e.row['artifact_metadata']=metadata
    assert e.client.get(f"/api/v1/processing-results/{e.row['run_id']}").status_code==409


@pytest.fixture
def multiple_runs(environment, monkeypatch):
    """Extend the shared SQL double with exact, organization-scoped identities."""
    e = environment

    async def existing_session():
        async with records.UnitOfWork() as session:
            return session

    session = asyncio.run(existing_session())
    original_execute = session.execute
    e.run_rows = {}
    e.execution_ids = {}
    e.lookups = []

    async def execute(statement, parameters=None):
        sql = str(statement)
        if 'SELECT id FROM science.analysis_runs' in sql:
            assert 'organization_id=:org' in sql
            assert 'client_execution_id=:execution' in sql
            key = (parameters['org'], parameters['execution'])
            return SqlResult(e.execution_ids.get(key))
        if 'SELECT r.id AS run_id' in sql:
            assert 'r.organization_id=:org AND r.id=:id' in sql
            e.lookups.append((parameters['org'], parameters['id']))
            row = e.run_rows.get(parameters['id'])
            if row is None or row['organization_id'] != parameters['org']:
                return SqlResult()
            return SqlResult(row)
        result = await original_execute(statement, parameters)
        if 'INSERT INTO science.analysis_artifacts' in sql:
            row = e.row
            e.run_rows[row['run_id']] = row
            e.execution_ids[(row['organization_id'], row['client_execution_id'])] = row['run_id']
        return result

    monkeypatch.setattr(session, 'execute', execute)
    monkeypatch.setattr(e.store, 'stream_write', AsyncMock(wraps=e.store.stream_write))
    monkeypatch.setattr(e.store, 'promote_staging', AsyncMock(wraps=e.store.promote_staging))
    e.persist_audit = records.ProjectService.append_audit_event
    return e


def save_two_runs(e):
    """Keep two distinct parameter trials over the same immutable source."""
    e.payload['runnerVersion'] = 'pilot-fixture/1'
    earlier_payload = deepcopy(e.payload)
    _, earlier = saved(e)
    e.payload['clientExecutionId'] = str(uuid4())
    e.payload['executionKind'] = 'parameter_change'
    e.payload['parameters'] = {'minProminence': 2}
    e.payload['features'] = [dict(id='later-feature', label='Later feature', position=20, intensity=8)]
    e.payload['outputPoints'] = [dict(x=20, y=8)]
    _, later = saved(e)
    assert earlier['runId'] != later['runId']
    assert earlier['resultId'] != later['resultId']
    assert len(e.run_rows) == len(e.inserts) == 2
    assert e.store.stream_write.await_count == e.store.promote_staging.await_count == 2
    assert e.persist_audit.await_count == 2
    return earlier_payload, earlier, later


def persisted_state(e):
    """Snapshot records, artifact bytes and write counts, excluding read activity."""
    objects = {
        str(path.relative_to(e.storage_path)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in e.storage_path.rglob('*') if path.is_file()
    }
    return (
        deepcopy(e.run_rows), deepcopy(e.execution_ids), deepcopy(e.inserts), objects,
        e.store.stream_write.await_count, e.store.promote_staging.await_count,
        e.persist_audit.await_count,
    )


def test_exact_earlier_run_and_unknown_identity_never_select_latest(multiple_runs):
    e = multiple_runs
    payload, earlier, later = save_two_runs(e)
    before = persisted_state(e)
    response = e.client.get(f"/api/v1/processing-results/{earlier['runId']}")
    assert response.status_code == 200
    assert response.json() == earlier
    assert earlier['sourceSha256'] == payload['sourceSha256']
    assert earlier['parameters'] == payload['parameters']
    assert earlier['outputPoints'] == payload['outputPoints']
    assert earlier['features'] == payload['features']
    assert earlier['evidenceIds'] == [
        f"{earlier['runId']}:feature:{i}" for i in range(len(payload['features']))
    ]
    assert earlier['datasetId'] == str(e.dataset)
    assert earlier['organizationId'] == str(e.context.active_organization_id)
    assert earlier['createdBy'] == str(e.context.active_user_id)
    unknown = uuid4()
    missing = e.client.get(f'/api/v1/processing-results/{unknown}')
    assert missing.status_code == 404
    assert missing.json() == {'detail': 'Result not found'}
    assert e.lookups[-1] == (e.context.active_organization_id, unknown)
    assert e.client.get(f"/api/v1/processing-results/{later['runId']}").json() == later
    assert persisted_state(e) == before


def test_identical_earlier_execution_replays_original_receipt_without_writes(multiple_runs):
    e = multiple_runs
    payload, earlier, _ = save_two_runs(e)
    before = persisted_state(e)
    replay = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results', json=payload)
    assert replay.status_code == 201
    assert replay.json() == earlier
    assert e.lookups[-1] == (e.context.active_organization_id, UUID(earlier['runId']))
    assert persisted_state(e) == before


@pytest.mark.parametrize('field, value', [
    ('parameters', {'minProminence': 999}),
    ('outputPoints', [{'x': 10, 'y': 999}]),
])
def test_conflicting_earlier_execution_preserves_both_runs(multiple_runs, field, value):
    e = multiple_runs
    payload, earlier, later = save_two_runs(e)
    payload[field] = value
    before = persisted_state(e)
    response = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results', json=payload)
    assert response.status_code == 409
    assert response.json()['detail']['errorCode'] == 'CONFLICT'
    assert persisted_state(e) == before
    for receipt in (earlier, later):
        assert e.client.get(f"/api/v1/processing-results/{receipt['runId']}").json() == receipt


@pytest.mark.parametrize('denial', ['organization', 'dataset', 'project'])
def test_exact_lookup_denial_exposes_no_saved_result(multiple_runs, denial):
    e = multiple_runs
    _, earlier, _ = save_two_runs(e)
    before = persisted_state(e)
    if denial == 'organization':
        e.context.active_organization_id = uuid4()
    elif denial == 'dataset':
        e.denied = True
    else:
        records.ProjectRepository.get_project.return_value = None
    response = e.client.get(f"/api/v1/processing-results/{earlier['runId']}")
    assert response.status_code == 404
    assert set(response.json()) == {'detail'}
    assert 'features' not in response.text and earlier['resultId'] not in response.text
    assert persisted_state(e) == before


@pytest.mark.parametrize('denial, status', [('dataset', 404), ('project', 404), ('reviewer', 403)])
def test_denied_save_never_creates_records_or_artifacts(multiple_runs, denial, status):
    e = multiple_runs
    save_two_runs(e)
    e.payload['clientExecutionId'] = str(uuid4())
    before = persisted_state(e)
    if denial == 'dataset':
        e.denied = True
    elif denial == 'project':
        records.ProjectRepository.get_project.return_value = None
    else:
        e.context.active_role = 'viewer'
        records.ProjectRepository.get_project.return_value = {'my_project_role': 'reviewer'}
    response = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results', json=e.payload)
    assert response.status_code == status
    assert response.json()['detail']['errorCode'] in ('RESOURCE_NOT_FOUND', 'ACCESS_DENIED')
    assert 'features' not in response.text and 'evidenceIds' not in response.text
    assert persisted_state(e) == before


def test_source_digest_mismatch_preserves_existing_results(multiple_runs):
    e = multiple_runs
    _, earlier, later = save_two_runs(e)
    before = persisted_state(e)
    e.payload['clientExecutionId'] = str(uuid4())
    e.payload['sourceSha256'] = '0' * 64
    response = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results', json=e.payload)
    assert response.status_code == 409
    assert response.json()['detail']['errorCode'] == 'CONFLICT'
    assert persisted_state(e) == before
    for receipt in (earlier, later):
        assert e.client.get(f"/api/v1/processing-results/{receipt['runId']}").json() == receipt


@pytest.mark.parametrize('damage', ['missing', 'checksum', 'provenance'])
def test_damaged_earlier_result_never_falls_back_to_later_run(multiple_runs, damage):
    e = multiple_runs
    payload, earlier, later = save_two_runs(e)
    e.row = e.run_rows[UUID(earlier['runId'])]
    path = e.store._final_path(e.row['object_key'])
    if damage == 'missing':
        path.unlink()  # Only this fixture's disposable object.
    elif damage == 'checksum':
        path.write_bytes(b'tampered')
    else:
        altered = deepcopy(earlier)
        altered['parameters'] = {'fabricated': True}
        replace_disposable_object(e, altered)
    before = persisted_state(e)
    response = e.client.get(f"/api/v1/processing-results/{earlier['runId']}")
    assert response.status_code == 409
    assert 'features' not in response.text and later['resultId'] not in response.text
    replay = e.client.post(f'/api/v1/datasets/{e.dataset}/processing-results', json=payload)
    assert replay.status_code == 409
    assert persisted_state(e) == before
    healthy = e.client.get(f"/api/v1/processing-results/{later['runId']}")
    assert healthy.status_code == 200 and healthy.json() == later
