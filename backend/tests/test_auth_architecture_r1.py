"""Mocked boundary tests, NOT Firebase/PostgreSQL acceptance tests."""
import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4
import unittest
import inspect
from contextlib import ExitStack
from fastapi import FastAPI, Request, Depends
from fastapi.testclient import TestClient
from api.auth.models import VerifiedExternalIdentity
from api.auth.verifier import TestTokenVerifier, get_token_verifier
from api.auth.firebase_verifier import FirebaseTokenVerifier
from api.auth.web_session import COOKIE, sessions, digest, cookie_identity
from api.auth.dependencies import get_token_verifier as dependency_verifier
from api.routes import auth_sessions, google_login
from api.db.settings import settings


def external(issuer='https://identity.example/one'):
    return VerifiedExternalIdentity(provider='independent', issuer=issuer, subject='subject-one',
                                    email='scientist@example.test', email_verified=True)


def mapping():
    return dict(organization_id=uuid4(), organization_name='Owned Workspace', user_id=uuid4(),
                email='scientist@example.test', user_display_name='Scientist', role='owner')


def make_client(monkeypatch):
    monkeypatch.setattr(settings, 'WEB_ORIGIN', 'https://web.example.test')
    monkeypatch.setattr(settings, 'PUBLIC_BETA_SELF_SERVICE', True)
    app = FastAPI()
    app.include_router(auth_sessions.router, prefix='/api/v1')
    app.include_router(google_login.router, prefix='/api/v1')
    from api.routes.projects import router as projects
    from api.routes.organizations import router as organizations
    app.include_router(projects, prefix='/api/v1')
    app.include_router(organizations, prefix='/api/v1')
    app.dependency_overrides[dependency_verifier] = lambda: SimpleNamespace(verify=AsyncMock(return_value=external()))
    @app.post('/mutation')
    async def mutation(identity=Depends(cookie_identity)):
        return {'issuer': identity.issuer}
    return TestClient(app, base_url='https://web.example.test')


def test_firebase_requires_explicit_project():
    with unittest.TestCase().assertRaisesRegex(RuntimeError, 'FIREBASE_PROJECT_ID'):
        FirebaseTokenVerifier(None)


def test_firebase_pins_named_app_and_verification():
    claims = dict(uid='subject', iss='https://securetoken.google.com/configured-project',
                  aud='configured-project', email='scientist@example.test', email_verified=True)
    app = SimpleNamespace(project_id='configured-project')
    with patch('api.auth.firebase_verifier.firebase_admin.get_app', side_effect=ValueError), \
         patch('api.auth.firebase_verifier.firebase_admin.initialize_app', return_value=app) as initialize, \
         patch('api.auth.firebase_verifier.auth.verify_id_token', return_value=claims) as verify:
        adapter = FirebaseTokenVerifier('configured-project')
        result = asyncio.run(adapter.verify('synthetic-test-token'))
        initialize.assert_called_once_with(options={'projectId': 'configured-project'}, name='difaryx-auth-configured-project')
        verify.assert_called_once_with('synthetic-test-token', app=app, check_revoked=True)
        assert result.issuer == claims['iss']
        claims['aud'] = 'different-project'
        with unittest.TestCase().assertRaises(ValueError):
            asyncio.run(adapter.verify('synthetic-test-token'))


def test_test_adapter_and_emulator_prohibited(env, monkeypatch):
    with unittest.TestCase().assertRaises(RuntimeError):
        get_token_verifier(env, 'test')
    monkeypatch.setenv('FIREBASE_AUTH_EMULATOR_HOST', 'localhost:9099')
    with unittest.TestCase().assertRaises(RuntimeError):
        get_token_verifier(env, 'firebase', 'configured-project')


def test_provider_neutral_existing_identity_uses_issuer_and_never_provisions():
    rows = [mapping()]
    with patch.object(auth_sessions.BootstrapIdentityRepository, 'resolve', AsyncMock(return_value=rows)) as resolve, \
         patch.object(auth_sessions.BootstrapIdentityRepository, 'provision', AsyncMock()) as provision:
        assert asyncio.run(auth_sessions.resolve_or_provision(external(), 'Workspace')) == rows
        resolve.assert_awaited_once_with('independent', 'subject-one', 'https://identity.example/one')
        provision.assert_not_awaited()


