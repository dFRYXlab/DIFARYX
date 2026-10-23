"""Real route orchestration with transactional repository doubles; not real RLS."""
from contextlib import asynccontextmanager
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from api.routes import experiments as routes
from api.routes import authored_records
from api.auth.dependencies import get_active_organization


@pytest.fixture
def env(monkeypatch):
    org,user,other,project,dataset=(uuid4() for _ in range(5))
    state=SimpleNamespace(org=org,user=user,other=other,project=project,dataset=dataset,records={},fail=False,commit_fail=False,read_only=False,
      context=SimpleNamespace(active_organization_id=org,active_user_id=user,active_role='member'))
    async def project_read(session,current_org,current_user,current_project):
        if current_org!=org or current_user==other or current_project!=project: return None
        return dict(owner_user_id=other if state.read_only else user,my_project_role='reviewer' if state.read_only else 'lead')
    monkeypatch.setattr(authored_records.ProjectRepository,'get_project',project_read)
    @asynccontextmanager
    async def uow(*args,**kwargs):
        before=deepcopy(state.records)
        try:
            yield SimpleNamespace(execute=AsyncMock())
            if state.commit_fail: raise RuntimeError('Confidential commit failure')
        except BaseException:
            state.records=before
            raise
    monkeypatch.setattr(routes,'UnitOfWork',uow)
    async def find(session,current_org,current_project,key):
        return next((deepcopy(row) for row in state.records.values() if row['organization_id']==current_org
          and row['project_id']==current_project and row['create_key']==key),None)
    async def read(session,current_org,current_project,identifier):
        row=state.records.get(identifier)
        return deepcopy(row) if row and row['organization_id']==current_org and row['project_id']==current_project else None
    async def listing(session,current_org,current_project,after,limit):
        return [deepcopy(row) for row in state.records.values() if row['organization_id']==current_org and row['project_id']==current_project][:limit]
    async def insert(session,v):
        if state.fail: raise RuntimeError('Confidential storage failure')
        now=datetime.now(timezone.utc)
        row=dict(id=uuid4(),organization_id=v['org'],project_id=v['project'],creator_id=v['user'],updated_by=v['user'],create_key=v['key'],create_digest=v['digest'],
          metadata=v['metadata'],conditions=v['conditions'],dataset_id=v['dataset'],source_sha256=v['hash'],revision=1,conditions_revision=1,
          confirmed_revision=v['confirmed'],confirmed_by=v['actor'],confirmed_at=v['at'],created_at=now,updated_at=now)
        state.records[row['id']]=deepcopy(row);return row
    async def update(session,v):
        if state.fail: raise RuntimeError('Confidential storage failure')
        row=state.records.get(v['id'])
        if not row or row['revision']!=v['expected']: return None
        row.update(metadata=v['metadata'],conditions=v['conditions'],dataset_id=v['dataset'],source_sha256=v['hash'],revision=row['revision']+1,
          conditions_revision=v['condition_revision'],confirmed_revision=v['confirmed'],confirmed_by=v['actor'],confirmed_at=v['at'],updated_by=v['user'])
        return deepcopy(row)
    for name,fn in [('find',find),('read',read),('list',listing),('insert',insert),('update',update)]: monkeypatch.setattr(routes.Repo,name,fn)
    monkeypatch.setattr(routes.ProjectService,'append_audit_event',AsyncMock())
    async def source(session,context,identifier):
        if identifier!=dataset: raise routes.HTTPException(404,'Dataset not found')
        return dict(id=dataset,project_id=project,technique='xrd')
    monkeypatch.setattr(routes,'authorize_dataset',source)
    monkeypatch.setattr(routes,'original_object',AsyncMock(return_value=dict(object_key='memory-source',authoritative_sha256='a'*64,byte_size=3)))
    monkeypatch.setattr(routes,'read_object',AsyncMock(return_value=b'1,2'))
    monkeypatch.setattr(routes,'get_object_store',lambda:None)
    app=FastAPI();app.include_router(routes.router,prefix='/api/v1');app.dependency_overrides[get_active_organization]=lambda:state.context
    state.client=TestClient(app,raise_server_exceptions=False);state.path=f'/api/v1/projects/{project}/experiments'
    state.body=dict(createKey=str(uuid4()),metadata=dict(title='Experiment first',technique='XRD'),conditions=dict(userConfirmed=True))
    return state


def test_source_free_create_reopen_discovery_idempotency_and_no_source(env):
    e=env; saved=e.client.post(e.path,json=e.body)
    assert saved.status_code==200
    record=saved.json();assert record['datasetId'] is None and record['sourceSha256'] is None
    assert record['creatorId']==str(e.user) and record['revision']==1 and record['confirmedRevision']==1
    assert e.client.get(e.path+'/'+record['experimentId']).json()==record
    assert e.client.get(e.path).json()['items']==[record]
    assert e.client.get(e.path+'?create_key='+e.body['createKey']).json()['items']==[record]
    assert e.client.post(e.path,json=e.body).json()==record and len(e.records)==1
    routes.read_object.assert_not_awaited()
    e.body['metadata']['title']='Different';assert e.client.post(e.path,json=e.body).status_code==409


