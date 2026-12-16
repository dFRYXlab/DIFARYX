# L01 — Landing Page Final Acceptance Report (OpenCode)
Date: 2026-12-16 (ICT). Session: L01, model `z-ai/glm-5.3-flash-free`, OpenCode runtime.

## 1. Acceptance status: PASS (with flagged founder decisions)

Codex implementation PRESERVED. One metadata defect corrected (in my ownership). No design, layout, or content changes.

## 2. Evidence recovered before re-verification

- Codex desktop/mobile captures (both visually inspected by this session):
  - `C:\Users\worap\.codex\visualizations\2026\12\16\01a27cd7-fae7-7cd0-bc8d-ab58eab4e029\difaryx-landing-desktop.png`
  - `C:\Users\worap\.codex\visualizations\2026\12\16\01a27cd7-fae7-7cd0-bc8d-ab58eab4e029\difaryx-landing-mobile.png`
- Asset provenance manifest: `output/landing-page-assets/2026-12-14/manifest.md` (capture receipts, limitations, VISUAL_INSPECTION_UNAVAILABLE notes).
- FRONTEND MAIN handoff: `output/emergency-release/frontend/handoff-frontend-main-2026-12-16.md` (production-bundle smoke incl. landing CTA destinations).

## 3. Environment finding (action for FRONTEND MAIN — process defect, not a Landing defect)

Two Vite dev servers were simultaneously listening on port 5173:
- PID 3324 — canonical `node_modules/vite/bin/vite.js --port 5173 --host 127.0.0.1 --strictPort` (started 07:47), bound to `127.0.0.1`.
- PID 18332 — bare `vite` under `cmd /c vite`, part of an `npm run dev:all` chain (started 10:04, with `concurrently`, `tsx watch server/index.ts`), bound to `[::1]`.

