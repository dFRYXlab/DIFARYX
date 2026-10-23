"""Editable experimental context, independent of Dataset/Run/Result creation."""
import hashlib
import json
from datetime import datetime, timezone
from functools import wraps
from typing import Literal
from uuid import UUID
import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from api.auth.dependencies import get_active_organization
from api.auth.models import AuthenticatedUserContext
from api.db.uow import UnitOfWork
from api.repositories.experiment_repository import ExperimentRepository as Repo
from api.routes.authored_records import project_access
from api.routes.scientific_records import authorize_dataset, original_object, read_object
from api.services.project_service import ProjectService
from api.storage.factory import get_object_store

router=APIRouter(tags=['Project Experiments'])
MAX_BYTES=131072


class Metadata(BaseModel):
    model_config=ConfigDict(extra='forbid',str_max_length=4000)
    title: str=Field(min_length=1,max_length=500)
    technique: Literal['XRD','XPS','FTIR','Raman']
    objective: str=''
    sampleName: str=''
    materialSystem: str=''
    notes: str=''
    templateMode: Literal['research','rd','analytical']='research'
    modeSetup: dict[str,str]=Field(default_factory=dict,max_length=30)
    datasetRole: Literal['primary','supporting','replicate','validation']='primary'

    @field_validator('title')
    @classmethod
    def title_not_blank(cls,value):
        if not value.strip(): raise ValueError('A title is required')
        return value.strip()


class Conditions(BaseModel):
    model_config=ConfigDict(extra='forbid')
    synthesisConditions: dict[str,str]=Field(default_factory=dict,max_length=40)
    measurementConditions: dict[str,str]=Field(default_factory=dict,max_length=40)
    processingConditions: dict[str,str]=Field(default_factory=dict,max_length=40)
    validationConditions: dict[str,bool | list[str]]=Field(default_factory=dict,max_length=40)
    parameterContexts: dict=Field(default_factory=dict)
    schemaVersion: str | None=None
    completenessStatus: Literal['missing','draft','locked','incomplete','validation-limited']='draft'
    userConfirmed: bool=False
    lockedAt: str | None=None


class Save(BaseModel):
    model_config=ConfigDict(extra='forbid')
    metadata: Metadata
    conditions: Conditions
    datasetId: UUID | None=None
    sourceSha256: str | None=Field(default=None,pattern=r'^[0-9a-f]{64}$')


class Create(Save):
    createKey: UUID


class Update(Save):
    expectedRevision: int=Field(ge=1)


def boundary(function):
    @wraps(function)
    async def protected(*args,**kwargs):
        try: return await function(*args,**kwargs)
        except HTTPException: raise
        except Exception:
            raise HTTPException(503,'Experiment storage is unavailable; save acknowledgement is unknown. Reconcile before creating again.') from None
    return protected


async def body(request, model):
    raw=bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw)>MAX_BYTES: raise HTTPException(413,'Experiment context is too large')
    try:
        parsed=model.model_validate_json(bytes(raw))
        if any(len(json.dumps(value,allow_nan=False).encode())>65536 for value in (parsed.metadata.model_dump(),parsed.conditions.model_dump())):
            raise ValueError()
        return parsed
    except (ValueError,TypeError): raise HTTPException(422,'Invalid Experiment contract') from None


def snapshot(conditions):
    return conditions.model_dump(exclude={'userConfirmed','lockedAt','completenessStatus'})


def response(row):
    # Invalid stored state is an error, never a fresh empty Experiment.
    metadata=Metadata.model_validate(row['metadata']).model_dump()
    conditions=Conditions.model_validate(row['conditions']).model_dump()
    confirmed=row['confirmed_revision']==row['conditions_revision']
    conditions.update(userConfirmed=confirmed,lockedAt=row['confirmed_at'].isoformat() if confirmed else None,completenessStatus='locked' if confirmed else 'draft')
    return dict(authority='server',experimentId=str(row['id']),organizationId=str(row['organization_id']),projectId=str(row['project_id']),
      createKey=str(row['create_key']),metadata=metadata,conditions=conditions,datasetId=str(row['dataset_id']) if row['dataset_id'] else None,
      sourceSha256=row['source_sha256'],revision=row['revision'],conditionsRevision=row['conditions_revision'],
      confirmedRevision=row['confirmed_revision'],confirmedBy=str(row['confirmed_by']) if row['confirmed_by'] else None,
      creatorId=str(row['creator_id']),updatedBy=str(row['updated_by']),createdAt=row['created_at'].isoformat(),updatedAt=row['updated_at'].isoformat(),persistence='SAVED')


async def source_identity(session,context,project,save):
    if save.datasetId is None:
        if save.sourceSha256 is not None: raise HTTPException(422,'A source hash requires a genuine Dataset')
        return None
    dataset=await authorize_dataset(session,context,save.datasetId)
    if dataset['project_id']!=project: raise HTTPException(404,'Dataset is not in this Experiment project')
    if dataset['technique'].lower()!=save.metadata.technique.lower(): raise HTTPException(409,'Dataset technique does not match intended measurement')
    obj=await original_object(session,context,dataset)
    if save.sourceSha256 and save.sourceSha256!=obj['authoritative_sha256']: raise HTTPException(409,'Dataset source identity changed')
    await read_object(get_object_store(),obj['object_key'],obj['authoritative_sha256'],obj['byte_size'])
    return obj['authoritative_sha256']


