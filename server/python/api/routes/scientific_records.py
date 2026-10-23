"""Project-authorized persistence of browser computation; never claims scientific validation."""
import hashlib
import json
from typing import Literal
from uuid import UUID, uuid4
from datetime import datetime, timezone

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field, BaseModel, ConfigDict, FiniteFloat

from api.auth.dependencies import get_active_organization
from api.auth.models import AuthenticatedUserContext
from api.db.uow import UnitOfWork
from api.models.dataset import CamelModel
from api.repositories.dataset_repository import DatasetRepository
from api.repositories.dataset_object_repository import DatasetObjectRepository
from api.repositories.project_repository import ProjectRepository
from api.services.project_service import ProjectService
from api.storage.factory import get_object_store

router = APIRouter(tags=['Canonical scientific records'])
MAX_RESULT_BYTES = 32 * 1024 * 1024

def result_rejection(status, message):
    code = 'ACCESS_DENIED' if status == 403 else 'RESOURCE_NOT_FOUND' if status == 404 else 'CONFLICT' if status == 409 else 'VALIDATION_ERROR'
    return HTTPException(status, {'errorCode': code, 'message': message})

class ScientificFeature(BaseModel):
    model_config = ConfigDict(extra='allow')
    id: str = Field(min_length=1, max_length=200)
    label: str = Field(max_length=1000)
    position: FiniteFloat
    intensity: FiniteFloat

class ScientificPoint(BaseModel):
    x: FiniteFloat
    y: FiniteFloat

class BrowserProcessingResult(CamelModel):
    client_execution_id: UUID
    source_sha256: str = Field(pattern=r'^[0-9a-f]{64}$')
    execution_kind: Literal['initial', 'parameter_change', 'manual']
    parameters: dict
    runner_version: str | None = Field(default=None, max_length=200)
    features: list[ScientificFeature] = Field(max_length=100000)
    output_points: list[ScientificPoint] = Field(max_length=1000000)
    source_context: dict

async def authorize_dataset(session, context, dataset_id, write=False):
    org, user = context.active_organization_id, context.active_user_id
    dataset = await DatasetRepository.get_dataset(session, org, dataset_id)
    if not dataset:
        raise result_rejection(404, 'Dataset not found')
    project = await ProjectRepository.get_project(session, org, user, dataset['project_id'])
    if not project:
        raise result_rejection(404, 'Project not found')
    if write and context.active_role not in ('owner', 'admin') and project.get('my_project_role') not in ('lead', 'member'):
        raise result_rejection(403, 'Project write access denied')
    return dataset

async def original_object(session, context, dataset):
    obj = await DatasetObjectRepository.get_dataset_object(session, context.active_organization_id, dataset['id'])
    if not obj or not obj.get('authoritative_sha256'):
        raise HTTPException(409, 'Canonical source upload is not finalized')
    if dataset['dataset_status'] in ('invalid', 'quarantined', 'cancelled', 'expired', 'failed'):
        raise HTTPException(409, 'Dataset is unavailable for processing')
    return obj

async def read_object(store, key, expected_hash, max_bytes):
    chunks, count = [], 0
    try:
        async for chunk in store.get_object(key):
            count += len(chunk)
            if count > max_bytes:
                raise HTTPException(409, 'Stored scientific object exceeds its recorded size')
            chunks.append(chunk)
    except FileNotFoundError:
        raise HTTPException(409, 'Stored scientific object is unavailable; no replacement data was generated') from None
    value = b''.join(chunks)
    if count != max_bytes:
        raise HTTPException(409, 'Stored scientific object does not match its recorded size')
    if hashlib.sha256(value).hexdigest() != expected_hash:
        raise HTTPException(409, 'Stored scientific object checksum mismatch')
    return value

