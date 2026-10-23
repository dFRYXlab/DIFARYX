"""DIFARYX Web sessions. No provider credentials are retained in this store."""
import hashlib
import secrets
from datetime import datetime, timezone
from fastapi import Request, HTTPException
import sqlalchemy as sa
from api.db.engine import engine
from api.db.settings import settings
from api.auth.models import VerifiedExternalIdentity

COOKIE = '__Host-difaryx-session'


def digest(value: str) -> str:
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def require_web_origin(request: Request):
    origin = settings.WEB_ORIGIN
    if not origin or request.headers.get('origin') != origin.rstrip('/'):
        raise HTTPException(403, 'Web request origin rejected')


class WebSessionRepository:
    async def create(self, identity: VerifiedExternalIdentity):
        token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        async with engine.begin() as conn:
            await conn.execute(sa.text('SELECT identity.create_web_session(:hash,:provider,:issuer,:subject,:csrf,:ttl)'),
                dict(hash=digest(token), provider=identity.provider, issuer=identity.issuer,
                     subject=identity.subject, csrf=csrf, ttl=settings.WEB_SESSION_TTL_SECONDS))
        return token, csrf

    async def read(self, token: str):
        if not token or len(token) > 128:
            return None
        async with engine.connect() as conn:
            row = (await conn.execute(sa.text('SELECT * FROM identity.read_web_session(:hash)'),
                                      dict(hash=digest(token)))).mappings().first()
        if not row or row['expires_at'] <= datetime.now(timezone.utc):
            return None
        return dict(row)

    async def delete(self, token: str):
        async with engine.begin() as conn:
            await conn.execute(sa.text('SELECT identity.delete_web_session(:hash)'), dict(hash=digest(token)))


sessions = WebSessionRepository()


async def cookie_identity(request: Request) -> VerifiedExternalIdentity:
    token = request.cookies.get(COOKIE)
    row = await sessions.read(token) if token else None
    if not row:
        raise HTTPException(401, 'DIFARYX session is missing or expired')
    if request.method not in ('GET', 'HEAD', 'OPTIONS'):
        require_web_origin(request)
        supplied = request.headers.get('X-CSRF-Token', '')
        if not supplied or not secrets.compare_digest(supplied, row['csrf_token']):
            raise HTTPException(403, 'CSRF token rejected')
    request.state.web_session = row
    return VerifiedExternalIdentity(provider=row['provider'], issuer=row['issuer'], subject=row['subject'])
