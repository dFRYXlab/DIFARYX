"""Current investigation/Notebook/report durability, not a document platform."""
import json
from functools import wraps
from typing import Literal
from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
import sqlalchemy as sa
from api.auth.dependencies import get_active_organization
from api.auth.models import AuthenticatedUserContext
from api.db.uow import UnitOfWork
from api.repositories.authored_record_repository import AuthoredRecordRepository as Repo
from api.repositories.project_repository import ProjectRepository
from api.services.project_service import ProjectService
from api.routes.scientific_records import result_rows, load_result, authorize_dataset

router=APIRouter(tags=['Authored scientific records'])
MAX_AUTHORED_BYTES=262144
RecordType=Literal['investigation','notebook','report']

def authored_error_boundary(function):
    """SQL exceptions can include authored text in bound parameters/server details."""
    @wraps(function)
    async def protected(*args,**kwargs):
        try:
            return await function(*args,**kwargs)
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(503,'Project authored storage is unavailable; no durable save was acknowledged') from None
    return protected

class SourceRef(BaseModel):
    model_config=ConfigDict(extra='forbid')
    datasetId: UUID
    runId: UUID
    resultId: UUID
    featureCount: int=Field(ge=0)

class AuthoredSave(BaseModel):
    model_config=ConfigDict(extra='forbid')
    recordType: RecordType
    clientRecordId: str=Field(min_length=1,max_length=200)
    title: str=Field(min_length=1,max_length=500)
    payload: dict
    sourceRefs: list[SourceRef]=Field(min_length=1,max_length=16)
    expectedVersion: int | None=Field(default=None,ge=1)
    linkedClientRecordId: str | None=Field(default=None,min_length=1,max_length=200)

def response(row):
    return dict(recordId=str(row['id']),organizationId=str(row['organization_id']),projectId=str(row['project_id']),
      recordType=row['record_type'],clientRecordId=row['client_record_id'],creatorId=str(row['creator_id']),
      title=row['title'],payload=row['payload'],sourceRefs=row['source_refs'],version=row['version'],
      linkedRecordId=str(row['linked_record_id']) if row['linked_record_id'] else None,
      createdAt=row['created_at'].isoformat(),updatedAt=row['updated_at'].isoformat())

async def project_access(session, context, project_id, write=False):
    project=await ProjectRepository.get_project(session,context.active_organization_id,context.active_user_id,project_id)
    if not project: raise HTTPException(404,'Project not found')
    if write and context.active_role not in ('owner','admin') and project.get('owner_user_id') != context.active_user_id and project.get('my_project_role') not in ('lead','member'):
        raise HTTPException(403,'Project write access denied')

async def validated_sources(session, context, project_id, supplied):
    refs=[]
    for ref in supplied:
        row=await result_rows(session,context.active_organization_id,ref.runId)
        if not row or row['project_id']!=project_id or row['dataset_id']!=ref.datasetId or row['result_id']!=ref.resultId:
            raise HTTPException(404,'Canonical project result not found')
        await authorize_dataset(session,context,ref.datasetId)
        result=await load_result(row)
        if result['featureCount']!=ref.featureCount or len(result['features'])!=ref.featureCount:
            raise HTTPException(409,'Canonical evidence count mismatch')
        refs.append(dict(authority='server',organizationId=str(context.active_organization_id),projectId=str(project_id),
          datasetId=str(ref.datasetId),runId=str(ref.runId),resultId=str(ref.resultId),featureCount=result['featureCount'],
          sourceSha256=result['sourceSha256'],createdAt=result['createdAt'],validationStatus=result['validationStatus']))
    if len({ref['resultId'] for ref in refs})!=len(refs): raise HTTPException(422,'Duplicate canonical result reference')
    return refs

def validate_payload(body, project_id, refs):
    payload=body.payload
    if payload.get('projectId')!=str(project_id): raise HTTPException(422,'Authored project identity mismatch')
    identity_key='investigationId' if body.recordType=='investigation' else 'id'
    if payload.get(identity_key)!=body.clientRecordId: raise HTTPException(422,'Authored record identity mismatch')
    if body.recordType=='investigation':
        binding=payload.get('binding',{})
        if not isinstance(binding,dict) or not isinstance(binding.get('submitted'),dict) or not isinstance(binding.get('session'),dict):
            raise HTTPException(422,'Invalid investigation binding')
        source=binding.get('source',{})
        if not isinstance(source,dict) or source.get('dataPoints') or source.get('detectedFeatures'):
            raise HTTPException(422,'Investigation source arrays must remain canonical references')
        if binding.get('submitted',{}).get('projectId')!=str(project_id) or binding.get('submitted',{}).get('datasetId')!=refs[0]['datasetId']:
            raise HTTPException(422,'Investigation submitted source identity mismatch')
        if binding.get('session',{}).get('runId')!=body.clientRecordId or binding.get('session',{}).get('executionState')!='COMPLETED':
            raise HTTPException(422,'Only completed investigations can be saved')
        if source.get('datasetId')!=refs[0]['datasetId'] or source.get('projectId')!=str(project_id) or payload.get('datasetId')!=refs[0]['datasetId']:
            raise HTTPException(422,'Investigation source identity mismatch')
        target=source
    else:
        if not isinstance(payload.get('sections'),list) or any(not isinstance(section,dict) or not isinstance(section.get('heading'),str)
          or not isinstance(section.get('lines'),list) or any(not isinstance(line,str) for line in section['lines']) for section in payload['sections']):
            raise HTTPException(422,'Invalid authored sections')
        target=payload
    if target.get('canonicalResult')!=refs[0]: raise HTTPException(409,'Authored source reference does not match canonical authority')
    # Authored prose/decisions can quote selected evidence. Scientific arrays remain in 0018 objects.
    if any(key in payload for key in ('extractedFeatures','detectedFeatures','rawPoints','outputPoints')):
        raise HTTPException(422,'Authored records must reference scientific arrays')
    return payload

