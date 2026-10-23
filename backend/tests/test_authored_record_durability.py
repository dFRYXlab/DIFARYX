"""Actual route/service authorization with repository/SQL doubles, not live RLS acceptance."""
from contextlib import asynccontextmanager
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from api.routes import authored_records as routes
from api.auth.dependencies import get_active_organization

@pytest.fixture
def environment(monkeypatch):
    org,user,other_user,project,other_project,dataset,run,result=(uuid4() for _ in range(8))
    state=SimpleNamespace(org=org,user=user,other_user=other_user,project=project,other_project=other_project,records={},fail=False,
      context=SimpleNamespace(active_organization_id=org,active_user_id=user,active_role='member'),read_only=False)
    now=datetime.now(timezone.utc)
    canonical=dict(authority='server',organizationId=str(org),projectId=str(project),datasetId=str(dataset),runId=str(run),resultId=str(result),
      featureCount=len(list(range(37))),sourceSha256='a'*64,createdAt=now.isoformat(),validationStatus='not_run')
    async def project_read(session, current_org, current_user, project_id):
        if current_org!=org or current_user==other_user or project_id!=project: return None
        return dict(owner_user_id=user if not state.read_only else other_user,my_project_role='reviewer' if state.read_only else 'lead')
    monkeypatch.setattr(routes.ProjectRepository,'get_project',project_read)
    async def result_read(session,current_org,run_id):
        return dict(project_id=project,dataset_id=dataset,result_id=result) if current_org==org and run_id==run else None
    monkeypatch.setattr(routes,'result_rows',result_read)
    monkeypatch.setattr(routes,'load_result',AsyncMock(return_value={**canonical,'features':[{} for _ in range(canonical['featureCount'])]}))
    monkeypatch.setattr(routes,'authorize_dataset',AsyncMock())
    monkeypatch.setattr(routes.ProjectService,'append_audit_event',AsyncMock())
    @asynccontextmanager
    async def uow(*args,**kwargs): yield SimpleNamespace(execute=AsyncMock())
    monkeypatch.setattr(routes,'UnitOfWork',uow)
    async def find(session,current_org,current_project,kind,client):
        return next((deepcopy(row) for row in state.records.values() if row['organization_id']==current_org and row['project_id']==current_project
          and row['record_type']==kind and row['client_record_id']==client),None)
    async def read(session,current_org,record_id):
        row=state.records.get(record_id)
        return deepcopy(row) if row and row['organization_id']==current_org else None
    async def list_records(session,current_org,kind,current_project,after,limit):
        # Simulated RLS repository; direct READ/UPDATE still exercise the route's project guard.
        if state.context.active_user_id==other_user: return []
        return sorted([deepcopy(row) for row in state.records.values() if row['organization_id']==current_org
          and (not kind or row['record_type']==kind) and (not current_project or row['project_id']==current_project)
          and (not after or row['id']>after)],key=lambda row:row['id'])[:limit]
    async def insert(session,values):
        if state.fail: raise RuntimeError('Injected database failure')
        row=dict(id=values['id'],organization_id=values['org'],project_id=values['project'],record_type=values['kind'],client_record_id=values['client'],
          creator_id=values['user'],title=values['title'],payload=deepcopy(values['payload']),source_refs=values['refs'],linked_record_id=values['linked'],
          version=1,created_at=now,updated_at=now)
        state.records[row['id']]=deepcopy(row)
        return row
    async def update(session,current_org,record_id,version,title,payload):
        if state.fail: raise RuntimeError('Injected database failure')
        row=state.records.get(record_id)
        if not row or row['organization_id']!=current_org or row['version']!=version: return None
        row.update(title=title,payload=deepcopy(payload),version=version+1,updated_at=datetime.now(timezone.utc))
        return deepcopy(row)
    for name,function in [('find',find),('read',read),('list',list_records),('insert',insert),('update',update)]:
        monkeypatch.setattr(routes.Repo,name,function)
    app=FastAPI(); app.include_router(routes.router,prefix='/api/v1')
    app.dependency_overrides[get_active_organization]=lambda:state.context
    state.client=TestClient(app,raise_server_exceptions=False)
    state.ref=canonical
    def payload(kind,client_id=None):
        client_id=client_id or f'{kind}-acceptance'
        content=dict(projectId=str(project),canonicalResult=canonical,id=client_id,title=f'{kind} title',sections=[dict(heading='Authored note',lines=['Preserve limitations'])])
        if kind=='investigation':
            content=dict(projectId=str(project),investigationId=client_id,datasetId=str(dataset),binding=dict(
              submitted=dict(projectId=str(project),datasetId=str(dataset)),session=dict(runId=client_id,executionState='COMPLETED'),
              source=dict(projectId=str(project),datasetId=str(dataset),canonicalResult=canonical,dataPoints=[],detectedFeatures=[])))
        return dict(recordType=kind,clientRecordId=client_id,title=f'{kind} title',payload=content,
          sourceRefs=[{key:canonical[key] for key in ('datasetId','runId','resultId','featureCount')}])
    state.body=payload
    return state

@pytest.mark.parametrize('kind',['investigation','notebook','report'])
def test_create_restore_complete_reference_and_account_denial(environment,kind):
    e=environment; body=e.body(kind)
    path=f'/api/v1/projects/{e.project}/authored-records'
    saved=e.client.post(path,json=body)
    assert saved.status_code==200
    row=saved.json(); identifier=row['recordId']
    assert row['creatorId']==str(e.user) and row['sourceRefs']==[e.ref]
    assert row['sourceRefs'][0]['featureCount']==e.ref['featureCount']
    assert e.client.get(f'/api/v1/authored-records/{identifier}').json()==row
    assert e.client.get('/api/v1/authored-records').json()['items']==[row]
    assert e.client.post(path,json=body).json()['recordId']==identifier
    assert len(e.records)==1
    e.context.active_user_id=e.other_user
    assert e.client.get('/api/v1/authored-records').json()['items']==[]
    assert e.client.get(f'/api/v1/authored-records/{identifier}').status_code==404
    body['title']='B edit'; body['expectedVersion']=1
    assert e.client.post(path,json=body).status_code==404

