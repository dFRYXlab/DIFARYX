# Project-owned authored scientific records (Batch 1C.4)

> Integrated runtime update (2026-10-23): the current schema head is **0022**. This document describes historical Batch 1C.4 / 0019. Deploy the complete ordered chain 0017 → 0018 → 0019 → 0020 → 0021 → 0022; runtime readiness requires exactly 0022. Historical migration contracts remain unchanged. Revisions 0017–0020 intentionally reject automatic downgrade; rollback of persisted identity/scientific data requires a reviewed forward migration or recovery procedure. No migration is applied by this note.

## Inventory and boundary

Before this batch, Agent investigations used `agentInvestigationRepository`
localStorage, Notebook entries used `workflowPipeline` localStorage, and uploaded
Report drafts were generated in memory. Those are demo/legacy implementations,
not customer durability. Existing analysis runs/artifacts (0003/0018) are reusable
canonical scientific sources, not editable authored records. Project repositories,
transaction-local user/organization context, project RLS, session/CSRF middleware,
and audit insertion are reused. No existing authored-record CRUD API was found.

0019 adds one bounded relational model for investigations, Notebook entries and
Report drafts. This is not a CMS, collaborative editor, new scientific engine or
object-store architecture. No scientific algorithm or interpretation is changed.

## Authority and contract

User mode: PostgreSQL `science.authored_records` is authoritative. Browser maps
are disposable read projections scoped by mode/internal user/organization.
Demo mode: existing scoped local workflows remain authoritative for demo records.
Historical browser records are neither automatically uploaded nor assigned to a
customer. Customer reads never fall back to those records.

Each server record has a server UUID, project/organization, internal creator,
typed record kind, existing logical client ID, title, bounded authored payload,
timestamps, version and 1–16 canonical scientific source references. References
retain dataset/run/result IDs, complete feature count, source SHA-256 and
validation state. Scientific arrays remain in 0018's immutable result objects.
Investigation source coordinates/features are omitted from its authored payload
and resolved from the exact canonical result on reopen. The existing structured
Agent session/decisions remain authored investigation content.

The HTTP body is limited to 256 KiB. Oversized saves fail honestly; no truncation
or local-only success is substituted. Export binaries remain generated on demand.

## APIs and authorization

- `GET /api/v1/authored-records` supports kind/project filters, UUID cursor,
  bounded page size 1–100, and project-authorized discovery.
- `GET /api/v1/authored-records/{recordId}` retrieves an authorized record.
- `POST /api/v1/projects/{projectId}/authored-records` creates or updates a
  logical record. Internal creator/organization are session-derived.

All operations use the existing DIFARYX session and active organization contract.
Cookie mutations retain existing CSRF/Origin enforcement. Every scientific source
is authorized, checksum-loaded and checked against the same project, dataset,
run, result and complete feature count. Notebook-to-investigation and
Report-to-Notebook links require the same project and canonical source.

Read follows current project visibility. Write requires org owner/admin, project
owner, or project lead/member. Reviewer/viewer write is denied. Anonymous is 401;
unknown/unauthorized project/record/source is 404; denied writes are 403; stale
versions/source replacement are 409; malformed payloads are 422; oversize is 413.

0019 enables and forces RLS, grants only SELECT/INSERT/UPDATE to `difaryx_app`,
and adds project/creator/link foreign keys. A trigger protects ownership,
canonical sources and investigation immutability, checks sources against 0018,
and requires single version increments. No delete endpoint/grant is introduced.

## Editing, failure and recovery

Saved investigations are immutable; identical retries return the same record.
Notebook/Report prose updates require the version read by the editor. Canonical
source/link replacement requires a new logical record. Creation is protected by
a project/kind/logical-ID transaction lock and unique constraint. Saves are
acknowledged only after SQL transaction commit and audit insertion.

UI controls show saved only after server acknowledgement for the current draft.
Failure retains the local mounted draft and previous acknowledged server version;
the draft is **not** reload-durable. Conflict requires reload/reconciliation.
There is no offline retry queue or collaboration claim.

ScientificRecordBoundary restores authored discovery and the exact canonical
source requested by a saved record. Agent, Notebook and Report offer saved-record
links. History's existing investigation listing uses the same server projection;
no invented activity events are added. Clearing browser cache cannot delete the
server records. Account/mode changes discard read projections and reject stale
responses. Routes restore again from authenticated server APIs.

## Deployment and verification limits

Apply 0019 after 0018 using the existing Alembic staging procedure and coordinated
database/object-store backups. Backend readiness now requires 0019. Migration
downgrade deliberately refuses destructive data loss: recover a reviewed backup
or use a forward migration. No live database migration is performed in this batch.

Focused tests exercise actual route/service guards with repository/SQL doubles,
and frontend persistence adapters with mocked HTTP. The existing non-zero XRD
fixture preserves the same full count across canonical result and all three
authored records after read-cache loss. These do not prove PostgreSQL RLS, real
provider login, two-account staging isolation, or live durability.

Required real acceptance remains Batch 1C.2 after authoritative Firebase config,
dedicated PostgreSQL roles/migrations, durable private LocalObjectStore and HTTPS
same-origin session setup exist. Existing XPS validation failures, scientific
authority issues, result-object orphan cleanup/quota accounting and unpaginated
scientific-result listing are not fixed by this batch.
