# DG-01: explicit Experiment intent and project navigation

Date: 2026-10-25. Base: `a2529647331c791fa3cb43347648f64390d16d1a`.

Status: implemented for review; Demo-local checks pass. Authenticated browser/database acceptance and human sign-off remain pending. This is not acceptance of DG-02–DG-06 or any release level.

## Evidence and scope

This change addresses the existing 2026-10-24 findings V10, V11 and V09:

| Finding | Existing authority | Additional criteria | Correction |
| --- | --- | --- | --- |
| V10 | DASH-005; P02/P11/P16 | CJ-04/CJ-05, DG-01 | Pass the Quick Experiment type into the wizard's existing `templateMode`; show effective mode/Project throughout setup. |
| V11 | DASH-005/DATA-008; P11/P12 | CJ-04, DG-01 | Navigation and implicit submit cannot save. Only explicit Create/Save on Review enters the existing persistence path. |
| V09 | GLOBAL-001; P02/P11/P21/P23 | CJ-04, DG-01 | Replace inert section buttons with same-project links; expose unsupported destinations as disabled with a visible reason. |

Root causes: Dashboard retained Quick Setup choices only for its banner; the wizard always initialized Research. Next and Create occupied an unkeyed button position whose native type changed during a click, while the form submit handler had no Review-step boundary. Evidence Registry section buttons had neither handlers nor destinations. Its legacy project lookup also substituted a default example for unknown IDs.

## Implementation boundaries

Reuse the existing modal, mode values, local Experiment writer, acknowledged server Experiment API, ownership guards and retry journal. No database migration, API payload change, scientific contract change, processing execution, entitlement change or new dependency is introduced. Existing record IDs, condition review semantics, algorithms and result authority remain unchanged.

The wizard's form prevents implicit submit. Separate keyed Next and Save buttons both have `type="button"`; Save checks the Review step and supported source boundary. The existing synchronous in-flight guard and acknowledgement reference remain the duplicate-write boundary. Draft controls freeze while saving and after acknowledgement, allowing a completion retry without editing the already saved content. An ordinary failed save retains the editable draft.

Quick Setup selections reset when the dialog closes. Standalone **Experiment records** are explicitly unavailable in this project-owned workflow. Continue remains blocked until the user chooses Attach to Project and then selects/reviews the Project. Standalone Analysis sessions elsewhere are a separate existing workflow. Implementing project-free Experiment persistence requires a separately approved contract; this change does not relabel standalone intent as project-owned.

Evidence Registry resolves exact registered Demo projects before enabling project destinations. Aliases normalize to the same project. Session-only projects can open their linked Analysis; incompatible Notebook/Agent/Report/Overview destinations and missing-source shortcuts are disabled. Unknown IDs retain their requested identity and cannot acquire the default example's title through this registry lookup. Authenticated Registry continues to use the existing protected `ServerProjectRecords` surface.

## Validation performed

