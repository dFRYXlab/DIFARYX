"""Provisional Firebase adapter; application authorization never consumes SDK objects."""
import asyncio
import logging
from typing import Optional
import firebase_admin
from firebase_admin import auth
from api.auth.models import VerifiedExternalIdentity
logger = logging.getLogger('difaryx.auth.firebase_verifier')

class FirebaseTokenVerifier:
    """Production token verifier utilizing the official Firebase Admin SDK."""

    def __init__(self, project_id: Optional[str] = None):
        if not project_id or not project_id.strip():
            raise RuntimeError("FIREBASE_PROJECT_ID must be explicitly configured for Firebase authentication")
        self.project_id = project_id.strip()
        self.issuer = f"https://securetoken.google.com/{self.project_id}"
        try:
            # Named, explicitly pinned app: ADC supplies credentials, never the audience.
            name = f"difaryx-auth-{self.project_id}"
            try:
                self.app = firebase_admin.get_app(name)
            except ValueError:
                self.app = firebase_admin.initialize_app(options={"projectId": self.project_id}, name=name)
            if self.app.project_id != self.project_id:
                raise RuntimeError("Firebase Admin application project does not match configured trust")
            if self.app:
                logger.info("Firebase Admin SDK successfully initialized.")
        except Exception as e:
            logger.error("Firebase Admin initialization failed")
            raise

    async def verify(self, token: str) -> VerifiedExternalIdentity:
        try:
            # verify_id_token performs signature, expiration, issuer, and audience checks
            decoded_claims = await asyncio.to_thread(auth.verify_id_token, token, app=self.app, check_revoked=True)
            if decoded_claims.get("iss") != self.issuer or decoded_claims.get("aud") != self.project_id:
                raise ValueError("Identity provider trust mismatch")
            subject = decoded_claims.get("uid")
            email = decoded_claims.get("email")

            if not subject:
                raise ValueError("Token missing subject (uid) claim")

            return VerifiedExternalIdentity(
                provider="firebase",
                issuer=self.issuer,
                subject=subject,
                email=email,
                email_verified=decoded_claims.get("email_verified") is True,
                display_name=decoded_claims.get("name"),
            )
        except Exception as e:
            logger.warning("Firebase token verification failed")
            raise ValueError("Invalid authentication token") from None


