# Repository structure and hygiene

Scope: cleanup from main `228a14de088483a034adc534148961c1ee24c03c` (24 October 2026). This records dispositions, not new product or scientific acceptance.

## Before and after

| Before | After | Consumer evidence / disposition |
| --- | --- | --- |
| `DIFARYX-demo/src/` (11 tracked landing files) | Removed from HEAD | Nested Landing imported its own sections, but no module outside the subtree imported it. No nested HTML, package, route, build or deployment entry existed. Vite uses root `index.html`; TypeScript excludes the nested tree; Tailwind scans root `src/` only. This is an unreachable legacy subtree, not the active landing. |
| `pages/AuthCallback.tsx` | Removed from HEAD | Router imports `src/pages/AuthCallback.tsx`. Root `pages/` has no consumer, entry or file-based routing configuration. The active callback remains unchanged. |
| `src/pages/AgentDemo.tsx.backup` | Removed from HEAD | No inbound reference; `.backup` is outside module resolution and Tailwind source extensions. Active `AgentDemo.tsx` is retained, including test/review dependencies. |
| Root `test-upload-beta.mjs` | HOLD at original path, unchanged | Active package/README consumer. Its existing data-URL loader fails on the current relative dependency `../utils/recordNamespace`; baseline reproduces the identical failure. No loader, assertions or scientific contract altered to force a pass. |
| Root `verify-raman-data.js` | `scripts/verify-raman-data.js` | Useful manual reference inspection; relative import updated. Existing automated Raman reference tests retained. |
| Root `test-ftir-{confidence,counts,detection}.js`, `test-gemini.mjs`, `test_api.py` | `scripts/diagnostics/` | No package/import/CI/document consumers. Preserved byte-for-byte as manual/historical diagnostics with explicit limitations; not promoted to scientific tests. ESLint's Node file pattern follows the moved JS diagnostics. |
| Root `UAT_REPORT.md` | `docs/archive/UAT_REPORT_2026-05-30.md` | Historical report identifies its original date/commit. No path consumers; content unchanged. |
| Root `DIFARYX_FINAL_BETA_HARDENING_REPORT.md` | `docs/archive/DIFARYX_FINAL_BETA_HARDENING_REPORT_2026-09-17.md` | Dated historical release assessment, no path consumers; archived byte-for-byte, not accepted as a current release gate. |
| Root `exported_session.difaryx` | Removed from HEAD; root session exports ignored | No source/config/test consumer. Browser-state export contains technique sessions, processing results, notebook and approval ledger. It is not a controlled test fixture. See sensitive-artifact limitations below. |

The existing Cleanup Crosswalk is the candidate source. The bounded consumer check parsed 647 tracked JS/TS modules, checked literal references and entry/configuration files, and reviewed the two nonliteral imports: a fixed Vertex SDK module name and the upload test's generated data URL. Neither discovers the removed subtree. No Vite glob or require-context registry was found. No `.github` workflow or alternative Vercel entry consumes these paths. The root `src/` landing, routes, scientific engines, reference databases, tests and migration files are retained.

## Backend boundaries retained

| Location | Responsibility and consumers |
| --- | --- |
| `backend/` | Alembic schema history through 0022 and database/parser/tenant tests. `backend/alembic.ini` selects `migrations`; tests exercise the API under `server/python`. No schema/history consolidation. |
| `server/python/` | FastAPI gateway, scientific engines, parsers, storage and workers. `run_server.py` launches `api.gateway:app`; its Dockerfile copies these packages and reference data and runs Uvicorn. |
| `server/index.ts` | Root `npm run server` entry using tsx. Imports `src/server/llm/router.ts`. |
| `server/index.js` | Separate Node package entry selected by `server/package.json` start/dev and `server/Dockerfile`. Retained; consolidating it would change runtime/deployment behavior. |
| `src/server/` | Reasoning/provider adapters used by the TypeScript server, `src/pages/AgentDemo.tsx` and scientific-review adapters. Active module consumers prohibit deletion. |

