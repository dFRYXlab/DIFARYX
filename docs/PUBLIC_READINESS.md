# Bounded public-readiness preparation

Baseline: `4ec0d6fa2a9b4b85300e587c4e2a83e80d530a0d`, 24 October 2026. The permanent target is to make this **existing** `thenwrps/DIFARYX-demo` repository public open source later. No replacement repository or sync system is proposed. Current decision: **NO-GO for visibility change**; normal feature development may continue.

## Historical privacy gate — OPEN

- `exported_session.difaryx` entered history at `f1dbe1aadd822dd21d0ef1213a41521aac655612`. One known blob (`1415dfafba382b168ba3fbe840475fab705803a5`) and one `.difaryx` path were found among objects reachable from advertised branches/tags and the fetched PR refs. This is a scoped path/object check, not an all-history secret audit or proof against transformed copies.
- It was deleted by `2f39ae5ac388c12557a0fce1fdf592ff401cc0b3` and is absent from current main and hygiene-branch tips, but remains reachable through their history.
- Four remote branch tips still contain it: `codex/repository-recovery-20261023`, `codex/repository-cleanup-20261023`, `release/producthunt-agent`, and `vercel/install-vercel-speed-insights-dw8v5s`. `backup/pre-mega-refactor` predates the introduction. No tags were advertised at inspection.
- PR head refs #2–#5 contain the file; #6 retains it historically. PR #3's advertised merge ref also contains it. PR #1's head predates it, but its recorded base is the introducing commit. PR #6's deletion diff exposes removed content. PR records #1–#6 therefore need consideration in any approved historical remediation; deleting branches alone is insufficient.
- 119 reachable commits descend from the introduction (including it), as counted **before this preparation branch adds commits**. Removing the path would change the introducing commit and affected descendants; do not treat that count as a pre-authorized rewrite list.

The export contains 11 browser storage entries, including notebook, processing context and an approval ledger. Metadata inspection found 30 owner fields, 10 project-ID fields, six project-name fields, three approval-status fields and three reviewer-label fields. These are field counts, not unique people or validated records. No actual names, IDs, notebook text, approval values, measurements or credentials are reproduced. Existing bounded marker checks found no common credential patterns; that does not establish absence of all secrets or permission to publish scientific records.

**Risk:** potentially high impact for confidential scientific context, identities and misleading approval attribution; actual ownership, authenticity, consent and sensitivity remain unestablished. Not currently public through this private repository, but repository collaborators/clones may already possess it.

### Decision options (separate approval required)

| Option | Acceptance / impact | Recommendation |
| --- | --- | --- |
| Keep history unchanged | Requires owner evidence that the complete export is safe to publish (e.g. wholly synthetic with cleared rights/consent), including notebook and approval state. SHAs/PR links stay stable. | Acceptable only with affirmative evidence; absence of detected keys is insufficient. Gate remains open now. |
| Remove this path from affected history in the same repository | After approval, use a controlled path-specific `git-filter-repo --sensitive-data-removal` operation, covering any discovered aliases and affected branches/tags. Coordinated force updates are required. Affected descendant SHAs/signatures change; PR diffs/reviews, commit links and external references may become stale. | Preferred if publication consent/provenance cannot be established. Not executed or authorized by this document. |
| Replace/redact selected historical fields | Still rewrites affected history and requires scientific/private field boundaries to be complete; transformed copies and misleading approval context can remain. | Higher residual uncertainty than removing the whole uncontrolled export; not preferred without a specific need. |

For an approved removal, inventory open PR #3 and all affected closed PR references; coordinate with GitHub Support about sensitive cached views/read-only PR refs where eligible. Existing clones cannot be remotely erased: contributors must stop old-history pushes and re-clone or carefully reconcile. Current public forks reported by the API: zero (not proof that no private/offline copy exists). Do not use a broad mirror force push or purge unrelated refs without a separate reviewed execution scope. [GitHub remediation guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).

### Actions logs and artifacts

