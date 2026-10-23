import logging
import os
from typing import Protocol, Optional
from api.auth.models import VerifiedExternalIdentity

logger = logging.getLogger("difaryx.auth.verifier")


class AuthTokenVerifier(Protocol):
    """Protocol defining token verification behaviors."""
    async def verify(self, token: str) -> VerifiedExternalIdentity:
        """Decodes and validates JWT claims, returning a verified identity."""
        ...


class TestTokenVerifier:
    """Mock verifier used only for testing and development scopes."""

    def __init__(self, app_env: str):
        if app_env not in ("test", "development"):
            raise RuntimeError(f"Security Violation: TestTokenVerifier instantiated under forbidden environment: '{app_env}'")
        self.app_env = app_env
        logger.warning(f"Active Mock Authenticator: TestTokenVerifier running in environment '{app_env}'")

    async def verify(self, token: str) -> VerifiedExternalIdentity:
        # Fixed, opt-in LOCAL integration assertions, never customer authentication.
        # Keep ordinary mock identities unverified for enrollment-negative tests.
        if token.startswith("local-integration:"):
            if (self.app_env not in ("development", "test")
                    or os.getenv("APP_ENV") not in ("development", "test")
                    or os.getenv("AUTH_PROVIDER") != "test"
                    or os.getenv("DIFARYX_LOCAL_INTEGRATION_IDENTITIES") != "1"):
                raise ValueError("Local integration identities are not enabled")
            profiles = {
                "local-integration:user-a": ("l1a-user-a", "local-a@example.test", "Local User A"),
                "local-integration:user-b": ("l1a-user-b", "local-b@example.test", "Local User B"),
            }
            if token not in profiles:
                raise ValueError("Unknown local integration identity profile")
            subject, email, name = profiles[token]
            return VerifiedExternalIdentity(provider="test", issuer="urn:difaryx:test",
                                            subject=subject, email=email, email_verified=True,
                                            display_name=name)
        # Expected mock token format: "mock:provider_name|provider_subject|email"
        if not token.startswith("mock:"):
            raise ValueError("Invalid mock token format (must start with 'mock:')")

        payload = token[5:]
        parts = payload.split("|")
        if len(parts) < 2:
            raise ValueError("Malformed mock token payload")

        provider = parts[0].strip()
        subject = parts[1].strip()
        email = parts[2].strip() if len(parts) > 2 else None

        return VerifiedExternalIdentity(
            provider=provider,
            issuer="urn:difaryx:test",
            subject=subject,
            email=email
        )


def get_token_verifier(app_env: str, provider: str, project_id: Optional[str] = None) -> AuthTokenVerifier:
    """Token verifier factory with strict security environment guards."""
    if provider == "test":
        if app_env in ("production", "staging"):
            raise RuntimeError(f"Security Violation: Test authentication provider is prohibited in environment '{app_env}'.")
        return TestTokenVerifier(app_env)
    elif provider == "firebase":
        if app_env in ("production", "staging") and os.getenv("FIREBASE_AUTH_EMULATOR_HOST"):
            raise RuntimeError("Firebase emulator authentication is prohibited in production/staging")
        from api.auth.firebase_verifier import FirebaseTokenVerifier
        return FirebaseTokenVerifier(project_id)
    else:
        raise ValueError(f"Unsupported authentication provider: '{provider}'")
