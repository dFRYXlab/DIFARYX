"""Project-owned authored records; canonical scientific objects stay in 0018."""
from alembic import op

revision = '0019'
down_revision = '0018'
branch_labels = None
depends_on = None

def upgrade():
    op.execute('''
      CREATE TABLE science.authored_records (
        id UUID NOT NULL DEFAULT uuid_generate_v4(),
        organization_id UUID NOT NULL,
        project_id UUID NOT NULL,
        record_type TEXT NOT NULL CHECK (record_type IN ('investigation','notebook','report')),
        client_record_id TEXT NOT NULL CHECK (length(client_record_id) BETWEEN 1 AND 200),
        creator_id UUID NOT NULL,
        title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 500),
        payload JSONB NOT NULL CHECK (jsonb_typeof(payload)='object' AND octet_length(payload::text)<=262144),
        source_refs JSONB NOT NULL CHECK (jsonb_typeof(source_refs)='array' AND jsonb_array_length(source_refs) BETWEEN 1 AND 16),
        linked_record_id UUID,
        version INTEGER NOT NULL DEFAULT 1 CHECK (version>0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (organization_id,id),
        UNIQUE (organization_id,project_id,id),
        UNIQUE (organization_id,project_id,record_type,client_record_id),
        FOREIGN KEY (organization_id,project_id) REFERENCES science.projects(organization_id,id) ON DELETE RESTRICT,
        FOREIGN KEY (organization_id,creator_id) REFERENCES identity.users(organization_id,id) ON DELETE RESTRICT,
        FOREIGN KEY (organization_id,project_id,linked_record_id) REFERENCES science.authored_records(organization_id,project_id,id) ON DELETE RESTRICT
      )
    ''')
    op.execute('CREATE INDEX authored_records_discovery_idx ON science.authored_records(organization_id,created_at,id)')
    op.execute('ALTER TABLE science.authored_records ENABLE ROW LEVEL SECURITY')
    op.execute('ALTER TABLE science.authored_records FORCE ROW LEVEL SECURITY')
    visible = '''organization_id=identity.current_organization_id() AND EXISTS
      (SELECT 1 FROM science.projects p WHERE p.organization_id=authored_records.organization_id AND p.id=authored_records.project_id)'''
    writable = '''organization_id=identity.current_organization_id() AND EXISTS
      (SELECT 1 FROM science.projects p WHERE p.organization_id=authored_records.organization_id AND p.id=authored_records.project_id AND
        (p.owner_user_id=identity.current_user_id() OR EXISTS
          (SELECT 1 FROM identity.memberships m WHERE m.organization_id=p.organization_id AND m.user_id=identity.current_user_id() AND m.role IN ('owner','admin')) OR EXISTS
          (SELECT 1 FROM science.project_memberships pm WHERE pm.organization_id=p.organization_id AND pm.project_id=p.id AND pm.user_id=identity.current_user_id() AND pm.role IN ('lead','member'))))'''
    op.execute(f'CREATE POLICY authored_read ON science.authored_records FOR SELECT USING ({visible})')
    op.execute(f'CREATE POLICY authored_insert ON science.authored_records FOR INSERT WITH CHECK ({writable} AND creator_id=identity.current_user_id())')
    op.execute(f'CREATE POLICY authored_update ON science.authored_records FOR UPDATE USING ({writable}) WITH CHECK ({writable})')
    op.execute('GRANT SELECT, INSERT, UPDATE ON science.authored_records TO difaryx_app')
    op.execute('''
      CREATE FUNCTION science.guard_authored_record() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
      DECLARE ref jsonb;
      BEGIN
        IF TG_OP='UPDATE' THEN
          IF OLD.record_type='investigation' THEN RAISE EXCEPTION 'Saved investigations are immutable'; END IF;
          IF (NEW.id,NEW.organization_id,NEW.project_id,NEW.record_type,NEW.client_record_id,NEW.creator_id,NEW.created_at,NEW.source_refs,NEW.linked_record_id)
            IS DISTINCT FROM (OLD.id,OLD.organization_id,OLD.project_id,OLD.record_type,OLD.client_record_id,OLD.creator_id,OLD.created_at,OLD.source_refs,OLD.linked_record_id)
          THEN RAISE EXCEPTION 'Authored ownership and canonical source are immutable'; END IF;
          IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Authored version must advance once'; END IF;
        END IF;
        FOR ref IN SELECT * FROM jsonb_array_elements(NEW.source_refs) LOOP
          IF NOT EXISTS (SELECT 1 FROM science.analysis_runs r JOIN science.analysis_artifacts a ON a.organization_id=r.organization_id AND a.run_id=r.id
            WHERE r.organization_id=NEW.organization_id AND r.project_id=NEW.project_id AND r.dataset_id=(ref->>'datasetId')::uuid
            AND r.id=(ref->>'runId')::uuid AND a.id=(ref->>'resultId')::uuid AND a.id::text=r.run_metadata->>'resultId'
            AND r.client_execution_id IS NOT NULL AND (ref->>'featureCount')::integer=(r.run_metadata->>'featureCount')::integer
            AND ref->>'sourceSha256'=r.run_metadata->>'sourceSha256')
          THEN RAISE EXCEPTION 'Invalid project canonical result reference'; END IF;
        END LOOP;
        RETURN NEW;
      END $$
    ''')
    op.execute('CREATE TRIGGER guard_authored_record BEFORE INSERT OR UPDATE ON science.authored_records FOR EACH ROW EXECUTE FUNCTION science.guard_authored_record()')

def downgrade():
    raise RuntimeError('0019 contains authored user data; use reviewed backup recovery or a forward migration')