Before this preparation PR: authenticated API returned **0 retained Actions runs and 0 artifacts**. There were no retained Actions logs/artifacts to inspect or delete; this does not certify deleted/expired external copies. Vercel checks are external statuses, not Actions runs. A bounded check of PR #1–#6 issue comments, review comments and review bodies found six discussion items, no common credential/session-payload marker findings and no GitHub attachment links. This is not certification of all possible external links or the already-known export in Git/PR diffs. GitHub states Actions history/logs become public on visibility change: [visibility guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility).

The new secret workflow uses a read-only token, no application/provider secrets, redacted output, no finding artifacts/comments and no application execution. Recheck its retained logs and any newly introduced runs/artifacts immediately before the eventual visibility change; do not assume this zero-count snapshot stays current.

## Source and asset gate — OPEN

See [Third-party notices](../THIRD_PARTY_NOTICES.md) for the bounded file families and dispositions. Confirmed COD provenance supports CC0 redistribution with citations; the Inter TTF declares OFL 1.1 and its upstream license notice is supplied. Compiled literature/RRUFF/NIST reference selections, exact WOFF2 provenance, project images and third-party logo/icon rights still require evidence. No active scientific asset is removed, regenerated or relicensed.

The root MIT license remains unchanged. It is not blanket clearance for third-party data or proof of contributor ownership. README now distinguishes the existing backend/service code from verified runtime/laboratory/Production acceptance. Historical reports (including the root validation report and archived UAT reports) are historical scoped evidence; their PASS/READY wording does not grant current scientific or release acceptance.

## Preventing repeats without slowing feature development

- Existing ignores remain; two nested equivalents protect accidental browser-session exports. `.gitignore` does not affect tracked/history files or prevent `git add -f`. Reviewers must reject private scientific exports even if a secret scanner finds nothing.
- `Secret check` scans all paths in the incoming PR/push commit range with pinned Gitleaks 8.30.1 and a pinned, checksum-verified binary. It includes merged-parent changes and added-then-deleted secrets, redacts 100%, uploads no finding artifact, and runs no application/DB code. It does not use a per-file source allowlist, alter npm dependencies, install a local Git hook, or scan all prior history on every feature PR.
- Files, features, modules and docs may be added normally. Secret scanning does not establish dataset privacy, license rights or scientific correctness. Review changes to the workflow/scanner policy as security-sensitive changes; a PR must not disable its own gate.
- Once this workflow is reviewed and merged, the owner should make `Secret check` required on main where the GitHub plan supports it. This branch does **not** change branch protection/rulesets. Until then, the workflow's existence is not enforced merge protection.
- Revoked credentials remain revoked. Never place a replacement key in source, frontend `VITE_*`, logs, reports or public issue attachments.

## Required before Public / optional

**Required:** close historical-data decision and any approved cleanup verification; clear the listed third-party rights/required notices; confirm MIT/contributor scope; accept accurate README/historical-report disclosures; inspect the then-current retained Actions/PR attachments for private payloads; have the secret gate reviewed and operational with an owner-approved merge policy. Preserve the existing Vercel Custom Ignored Build Step and obtain separate approval for the actual visibility change.

**Optional:** native GitHub push protection once available/configured by the owner, a fuller packaged-dependency notice inventory at binary distribution time, shorter public-facing docs, and a CODEOWNERS/review policy. No new Git infrastructure, replacement repo or recurring audit campaign is required.

## Public Go / No-Go

GO only when all five checks have dated evidence and owner sign-off:

1. Historical session material is affirmatively cleared for public release **or** approved same-repository remediation has passed branch/tag/PR-reference verification with residual clone/cache limits recorded.
2. In-scope scientific/visual/font assets have publication rights and required notices; unresolved items have an explicitly approved compatible disposition.
3. MIT/contributor scope and current-vs-historical product/scientific claims are accepted.
4. Current secret checks and retained Actions/PR publication surfaces contain no unresolved private findings; required-check enforcement or its explicit owner policy is documented.
5. Owner separately approves making this same repository Public. Production deployment/release remains separately unapproved and the Custom Ignored Build Step stays in place.

Any unresolved required item means **NO-GO for Public**, not a freeze on normal product development. This preparation PR does not authorize history rewriting, branch deletion, visibility changes, Production deployment or a new cleanup round.
