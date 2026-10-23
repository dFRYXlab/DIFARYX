"""Bounded relational authored data; UnitOfWork supplies RLS context."""
import json
import sqlalchemy as sa

class AuthoredRecordRepository:
    @staticmethod
    async def read(session, org, record_id):
        return (await session.execute(sa.text('SELECT * FROM science.authored_records WHERE organization_id=:org AND id=:id'), dict(org=org,id=record_id))).mappings().first()

    @staticmethod
    async def find(session, org, project, kind, client_id):
        return (await session.execute(sa.text('SELECT * FROM science.authored_records WHERE organization_id=:org AND project_id=:project AND record_type=:kind AND client_record_id=:client'), dict(org=org,project=project,kind=kind,client=client_id))).mappings().first()

    @staticmethod
    async def list(session, org, kind, project, after, limit):
        conditions=['organization_id=:org']
        parameters=dict(org=org,limit=limit)
        if kind: conditions.append('record_type=:kind'); parameters['kind']=kind
        if project: conditions.append('project_id=:project'); parameters['project']=project
        if after: conditions.append('id>:after'); parameters['after']=after
        return (await session.execute(sa.text('SELECT * FROM science.authored_records WHERE '
          +' AND '.join(conditions)+' ORDER BY id LIMIT :limit'),parameters)).mappings().all()

    @staticmethod
    async def insert(session, values):
        args={**values,'payload':json.dumps(values['payload']),'refs':json.dumps(values['refs'])}
        return (await session.execute(sa.text('''INSERT INTO science.authored_records
          (id,organization_id,project_id,record_type,client_record_id,creator_id,title,payload,source_refs,linked_record_id)
          VALUES(:id,:org,:project,:kind,:client,:user,:title,CAST(:payload AS jsonb),CAST(:refs AS jsonb),:linked) RETURNING *'''),args)).mappings().one()

    @staticmethod
    async def update(session, org, record_id, version, title, payload):
        return (await session.execute(sa.text('''UPDATE science.authored_records SET title=:title,payload=CAST(:payload AS jsonb),
          version=version+1,updated_at=now() WHERE organization_id=:org AND id=:id AND version=:version RETURNING *'''),
          dict(org=org,id=record_id,version=version,title=title,payload=json.dumps(payload)))).mappings().first()
