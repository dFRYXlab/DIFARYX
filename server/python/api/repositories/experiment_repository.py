"""Project-owned Experiment metadata; never writes scientific objects."""
import json
import sqlalchemy as sa


class ExperimentRepository:
    @staticmethod
    async def read(session, org, project, identifier):
        return (await session.execute(sa.text('SELECT * FROM science.experiments WHERE organization_id=:org AND project_id=:project AND id=:id'),
          dict(org=org,project=project,id=identifier))).mappings().first()

    @staticmethod
    async def find(session, org, project, key):
        return (await session.execute(sa.text('SELECT * FROM science.experiments WHERE organization_id=:org AND project_id=:project AND create_key=:key'),
          dict(org=org,project=project,key=key))).mappings().first()

    @staticmethod
    async def list(session, org, project, after, limit):
        return (await session.execute(sa.text('''SELECT * FROM science.experiments WHERE organization_id=:org AND project_id=:project
          AND (CAST(:after AS uuid) IS NULL OR id>CAST(:after AS uuid)) ORDER BY id LIMIT :limit'''),
          dict(org=org,project=project,after=after,limit=limit))).mappings().all()

    @staticmethod
    async def insert(session, values):
        args={**values,'metadata':json.dumps(values['metadata']),'conditions':json.dumps(values['conditions'])}
        return (await session.execute(sa.text('''INSERT INTO science.experiments
          (organization_id,project_id,creator_id,updated_by,create_key,create_digest,metadata,conditions,dataset_id,source_sha256,confirmed_revision,confirmed_by,confirmed_at)
          VALUES(:org,:project,:user,:user,:key,:digest,CAST(:metadata AS jsonb),CAST(:conditions AS jsonb),:dataset,:hash,:confirmed,:actor,:at) RETURNING *'''),args)).mappings().one()

    @staticmethod
    async def update(session, values):
        args={**values,'metadata':json.dumps(values['metadata']),'conditions':json.dumps(values['conditions'])}
        return (await session.execute(sa.text('''UPDATE science.experiments SET metadata=CAST(:metadata AS jsonb),conditions=CAST(:conditions AS jsonb),
          dataset_id=:dataset,source_sha256=:hash,revision=revision+1,conditions_revision=:condition_revision,
          confirmed_revision=:confirmed,confirmed_by=:actor,confirmed_at=:at,updated_by=:user,updated_at=now()
          WHERE organization_id=:org AND project_id=:project AND id=:id AND revision=:expected RETURNING *'''),args)).mappings().first()
