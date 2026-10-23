# Browser computation, server scientific authority

This is the Batch 1C.3 completion snapshot. Its authored-record limitations and
0018 readiness requirement are superseded by [Batch 1C.4](batch-1c4-authored-durability.md)
and migration 0019; the scientific authority described below is preserved.

Batch 1C.3 extends existing project/dataset/run/artifact infrastructure. It does
not change scientific algorithms or identity-provider contracts.

## Ownership and storage

Server-mode source uploads use `/api/v1/datasets/upload/*`. Finalized bytes live
in private LocalObjectStore storage; dataset/object identities and SHA-256 remain
in PostgreSQL. Access derives from the DIFARYX session, organization and project
membership, never client-supplied owner identities.

`POST /api/v1/datasets/{datasetId}/processing-results` verifies project write
permission and source SHA-256, creates immutable analysis_run/analysis_artifact
identities, and stores the complete result as a private JSON object. Success is
returned after SQL commit. Validation remains `not_run`; storage acceptance is
not scientific approval. Known runner versions are retained; unknown ones are null.

Each result preserves parameters, complete features/evidence IDs/count, output
coordinates, source object/hash, creator, technique, execution kind and timestamp.
Unique organization/client-execution identity plus request hashing makes retries
idempotent; changed content under the same identity is rejected. Manual reprocess
creates a new execution. Restoring a saved result does not execute its runner.

`GET /api/v1/processing-results/{runId}` retrieves an exact result. Dataset result
listing identifies the newest saved run. `/api/v1/datasets/{datasetId}/source`
retrieves authorized bytes with checksum verification. No objects are publicly served.

## Browser projections and handoff

ScientificRecordBoundary restores authorized catalogs and loads requested datasets
on demand. User-mode IndexedDB/localStorage are optional account/org caches, not
server discovery or authority. Demo remains local-first with explicit fixtures.

The uploaded-run compatibility index holds count/reference metadata and a graph
preview, with no extracted feature array. Complete features hydrate from the
canonical store. Workspace, Agent source, uploaded Notebook and uploaded Report
preserve the same canonical result reference. Notebook can show 6 of N and Report
8 of N without changing N. `canonicalRun` pins links to the exact saved run.

Save failure is shown as processed locally / NOT saved to project. The previous
saved result remains downstream authority. Explicit reprocess can retry. No
offline synchronization queue is claimed.

## Migration/deployment

0018 follows 0017. It adds dataset/client-execution/request identity to existing
analysis_runs, scoped foreign key, uniqueness/indexes and immutable-record triggers.
Existing project-aware RLS is retained. Readiness requires 0018. Apply using the
existing Alembic workflow against a backed-up dedicated staging database; this
batch does not apply live migrations. Downgrade refuses to discard canonical
identity: use reviewed database/object-store backup recovery or a forward fix.

LocalObjectStore requires an absolute durable path outside the checkout, private
filesystem permissions and backups coordinated with PostgreSQL.

## Limits

Results are bounded to 32 MiB. SQL failure after object promotion can leave an
unreferenced object; administrative orphan cleanup remains required. There is no
result deletion endpoint. Finalized upload cancellation is rejected. Reprocessing
does not overwrite older results. Result-object bytes do not yet participate in
the existing upload storage-quota accounting. Dataset run listing is not paginated.

Authored Agent investigations and Notebook drafts still use existing scoped
browser storage. Their scientific source references are server-owned, but the
authored artifacts themselves do not have server durability. This remains a
Public Beta limitation. Generic Fusion retains legacy consumers; its chemistry
inference and validation are outside this batch.

Customer Agent drafts serialize only the canonical source reference, not raw
coordinates or complete source-feature arrays. Reopen and Notebook/Report links
pin dataset and canonical run; reopening fails closed until that exact authorized
source is restored. Demo investigation snapshots retain their existing local
behavior. The authored Agent session remains local and is not server durability.

Closing the authored-record gap requires a project-authorized, result-linked
save/read contract for investigation and Notebook/report drafts, with immutable
canonical source references and account-independent retrieval after cache loss.
There is no active backend authored-record API to connect in the current tree.
This batch does not present browser-authored records as server-durable.

## Verification boundary

The existing XRD regression fixture produces 65 features with the regression
parameters. Its complete count and result reference survive the mocked HTTP
save/restore and the shared Agent/Notebook/Report source adapters. Notebook's
six-row and Report's eight-row previews do not truncate that source. These are
adapter tests, not rendered-browser or real-user acceptance.

Historical browser-only records that already lost source bytes or full features
cannot acquire complete evidence retroactively. They are not imported into a
customer project; canonical source recovery or a new processing run is required.

Alembic resolves 0018 as head and renders its upgrade offline. No PostgreSQL
migration, RLS execution or live staging restart was performed. Missing managed
identity configuration blocks the repository's full npm test command. Existing
scientific validation fails two XPS gates; no thresholds were weakened.

Mocked HTTP/SQL and temporary disk tests do not prove real PostgreSQL, RLS,
Firebase login, two-user isolation or staging durability acceptance.