def test_edit_invalidates_review_preserves_identity_and_conflicts(env):
    e=env; record=e.client.post(e.path,json=e.body).json();identifier=record['experimentId']
    body={key:value for key,value in e.body.items() if key!='createKey'};body['expectedRevision']=1
    body['conditions']['measurementConditions']={'instrument':'Real supplied context'}
    edited=e.client.patch(e.path+'/'+identifier,json=body)
    assert edited.status_code==200
    record=edited.json();assert record['experimentId']==identifier and record['revision']==2 and record['conditionsRevision']==2
    assert not record['conditions']['userConfirmed'] and record['confirmedRevision'] is None
    assert e.client.patch(e.path+'/'+identifier,json=body).status_code==409
    body['expectedRevision']=2
    confirmed=e.client.patch(e.path+'/'+identifier,json=body).json()
    assert confirmed['confirmedRevision']==2 and confirmed['revision']==3


def test_attach_same_experiment_preserves_conditions_and_verifies_source(env):
    e=env; record=e.client.post(e.path,json=e.body).json();body={key:value for key,value in e.body.items() if key!='createKey'}
    body.update(expectedRevision=1,datasetId=str(e.dataset),sourceSha256='a'*64)
    saved=e.client.patch(e.path+'/'+record['experimentId'],json=body).json()
    assert saved['experimentId']==record['experimentId'] and saved['datasetId']==str(e.dataset)
    assert saved['conditionsRevision']==1 and saved['confirmedRevision']==1
    routes.read_object.assert_awaited_once()
    body['expectedRevision']=2;body['sourceSha256']='b'*64
    assert e.client.patch(e.path+'/'+record['experimentId'],json=body).status_code==409
    assert e.client.get(e.path+'/'+record['experimentId']).json()==saved


def test_create_with_genuine_dataset_uses_same_authorized_contract(env):
    e=env;e.body.update(datasetId=str(e.dataset),sourceSha256='a'*64)
    reply=e.client.post(e.path,json=e.body);assert reply.status_code==200
    saved=reply.json();assert saved['datasetId']==str(e.dataset) and saved['sourceSha256']=='a'*64
    routes.read_object.assert_awaited_once()
    assert len(e.records)==1 and saved['revision']==1


def test_add_later_does_not_detach_an_existing_source(env):
    e=env;e.body.update(datasetId=str(e.dataset),sourceSha256='a'*64)
    saved=e.client.post(e.path,json=e.body).json()
    update={key:value for key,value in e.body.items() if key!='createKey'}
    update.update(expectedRevision=1,datasetId=None,sourceSha256=None)
    assert e.client.patch(e.path+'/'+saved['experimentId'],json=update).status_code==409
    assert e.client.get(e.path+'/'+saved['experimentId']).json()==saved


@pytest.mark.parametrize('failure',['fail','commit_fail'])
def test_failed_save_does_not_acknowledge_or_leave_partial_record(env,failure):
    e=env;setattr(e,failure,True)
    reply=e.client.post(e.path,json=e.body);assert reply.status_code==503 and 'Confidential' not in reply.text and not e.records
    setattr(e,failure,False);assert e.client.post(e.path,json=e.body).status_code==200


def test_account_project_organization_and_read_only_isolation(env):
    e=env;record=e.client.post(e.path,json=e.body).json();path=e.path+'/'+record['experimentId']
    e.read_only=True;assert e.client.get(path).status_code==200 and e.client.post(e.path,json=e.body).status_code==403
    e.read_only=False;e.context.active_user_id=e.other
    assert e.client.get(path).status_code==404 and e.client.get(e.path).status_code==404 and e.client.post(e.path,json=e.body).status_code==404
    e.context.active_user_id=e.user;e.context.active_organization_id=uuid4()
    assert e.client.get(path).status_code==404
    e.context.active_organization_id=e.org
    assert e.client.get(f'/api/v1/projects/{uuid4()}/experiments/{record["experimentId"]}').status_code==404


def test_foreign_missing_and_wrong_technique_dataset(env,monkeypatch):
    e=env;e.body.update(datasetId=str(uuid4()))
    assert e.client.post(e.path,json=e.body).status_code==404
    async def foreign(*args): return dict(project_id=uuid4(),technique='xrd')
    monkeypatch.setattr(routes,'authorize_dataset',foreign);e.body['datasetId']=str(e.dataset)
    assert e.client.post(e.path,json=e.body).status_code==404
    async def wrong(*args): return dict(project_id=e.project,technique='xps')
    monkeypatch.setattr(routes,'authorize_dataset',wrong)
    assert e.client.post(e.path,json=e.body).status_code==409 and not e.records


def test_invalid_corrupt_and_missing_records_fail_closed(env):
    e=env;assert e.client.post(e.path,content=b'not-json').status_code==422
    assert e.client.post(e.path,content=b'x'*(routes.MAX_BYTES+1)).status_code==413
    assert e.client.get(e.path+'?limit=101').status_code==422
    assert e.client.get(e.path+'/'+str(uuid4())).status_code==404
    e.body['metadata']['title']=' ';assert e.client.post(e.path,json=e.body).status_code==422
    e.body['metadata']['title']='Valid';record=e.client.post(e.path,json=e.body).json()
    next(iter(e.records.values()))['conditions']={'userConfirmed':'invalid'}
    assert e.client.get(e.path+'/'+record['experimentId']).status_code==503