@router.get('/projects/{project_id}/experiments')
@boundary
async def list_records(project_id: UUID, cursor: UUID | None=None, limit: int=50,create_key: UUID | None=None,
    context: AuthenticatedUserContext=Depends(get_active_organization)):
    if not 1<=limit<=100: raise HTTPException(422,'Limit must be 1..100')
    async with UnitOfWork(context.active_organization_id,context.active_user_id,redact_errors=True) as session:
        await project_access(session,context,project_id)
        if create_key:
            row=await Repo.find(session,context.active_organization_id,project_id,create_key)
            rows=[row] if row else []
        else: rows=await Repo.list(session,context.active_organization_id,project_id,cursor,limit+1)
        saved=[response(row) for row in rows[:limit]]
    return dict(items=saved,nextCursor=str(rows[limit-1]['id']) if len(rows)>limit else None)


@router.get('/projects/{project_id}/experiments/{experiment_id}')
@boundary
async def read_record(project_id: UUID,experiment_id: UUID,context: AuthenticatedUserContext=Depends(get_active_organization)):
    async with UnitOfWork(context.active_organization_id,context.active_user_id,redact_errors=True) as session:
        await project_access(session,context,project_id)
        row=await Repo.read(session,context.active_organization_id,project_id,experiment_id)
        if not row: raise HTTPException(404,'Experiment not found in this project')
        saved=response(row)
    return saved


@router.post('/projects/{project_id}/experiments')
@boundary
async def create_record(project_id: UUID,request: Request,context: AuthenticatedUserContext=Depends(get_active_organization)):
    save=await body(request,Create)
    org,user=context.active_organization_id,context.active_user_id
    # Confirmation timestamps are server provenance, not part of client retry identity.
    content=save.model_dump(mode='json');content['conditions'].pop('lockedAt',None)
    digest=hashlib.sha256(json.dumps(content,sort_keys=True,allow_nan=False).encode()).hexdigest()
    async with UnitOfWork(org,user,redact_errors=True) as session:
        await project_access(session,context,project_id,write=True)
        await session.execute(sa.text('SELECT pg_advisory_xact_lock(hashtextextended(:key,0))'),dict(key=f'{org}:{project_id}:experiment:{save.createKey}'))
        existing=await Repo.find(session,org,project_id,save.createKey)
        if existing:
            if existing['create_digest']!=digest: raise HTTPException(409,'Create request already used for different content; reconcile the saved Experiment')
            saved=response(existing)
        else:
            source_hash=await source_identity(session,context,project_id,save)
            row=await Repo.insert(session,dict(org=org,project=project_id,user=user,key=save.createKey,digest=digest,
              metadata=save.metadata.model_dump(),conditions=snapshot(save.conditions),dataset=save.datasetId,hash=source_hash,
              confirmed=1 if save.conditions.userConfirmed else None,actor=user if save.conditions.userConfirmed else None,
              at=datetime.now(timezone.utc) if save.conditions.userConfirmed else None))
            await ProjectService.append_audit_event(session,org,user,'experiment.create','experiment',row['id'])
            saved=response(row)
    return saved


@router.patch('/projects/{project_id}/experiments/{experiment_id}')
@boundary
async def update_record(project_id: UUID,experiment_id: UUID,request: Request,context: AuthenticatedUserContext=Depends(get_active_organization)):
    save=await body(request,Update)
    org,user=context.active_organization_id,context.active_user_id
    async with UnitOfWork(org,user,redact_errors=True) as session:
        await project_access(session,context,project_id,write=True)
        row=await Repo.read(session,org,project_id,experiment_id)
        if not row: raise HTTPException(404,'Experiment not found in this project')
        if row['revision']!=save.expectedRevision: raise HTTPException(409,'Experiment revision conflict; reopen the current record')
        if row['dataset_id'] is not None and save.datasetId is None:
            raise HTTPException(409,'Retain the existing Dataset when editing; Add later does not remove an association')
        conditions=snapshot(save.conditions)
        changed=conditions!=row['conditions']
        revision=row['conditions_revision']+int(changed)
        # An edited snapshot cannot retain the previous confirmation. Confirm on a subsequent unchanged save.
        confirmed=save.conditions.userConfirmed and not changed
        source_hash=await source_identity(session,context,project_id,save)
        existing_confirmed=row['confirmed_revision']==revision and confirmed
        updated=await Repo.update(session,dict(org=org,project=project_id,user=user,id=experiment_id,expected=save.expectedRevision,
          metadata=save.metadata.model_dump(),conditions=conditions,dataset=save.datasetId,hash=source_hash,condition_revision=revision,
          confirmed=revision if confirmed else None,actor=row['confirmed_by'] if existing_confirmed else user if confirmed else None,
          at=row['confirmed_at'] if existing_confirmed else datetime.now(timezone.utc) if confirmed else None))
        if not updated: raise HTTPException(409,'Experiment revision conflict; reopen the current record')
        await ProjectService.append_audit_event(session,org,user,'experiment.update','experiment',experiment_id)
        saved=response(updated)
    return saved