def test_new_verified_identity_bootstraps_first_workspace(monkeypatch):
    monkeypatch.setattr(settings, 'PUBLIC_BETA_SELF_SERVICE', True)
    rows = [mapping()]
    with patch.object(auth_sessions.BootstrapIdentityRepository, 'resolve', AsyncMock(side_effect=[[], rows])), \
         patch.object(auth_sessions.BootstrapIdentityRepository, 'provision', AsyncMock()) as provision:
        result = asyncio.run(auth_sessions.resolve_or_provision(external(), 'My First Workspace'))
        assert result[0]['role'] == 'owner'
        provision.assert_awaited_once()
        assert provision.await_args.args[1] == 'My First Workspace'


def test_bootstrap_requires_explicit_policy_and_verified_email(monkeypatch, enabled, verified):
    monkeypatch.setattr(settings, 'PUBLIC_BETA_SELF_SERVICE', enabled)
    identity = external().model_copy(update={'email_verified': verified})
    with patch.object(auth_sessions.BootstrapIdentityRepository, 'resolve', AsyncMock(return_value=[])), \
         patch.object(auth_sessions.BootstrapIdentityRepository, 'provision', AsyncMock()) as provision:
        with unittest.TestCase().assertRaises(Exception) as error:
            asyncio.run(auth_sessions.resolve_or_provision(identity, 'Workspace'))
        assert error.exception.status_code == 403
        provision.assert_not_awaited()


def test_session_creation_cookie_and_no_provider_tokens(client):
    with patch.object(auth_sessions.BootstrapIdentityRepository, 'resolve', AsyncMock(return_value=[mapping()])), \
         patch.object(sessions, 'create', AsyncMock(return_value=('opaque-test-cookie', 'csrf-test'))):
        response = client.post('/api/v1/auth/session', json={'id_token':'synthetic-test-token'},
                               headers={'Origin':settings.WEB_ORIGIN})
        assert response.status_code == 200
        cookie = response.headers['set-cookie']
        assert 'Secure' in cookie and 'HttpOnly' in cookie and 'SameSite=lax' in cookie and 'Max-Age=28800' in cookie
        assert response.headers['cache-control'] == 'no-store'
        assert 'synthetic-test-token' not in response.text and 'refreshToken' not in response.text
        assert response.json()['user']['provider'] == 'server'


def test_login_csrf_origin_rejected_before_verification(client, origin):
    response = client.post('/api/v1/auth/session', json={'id_token':'synthetic-test-token'},
                           headers={'Origin':origin} if origin else {})
    assert response.status_code == 403


def test_legacy_demo_cookie_cannot_restore_customer_session(client):
    client.cookies.set('demoAuth','true')
    client.cookies.set('difaryx_live_session','legacy-session')
    assert client.get('/api/v1/auth/session').status_code == 401
    assert client.get('/api/v1/projects', headers={'Active-Organization':str(uuid4())}).status_code == 401


def test_credentials_not_echoed_by_validation_and_large_body_rejected(client):
    response = client.post('/api/v1/auth/login', json={'password':'synthetic-test-password'},
                           headers={'Origin':settings.WEB_ORIGIN})
    assert response.status_code == 422
    assert 'synthetic-test-password' not in response.text
    assert client.post('/api/v1/auth/login', content='x'*32769).status_code == 413


def test_bearer_identity_contract_remains_independent_of_cookies(client):
    with patch.object(auth_sessions.BootstrapIdentityRepository,'resolve',AsyncMock(return_value=[mapping()])):
        response=client.get('/api/v1/organizations',headers={'Authorization':'Bearer synthetic-test-token'})
        assert response.status_code == 200
        assert response.json()['organizations'][0]['role'] == 'owner'


