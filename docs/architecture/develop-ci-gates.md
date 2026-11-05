# Develop integration checks

This CI-only change targets develop and main PR/push events. It does not deploy,
promote, change Vercel settings, or modify scientific code/dependencies/PR #10.
The existing Secret check keeps its pinned Gitleaks/checksum, read-only token,
bounded range, zero-base rejection, redaction and failure behavior.

## Reproducible commands

Ubuntu 24.04, Node 24.22.1, pinned checkout/setup-node actions, clean
`npm ci --ignore-scripts --no-audit --no-fund` against the committed lockfile.
No application/provider credentials, dependency cache, database, Python indexers
or customer data are required. TypeScript and Demo build have independent jobs:

- `npm run typecheck`
- `VITE_WORKSPACE_DATA_MODE=demo npm run build` (build only)
- `node scripts/ci/run-tests.mjs dg01`
- `node scripts/ci/run-tests.mjs scientificSafety`

`scripts/ci/test-suites.json` lists the exact 18 accepted DG-01 suites recovered
from the original IH-01 execution command and 13 existing scientific safety suites,
plus the explicit snapshot identity regression added during Original-First integration.
The scientific set covers source/parameter identity, unavailable/claim boundaries,
XRD result inspection, FTIR/Raman unsupported-method guards, XPS survey/provenance
and uploaded-view safety. It is scoped coverage, not all scientific acceptance.

Original-First integration uses the accepted WO-03 uploaded-view suite
`nonXrdUploadedViewSafetyWO03.test.tsx` in the scientific safety manifest. Its
38 cases retain the original technique, numerical, ownership and no-write checks
while selecting Saved Results by exact Run identity and keeping Raw free of
Saved annotations. The historical `nonXrdUploadedViewSafety.test.tsx` remains
unchanged as review evidence; its implicit latest-Result expectations conflict
with the accepted Raw/Saved contract. Neither test file nor numerical expectations
are changed by this CI entrypoint reconciliation.

The explicit snapshot identity regression also covers all four technique session
labels, unavailable exact IDs, older native uploads and unchanged default callers.
An explicit session or dataset cannot borrow the latest unrelated upload/session.
Missing retained scientific data remains unavailable; navigation does not fabricate
raw arrays or authorize processing.

## Pre-DG-01 bootstrap

develop is still at a2529647331c791fa3cb43347648f64390d16d1a and lacks five DG-01
test files. Candidate regressions therefore run its 13 existing suites only when
all runtime/source/config/lockfile paths match that exact baseline. Only those
five explicitly listed missing paths are allowed. Any runtime change without
the complete suite fails. Once DG-01 is integrated, all 18 files run against the
actual candidate; missing files fail rather than silently reducing coverage.

The independent **Accepted DG-01 compatibility** job checks out immutable
20985e9828f7d8b0bfab1f977dc5b51550143c25 and runs the full 18-file suite with
`--complete` using the CI PR's runner/manifest. This job tests the accepted source,
not the current candidate. No local or remote branch merge is used to manufacture
a combined source tree, and the accepted feature branch is unchanged.

## Evidence and limitations

GitHub runs test the PR merge candidate; record its tested SHA separately from the
PR head/base. Local logs or an earlier PR's green status do not certify this run.
Push-to-develop execution remains unverified until this CI PR is separately
authorized for integration; no develop push/merge is performed by this change.
Required-check/branch-protection enforcement is not configured or claimed.

The existing `npm test` contains Windows-specific Python paths and data indexers;
it is intentionally not used as an Ubuntu command. Existing standalone scientific
scripts, full parity/benchmark suites, real Firebase/PostgreSQL/RLS/recovery,
browser journeys and independent scientific review remain outside these checks.
No existing test or scientific threshold is changed or disabled.

Portability finding: xrdScientificDataInspection.test.tsx and xrdMatchInspection.test.tsx
require an untracked historical tmp/w2a-xrd-processing-acceptance/preflight-numerical.json.
They are not in the portable safety manifest; no historical scientific acceptance
artifact is generated or copied into CI to make them pass. Their numerical/view
acceptance remains unverified here. Existing source/input/saved-run safety suites
remain in the manifest. These exclusions do not remove any of the 18 DG-01 suites.

Lint is not represented as passing: three inherited JS errors remain (duplicate
results in scripts/c2b3b-final-acceptance/jevMcpClient.mjs:66; two process no-undef
errors in vite.config.js:8). Existing ESLint coverage excludes TS/TSX. This PR does
not add blanket continue-on-error, suppress those findings, or repair unrelated code.
