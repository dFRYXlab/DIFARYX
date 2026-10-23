"""Google login only: code + PKCE, no Drive/Gmail grants or browser provider tokens."""
import base64
import hashlib
import hmac
import secrets
import time
from urllib.parse import urlencode
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from api.db.settings import settings
from api.auth.dependencies import get_token_verifier
from api.auth.verifier import AuthTokenVerifier
from api.auth.web_session import require_web_origin
from api.auth.firebase_login import authenticate_google_code
from api.routes.auth_sessions import establish
from api.auth.sensitive_route import SensitiveAuthRoute

router = APIRouter(prefix='/auth/google', tags=['Web Authentication'], route_class=SensitiveAuthRoute)
LOGIN_COOKIE = '__Host-difaryx-login'


def config():
    if not (settings.AUTH_PROVIDER == 'firebase' and settings.GOOGLE_LOGIN_CLIENT_ID and
            settings.GOOGLE_LOGIN_CLIENT_SECRET and settings.FIREBASE_WEB_API_KEY and settings.WEB_ORIGIN):
        raise HTTPException(503, 'Google login is not configured')
    return settings.GOOGLE_LOGIN_CLIENT_SECRET.get_secret_value().encode()


def signed(value, secret):
    return hmac.new(secret, value.encode(), hashlib.sha256).hexdigest()


def proof(cookie, secret):
    verifier = signed('pkce:' + cookie, secret)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    return verifier, challenge


@router.post('/start')
async def start(request: Request, response: Response):
    require_web_origin(request)
    secret = config()
    raw = f'{int(time.time())}.{secrets.token_urlsafe(32)}'
    cookie = raw + '.' + signed(raw, secret)
    _, challenge = proof(cookie, secret)
    response.set_cookie(LOGIN_COOKIE, cookie, max_age=600, secure=True, httponly=True, samesite='lax', path='/')
    response.headers['Cache-Control'] = 'no-store'
    query = urlencode(dict(client_id=settings.GOOGLE_LOGIN_CLIENT_ID, response_type='code',
        redirect_uri=settings.WEB_ORIGIN.rstrip('/') + '/api/v1/auth/google/callback',
        scope='openid email profile', state=hashlib.sha256(cookie.encode()).hexdigest(),
        nonce=signed('nonce:' + cookie, secret), code_challenge=challenge, code_challenge_method='S256'))
    return {'authorizationUrl': 'https://accounts.google.com/o/oauth2/v2/auth?' + query}


@router.get('/callback')
async def callback(request: Request, verifier: AuthTokenVerifier = Depends(get_token_verifier)):
    secret = config()
    cookie = request.cookies.get(LOGIN_COOKIE, '')
    try:
        timestamp, random, signature = cookie.split('.')
        age = time.time() - int(timestamp)
        if not 0 <= age <= 600 or not hmac.compare_digest(signature, signed(timestamp + '.' + random, secret)):
            raise ValueError()
        state = request.query_params.get('state', '')
        if not hmac.compare_digest(state, hashlib.sha256(cookie.encode()).hexdigest()):
            raise ValueError()
        code = request.query_params.get('code')
        if not code or len(code) > 4096:
            raise ValueError()
    except (ValueError, TypeError):
        raise HTTPException(401, 'Google login state is invalid or expired') from None
    try:
        identity = await authenticate_google_code(code, proof(cookie, secret)[0], signed('nonce:' + cookie, secret),
            settings.WEB_ORIGIN.rstrip('/') + '/api/v1/auth/google/callback', verifier)
    except Exception:
        raise HTTPException(401, 'Google sign-in could not be verified') from None
    response = RedirectResponse(settings.WEB_ORIGIN.rstrip('/') + '/workspace', status_code=303)
    await establish(identity, 'My Workspace', response)
    response.delete_cookie(LOGIN_COOKIE, path='/', secure=True, httponly=True, samesite='lax')
    return response
