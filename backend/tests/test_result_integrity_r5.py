"""R5 integrity boundaries on disposable stores and mocked SQL, never live rows."""
import hashlib,json
import pytest
from test_browser_scientific_authority import environment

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


