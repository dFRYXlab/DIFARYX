"""Issuer-scoped identities, controlled self-service bootstrap and Web sessions.

Existing Firebase mappings require FIREBASE_PROJECT_ID at migration time.
No existing account is linked by email. Run using the existing migration role.
"""
import os
import sqlalchemy as sa
from alembic import op

revision = '0017'
down_revision = '0016'
branch_labels = None
depends_on = None


def upgrade():
    conn = op.get_bind()
    providers = conn.execute(sa.text("SELECT DISTINCT provider_name FROM identity.auth_identities")).scalars().all()
    project = os.environ.get('FIREBASE_PROJECT_ID', '').strip()
    if 'firebase' in providers and not project:
        raise RuntimeError('FIREBASE_PROJECT_ID required to migrate existing Firebase identities')
    if any(p not in ('firebase', 'test') for p in providers):
        raise RuntimeError('Explicit issuer migration required for existing non-Firebase identities')
    op.execute('ALTER TABLE identity.auth_identities ADD COLUMN issuer TEXT')
    if project:
        conn.execute(sa.text("UPDATE identity.auth_identities SET issuer=:issuer WHERE provider_name='firebase'"),
                     {'issuer': 'https://securetoken.google.com/' + project})
    op.execute("UPDATE identity.auth_identities SET issuer='urn:difaryx:test' WHERE provider_name='test'")
    op.execute('ALTER TABLE identity.auth_identities ALTER COLUMN issuer SET NOT NULL')
    op.execute('ALTER TABLE identity.auth_identities DROP CONSTRAINT auth_identities_pkey')
    op.execute('ALTER TABLE identity.auth_identities ADD PRIMARY KEY (provider_name, issuer, provider_subject, organization_id)')
    op.execute("ALTER TABLE identity.auth_identities ADD CONSTRAINT auth_identity_issuer_check CHECK (length(issuer) BETWEEN 1 AND 2048 AND issuer=btrim(issuer))")
    # Remove the old issuer-blind entry point, rather than preserving a fallback.
    op.execute('DROP FUNCTION identity.resolve_external_identity(TEXT, TEXT)')
    op.execute("""
      CREATE FUNCTION identity.resolve_external_identity(p_provider TEXT, p_issuer TEXT, p_subject TEXT)
      RETURNS TABLE(organization_id UUID, organization_name TEXT, user_id UUID,
                    email TEXT, user_display_name TEXT, role identity.membership_role)
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT ai.organization_id, o.display_name, ai.user_id, u.email, u.display_name, m.role
        FROM identity.auth_identities ai
        JOIN identity.users u ON (u.organization_id,u.id)=(ai.organization_id,ai.user_id)
        JOIN identity.organizations o ON o.id=ai.organization_id
        JOIN identity.memberships m ON (m.organization_id,m.user_id)=(ai.organization_id,ai.user_id)
        WHERE ai.provider_name=p_provider AND ai.issuer=p_issuer AND ai.provider_subject=p_subject
          AND u.is_active AND o.is_active
      $$
    """)
    op.execute("""
      CREATE FUNCTION identity.provision_external_identity(
        p_provider TEXT, p_issuer TEXT, p_subject TEXT, p_email TEXT,
        p_name TEXT, p_workspace TEXT, p_org UUID, p_user UUID)
      RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      BEGIN
        IF length(p_issuer) NOT BETWEEN 1 AND 2048 OR length(p_subject) NOT BETWEEN 1 AND 512
           OR p_email IS NULL OR length(p_email) NOT BETWEEN 1 AND 320
           OR length(p_workspace) NOT BETWEEN 1 AND 120 THEN
          RAISE EXCEPTION 'Invalid identity bootstrap input';
        END IF;
        PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_issuer || chr(31) || p_subject,0));
        IF EXISTS (SELECT 1 FROM identity.auth_identities WHERE provider_name=p_provider
                   AND issuer=p_issuer AND provider_subject=p_subject) THEN RETURN; END IF;
        INSERT INTO identity.organizations(id,slug,display_name) VALUES(p_org,'workspace-'||p_org::text,p_workspace);
        INSERT INTO identity.users(id,organization_id,email,display_name) VALUES(p_user,p_org,p_email,p_name);
        INSERT INTO identity.memberships(organization_id,user_id,role) VALUES(p_org,p_user,'owner');
        INSERT INTO identity.auth_identities(provider_name,issuer,provider_subject,organization_id,user_id)
          VALUES(p_provider,p_issuer,p_subject,p_org,p_user);
        PERFORM pg_catalog.set_config('app.organization_id',p_org::text,true);
        PERFORM pg_catalog.set_config('app.user_id',p_user::text,true);
        PERFORM governance.append_audit_event(p_org,p_user,'identity.provision','user',p_user::text);
      END $$
    """)
    op.execute("""
      CREATE TABLE identity.web_sessions(
        token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64),
        provider TEXT NOT NULL, issuer TEXT NOT NULL, subject TEXT NOT NULL,
        csrf_token TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    """)
    op.execute('CREATE INDEX ON identity.web_sessions(expires_at)')
    op.execute('ALTER TABLE identity.web_sessions ENABLE ROW LEVEL SECURITY')
    op.execute('ALTER TABLE identity.web_sessions FORCE ROW LEVEL SECURITY')
    op.execute("""
      CREATE FUNCTION identity.create_web_session(p_hash TEXT,p_provider TEXT,p_issuer TEXT,p_subject TEXT,p_csrf TEXT,p_ttl INTEGER)
      RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      BEGIN
        IF p_ttl NOT BETWEEN 300 AND 86400 THEN RAISE EXCEPTION 'Invalid session lifetime'; END IF;
        IF NOT EXISTS(SELECT 1 FROM identity.resolve_external_identity(p_provider,p_issuer,p_subject))
          THEN RAISE EXCEPTION 'Identity is not provisioned'; END IF;
        INSERT INTO identity.web_sessions(token_hash,provider,issuer,subject,csrf_token,expires_at)
          VALUES(p_hash,p_provider,p_issuer,p_subject,p_csrf,now()+make_interval(secs=>p_ttl));
      END $$
    """)
    op.execute("""
      CREATE FUNCTION identity.read_web_session(p_hash TEXT)
      RETURNS TABLE(provider TEXT,issuer TEXT,subject TEXT,csrf_token TEXT,expires_at TIMESTAMPTZ)
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT provider,issuer,subject,csrf_token,expires_at FROM identity.web_sessions
        WHERE token_hash=p_hash AND expires_at>now()
      $$
    """)
    op.execute("""
      CREATE FUNCTION identity.delete_web_session(p_hash TEXT) RETURNS VOID
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
        DELETE FROM identity.web_sessions WHERE token_hash=p_hash
      $$
    """)
    op.execute('REVOKE ALL ON identity.web_sessions FROM PUBLIC, difaryx_app')
    op.execute('GRANT SELECT, INSERT, DELETE ON identity.web_sessions TO difaryx_identity_resolver')
    for table in ('organizations','users','memberships','auth_identities'):
        op.execute(f'GRANT INSERT ON identity.{table} TO difaryx_identity_resolver')
    op.execute('GRANT EXECUTE ON FUNCTION governance.append_audit_event(UUID,UUID,TEXT,TEXT,TEXT) TO difaryx_identity_resolver')
    op.execute('GRANT USAGE ON SCHEMA governance TO difaryx_identity_resolver')
    op.execute('GRANT CREATE ON SCHEMA identity TO difaryx_identity_resolver')
    for signature in (
        'resolve_external_identity(TEXT,TEXT,TEXT)',
        'provision_external_identity(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,UUID,UUID)',
        'create_web_session(TEXT,TEXT,TEXT,TEXT,TEXT,INTEGER)',
        'read_web_session(TEXT)', 'delete_web_session(TEXT)',
    ):
        op.execute(f'ALTER FUNCTION identity.{signature} OWNER TO difaryx_identity_resolver')
        op.execute(f'REVOKE ALL ON FUNCTION identity.{signature} FROM PUBLIC')
        op.execute(f'GRANT EXECUTE ON FUNCTION identity.{signature} TO difaryx_app')
    op.execute('REVOKE CREATE ON SCHEMA identity FROM difaryx_identity_resolver')


def downgrade():
    # Identity issuer removal can merge accounts. An explicit reviewed reverse
    # migration is required; do not silently discard identity or session data.
    raise RuntimeError('0017 requires an explicit reviewed identity rollback migration')