@router.get('/authored-records')
@authored_error_boundary
async def list_records(record_type: RecordType | None=None,project_id: UUID | None=None,cursor: UUID | None=None,
    limit: int=50,context: AuthenticatedUserContext=Depends(get_active_organization)):
    if not 1<=limit<=100: raise HTTPException(422,'Limit must be 1..100')
    async with UnitOfWork(context.active_organization_id,context.active_user_id,redact_errors=True) as session:
        if project_id: await project_access(session,context,project_id)
        rows=await Repo.list(session,context.active_organization_id,record_type,project_id,cursor,limit+1)
        # Explicit project guard complements RLS and keeps repository doubles honest.
        visible=[]
        for row in rows[:limit]:
            await project_access(session,context,row['project_id'])
            visible.append(response(row))
    return dict(items=visible,nextCursor=str(rows[limit-1]['id']) if len(rows)>limit else None)

@router.get('/authored-records/{record_id}')
@authored_error_boundary
async def read_record(record_id: UUID,context: AuthenticatedUserContext=Depends(get_active_organization)):
    async with UnitOfWork(context.active_organization_id,context.active_user_id,redact_errors=True) as session:
        row=await Repo.read(session,context.active_organization_id,record_id)
        if not row: raise HTTPException(404,'Authored record not found')
        await project_access(session,context,row['project_id'])
        return response(row)

@router.post('/projects/{project_id}/authored-records')
@authored_error_boundary
async def save_record(project_id: UUID,request: Request,context: AuthenticatedUserContext=Depends(get_active_organization)):
    raw=bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw)>MAX_AUTHORED_BYTES: raise HTTPException(413,'Authored record is too large')
    try:
        body=AuthoredSave.model_validate_json(bytes(raw))
        if len(json.dumps(body.payload,allow_nan=False).encode())>MAX_AUTHORED_BYTES: raise ValueError()
    except (ValueError,TypeError): raise HTTPException(422,'Invalid authored record contract') from None
    org,user=context.active_organization_id,context.active_user_id
    async with UnitOfWork(org,user,redact_errors=True) as session:
        await project_access(session,context,project_id,write=True)
        await session.execute(sa.text('SELECT pg_advisory_xact_lock(hashtextextended(:key,0))'),dict(key=f'{org}:{project_id}:{body.recordType}:{body.clientRecordId}'))
        refs=await validated_sources(session,context,project_id,body.sourceRefs)
        payload=validate_payload(body,project_id,refs)
        linked=None
        if body.linkedClientRecordId:
            linked_kind='investigation' if body.recordType=='notebook' else 'notebook'
            link=await Repo.find(session,org,project_id,linked_kind,body.linkedClientRecordId)
            if not link or link['source_refs']!=refs: raise HTTPException(409,'Linked project record/source not found')
            linked=link['id']
        if payload.get('agentInvestigationId') and body.linkedClientRecordId!=payload['agentInvestigationId'] and body.recordType=='notebook':
            raise HTTPException(422,'Notebook investigation link must be authorized')
        if payload.get('notebookEntryId') and body.linkedClientRecordId!=payload['notebookEntryId'] and body.recordType=='report':
            raise HTTPException(422,'Report Notebook link must be authorized')
        existing=await Repo.find(session,org,project_id,body.recordType,body.clientRecordId)
        if existing:
            if existing['source_refs']!=refs or existing['linked_record_id']!=linked: raise HTTPException(409,'Canonical source identity cannot be replaced; create a new record')
            if existing['payload']==payload and existing['title']==body.title: return response(existing)
            if body.recordType=='investigation': raise HTTPException(409,'Saved investigations are immutable')
            if existing['version']!=body.expectedVersion: raise HTTPException(409,'Authored version conflict; reload before saving')
            row=await Repo.update(session,org,existing['id'],body.expectedVersion,body.title,payload)
            if not row: raise HTTPException(409,'Authored version conflict')
            action='authored.update'
        else:
            if body.expectedVersion is not None: raise HTTPException(409,'Authored record no longer exists')
            row=await Repo.insert(session,dict(id=uuid4(),org=org,project=project_id,kind=body.recordType,client=body.clientRecordId,user=user,title=body.title,payload=payload,refs=refs,linked=linked))
            action='authored.create'
        await ProjectService.append_audit_event(session,org,user,action,'authored_record',row['id'])
        saved=response(row)
    return saved