def test_reviewer_reads_but_cannot_create_or_update(environment):
    e=environment; body=e.body('notebook'); path=f'/api/v1/projects/{e.project}/authored-records'
    saved=e.client.post(path,json=body).json(); e.read_only=True
    assert e.client.get(f'/api/v1/authored-records/{saved["recordId"]}').status_code==200
    assert e.client.post(path,json=body).status_code==403

def test_cross_project_and_forged_count_are_rejected(environment):
    e=environment; body=e.body('notebook'); path=f'/api/v1/projects/{e.project}/authored-records'
    body['sourceRefs'][0]['featureCount']+=1
    assert e.client.post(path,json=body).status_code==409
    body=e.body('report'); body['sourceRefs'][0]['resultId']=str(uuid4())
    assert e.client.post(path,json=body).status_code==404
    body=e.body('notebook'); body['payload']['projectId']=str(e.other_project)
    assert e.client.post(path,json=body).status_code==422

@pytest.mark.parametrize('kind',['notebook','report'])
def test_versions_conflicts_and_failed_edit_preserve_server_state(environment,kind):
    e=environment; body=e.body(kind); path=f'/api/v1/projects/{e.project}/authored-records'
    saved=e.client.post(path,json=body).json()
    body['payload']['sections'][0]['lines']=['Edited note']; body['expectedVersion']=1
    edited=e.client.post(path,json=body)
    assert edited.status_code==200 and edited.json()['version']==2
    body['payload']['sections'][0]['lines']=['Conflicting note']
    assert e.client.post(path,json=body).status_code==409
    body['expectedVersion']=2; e.fail=True
    failed=e.client.post(path,json=body)
    assert failed.status_code==503 and 'Injected database failure' not in failed.text
    restored=e.client.get(f'/api/v1/authored-records/{saved["recordId"]}').json()
    assert restored['version']==2 and restored['payload']['sections'][0]['lines']==['Edited note']

def test_link_requires_same_project_canonical_source(environment):
    e=environment; path=f'/api/v1/projects/{e.project}/authored-records'
    agent=e.body('investigation'); e.client.post(path,json=agent)
    notebook=e.body('notebook'); notebook['payload']['agentInvestigationId']=agent['clientRecordId']
    assert e.client.post(path,json=notebook).status_code==422
    notebook['linkedClientRecordId']=agent['clientRecordId']
    saved=e.client.post(path,json=notebook)
    assert saved.status_code==200 and saved.json()['linkedRecordId']
    report=e.body('report'); report['payload']['notebookEntryId']=notebook['clientRecordId']
    assert e.client.post(path,json=report).status_code==422
    report['linkedClientRecordId']=notebook['clientRecordId']
    assert e.client.post(path,json=report).status_code==200
    report=e.body('report','missing-link'); report['linkedClientRecordId']='nonexistent'
    assert e.client.post(path,json=report).status_code==409

def test_authorized_project_cannot_import_another_project_result(environment,monkeypatch):
    e=environment
    monkeypatch.setattr(routes,'result_rows',AsyncMock(return_value=dict(project_id=e.other_project,
      dataset_id=__import__('uuid').UUID(e.ref['datasetId']),result_id=__import__('uuid').UUID(e.ref['resultId']))))
    assert e.client.post(f'/api/v1/projects/{e.project}/authored-records',json=e.body('notebook')).status_code==404
    assert not e.records

def test_bounds_and_malformed_contract_fail_closed(environment):
    e=environment; path=f'/api/v1/projects/{e.project}/authored-records'
    assert e.client.post(path,content=b'x'*(routes.MAX_AUTHORED_BYTES+1)).status_code==413
    assert e.client.post(path,content=b'not-json').status_code==422
    assert e.client.get('/api/v1/authored-records?limit=101').status_code==422

def test_investigation_arrays_and_mutation_are_rejected(environment):
    e=environment; path=f'/api/v1/projects/{e.project}/authored-records'; body=e.body('investigation')
    e.client.post(path,json=body)
    body['title']='Changed immutable investigation'
    assert e.client.post(path,json=body).status_code==409
    body=e.body('investigation','new'); body['payload']['binding']['source']['detectedFeatures']=[{'position':1}]
    assert e.client.post(path,json=body).status_code==422

def test_anonymous_has_no_local_or_legacy_fallback():
    app=FastAPI(); app.include_router(routes.router,prefix='/api/v1'); client=TestClient(app)
    assert client.get('/api/v1/authored-records').status_code==401
    assert client.get(f'/api/v1/authored-records/{uuid4()}').status_code==401
    assert client.post(f'/api/v1/projects/{uuid4()}/authored-records',json={}).status_code==401

def test_authored_transaction_errors_do_not_log_payload(environment,caplog):
    import asyncio
    from api.db.uow import UnitOfWork
    e=environment
    transaction=UnitOfWork(e.org,e.user,redact_errors=True)
    transaction.session=SimpleNamespace(commit=AsyncMock(side_effect=RuntimeError('Confidential authored payload')),
      rollback=AsyncMock(),close=AsyncMock())
    with pytest.raises(RuntimeError): asyncio.run(transaction.__aexit__(None,None,None))
    assert 'RuntimeError' in caplog.text and 'Confidential authored payload' not in caplog.text