def test_session_restore_mutation_csrf_and_logout(client):
    row = dict(provider='independent',issuer=external().issuer,subject='subject-one',csrf_token='csrf-test',
               expires_at=datetime.now(timezone.utc)+timedelta(hours=1))
    registry = {'opaque-test-cookie':row}
    async def read(token): return registry.get(token)
    async def delete(token): registry.pop(token, None)
    client.cookies.set(COOKIE,'opaque-test-cookie')
    with patch.object(sessions,'read',side_effect=read), patch.object(sessions,'delete',side_effect=delete), \
         patch.object(auth_sessions.BootstrapIdentityRepository,'resolve',AsyncMock(return_value=[mapping()])):
        assert client.get('/api/v1/auth/session').status_code == 200
        assert client.post('/mutation',headers={'Origin':settings.WEB_ORIGIN}).status_code == 403
        headers={'Origin':settings.WEB_ORIGIN,'X-CSRF-Token':'csrf-test'}
        assert client.post('/mutation',headers=headers).status_code == 200
        assert client.post('/mutation',headers={**headers,'Origin':'https://attacker.example.test'}).status_code == 403
        assert client.delete('/api/v1/auth/session',headers=headers).status_code == 200
        assert not registry
        assert client.get('/api/v1/auth/session').status_code == 401


def test_expired_database_session_rejected():
    from api.auth.web_session import WebSessionRepository
    row=dict(expires_at=datetime.now(timezone.utc)-timedelta(seconds=1))
    connection=AsyncMock()
    result=Mock(); result.mappings.return_value.first.return_value=row
    connection.execute.return_value=result
    context=Mock();context.__aenter__=AsyncMock(return_value=connection);context.__aexit__=AsyncMock()
    with patch('api.auth.web_session.engine',SimpleNamespace(connect=Mock(return_value=context))):
        assert asyncio.run(WebSessionRepository().read('synthetic-session-id')) is None
    assert len(digest('synthetic-session-id')) == 64


def test_google_login_code_pkce_and_invalid_callback(client, monkeypatch):
    from pydantic import SecretStr
    from urllib.parse import urlparse, parse_qs
    monkeypatch.setattr(settings,'AUTH_PROVIDER','firebase')
    monkeypatch.setattr(settings,'GOOGLE_LOGIN_CLIENT_ID','public-test-client')
    monkeypatch.setattr(settings,'GOOGLE_LOGIN_CLIENT_SECRET',SecretStr('synthetic-test-secret'))
    monkeypatch.setattr(settings,'FIREBASE_WEB_API_KEY',SecretStr('public-test-key'))
    response=client.post('/api/v1/auth/google/start',headers={'Origin':settings.WEB_ORIGIN})
    assert response.status_code == 200
    params=parse_qs(urlparse(response.json()['authorizationUrl']).query)
    assert params['response_type'] == ['code'] and params['code_challenge_method'] == ['S256']
    assert params['scope'] == ['openid email profile']
    assert 'access_token' not in response.text
    assert client.get('/api/v1/auth/google/callback?code=synthetic&state=wrong').status_code == 401


class PatchScope:
    def __init__(self, stack): self.stack = stack
    def setattr(self, target, name, value): self.stack.enter_context(patch.object(target, name, value))
    def setenv(self, name, value):
        import os
        self.stack.enter_context(patch.dict(os.environ, {name:value}))

class AuthArchitectureR1(unittest.TestCase):
    pass

parameters = {
 'test_test_adapter_and_emulator_prohibited': [dict(env='production'),dict(env='staging')],
 'test_bootstrap_requires_explicit_policy_and_verified_email': [dict(enabled=False,verified=True),dict(enabled=True,verified=False)],
 'test_login_csrf_origin_rejected_before_verification': [dict(origin=None),dict(origin='https://attacker.example.test')],
}
for name, function in list(globals().items()):
    if not name.startswith('test_') or not callable(function): continue
    for index, values in enumerate(parameters.get(name,[{}])):
        def execute(self, function=function, values=values):
            with ExitStack() as stack:
                mp=PatchScope(stack)
                args=dict(values)
                needed=inspect.signature(function).parameters
                if 'monkeypatch' in needed: args['monkeypatch']=mp
                if 'client' in needed: args['client']=stack.enter_context(make_client(mp))
                function(**args)
        setattr(AuthArchitectureR1, name+'_'+str(index), execute)

if __name__ == '__main__': unittest.main()