- 105 tests across 11 targeted suites passed: Dashboard project context, modal presentation/source, Experiment discovery/condition integrity, Analysis actions, project navigation, Experiment authority, auth-mode isolation, project creation and server project presentation. Server-facing suites use test doubles and do not prove live database/RLS acceptance.
- `npx tsc --noEmit`: passed.
- `VITE_WORKSPACE_DATA_MODE=demo npm run build`: passed (set the variable using the host shell's syntax).
- Playwright CLI, local Chromium: full script passed at 1024×900. All three entry modes reached Review without storage writes, Cancel remained unsaved, an actual double-click created one source-free Experiment, mode/Project matched serialized records, and reload/Notebook reopen retained them.
- Injected browser storage failure: visible error, unchanged record count, and exactly one successful record after retry. This failure injection is restricted to the isolated test browser.
- Overview, Analysis, Notebook, Agent & Gaps and Reports links activated by keyboard reached their declared same-project URLs. Unknown-project sections and incompatible shortcuts displayed Unavailable.
- Review screenshot inspected at 1024×900: mode, Project, condition state and Create/Back/Cancel remained readable and reachable.
- `git diff --check`: passed.
- `npm run lint`: fails with the same three baseline errors reproduced on the untouched base checkout: duplicate `results` declaration in `scripts/c2b3b-final-acceptance/jevMcpClient.mjs:66`, and two `process` globals in `vite.config.js:8`. Existing ESLint configuration excludes TS/TSX; targeted ESLint is not TSX lint coverage. These unrelated issues were not expanded into this PR.

To repeat browser verification in a fresh, isolated CLI browser:

```powershell
npx vite --host 127.0.0.1 --port 5178 --strictPort
# In another terminal, at the repository root:
New-Item -ItemType Directory -Force output/playwright | Out-Null
npx --yes --package @playwright/cli playwright-cli -s=dg01 open http://127.0.0.1:5178/dashboard --headed
# Enter the local Guest Demo first if the Sign In surface is shown.
npx --yes --package @playwright/cli playwright-cli -s=dg01 resize 1024 900
npx --yes --package @playwright/cli playwright-cli -s=dg01 run-code --filename scripts/verify_dg01_browser.cjs
```

The script creates synthetic, source-free Demo records in that isolated browser. Screenshots go to `output/playwright/`; browser state, generated screenshots and local logs are excluded from the commit. If this checkout's existing Vite watcher ignores its `DIFARYX-demo` directory, restart the server after edits before verifying.

## Remaining acceptance and release limits

Live authenticated A/B account and organization browser journeys, real server acknowledgement loss/reconciliation, and database restart/restore acceptance are not established by this patch. Preserve P01/P13 prerequisites before authoritative lifecycle claims. No numerical/scientific acceptance, full mobile accessibility certification, public-source clearance or payment approval follows from these UI checks.

Keep the repository Private. Product PR review/merge, production deployment, public visibility and Founder approval remain separate decisions. No deployment/domain configuration, Git history, license or sensitive scientific fixture is changed here.

## Final correction of review findings F01/F02

F01 retains the local Create identity and payload before the first Experiment write. An acknowledgement failure keeps that exact attempt in the mounted dialog. Retry reads the existing catalog first and acknowledges an identical record without another Experiment or Dataset write. Missing records use the same identity; conflicting content/Project or unreadable catalogs fail closed. Existing edit/revision behavior and server Create reconciliation are unchanged. A pending local attempt freezes draft controls and reports uncertainty explicitly. Closing the dialog does not undo a possible save; the in-memory attempt is not a durable retry journal, so inspect saved Experiments before starting a different Create.

F02 resolves Registry entries from the current route, verifies local Analysis source ID, Project and technique before enabling row/shortcut destinations, and rechecks session links at activation. Missing, foreign or stale source links show Unavailable with a reason; valid curated bundled sources remain separate. This is navigation validation, not a replacement for server authorization.

Regression coverage includes post-write acknowledgement failure/recovery without a second write, stable identity after pre-write failure, conflicting Create payload/Project rejection, missing/foreign/wrong-technique source rejection, and browser assertions for a source removed after render and an in-place Project route change. `scripts/verify_dg01_corrections.cjs` captures F01/F02 states during those browser checks. Run an ignored copy with `__REVIEW_COMMIT_SHA__` replaced by the clean reviewed HEAD, from a dedicated local Demo Playwright CLI session; create `output/playwright/dg01-final/` first. Its returned capture manifest records Finding ID, route, viewport, SHA, state and expected behavior. The full review index and image package are attached from Draft PR #10 rather than committed as browser state or screenshot collections.

## DG-01 UX clarity acceptance

Baseline: `136b7ba`. Scope stays within Quick Experiment, the experiment wizard/Review, related Dashboard entry and Project Evidence Registry. Default views use sentence case, literal names, concise status/actions and visible critical warnings. Useful save/source/interpretation details remain available through native keyboard/touch-accessible Details; duplicate banners and internal-contract explanations are removed from the default view. Scientific definitions, record values/IDs, authorization, F01/F02 reconciliation and V09/V10/V11 behavior are preserved.

| User-supplied criteria | DG-01 application |
| --- | --- |
| UX-COPY-01–07 | Sentence case; no decorative caps or metadata chains; literal names; interpretation/provenance disclosed on demand; no repeated ready/success panels; preserve technique notation, filenames, IDs and critical warnings. |
| UX-TEXT-01–03, 05–07 | Show names verbatim, preserve existing Unicode, remove inferred formula formatting from the scoped Dashboard, distinguish original filenames from display/context labels and keep stable IDs in Details. No editor, parser or schema is added. |
| UX-TEXT-04 | Verify literal names/Unicode through supported Save/Reopen paths. Search/Export changes are deferred to their applicable scope; no new capability is claimed. |
| UX-CLARITY-01–05 | Reduce default text first; keep unsaved/uncertain save, missing data and scientific limitations visible. Automated disclosure/layout checks support, but do not replace, the eight human-review questions. |
| HR-01–07 | Capture affected states during necessary browser tests, reuse attributed baselines, provide Before/After contact sheets, full-resolution images, route/viewport/SHA/state metadata and a short index linked from PR #10. Synthetic data only; images/browser state stay outside source history. |

`scripts/verify_dg01_ux.cjs` checks literal names/filenames through Save/Reopen, visible validation/unsaved states, accessible Details and scoped overflow. Human comprehension/density approval remains pending review; this is not Production or scientific acceptance.

## Live visual review handoff

The live-review baseline is `f523616e842f58cd09038503c5f4cde38331473b`. Its Dashboard already preserves `CuFe₂O₄/SBA-15`; `main` still uses inferred formula formatting. Remaining scoped correction uses sentence case for the Dashboard heading and shared navigation/status labels without changing their destinations. The literal-name regression includes the composite name explicitly.

`scripts/verify_dg01_live.cjs` exercises the exact verified local Demo or PR Preview in a dedicated browser at 1280×720 and 1024×900. It covers direct navigation/reload, Project-row identity, Samples, Quick setup/Review without writes, shared navigation, existing hover/focus help, expanded Details/overflow and touch. F01/F02 fault injection remains restricted to the isolated local Demo. Capture Before/After at matching viewports, bind every After image to the reviewed SHA, and attach the live URLs, access instructions and short click paths from PR #10. Vercel Protection and application authentication remain unchanged. Delivery status is `READY_FOR_LIVE_HUMAN_REVIEW`; visual acceptance belongs to the human reviewer.

## Project discoverability correction

Baseline `a98ed7152bc003afa903e3786044538c8ea79014` sent Dashboard Project rows directly into Analysis. Demo rows now open their Project overview. Overview and Evidence registry reuse one Project navigation component; the shared sidebar also reads the Project route so Notebook/Reports cannot silently acquire another example's context. Unknown Project sections fail closed. Existing authenticated Project surfaces remain unchanged.

Overview presents the literal name, objective, next step and visible validation gaps before optional scientific context. Undefined readiness/confidence percentages, decorative workflow and duplicate source panels are removed. Original objectives, source descriptions, interpretations, example spectra, notebook context and history remain available through native Details. Example plots mount only when opened. Dashboard and Registry searches filter their actual displayed catalogs.

Registry distinguishes saved sources, explicitly linked saved processing runs, unverified Results and Demo examples. It reads existing exact run/Dataset/Project/technique links without recomputing or changing scientific authority. One row action opens Analysis; provenance and export remain in Details. F02 existence/ownership/technique checks and activation-time rechecks are preserved. Free-form overview names, Dataset filenames and Project identity displays no longer use inferred chemical formatting; explicit scientific formula fields are unchanged.

`scripts/verify_dg01_project_journeys.cjs` starts at Dashboard, searches/selects a Project, opens Evidence and its exact Analysis Session, then exercises history, reload and same-Project Notebook/Reports handoffs at 1280×720 and 1024×900. It checks keyboard/touch disclosure and that browsing does not write Experiments/processing runs. F01/F02 fault injection and V09/V10/V11 retain their dedicated regression scripts. Live authenticated lifecycle, scientific approval and usable notebook/report content are not implied by navigation: an absent linked record must remain visibly unavailable. Exact commit, Preview interaction results, images and remaining limitations belong in the private PR review package. Human UX acceptance remains pending.

## Focused visual recovery and Workspace launcher

Baseline `1a7fd83` removed useful grouping together with decorative content. The correction restores existing Card/token surfaces, an attached Project navigation, objective/source grouping, a real same-Project Inspect evidence action and a restrained visible validation panel. Original scientific details remain on demand. Registry uses compact identity-first rows, consistent action controls and focus/hover/expanded states; its accessible disclosure button opens a full-width metadata row rather than stretching a single table cell. Source/run eligibility and activation guards are unchanged.

The baseline `DemoWorkspaceLauncher.tsx` was identical to `main`. Its fixed-height three-card layout and selected-technique-derived availability labels are replaced with a compact Project selector, one Import action, four technique choices and one Cross-tech comparison action. Technique names make no Dataset/Result/validation claim. Existing upload/User-mode branches and import destination are preserved; Import does not imply Project attachment. Explicit unknown Demo Projects now fail closed. The optional shared-layout search suppression is used only for this launcher, whose old search had no handler.

`scripts/verify_dg01_design.cjs` covers Dashboard discovery, contextual action, Registry search/disclosure/Analysis, all four rendered technique destinations, Cross-tech selection, two Project selections, Back/Forward/reload and import without implicit attachment at 1280×720, 1024×900 and 768×900. Touch disclosure and no Experiment/ProcessingRun writes are checked separately from human visual acceptance. Before/After images, exact SHA, current Preview interactions and remaining downstream limitations are attached from PR #10. This is visual recovery within DG-01, not scientific, authenticated or Production acceptance.

## Project overview status distinction

IH-01: Demo `status` is free-form workflow/report copy, not an authoritative Project lifecycle. Overview presents `reportReadiness.exportReady` as a Demo export checklist, independently of visible validation gaps and the existing scientific-validation/reviewer-approval limitation. No stored status, readiness flag or scientific record is changed; authenticated Project presentation is unchanged.

IH-02 (non-blocking DG-02 observation): the contextual next-step recommendation can name a scientific operation while `Inspect evidence` opens the same-Project Registry. A new scientific handoff is deferred to DG-02 and is not implemented by IH-01.

## Scientific application design references and hierarchy

TradingView is excluded as a scientific-application UI/layout reference; it may inform separate marketing/landing-page communication. Functional references are [Benchling research organization](https://help.benchling.com/hc/en-us/articles/39955310171789-Organize-your-data-in-Benchling), [OriginPro data analysis and graphing](https://docs.originlab.com/user-guide/data-analysis/) and [Materials Project contextual material information/visualization](https://docs.materialsproject.org/apps/explorer-apps/materials-explorer/tutorial). These inform tasks and relationships, not visual templates, copied layouts or palettes.

DIFARYX's own workflow is Project → Dataset → Processing → Result → Scientific Agent → Evidence → Validation → Human Decision → Report. This is a domain relationship, not a decorative stepper or authorization to expose unsupported actions. Each screen presents the work possible under its existing contracts:

| Screen | Intended visual hierarchy | Contract boundary |
| --- | --- | --- |
| Project overview | Literal Project identity/status and attached navigation; objective and contextual next action; compact sources/techniques; visible validation gaps; scientific context/history on demand. | Inspect evidence opens the existing same-Project Registry; no readiness score, fabricated result or reviewer approval. |
| Evidence registry | Search and source selection; dominant literal Dataset identity; distinct source/processing/Result status; consistent Open analysis action; provenance/interpretation in the full-width inspector. | Existing source existence/Project/technique and activation-time checks remain authoritative. Saved is not validated/reviewed. |
| Workspace launcher | Active Project; one Import action and technique choices; secondary Cross-tech comparison. Scientific graph/processing/result inspection belongs in the selected technique workspace. | Technique choice is not evidence availability. Import does not assert Project attachment; unknown Projects fail closed. |

Defined before the reference-alignment implementation at baseline `375dfd4`. Current grouping already supports this hierarchy, so it is retained. The smallest correction changes the launcher's narrower “Choose a technique” panel heading to “Start an analysis,” covering Import, technique entry and comparison without adding explanation or controls. Existing navigation, literal names, F01/F02/V09/V10/V11 safeguards and scientific authority are unchanged. Exact-commit browser interaction and readable PNG evidence remain required; Human Visual UX acceptance is not self-assigned.
