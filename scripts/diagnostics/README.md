# Manual diagnostics

These scripts were moved from the repository root. They are not application entry points or CI acceptance tests.

| Files | Role | Invocation from the repository root |
| --- | --- | --- |
| `test-ftir-confidence.js`, `test-ftir-counts.js`, `test-ftir-detection.js` | Historical, standalone illustrative calculations; they copy logic rather than import the production runner. Detection uses random noise. Console PASS messages do not establish scientific acceptance. | `node scripts/diagnostics/<filename>` |
| `test-gemini.mjs`, `test_api.py` | Manual Vertex AI connectivity probes with historical project/model settings. They use local application-default credentials and can incur provider usage. Not run as part of repository hygiene. | Review project/model and authorization before using `node scripts/diagnostics/test-gemini.mjs` or `python scripts/diagnostics/test_api.py`. |

The existing `npm run smoke:upload-beta` command is retained at its root path, but its legacy data-URL loader currently fails to resolve a relative module import (also reproduced on unchanged baseline). It is not passing acceptance evidence. The reference-data inspection tool is `npx tsx scripts/verify-raman-data.js`; its console checks are diagnostic only. Automated Raman assertions live in `src/data/__tests__/ramanReferenceData.test.ts`.

Keep credentials, browser profiles, local exports and scientific session state out of Git. Do not paste provider responses containing private data into reports.