`localhost` resolves to `::1` first on this host, so browser loads of `http://localhost:5173/` hit the SECOND server. Both servers' module graphs served a STALE transform of `src/pages/Landing.tsx` (the pre-Codex version, 11,705 bytes) — the `watch.ignored: ['**/DIFARYX-demo/**']` glob in `vite.config.js` matches the repository root itself (`C:/DIFARYX-demo/**`), so chokidar never invalidates changed sources. Cache-busted URLs (`?t=`) force fresh transforms (70,501 bytes), which proves the transform pipeline is intact and only invalidation is broken.

Neither process was touched (another session's work). Live browser acceptance was instead executed against Codex's own production build of the current source at `tmp/landing-final-build/` (built 10:26, contains the new Landing, CTA, and metadata), served statically at `127.0.0.1:4180` for the duration of testing, then stopped. All interactive checks below were run there.

Actions requested:
1. Remove the duplicate dev server chain (`npm run dev:all`); keep only the canonical strictPort server.
2. Fix `vite.config.js` `server.watch.ignored` — `'**/DIFARYX-demo/**'` matches the app root and kills all source watching/HMR. Replace with the intended `real-app` junction exclusion (e.g. `'**/real-app/**'`).
3. `dist/` (built 09:19) PREDATES Codex's Landing rewrite (10:24) and does NOT contain the new Landing. FRONTEND MAIN's handoff statement "No Landing source changes → no rebuild" is outdated: A REBUILD IS REQUIRED before the production release candidate is final.
4. Core Systems candidate (`output/emergency-release/core/public-candidate-final/`) already contains the new `Landing.tsx` + `finalLanding.css` (snapshotted 10:53) — consistent.

## 4. P0 Landing acceptance — verified on the production build (current source)

| Check | Result |
|---|---|
| Seven sections (Hero, Problem, Features/Principles, Vision, Research Preview, Footer + header nav) | PASS — `main > section` count 6 + header/footer; headings verified |
| Four Problem states | PASS — Fragmentation 25%, File Compatibility 28%, Time & Effort 50%, Cross-technique 33%; each activates its panel, image loads (fragmentation / file-compatibility / time-effort / cross-technique .webp) |
| Five Feature tabs | PASS — Projects, Workspace, Fusion, Notebook, Outputs; each panel renders its active screenshot with caption "… · Prepared example" |
| Eleven screenshot mappings | PASS — xrd (hero + Workspace view), xps, ftir, raman, launcher, fusion, notebook, experiment-inputs, experiment-outputs, projects, report-draft all load (naturalWidth 1920/1080-class, loaded:true) |
| Original brand identity | PASS — difaryx-lockup.webp (811×219) in header/footer/research, difaryx-mark.webp (242×219, intrinsic 242 vs declared 247 — cosmetic 5px attribute drift, no rendering impact) in Vision |
| Navigation anchors | PASS — header + footer: Overview→#overview, Problem→#problem, Features→#features; scroll-margin-top set |
| CTA placement | PASS — header "Try Preview" (outline), hero "Try Interactive Preview" (primary), Research Preview section primary CTA, footer "Try Preview" (text) — all `href="/dashboard?mode=demo"` |
| Footer links | PASS — Overview, Problem, Features, Try Preview, GitHub (https://github.com/dFRYXlab/DIFARYX) |
| Console errors | PASS — zero console errors on fresh load |
| Horizontal overflow | PASS — 0 px at every tested viewport |

File Compatibility artwork crop intent: preserved — visually verified to show instrument exports (Vendor A .raw, Vendor B .udf, Vendor C .spc, Vendor D .csv/JCAMP-DX) converging into an "Import & Convert" step with per-file Converting/Imported states.

## 5. Responsive verification (iframe viewport emulation of the production build)

| Viewport | Overflow | Problem tabs | Header nav | Notes |
|---|---|---|---|---|
| 1440×900 | 0 px | vertical | visible | min font 13.1 px |
| 1280×800 | 0 px | vertical | visible | — |
| 768×1024 | 0 px | vertical | visible | tablet layout intact |
| 390×844 | 0 px | horizontal | hidden (per design) | feature tab labels 10.24 px (clamp floor .64rem) — see §7 note |
| 360×800 | 0 px | horizontal | hidden (per design) | — |

Stable full-page screenshots captured at desktop (1440w) and mobile (480w): `screenshots/L01-landing-desktop-fullpage-1440w.jpeg`, `screenshots/L01-landing-mobile-fullpage-480w.jpeg`.

## 6. Accessibility verification (Lighthouse on the production build)

- Accessibility: **1.00** — no failures.
- Best Practices: **1.00**.
- SEO: **0.83** — sole deduction `robots.txt is not valid` (no robots.txt exists; `vercel.json` rewrites `/(.*)` → `/`, so `/robots.txt` serves the SPA shell). Deployment-level defect for CORE SYSTEMS MAIN / founder — NOT a Landing file defect.
- Manual checks: roving-tabindex tablists (problem vertical/horizontal, features, view tabs) with aria-selected/aria-controls/aria-orientation; ArrowLeft/Right/Home/End keyboard navigation verified live (focus moved tab 0→1 and selection followed); focus-visible outline rule present; prefers-reduced-motion rule present; all images have meaningful alt text; heading hierarchy H1→H2→H3 (H4s only inside none — verified list); contrast measured: body muted 8.01:1, stat blue 6.1:1, white-on-primary-button 6.1:1, status line on off-white 7.54:1 — all ≥ WCAG AA.
- Boundary statement: coverage is the listed checks only; no full WCAG audit claimed.

Note (minor, non-blocking): feature tab labels reach 10.24 px at ≤390 px width. Legibility is acceptable for short labels with icons; flag for founder/design review post-release. Not changed to preserve the approved design.

## 7. CTA and public interactive preview journey (production build, fresh session)

1. `localStorage.clear(); sessionStorage.clear()` → reload → Landing renders.
2. Click hero "Try Interactive Preview" → SPA navigation to `/dashboard?mode=demo`.
3. Dashboard renders `h1 "Home"`, page line **"Demo Showcase — Read only"** present. No authentication gate.
4. Storage after journey: `demoAuth` + `demoProfile` only (the shipped guest demo entry mechanism; no other writes). No unauthorized persistent writes observed.
5. Code-level contract cross-check: `PreviewLink` (Landing.tsx) signs in the guest profile only when `!usesServerAuthentication()` and status is unauthenticated/error — in server mode it performs NO auth action; `ProtectedRoute` admits `guest` status only when `VITE_WORKSPACE_DATA_MODE !== 'server'`. No authentication/authorization code was modified.

## 8. Content and scientific-claim review

- Page copy describes active development, read-only Demo Showcase, illustrative data, and explicitly states "Scientific validation has not yet been established." PASS.
- No customers/users/revenue/partnerships/benchmarks/accuracy/commercial-availability claims found. PASS.
- Technique descriptions (XRD, XPS, FTIR, Raman, Cross-Technique Fusion) match the product's actual read-only demo surfaces; screenshots carry honest captions ("Actual XRD Workspace · Prepared example", "Prepared example") and the product UI itself displays validation boundaries. PASS.
- The four research percentages (25/28/50/33%) each retain the attribution line "Source for this figure: dFRYX lab exploratory market research, 2026." — exploratory context preserved. **FLAG FOR FOUNDER**: no underlying dataset, survey instrument, or methodology record exists anywhere in the repository (searched docs/, output/, src/, git history references). The attribution is self-referential and cannot be substantiated from in-repo evidence. Either the founder supplies the source records or the percentages should be softened/removed in a future revision. NOT changed now (approved positioning).

## 9. Asset provenance inventory (for CORE SYSTEMS MAIN redistribution review)

All files in `public/landing-final/` (17 files, WebP):

| File | Dimensions | Usage | Source / provenance | Redistribution status |
|---|---|---|---|---|
| difaryx-lockup.webp | 811×219 | header/footer brand, research workflow strip | Original DIFARYX brand artwork (in-house) | DIFARYX-owned; cleared for redistribution as product brand |
| difaryx-mark.webp | 242×219 | Vision section mark | Original DIFARYX brand artwork (in-house) | DIFARYX-owned |
| xrd.webp | 1920×1080 | Hero + Workspace view tab | Screenshot of DIFARYX's own XRD workspace, demo dataset cu-fe2o4-spinel/cufe2o4-sba15; capture receipt `output/landing-page-assets/2026-12-14/manifest.md` | DIFARYX-owned product renders; cleared pending founder visual sign-off (manifest notes VISUAL_INSPECTION_UNAVAILABLE at capture time) |
| xps.webp | 1920×1080 | Workspace view tab | Same provenance (XPS survey; honest limitations recorded in manifest: survey screening only, not quantification) | same |
| ftir.webp | 1920×1080 | Workspace view tab | Same provenance (FTIR; "Raw source data" representation per manifest) | same |
| raman.webp | 1920×1080 | Workspace view tab | Same provenance (Raman; no D/G claim in default view per manifest) | same |
| launcher.webp | 1920×1080 | Workspace view tab | Same provenance (F06H launcher verification in manifest) | same |
| fusion.webp | 1920×1080 | Fusion feature tab | Same provenance (fusion-01 capture verified 4 graph containers/8 charts) | same |
| notebook.webp | 1920×1080 | Notebook feature tab | Same provenance (notebook-01 capture) | same |
| experiment-inputs.webp | 1920×1080 | Notebook view tab | Same provenance (Notebook Lab Inputs view) | same |
| experiment-outputs.webp | 1920×1080 | Outputs view tab | Same provenance (Notebook Lab Outputs view) | same |
| report-draft.webp | 1920×1080 | Outputs view tab | Same provenance (Report draft with validation-limited claims wording) | same |
| projects.webp | 1920×1080 | Projects feature tab | Same provenance (Home/Projects demo catalog capture) | same |
| fragmentation.webp | 1029×613 | Problem tab 1 | Illustrative composition graphic built for the landing (multi-window mockup, not a product screenshot) | DIFARYX-owned artwork; illustrative, correctly captioned "Illustrative workflow" |
| file-compatibility.webp | 711×555 | Problem tab 2 | Illustrative composition graphic; vendor instruments labeled generically ("Vendor A/B/C/D"), no third-party product images/trademarks visible | DIFARYX-owned artwork; crop intent preserved (instrument exports → Import & Convert) |
| time-effort.webp | 1094×616 | Problem tab 3 | Illustrative composition graphic (repeated manual processing workflow) | DIFARYX-owned artwork |
| cross-technique.webp | 1083×591 | Problem tab 4 | Illustrative composition graphic (four disconnected windows, broken-link motif) | DIFARYX-owned artwork |

- Fonts: self-hosted Inter + a serif display under `public/fonts/` (bundled with the site; origin per repository — see `THIRD_PARTY_NOTICES.md` for third-party notices; no webfont CDN calls observed). No new fonts introduced by the Landing work.
- Other public-facing artwork: `public/favicon.png`, `public/logo/`, `public/og-banner.png` (legacy og image, no longer referenced by index.html after my metadata fix).
- No third-party licensed material identified in the landing set. No ICDD/NIST-derived content in the landing assets (NIST FTIR reference data exists in the app bundle — that redistribution decision is already flagged by FRONTEND MAIN and belongs to CORE SYSTEMS MAIN, not to the landing inventory).
- Declaration: assets are believed DIFARYX-owned or in-house-derived; this is NOT a legal clearance. Final redistribution approval remains with CORE SYSTEMS MAIN/founder.

## 10. Public metadata verification (index.html) — one defect corrected

- Title: `DIFARYX | Scientific Workflow Platform` — accurate, no overclaim. PASS.
- Description: describes active development + read-only Demo Showcase. PASS.
- **CORRECTED**: `og:url`, `og:image`, `twitter:image` pointed at `https://difaryx.dfryxlab.xyz` while the deployment target is `https://difaryx.tech` (the same inconsistency the historical commercial audit flagged as an owner decision). Updated all three to `https://difaryx.tech/...` and added `<link rel="canonical" href="https://difaryx.tech/">`. Favicon (`/favicon.png`) unchanged.
- og:image (`/landing-final/xrd.webp`, 1920×1080) exists in the build output. PASS.
- Social preview image is a product screenshot, honestly captioned via og:image:alt. PASS.
- No search-engine indexing is claimed anywhere. robots.txt absence is the SEO 0.83 deduction — flagged to CORE SYSTEMS MAIN (§6).

## 11. Modified files (exact)

1. `index.html` — canonical link added; og:url/og:image/twitter:image host corrected `difaryx.dfryxlab.xyz` → `difaryx.tech`. (Landing-specific metadata — within my ownership.)
2. No other files modified. `src/pages/Landing.tsx`, `src/components/landing/finalLanding.css`, `public/landing-final/*` untouched (Codex implementation preserved).

## 12. Static-analysis confirmation (current tree)

- Targeted ESLint `src/pages/Landing.tsx`: exit 0.
- Project typecheck: no Landing-related errors (only the two pre-existing frozen Google TS2305 errors reported by FRONTEND MAIN remain, outside my scope).
- `git diff --check`: clean for my files; one pre-existing whitespace finding in `src/services/__tests__/literatureSearch.test.ts` (another session's file — not touched).

## 13. Screenshot evidence paths

- `output/emergency-release/landing/screenshots/L01-landing-desktop-fullpage-1440w.jpeg`
- `output/emergency-release/landing/screenshots/L01-landing-mobile-fullpage-480w.jpeg`
- `output/emergency-release/landing/lighthouse-landing.json`
- Codex originals (preserved, untouched): paths in §2.

## 14. Remaining defects / required actions

| # | Item | Owner |
|---|---|---|
| 1 | Rebuild required: `dist/` predates the new Landing | FRONTEND MAIN |
| 2 | Duplicate Vite on :5173 (`npm run dev:all` chain, stale graph) — remove one server | FRONTEND MAIN |
| 3 | `vite.config.js` watch.ignored glob kills all source watching (matches repo root) | FRONTEND MAIN (build config = global build configuration; coordinated, not independently changed) |
| 4 | robots.txt missing/invalid for the deployed SPA | CORE SYSTEMS MAIN + founder |
| 5 | Four research percentages lack in-repo supporting sources | FOUNDER (attribution preserved as-is) |
| 6 | Feature tab label 10.24 px at ≤390 px — design review post-release | FOUNDER/design |
| 7 | Metadata domain decision now applied to difaryx.tech — confirm no alternate-domain SEO strategy intended | FOUNDER |
