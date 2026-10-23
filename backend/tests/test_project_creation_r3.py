"""R3 service transactions with ephemeral repository doubles, never the reference DB."""
from contextlib import asynccontextmanager
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock
import asyncio
from functools import wraps
import pytest
from api.services import project_service as module
from api.models.project import ProjectCreateRequest
from api.errors import DIFARYXException


@pytest.fixture
def store(monkeypatch):
    state=SimpleNamespace(rows={},members=0,audits=0,fail=False,commit_fail=False)
    @asynccontextmanager
    async def uow(**kwargs):
        before=deepcopy((state.rows,state.members,state.audits))
        try:
            yield SimpleNamespace(execute=AsyncMock())
            if state.commit_fail: raise RuntimeError('Commit failed')
        except BaseException:
            state.rows,state.members,state.audits=before
            raise
    async def find(session,org,user,key): return deepcopy(state.rows.get((org,user,key)))
    async def insert(**v):
        if state.fail: raise RuntimeError('Store unavailable')
        now=datetime.now(timezone.utc)
        row=dict(id=uuid4(),organization_id=v['organization_id'],owner_user_id=v['owner_user_id'],
                 title=v['title'],description=v['description'],created_at=now,updated_at=now,
                 is_archived=False,create_digest=v['create_digest'])
        state.rows[(v['organization_id'],v['owner_user_id'],v['create_key'])]=row
        return row
    async def member(**kwargs): state.members+=1
    async def audit(**kwargs): state.audits+=1
    monkeypatch.setattr(module,'UnitOfWork',uow)
    monkeypatch.setattr(module.ProjectRepository,'find_created_project',find)
    monkeypatch.setattr(module.ProjectRepository,'create_project',insert)
    monkeypatch.setattr(module.ProjectRepository,'create_project_membership',member)
    monkeypatch.setattr(module.ProjectService,'append_audit_event',audit)
    return state


async def create(org,user,key,title='Real project',role='member'):
    return await module.ProjectService.create_project(org,user,role,ProjectCreateRequest(title=title,createKey=key))


def async_test(fn):
    @wraps(fn)
    def run(*args, **kwargs): return asyncio.run(fn(*args, **kwargs))
    return run


@async_test
async def test_acknowledgement_retry_does_not_duplicate_project_membership_or_audit(store):
    org,user,key=uuid4(),uuid4(),uuid4()
    first=await create(org,user,key); second=await create(org,user,key)
    assert first.id==second.id and first.owner_user_id==user and first.organization_id==org
    assert len(store.rows)==store.members==store.audits==1


@async_test
async def test_key_is_scoped_to_owner_and_organization(store):
    org,user,key=uuid4(),uuid4(),uuid4()
    a=await create(org,user,key);b=await create(uuid4(),user,key);c=await create(org,uuid4(),key)
    assert len({a.id,b.id,c.id})==3


@async_test
async def test_same_key_changed_payload_conflicts(store):
    org,user,key=uuid4(),uuid4(),uuid4();await create(org,user,key)
    with pytest.raises(DIFARYXException) as conflict: await create(org,user,key,'Changed')
    assert conflict.value.status_code==409 and len(store.rows)==1


@pytest.mark.parametrize('fault',['fail','commit_fail'])
@async_test
async def test_failure_rolls_back_and_same_identity_retries(store,fault):
    org,user,key=uuid4(),uuid4(),uuid4();setattr(store,fault,True)
    with pytest.raises(RuntimeError): await create(org,user,key)
    assert not store.rows and store.members==store.audits==0
    setattr(store,fault,False);await create(org,user,key)
    assert len(store.rows)==store.members==store.audits==1


@async_test
async def test_read_only_role_cannot_create(store):
    with pytest.raises(DIFARYXException): await create(uuid4(),uuid4(),uuid4(),role='viewer')
    assert not store.rows


@pytest.mark.parametrize('title',['','   ','\x00bad'])
def test_invalid_title_cannot_be_created(title):
    with pytest.raises(ValueError): ProjectCreateRequest(title=title,createKey=uuid4())


@pytest.mark.parametrize('head',['0021','0022'])
@async_test
async def test_project_migration_readiness_requires_exact_head(monkeypatch,head):
    from api.db import engine as live_engine
    import importlib
    engine_module=importlib.import_module('api.db.engine')
    monkeypatch.setattr(engine_module.settings,'APP_ENV','development')
    monkeypatch.delenv('DIFARYX_TESTING',raising=False);monkeypatch.delenv('DIFARYX_SKIP_DB_CHECK',raising=False)
    async def execute(statement,*args):
        text=str(statement)
        return SimpleNamespace(scalar=lambda:'PostgreSQL',fetchall=lambda:[(head,)],
            fetchone=lambda:('api',False,False) if 'pg_roles' in text else (1,))
    @asynccontextmanager
    async def connect():yield SimpleNamespace(execute=execute)
    engine=SimpleNamespace(connect=connect)
    if head=='0022':await engine_module.verify_database_readiness(engine)
    else:
        with pytest.raises(RuntimeError,match="expected revision '0022'"):
            await engine_module.verify_database_readiness(engine)
