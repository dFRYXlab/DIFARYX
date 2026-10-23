# DIFARYX Authentication Architecture R1

Status: implemented boundary; real-provider and PostgreSQL acceptance unverified.
Firebase Auth is provisional. DIFARYX retains authorization and scientific ownership.
This supersedes ADR-009's provider-specific wording, not its RLS/UoW decisions.

## Runtime contracts

Identity provider -> AuthTokenVerifier -> VerifiedExternalIdentity(provider, issuer,
subject) -> internal user/memberships -> DIFARYX Web session -> organization/project
authorization -> existing PostgreSQL RLS. Email is profile data, never an identity key.

POST /api/v1/auth/login exchanges email/password with Firebase server-side, verifies
the returned ID token and discards the provider refresh token. Passwords and provider
tokens are not persisted or returned. POST /api/v1/auth/session is a one-shot verified
identity exchange; application services never receive SDK objects.

POST /api/v1/auth/google/start starts Google login using authorization code + PKCE,
state bound to a Secure HttpOnly ten-minute login cookie, and a nonce. Callback is
WEB_ORIGIN/api/v1/auth/google/callback. The server verifies the Google ID token,
exchanges it through Firebase, verifies the Firebase identity, and redirects to Workspace.
Only openid/email/profile are requested. Provider tokens never reach normal application JS.
Configure this callback on the approved Google OAuth client and configure the same client
and provider on the authoritative Firebase project. No project is selected by this change.

The browser receives __Host-difaryx-session: random 256-bit identifier, Secure,
HttpOnly, SameSite=Lax, Path=/, no Domain. PostgreSQL stores its SHA-256 digest,
issuer/subject and CSRF token, not provider credentials. Absolute session expiry defaults
to eight hours (configurable 5 minutes to 24 hours); no sliding provider refresh or
indefinite login. Reauthentication is required after expiry. Database expiry is authoritative.

GET /api/v1/auth/session restores an unexpired session with active memberships.
DELETE /api/v1/auth/session requires CSRF and invalidates the database record and cookie.
Unsafe cookie-authenticated application requests require the exact configured Origin
and X-CSRF-Token. Login/exchange require Origin to prevent login CSRF. Responses are
no-store; validation never echoes credentials; authentication body limit is 32 KiB.
Bearers remain a separate API/desktop contract; absent/invalid credentials cannot become demo auth.
Internal organization/user status is checked on authorized requests. Provider-side revocation
does not automatically revoke an already issued DIFARYX session: expiry/internal status remain
authoritative until a separate provider-event/session-revocation integration is introduced.

## Deployment and configuration

Production Web uses HTTPS and a SAME-ORIGIN reverse proxy forwarding /api/v1/* to
FastAPI, including Cookie/Origin and Set-Cookie. Build with VITE_WORKSPACE_DATA_MODE=server
and VITE_API_BASE_URL=/. Callback routes go to FastAPI, not the SPA fallback. Do not deploy
this flow as unrelated cross-site frontend/API origins; SameSite=Lax intentionally excludes
that topology. Configure trusted proxy handling; do not trust arbitrary forwarded headers.

Backend settings: APP_ENV, AUTH_PROVIDER=firebase, explicit FIREBASE_PROJECT_ID,
FIREBASE_WEB_API_KEY, WEB_ORIGIN, DATABASE_URL and least-privilege ADC permissions.
Google login additionally needs GOOGLE_LOGIN_CLIENT_ID/GOOGLE_LOGIN_CLIENT_SECRET.
Neither ADC's active project nor quota project selects token trust. Production/staging reject
test authentication and Firebase emulator authentication. WEB_ORIGIN must be an HTTPS origin.
Frontend no longer needs VITE_FIREBASE_API_KEY or provider refresh tokens.

Migration 0017 adds issuer-scoped mappings and controlled bootstrap/session functions owned
by the existing resolver role. Existing Firebase rows require an explicitly confirmed
FIREBASE_PROJECT_ID at migration time; unsupported providers require reviewed issuer backfill.
Do not infer the old project's identity from ADC. Readiness expects 0017. Apply separately
from application startup using the existing migration role. Downgrade is deliberately refused
because stripping issuer scope could merge accounts; use a reviewed reverse migration and backup.
Expired session rows need scheduled administrative purging; access expiry does not depend on cleanup.

## Public Beta provisioning

PUBLIC_BETA_SELF_SERVICE defaults false. When intentionally enabled, an identity with a verified
email may atomically create its first organization, tenant user, Owner membership and issuer/subject
mapping. The transaction serializes the identity key; repeat login resolves existing mappings.
Disabled existing mappings cannot bootstrap replacement accounts. No demo project/data is inserted.
Provider signup/email verification remains the identity provider's responsibility; email login expects
an existing verified provider account. Invitations can add mappings without replacing authorization.
Existing per-organization internal user IDs remain intact; no global-user schema rewrite is performed.

## Demo, connected accounts and browser records

Demo entry is explicit in demo artifacts and always guest status, never customer authentication.
Server mode ignores/removes legacy profiles and browser Firebase credentials. Demo URL flags cannot
downgrade server data ownership. Fake Google login helpers and implicit callback capture are removed.

Google LOGIN grants no Gmail/Drive access. The old combined connected-account authorization is
unavailable until a separate secure adapter is implemented. Scientific helpers remain. PDF/DOCX/local
exports remain independent. Legacy Vertex report drafting is unavailable instead of using a Google
access token as customer authorization.

Existing unscoped browser records remain demo-only. User records use internal-user + organization
namespaces; canonical IndexedDB uses a separate database per namespace. No demo-to-user migration
occurs. Before ownership restoration, reads return empty and writes fail closed. Runtime context
remounts on account/organization changes. This is browser cache isolation, not durable server scientific
persistence or a defense against same-origin XSS. Async scientific writes and full two-account journeys
still require acceptance.

## Node reasoning boundary

Legacy reasoning callers are reachable but lack project authorization. Customer-mode frontend calls
fail unavailable before contacting Node. Both Node variants require explicitly selected demo mode for
POST operations; absent/server mode fails closed. Never expose a demo-configured Node service to customer
scientific traffic. Project-scoped Node authorization is separate remediation.

## Acceptance setup

Mocked tests exercise provider trust, sessions, CSRF, expiry, logout, enrollment policy, bearer
compatibility, legacy rejection and namespaces. They do not prove real login, SQL privileges,
transactional provisioning concurrency or RLS. Acceptance needs authoritative Firebase configuration,
two real identities, migrated PostgreSQL, storage and an HTTPS same-origin deployment.
Do not capture credentials, callback URLs or tokens in screenshots/logs. Reverse-proxy access logs must
suppress callback query strings. Configure deployment rate limits for public login routes.
