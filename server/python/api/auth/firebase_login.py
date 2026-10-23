"""Provider-specific credential exchange. Responses and secrets are never logged."""
import asyncio
import json
import urllib.request
from api.db.settings import settings
from api.auth.verifier import AuthTokenVerifier


def post_json(url, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(req, timeout=20) as response:
        return json.loads(response.read(128_000))


async def authenticate_google_code(code, verifier_string, nonce, callback, verifier):
    from urllib.parse import urlencode, quote
    from google.oauth2 import id_token
    from google.auth.transport.requests import Request
    def exchange():
        try:
            req = urllib.request.Request('https://oauth2.googleapis.com/token', method='POST',
                headers={'Content-Type': 'application/x-www-form-urlencoded'}, data=urlencode(dict(
                    code=code, client_id=settings.GOOGLE_LOGIN_CLIENT_ID,
                    client_secret=settings.GOOGLE_LOGIN_CLIENT_SECRET.get_secret_value(),
                    redirect_uri=callback, grant_type='authorization_code', code_verifier=verifier_string)).encode())
            with urllib.request.urlopen(req, timeout=20) as response:
                google_token = json.loads(response.read(128_000))['id_token']
            claims = id_token.verify_oauth2_token(google_token, Request(), settings.GOOGLE_LOGIN_CLIENT_ID)
            if claims.get('nonce') != nonce:
                raise ValueError('Google nonce mismatch')
            data = post_json('https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=' +
                quote(settings.FIREBASE_WEB_API_KEY.get_secret_value(), safe=''), dict(
                    postBody=urlencode(dict(id_token=google_token, providerId='google.com')),
                    requestUri=callback, returnSecureToken=True))
            return data['idToken']
        except Exception:
            raise ValueError('Google identity exchange failed') from None
    return await verifier.verify(await asyncio.to_thread(exchange))


async def authenticate_password(email: str, password: str, verifier: AuthTokenVerifier):
    if not settings.FIREBASE_WEB_API_KEY:
        raise RuntimeError('Firebase email login is not configured')
    key = settings.FIREBASE_WEB_API_KEY.get_secret_value()
    def exchange():
        from urllib.parse import quote
        req = urllib.request.Request(
            'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + quote(key, safe=''),
            data=json.dumps(dict(email=email, password=password, returnSecureToken=True)).encode(),
            headers={'Content-Type': 'application/json'}, method='POST')
        try:
            with urllib.request.urlopen(req, timeout=20) as response:
                # ID token is consumed once. Refresh token is discarded, not stored.
                data = json.loads(response.read(128_000))
                return data['idToken']
        except Exception:
            raise ValueError('Identity-provider sign-in failed') from None
    token = await asyncio.to_thread(exchange)
    return await verifier.verify(token)
