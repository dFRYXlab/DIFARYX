"""Guard regressions for opt-in LOCAL identity assertions; no real-auth claim."""
import os
import unittest
from unittest.mock import patch
from api.auth.verifier import TestTokenVerifier, get_token_verifier


class LocalIntegrationIdentityTests(unittest.IsolatedAsyncioTestCase):
    def environment(self, **overrides):
        return patch.dict(os.environ, dict(APP_ENV='development', AUTH_PROVIDER='test',
                                          DIFARYX_LOCAL_INTEGRATION_IDENTITIES='1', **overrides))

    async def test_explicit_profiles_have_distinct_verified_issuer_subjects(self):
        with self.environment():
            verifier = get_token_verifier('development', 'test')
            a = await verifier.verify('local-integration:user-a')
            b = await verifier.verify('local-integration:user-b')
            self.assertEqual(a.issuer, 'urn:difaryx:test')
            self.assertNotEqual(a.subject, b.subject)
            self.assertEqual(a.email, 'local-a@example.test')
            self.assertTrue(a.email_verified and b.email_verified)

    async def test_ordinary_mock_identity_remains_unverified(self):
        with self.environment():
            identity = await TestTokenVerifier('development').verify('mock:test|unverified|unverified@example.test')
            self.assertFalse(identity.email_verified)

    async def test_opt_in_provider_and_actual_environment_required(self):
        base = dict(APP_ENV='development', AUTH_PROVIDER='test', DIFARYX_LOCAL_INTEGRATION_IDENTITIES='1')
        for changes in ({'DIFARYX_LOCAL_INTEGRATION_IDENTITIES':'0'}, {'AUTH_PROVIDER':'firebase'},
                        {'APP_ENV':'production'}, {'APP_ENV':'staging'}):
            with self.subTest(changes=changes), patch.dict(os.environ, {**base, **changes}):
                with self.assertRaises(ValueError):
                    await TestTokenVerifier('development').verify('local-integration:user-a')

    async def test_test_environment_supported(self):
        with patch.dict(os.environ, APP_ENV='test', AUTH_PROVIDER='test', DIFARYX_LOCAL_INTEGRATION_IDENTITIES='1'):
            self.assertTrue((await get_token_verifier('test','test').verify('local-integration:user-a')).email_verified)

    async def test_staging_production_and_unknown_profiles_rejected(self):
        for environment in ('staging','production'):
            with self.assertRaises(RuntimeError):
                get_token_verifier(environment,'test')
            with self.assertRaises(RuntimeError):
                TestTokenVerifier(environment)
        with self.environment(), self.assertRaises(ValueError):
            await TestTokenVerifier('development').verify('local-integration:unknown')


if __name__ == '__main__':
    unittest.main()
