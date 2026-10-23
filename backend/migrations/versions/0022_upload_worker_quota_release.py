"""Allow the existing expiry worker to release terminal upload reservations.

Revision ID: 0022
Revises: 0021

No tables, record values, RLS policies or source objects are changed. The
existing SECURITY DEFINER function retains its tenant-context checks and
reserved-only, row-locked, repeat-safe release contract.
"""
from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT EXECUTE ON FUNCTION governance.release_storage_reservation(UUID, UUID, TEXT) TO difaryx_validation_worker")


def downgrade() -> None:
    op.execute("REVOKE EXECUTE ON FUNCTION governance.release_storage_reservation(UUID, UUID, TEXT) FROM difaryx_validation_worker")