## Sensitive artifact disposition

The removed export contained 11 browser storage entries with project/owner/reviewer fields and approval state. Its origin and privacy status are not independently established. A bounded inspection found no API-key/token/password field markers, bearer strings, common key prefixes or email patterns; this is not proof of absence of all secrets or private scientific content. No values are reproduced here and no credential was executed.

Exposure was a tracked artifact in this private repository and its existing Git history/clones. Removing HEAD does **not** erase history or revoke access to old copies. Original files remain untouched. History rewriting and any decision about historical data retention/access remain owner actions requiring separate approval. Session import/export functionality remains unchanged in `src/utils/sessionBundle.ts`.

## Retention and holds

- HOLD the active upload smoke runner: `npm run smoke:upload-beta` fails on unchanged baseline as well as the trial relocation with `ERR_INVALID_URL`. Modernizing its loader and reviewing current persistence expectations is a separate bounded test-maintenance task. The trial relocation was withdrawn; the script, package command and assertions remain byte-for-byte identical to baseline.
- Keep `UNIVERSAL_VALIDATION_REPORT.md`: `scripts/runReasoningValidation.ts` writes this exact root path. Moving it alone would break the tool's documented output convention.
- Keep `_cockpit_layout.tsx` for now: although not a module entry, root `src/**/*.tsx` participates in Tailwind scanning; deleting it could remove CSS utilities. It is also referenced by historical reports. CSS-equivalence review is outside this minimal cleanup.
- Remotion's unused video workflow is retired by owner instruction: its config, video scripts and exclusive dependencies are removed. The referenced video entry point was absent from tracked HEAD, and no application, scientific, test or deployment consumer was found.
- Keep `DESIGN.md`, `PRODUCT.md`, current README and existing archived evidence: distinct responsibilities; no proven duplicate requiring removal. The later AI-rule removal retires tracked `AGENTS.md`, `.agents/`, `.clinerules/` and the obsolete `docs/ANTIGRAVITY_PLAN.md` coding-agent handoff; architecture, scientific, audit, privacy, licensing and public-readiness documentation remain. Archived reports retain historical path references, not current setup commands. Historical release claims do not establish current scientific or Production acceptance.
- Keep `LICENSE`: licensing is an owner policy decision.

## Branch recommendations (no deletions)

Counts are commits reachable only from each branch versus baseline main; all branches remain intact.

| Branch | Unique commits | Recommendation |
| --- | ---: | --- |
| `backup/pre-mega-refactor` | 0 | Retirement candidate after owner retention approval; fully reachable from main. |
| `codex/repository-recovery-20261023` | 0 | Retain through integration sign-off; then retirement candidate. |
| `codex/repository-cleanup-20261023` | 0 | Retain through cleanup sign-off; then retirement candidate. |
| `release/producthunt-agent` | 0 | Retain pending owner confirmation of release/rollback references. |
| `vercel/install-vercel-speed-insights-dw8v5s` | 1 | HOLD: review the unique install commit before retirement. Current main already imports/renders Speed Insights and declares its dependency; do not merge the old branch wholesale. |

## Development commands

Type checking uses `npm run typecheck`; for the demo build set `VITE_WORKSPACE_DATA_MODE=demo` in the process environment, then run `npm run build`. The existing `npm run smoke:upload-beta` command is retained with the baseline failure above. Diagnostic locations and cautions are in [scripts/diagnostics/README.md](../scripts/diagnostics/README.md). The historical UAT report is [archived here](archive/UAT_REPORT_2026-05-30.md).

Production settings are outside this patch. Retain the Vercel Custom Ignored Build Step: `if [ "$VERCEL_ENV" = "preview" ]; then exit 1; else exit 0; fi`. This PR authorizes review only, not merge or a Production release.
