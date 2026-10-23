import logging
import sqlalchemy as sa
from typing import List, Dict, Any
from api.db.engine import engine

logger = logging.getLogger("difaryx.db.bootstrap_identity")


class BootstrapIdentityRepository:
    """Handles external identity resolution before RLS organization context is established."""

    @staticmethod
    async def resolve(provider_name: str, provider_subject: str, issuer: str) -> List[Dict[str, Any]]:
        """Invokes resolve_external_identity SECURITY DEFINER function under a short-lived connection."""
        # 1. Defense-in-depth: Trim and normalize parameters
        norm_provider = provider_name.strip().lower()
        norm_subject = provider_subject.strip()
        if not issuer or not issuer.strip() or len(issuer) > 2048:
            raise ValueError("Invalid issuer")

        # Input validations matching database constraint lengths
        if not norm_provider or len(norm_provider) > 100:
            raise ValueError("Invalid provider_name format or length")
        if not norm_subject or len(norm_subject) > 512:
            raise ValueError("Invalid provider_subject format or length")

        try:
            async with engine.connect() as conn:
                res = await conn.execute(
                    sa.text("""
                        SELECT
                            organization_id,
                            organization_name,
                            user_id,
                            email,
                            user_display_name,
                            role
                        FROM identity.resolve_external_identity(:provider_name, :issuer, :provider_subject)
                    """),
                    {"provider_name": norm_provider, "issuer": issuer.strip(), "provider_subject": norm_subject}
                )
                mappings = [dict(row._mapping) for row in res.fetchall()]
                logger.info(f"Resolved external identity mappings count: {len(mappings)}")
                return mappings

        except Exception:
            logger.error("Bootstrap identity resolution failed")
            raise

    @staticmethod
    async def provision(identity, workspace_name: str):
        from uuid import uuid4
        async with engine.begin() as conn:
            await conn.execute(sa.text('''SELECT identity.provision_external_identity(
              :provider,:issuer,:subject,:email,:name,:workspace,:org,:user)'''),
              dict(provider=identity.provider, issuer=identity.issuer, subject=identity.subject,
                   email=identity.email, name=identity.display_name, workspace=workspace_name,
                   org=uuid4(), user=uuid4()))
