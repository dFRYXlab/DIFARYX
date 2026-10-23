"""Cookie-authenticated Web boundary; bearer authentication remains separate."""
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, SecretStr, Field
from api.auth.dependencies import get_token_verifier
from api.auth.models import VerifiedExternalIdentity
from api.auth.verifier import AuthTokenVerifier
from api.auth.firebase_login import authenticate_password
from api.auth.web_session import COOKIE, sessions, require_web_origin, cookie_identity
from api.db.bootstrap_identity import BootstrapIdentityRepository
from api.db.settings import settings
from api.auth.sensitive_route import SensitiveAuthRoute

router = APIRouter(prefix='/auth', tags=['Web Authentication'], route_class=SensitiveAuthRoute)


class EmailLogin(BaseModel):
    email: str = Field(max_length=320)
    password: SecretStr
    workspace_name: str = Field(default='My Workspace', min_length=1, max_length=120)


class IdentityExchange(BaseModel):
    id_token: SecretStr
    workspace_name: str = Field(default='My Workspace', min_length=1, max_length=120)


async def resolve_or_provision(identity: VerifiedExternalIdentity, workspace: str):
    rows = await BootstrapIdentityRepository.resolve(identity.provider, identity.subject, identity.issuer)
    if not rows:
        if not settings.PUBLIC_BETA_SELF_SERVICE:
            raise HTTPException(403, 'Account is not provisioned; self-service enrollment is disabled')
        if not identity.email_verified or not identity.email:
            raise HTTPException(403, 'Verify your identity-provider email before creating a workspace')
        await BootstrapIdentityRepository.provision(identity, workspace.strip() or 'My Workspace')
        rows = await BootstrapIdentityRepository.resolve(identity.provider, identity.subject, identity.issuer)
    if not rows:
        raise HTTPException(403, 'Account or membership is inactive')
    return rows


def payload(rows, csrf):
    first = rows[0]
    return dict(csrfToken=csrf, user=dict(name=first['user_display_name'] or 'Researcher',
                email=first['email'], provider='server', userId=str(first['user_id'])),
                memberships=[dict(organizationId=str(r['organization_id']), userId=str(r['user_id'])) for r in rows])


async def establish(identity, workspace, response):
    rows = await resolve_or_provision(identity, workspace)
    token, csrf = await sessions.create(identity)
    response.set_cookie(COOKIE, token, max_age=settings.WEB_SESSION_TTL_SECONDS,
                        secure=True, httponly=True, samesite='lax', path='/')
    response.headers['Cache-Control'] = 'no-store'
    return payload(rows, csrf)


@router.post('/login')
async def email_login(body: EmailLogin, request: Request, response: Response,
                      verifier: AuthTokenVerifier = Depends(get_token_verifier)):
    require_web_origin(request)  # includes login-CSRF defense before a session exists
    if settings.AUTH_PROVIDER != 'firebase':
        raise HTTPException(503, 'Email provider adapter is unavailable')
    try:
        identity = await authenticate_password(body.email, body.password.get_secret_value(), verifier)
    except RuntimeError:
        raise HTTPException(503, 'Identity-provider login is not configured') from None
    except Exception:
        raise HTTPException(401, 'Sign-in could not be verified') from None
    return await establish(identity, body.workspace_name, response)


@router.post('/session')
async def identity_exchange(body: IdentityExchange, request: Request, response: Response,
                            verifier: AuthTokenVerifier = Depends(get_token_verifier)):
    # One-shot provider identity exchange supports other adapters without giving
    # application services provider objects or retaining provider refresh tokens.
    require_web_origin(request)
    try:
        identity = await verifier.verify(body.id_token.get_secret_value())
    except Exception:
        raise HTTPException(401, 'Identity could not be verified') from None
    return await establish(identity, body.workspace_name, response)


@router.get('/session')
async def restore(request: Request, response: Response):
    identity = await cookie_identity(request)
    rows = await BootstrapIdentityRepository.resolve(identity.provider, identity.subject, identity.issuer)
    if not rows:
        raise HTTPException(401, 'Account or membership is inactive')
    response.headers['Cache-Control'] = 'no-store'
    return payload(rows, request.state.web_session['csrf_token'])


@router.delete('/session')
async def logout(request: Request, response: Response):
    await cookie_identity(request)  # origin + CSRF required
    await sessions.delete(request.cookies[COOKIE])
    response.delete_cookie(COOKIE, path='/', secure=True, httponly=True, samesite='lax')
    response.headers['Cache-Control'] = 'no-store'
    return {'loggedOut': True}
