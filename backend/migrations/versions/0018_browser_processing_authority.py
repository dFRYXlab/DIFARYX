"""Dataset-linked immutable browser-computed results on existing run/artifact tables."""
from alembic import op

revision = '0018'
down_revision = '0017'
branch_labels = None
depends_on = None

def upgrade():
    op.execute('ALTER TABLE science.analysis_runs ADD COLUMN dataset_id UUID')
    op.execute('ALTER TABLE science.analysis_runs ADD COLUMN client_execution_id UUID')
    op.execute('ALTER TABLE science.analysis_runs ADD COLUMN request_sha256 TEXT')
    op.execute("ALTER TABLE science.analysis_runs ADD CONSTRAINT browser_run_identity_complete CHECK (client_execution_id IS NULL OR (dataset_id IS NOT NULL AND request_sha256 IS NOT NULL AND request_sha256 ~ '^[0-9a-f]{64}$' AND run_status='completed'))")
    op.execute('ALTER TABLE science.datasets ADD CONSTRAINT datasets_project_identity_uq UNIQUE (organization_id, project_id, id)')
    op.execute('ALTER TABLE science.analysis_runs ADD CONSTRAINT browser_run_dataset_fk FOREIGN KEY (organization_id, project_id, dataset_id) REFERENCES science.datasets(organization_id, project_id, id) ON DELETE RESTRICT')
    op.execute('CREATE UNIQUE INDEX browser_execution_identity_uq ON science.analysis_runs(organization_id, client_execution_id) WHERE client_execution_id IS NOT NULL')
    op.execute('CREATE INDEX browser_dataset_runs_idx ON science.analysis_runs(organization_id, dataset_id, created_at)')
    # Reuse existing project-aware RLS. Application login cannot delete immutable records.
    op.execute('GRANT SELECT, INSERT ON science.analysis_runs, science.analysis_artifacts TO difaryx_app')
    op.execute("""
      CREATE FUNCTION science.protect_browser_processing_record() RETURNS trigger
      LANGUAGE plpgsql SET search_path=pg_catalog AS $$
      BEGIN
        IF TG_TABLE_NAME='analysis_runs' THEN
          IF OLD.client_execution_id IS NOT NULL THEN RAISE EXCEPTION 'Canonical processing runs are immutable'; END IF;
        ELSE
          IF EXISTS (SELECT 1 FROM science.analysis_runs r WHERE r.organization_id=OLD.organization_id AND r.id=OLD.run_id AND r.client_execution_id IS NOT NULL)
          THEN RAISE EXCEPTION 'Canonical result artifacts are immutable'; END IF;
        END IF;
        IF TG_OP='DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END $$
    """)
    for table in ('analysis_runs', 'analysis_artifacts'):
        op.execute(f'CREATE TRIGGER protect_browser_processing_record BEFORE UPDATE OR DELETE ON science.{table} FOR EACH ROW EXECUTE FUNCTION science.protect_browser_processing_record()')

def downgrade():
    raise RuntimeError('0018 requires reviewed archival/recovery; do not discard canonical dataset/run identity')
