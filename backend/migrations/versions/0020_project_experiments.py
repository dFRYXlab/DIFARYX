"""Minimum editable project Experiment; scientific records retain their authority."""
from alembic import op

revision = '0020'
down_revision = '0019'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('''
      CREATE TABLE science.experiments (
        id UUID NOT NULL DEFAULT uuid_generate_v4(),
        organization_id UUID NOT NULL,
        project_id UUID NOT NULL,
        creator_id UUID NOT NULL,
        updated_by UUID NOT NULL,
        create_key UUID NOT NULL,
        create_digest TEXT NOT NULL CHECK (create_digest ~ '^[0-9a-f]{64}$'),
        metadata JSONB NOT NULL CHECK (jsonb_typeof(metadata)='object' AND octet_length(metadata::text)<=65536),
        conditions JSONB NOT NULL CHECK (jsonb_typeof(conditions)='object' AND octet_length(conditions::text)<=65536),
        dataset_id UUID,
        source_sha256 TEXT,
        revision INTEGER NOT NULL DEFAULT 1 CHECK (revision>0),
        conditions_revision INTEGER NOT NULL DEFAULT 1 CHECK (conditions_revision>0),
        confirmed_revision INTEGER,
        confirmed_by UUID,
        confirmed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (organization_id,id),
        UNIQUE (organization_id,project_id,id),
        UNIQUE (organization_id,project_id,create_key),
        FOREIGN KEY (organization_id,project_id) REFERENCES science.projects(organization_id,id) ON DELETE RESTRICT,
        FOREIGN KEY (organization_id,creator_id) REFERENCES identity.users(organization_id,id) ON DELETE RESTRICT,
        FOREIGN KEY (organization_id,updated_by) REFERENCES identity.users(organization_id,id) ON DELETE RESTRICT,
        FOREIGN KEY (organization_id,confirmed_by) REFERENCES identity.users(organization_id,id) ON DELETE RESTRICT,
        FOREIGN KEY (organization_id,dataset_id) REFERENCES science.datasets(organization_id,id) ON DELETE RESTRICT,
        CHECK ((dataset_id IS NULL AND source_sha256 IS NULL) OR (dataset_id IS NOT NULL AND source_sha256 IS NOT NULL AND source_sha256 ~ '^[0-9a-f]{64}$')),
        CHECK ((confirmed_revision IS NULL AND confirmed_by IS NULL AND confirmed_at IS NULL) OR
               (confirmed_revision IS NOT NULL AND confirmed_revision=conditions_revision AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL))
      )
    ''')
    op.execute('ALTER TABLE science.experiments ENABLE ROW LEVEL SECURITY')
    op.execute('ALTER TABLE science.experiments FORCE ROW LEVEL SECURITY')
    visible = '''organization_id=identity.current_organization_id() AND EXISTS
      (SELECT 1 FROM science.projects p WHERE p.organization_id=experiments.organization_id AND p.id=experiments.project_id)'''
    writable = '''organization_id=identity.current_organization_id() AND EXISTS
      (SELECT 1 FROM science.projects p WHERE p.organization_id=experiments.organization_id AND p.id=experiments.project_id AND
        (p.owner_user_id=identity.current_user_id() OR EXISTS
          (SELECT 1 FROM identity.memberships m WHERE m.organization_id=p.organization_id AND m.user_id=identity.current_user_id() AND m.role IN ('owner','admin')) OR EXISTS
          (SELECT 1 FROM science.project_memberships pm WHERE pm.organization_id=p.organization_id AND pm.project_id=p.id AND pm.user_id=identity.current_user_id() AND pm.role IN ('lead','member'))))'''
    op.execute(f'CREATE POLICY experiment_read ON science.experiments FOR SELECT USING ({visible})')
    op.execute(f'CREATE POLICY experiment_insert ON science.experiments FOR INSERT WITH CHECK ({writable} AND creator_id=identity.current_user_id() AND updated_by=identity.current_user_id())')
    op.execute(f'CREATE POLICY experiment_update ON science.experiments FOR UPDATE USING ({writable}) WITH CHECK ({writable} AND updated_by=identity.current_user_id())')
    op.execute('GRANT SELECT, INSERT, UPDATE ON science.experiments TO difaryx_app')
    op.execute('''CREATE FUNCTION science.guard_experiment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
      BEGIN
        IF NEW.dataset_id IS NOT NULL AND NOT EXISTS
          (SELECT 1 FROM science.datasets d WHERE d.organization_id=NEW.organization_id AND d.id=NEW.dataset_id AND d.project_id=NEW.project_id)
        THEN RAISE EXCEPTION 'Experiment Dataset must belong to its project'; END IF;
        IF TG_OP='INSERT' THEN RETURN NEW; END IF;
        IF (NEW.id,NEW.organization_id,NEW.project_id,NEW.creator_id,NEW.create_key,NEW.create_digest,NEW.created_at)
          IS DISTINCT FROM (OLD.id,OLD.organization_id,OLD.project_id,OLD.creator_id,OLD.create_key,OLD.create_digest,OLD.created_at)
        THEN RAISE EXCEPTION 'Experiment identity is immutable'; END IF;
        IF NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Experiment revision must advance once'; END IF;
        IF NEW.conditions_revision<>OLD.conditions_revision+(CASE WHEN NEW.conditions IS DISTINCT FROM OLD.conditions THEN 1 ELSE 0 END)
        THEN RAISE EXCEPTION 'Condition revision must match its snapshot'; END IF;
        RETURN NEW;
      END $$''')
    op.execute('CREATE TRIGGER guard_experiment BEFORE INSERT OR UPDATE ON science.experiments FOR EACH ROW EXECUTE FUNCTION science.guard_experiment()')


def downgrade():
    raise RuntimeError('0020 contains user Experiments; use reviewed forward migration or backup recovery')