@router.get('/datasets/{dataset_id}/source')
async def source(dataset_id: UUID, context: AuthenticatedUserContext = Depends(get_active_organization)):
    async with UnitOfWork(context.active_organization_id, context.active_user_id) as session:
        dataset = await authorize_dataset(session, context, dataset_id)
        obj = await original_object(session, context, dataset)
    data = await read_object(get_object_store(), obj['object_key'], obj['authoritative_sha256'], obj['byte_size'])
    return Response(data, media_type='application/octet-stream', headers={'Cache-Control': 'no-store', 'X-Source-SHA256': obj['authoritative_sha256']})

async def result_rows(session, org, run_id):
    return (await session.execute(sa.text('''
      SELECT r.id AS run_id,r.dataset_id,r.project_id,r.request_sha256,a.id AS result_id,
             a.object_key,a.content_hash_sha256,a.size_bytes,r.organization_id,r.submitted_by,
             r.technique,r.input_parameters,r.worker_version,r.client_execution_id,r.run_status,r.run_metadata,
             a.artifact_metadata,a.artifact_kind,a.content_type,
             d.project_id AS dataset_project_id,d.technique AS dataset_technique,
             o.id AS source_object_id,o.authoritative_sha256 AS source_sha256
      FROM science.analysis_runs r JOIN science.analysis_artifacts a
      ON a.organization_id=r.organization_id AND a.run_id=r.id
      JOIN science.datasets d ON d.organization_id=r.organization_id AND d.id=r.dataset_id
      LEFT JOIN science.dataset_objects o ON o.organization_id=d.organization_id
        AND o.dataset_id=d.id AND o.id=d.original_object_id
      WHERE r.organization_id=:org AND r.id=:id AND r.client_execution_id IS NOT NULL
        AND a.id::text = r.run_metadata->>'resultId'
    '''), dict(org=org, id=run_id))).mappings().first()

async def load_result(row):
    data = await read_object(get_object_store(), row['object_key'], row['content_hash_sha256'], row['size_bytes'])
    try:
        result = json.loads(data)
        if not isinstance(result, dict):
            raise ValueError('Result envelope is not an object')
        expected = dict(schemaVersion='difaryx-browser-result/1', organizationId=str(row['organization_id']),
            createdBy=str(row['submitted_by']), projectId=str(row['project_id']), datasetId=str(row['dataset_id']),
            runId=str(row['run_id']), resultId=str(row['result_id']), sourceObjectId=str(row['source_object_id']),
            sourceSha256=row['source_sha256'], technique=str(row['technique']), parameters=row['input_parameters'],
            runnerVersion=row['worker_version'], clientExecutionId=str(row['client_execution_id']),
            validationStatus='not_run', computeLocation='browser')
        if any(result.get(field) != value for field, value in expected.items()):
            raise ValueError('Result provenance disagrees with authoritative records')
        if (row['project_id'] != row['dataset_project_id'] or row['technique'] != row['dataset_technique']
                or row['run_status'] != 'completed' or not row['source_sha256']
                or row['artifact_kind'] != 'stage_result' or row['content_type'] != 'application/json'):
            raise ValueError('Run/Dataset/source relationship is inconsistent')
        body = BrowserProcessingResult.model_validate_json(json.dumps(dict(
            clientExecutionId=result['clientExecutionId'], sourceSha256=result['sourceSha256'],
            executionKind=result['executionKind'], parameters=result['parameters'], runnerVersion=result['runnerVersion'],
            features=result['features'], outputPoints=result['outputPoints'], sourceContext=result['sourceContext']),
            allow_nan=False), strict=True)
        canonical_request = json.dumps(body.model_dump(mode='json'), sort_keys=True, allow_nan=False, separators=(',', ':')).encode()
        if hashlib.sha256(canonical_request).hexdigest() != row['request_sha256']:
            raise ValueError('Result does not match the acknowledged processing request')
        metadata = row['run_metadata']
        if not isinstance(metadata, dict) or not isinstance(row['artifact_metadata'], dict):
            raise ValueError('Run/Artifact metadata is not an object')
        for field in ('resultId', 'featureCount', 'sourceSha256', 'validationStatus', 'computeLocation', 'executionKind'):
            if result.get(field) != metadata.get(field) or result.get(field) != row['artifact_metadata'].get(field):
                raise ValueError('Result disagrees with Run metadata')
        if (type(result['featureCount']) is not int or result['featureCount'] != len(body.features)
                or result['evidenceIds'] != [f"{row['run_id']}:feature:{i}" for i in range(len(body.features))]):
            raise ValueError('Result feature/evidence contract is inconsistent')
        datetime.fromisoformat(result['createdAt'])
    except (ValueError, TypeError, KeyError):
        raise HTTPException(409, 'Stored Result contract or provenance is invalid; no replacement science was generated') from None
    return result

