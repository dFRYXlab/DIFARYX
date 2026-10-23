import logging
from typing import Optional
from uuid import UUID
from fastapi import Request, Response, Depends, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from api.db.settings import settings
from api.db.bootstrap_identity import BootstrapIdentityRepository
from api.auth.models import VerifiedExternalIdentity, UserMapping, AuthenticatedUserContext
from api.auth.session_manager import EphemeralSession
from api.auth.verifier import AuthTokenVerifier, get_token_verifier as verifier_factory
from api.errors import (
    DIFARYXException,
    AuthenticationRequiredException,
    InvalidOrganizationContextException,
    OrganizationAccessDeniedException
)

logger = logging.getLogger("difaryx.auth.dependencies")
security = HTTPBearer(auto_error=False)

# Cache verifier instance to avoid redundant Firebase app initializations
_verifier_instance: Optional[AuthTokenVerifier] = None


def get_token_verifier() -> AuthTokenVerifier:
    """Dependency to retrieve the configured token verifier."""
    global _verifier_instance
    if _verifier_instance is None:
        _verifier_instance = verifier_factory(
            app_env=settings.APP_ENV,
            provider=settings.AUTH_PROVIDER,
            project_id=settings.FIREBASE_PROJECT_ID
        )
    return _verifier_instance


async def get_verified_identity(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    verifier: AuthTokenVerifier = Depends(get_token_verifier)
) -> VerifiedExternalIdentity:
    """Extracts and verifies Bearer token claims, returning a VerifiedExternalIdentity."""
    if not credentials or not credentials.credentials:
        from api.auth.web_session import cookie_identity
        return await cookie_identity(request)

    try:
        return await verifier.verify(credentials.credentials)
    except Exception as e:
        logger.warning("Token verification failed")
        raise AuthenticationRequiredException("Token verification failed") from None


async def get_user_context(
    identity: VerifiedExternalIdentity = Depends(get_verified_identity)
) -> AuthenticatedUserContext:
    """Resolves internal organization mappings for the verified identity, raising ACCOUNT_NOT_PROVISIONED if unmapped."""
    try:
        mappings_raw = await BootstrapIdentityRepository.resolve(
            provider_name=identity.provider,
            provider_subject=identity.subject,
            issuer=identity.issuer,
        )
    except Exception as e:
        logger.error("Database identity resolution failed")
        raise DIFARYXException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            error_code="INTERNAL_SERVER_ERROR",
            message="Database resolution error during authentication bootstrap"
        )

    if not mappings_raw:
        logger.info("Unmapped external identity rejected")
        raise DIFARYXException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            error_code="ACCOUNT_NOT_PROVISIONED",
            message="This external account is not provisioned in the DIFARYX registry."
        )

    # Map to pydantic models
    user_mappings = []
    first_row = mappings_raw[0]
    for row in mappings_raw:
        user_mappings.append(UserMapping(
            organization_id=row["organization_id"],
            organization_name=row["organization_name"],
            user_id=row["user_id"],
            email=row["email"],
            user_display_name=row["user_display_name"],
            role=row["role"]
        ))

    return AuthenticatedUserContext(
        provider=identity.provider,
        issuer=identity.issuer,
        subject=identity.subject,
        email=first_row["email"],
        display_name=first_row["user_display_name"],
        mappings=user_mappings
    )


async def get_active_organization(
    request: Request,
    context: AuthenticatedUserContext = Depends(get_user_context)
) -> AuthenticatedUserContext:
    """Resolves and validates the Active-Organization context for tenant-scoped operations."""
    active_org_header = request.headers.get("Active-Organization")
    if not active_org_header:
        raise InvalidOrganizationContextException("The 'Active-Organization' header is required for this operation")

    try:
        active_org_id = UUID(active_org_header.strip())
    except ValueError:
        raise InvalidOrganizationContextException("The 'Active-Organization' header must be a valid UUID")

    # Verify membership
    target_mapping = None
    for m in context.mappings:
        if m.organization_id == active_org_id:
            target_mapping = m
            break

    if not target_mapping:
        logger.warning(f"Access denied: organization '{active_org_id}' is not in user mappings.")
        raise OrganizationAccessDeniedException("You do not have access to the requested organization")

    # Set active tenant properties
    context.active_organization_id = target_mapping.organization_id
    context.active_user_id = target_mapping.user_id
    context.active_role = target_mapping.role

    return context


async def get_live_session(
    request: Request,
    response: Response = None,
) -> EphemeralSession:
    """
    Dependency to resolve or create an isolated anonymous live demo session.
    Reads HttpOnly cookie 'difaryx_live_session' or 'X-Session-ID' header.
    Sets the HttpOnly session cookie on the response if newly generated.
    """
    from api.auth.session_manager import (
        session_registry,
        SESSION_COOKIE_NAME,
        SESSION_TTL_SECONDS,
    )

    incoming_id = request.cookies.get(SESSION_COOKIE_NAME) or request.headers.get("X-Session-ID")
    session, is_new = session_registry.get_or_create_session(incoming_id)

    # Attach to request state
    request.state.session = session

    if response is not None and (is_new or incoming_id != session.session_id):
        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=session.session_id,
            max_age=SESSION_TTL_SECONDS,
            httponly=True,
            samesite="lax",
            secure=request.url.scheme == "https",
        )
        response.headers["X-Session-ID"] = session.session_id

    return session


async def check_session_upload_quota(
    request: Request,
    session: EphemeralSession = Depends(get_live_session),
) -> EphemeralSession:
    """Dependency verifying that the anonymous session has not exceeded upload quota (max 5)."""
    from api.auth.session_manager import session_registry, MAX_UPLOADS_PER_SESSION

    if not session_registry.can_upload(session.session_id):
        raise DIFARYXException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            error_code="SESSION_UPLOAD_QUOTA_EXCEEDED",
            message=f"Anonymous session upload limit of {MAX_UPLOADS_PER_SESSION} files reached. Please refresh or create a new session.",
        )
    return session
