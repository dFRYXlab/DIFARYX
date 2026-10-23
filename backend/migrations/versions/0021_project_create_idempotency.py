"""Project Create retries retain identity; existing project records are unchanged."""
from alembic import op

revision = '0021'
down_revision = '0020'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('''
      ALTER TABLE science.projects ADD COLUMN create_key UUID;
      ALTER TABLE science.projects ADD COLUMN create_digest TEXT;
      ALTER TABLE science.projects ADD CONSTRAINT projects_create_digest_check CHECK (
        (create_key IS NULL AND create_digest IS NULL) OR
        (create_key IS NOT NULL AND create_digest IS NOT NULL AND create_digest ~ '^[0-9a-f]{64}$')
      );
      ALTER TABLE science.projects ADD CONSTRAINT projects_create_key_unique
        UNIQUE (organization_id, owner_user_id, create_key);
    ''')


def downgrade():
    op.execute('''
      ALTER TABLE science.projects DROP CONSTRAINT projects_create_key_unique;
      ALTER TABLE science.projects DROP CONSTRAINT projects_create_digest_check;
      ALTER TABLE science.projects DROP COLUMN create_digest;
      ALTER TABLE science.projects DROP COLUMN create_key;
    ''')