@router.get('/processing-results/{run_id}')
async def get_result(run_id: UUID, context: AuthenticatedUserContext = Depends(get_active_organization)):
    async with UnitOfWork(context.active_organization_id, context.active_user_id) as session:
        row = await result_rows(session, context.active_organization_id, run_id)
        if not row:
            raise HTTPException(404, 'Result not found')
        await authorize_dataset(session, context, row['dataset_id'])
    return await load_result(row)

@router.get('/datasets/{dataset_id}/processing-results')
async def list_results(dataset_id: UUID, context: AuthenticatedUserContext = Depends(get_active_organization)):
    async with UnitOfWork(context.active_organization_id, context.active_user_id) as session:
        await authorize_dataset(session, context, dataset_id)
        rows = (await session.execute(sa.text('''
          SELECT id AS "runId",client_execution_id AS "clientExecutionId",run_metadata AS metadata FROM science.analysis_runs
          WHERE organization_id=:org AND dataset_id=:dataset AND client_execution_id IS NOT NULL
          ORDER BY created_at DESC, id DESC
        '''), dict(org=context.active_organization_id, dataset=dataset_id))).mappings().all()
    return {'items': [dict(row) for row in rows]}

@router.post('/datasets/{dataset_id}/processing-results', status_code=201)
async def save_result(dataset_id: UUID, request: Request, context: AuthenticatedUserContext = Depends(get_active_organization)):
    # Bound before JSON parsing, including chunked requests. Cookie CSRF is checked by the dependency.
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > MAX_RESULT_BYTES:
            raise result_rejection(413, 'Scientific result is too large')
    try:
        body = BrowserProcessingResult.model_validate_json(bytes(data))
        canonical_request = json.dumps(body.model_dump(mode='json'), sort_keys=True, allow_nan=False, separators=(',', ':')).encode()
    except (ValueError, TypeError):
        raise result_rejection(422, 'Invalid scientific result contract') from None
    fingerprint = hashlib.sha256(canonical_request).hexdigest()
    org, user = context.active_organization_id, context.active_user_id
    async with UnitOfWork(org, user) as session:
        dataset = await authorize_dataset(session, context, dataset_id, write=True)
        try:
            obj = await original_object(session, context, dataset)
        except HTTPException as error:
            raise result_rejection(error.status_code, str(error.detail)) from None
        if body.source_sha256 != obj['authoritative_sha256']:
            raise result_rejection(409, 'Result source hash does not match the server source')
        # Metadata cannot acknowledge a Result over absent or changed original bytes.
        try:
            await read_object(get_object_store(), obj['object_key'], obj['authoritative_sha256'], obj['byte_size'])
        except HTTPException as error:
            raise result_rejection(error.status_code, str(error.detail)) from None
        # Browser context is descriptive provenance, never a second identity authority.
        expected_context = dict(id=str(dataset_id), projectId=str(dataset['project_id']),
                                datasetSha256=obj['authoritative_sha256'])
        for field, expected in expected_context.items():
            if field in body.source_context and body.source_context[field] != expected:
                raise result_rejection(409, f'Result source context {field} does not match the authorized dataset')
        if ('technique' in body.source_context
                and str(body.source_context['technique']).lower() != str(dataset['technique']).lower()):
            raise result_rejection(409, 'Result source context technique does not match the authorized dataset')
        await session.execute(sa.text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"), {'key': f'{org}:{body.client_execution_id}'})
        existing = (await session.execute(sa.text('SELECT id FROM science.analysis_runs WHERE organization_id=:org AND client_execution_id=:execution'), dict(org=org, execution=body.client_execution_id))).scalar()
        if existing:
            row = await result_rows(session, org, existing)
            if not row or row['dataset_id'] != dataset_id or row['request_sha256'] != fingerprint:
                raise result_rejection(409, 'Execution identity already belongs to a different result')
            return await load_result(row)
        run_id, result_id = uuid4(), uuid4()
        created = datetime.now(timezone.utc).isoformat()
        features = [feature.model_dump(mode='json') for feature in body.features]
        points = [point.model_dump(mode='json') for point in body.output_points]
        envelope = dict(schemaVersion='difaryx-browser-result/1', organizationId=str(org), createdBy=str(user),
            projectId=str(dataset['project_id']), datasetId=str(dataset_id), runId=str(run_id), resultId=str(result_id),
            sourceObjectId=str(obj['id']), sourceSha256=obj['authoritative_sha256'], technique=str(dataset['technique']),
            featureCount=len(features), features=features, outputPoints=points,
            parameters=body.parameters, runnerVersion=body.runner_version, executionKind=body.execution_kind,
            clientExecutionId=str(body.client_execution_id), validationStatus='not_run',
            computeLocation='browser', createdAt=created, sourceContext=body.source_context,
            evidenceIds=[f'{run_id}:feature:{i}' for i in range(len(body.features))])
        encoded = json.dumps(envelope, allow_nan=False, separators=(',', ':')).encode()
        if len(encoded) > MAX_RESULT_BYTES:
            raise result_rejection(413, 'Scientific result is too large')
        key = f'objects/{org}/{dataset["project_id"]}/{dataset_id}/{result_id}.json'
        store = get_object_store()
        async def stream():
            yield encoded
        staging = await store.stream_write(key, stream(), MAX_RESULT_BYTES)
        artifact = await store.promote_staging(staging.staging_key, key)
        metadata = dict(resultId=str(result_id), featureCount=len(body.features), sourceSha256=body.source_sha256,
                        validationStatus='not_run', computeLocation='browser', executionKind=body.execution_kind)
        await session.execute(sa.text('''
          INSERT INTO science.analysis_runs(id,organization_id,project_id,dataset_id,client_execution_id,request_sha256,
            technique,run_status,submitted_by,input_parameters,run_metadata,worker_version,started_at,completed_at)
          VALUES(:id,:org,:project,:dataset,:execution,:hash,CAST(:technique AS science.technique_code),'completed',
            :user,CAST(:parameters AS jsonb),CAST(:metadata AS jsonb),:version,now(),now())
        '''), dict(id=run_id,org=org,project=dataset['project_id'],dataset=dataset_id,execution=body.client_execution_id,
                   hash=fingerprint,technique=dataset['technique'],user=user,parameters=json.dumps(body.parameters),
                   metadata=json.dumps(metadata),version=body.runner_version))
        await session.execute(sa.text('''
          INSERT INTO science.analysis_artifacts(id,organization_id,run_id,artifact_kind,object_key,content_hash_sha256,size_bytes,content_type,artifact_metadata)
          VALUES(:id,:org,:run,'stage_result',:key,:hash,:size,'application/json',CAST(:metadata AS jsonb))
        '''), dict(id=result_id,org=org,run=run_id,key=key,hash=artifact.sha256_hex,size=artifact.byte_size,metadata=json.dumps(metadata)))
        await ProjectService.append_audit_event(session,org,user,'processing.persist','analysis_run',run_id)
    # Response is returned only after transaction commit. Failed SQL can leave an unreferenced object,
    # never a falsely saved result; administrative orphan cleanup is a separate lifecycle concern.
    return envelope
