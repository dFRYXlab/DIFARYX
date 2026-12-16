# L01 → CORE SYSTEMS MAIN — Landing Source & Asset Inventory Handoff
Date: 2026-12-16 (ICT). From: L01 (OpenCode, landing acceptance). Purpose: final redistribution review inputs.

## Exact source inventory (Landing-specific, in working tree)

- `src/pages/Landing.tsx` (single-file implementation; imports `finalLanding.css`, `AuthContext`, `webSession`)
- `src/components/landing/finalLanding.css` (landing-scoped styles; unused legacy `*_NEW.tsx` landing components and `landingJourney.css` remain in-tree but are NOT imported by the current Landing)
- Route: `src/App.tsx` line ~99 `<Route path="/" element={<Landing />} />`
- Metadata: `index.html` (title, description, canonical `https://difaryx.tech/`, OG, Twitter)
- Codex already snapshotted the current Landing into `output/emergency-release/core/public-candidate-final/src/...` (10:53) — consistent with the working tree.

## Exact Landing Page asset inventory — `public/landing-final/` (17 files, all WebP)

| File | Dimensions | Bytes | Usage | Provenance |
|---|---|---|---|---|
| difaryx-lockup.webp | 811×219 | 50,088 | header/footer brand, research strip | In-house original brand artwork |
| difaryx-mark.webp | 242×219 | 43,220 | Vision section | In-house original brand artwork |
| xrd.webp | 1920×1080 | 109,664 | Hero + Workspace tab | Product screenshot, own demo data (cu-fe2o4-spinel / cufe2o4-sba15), capture receipt `output/landing-page-assets/2026-12-14/manifest.md` |
| xps.webp | 1920×1080 | 115,884 | Workspace tab | Same (survey screening only; honest limitations recorded) |
| ftir.webp | 1920×1080 | 107,128 | Workspace tab | Same (raw-source representation) |
| raman.webp | 1920×1080 | 111,694 | Workspace tab | Same (no D/G claim in default view) |
| launcher.webp | 1920×1080 | 115,860 | Workspace tab | Same (F06H verified capture) |
| fusion.webp | 1920×1080 | 137,174 | Fusion tab | Same (verified 4 graph containers / 8 charts) |
| notebook.webp | 1920×1080 | 112,698 | Notebook tab | Same |
| experiment-inputs.webp | 1920×1080 | 91,128 | Notebook view tab | Same |
| experiment-outputs.webp | 1920×1080 | 103,858 | Outputs view tab | Same |
| report-draft.webp | 1920×1080 | 109,064 | Outputs view tab | Same (validation-limited wording visible in shot) |
| projects.webp | 1920×1080 | 88,300 | Projects tab | Same (demo catalog) |
| fragmentation.webp | 1029×613 | 56,298 | Problem tab 1 | In-house illustrative composition graphic (not a product screenshot) |
| file-compatibility.webp | 711×555 | 34,824 | Problem tab 2 | In-house illustrative composition; generic "Vendor A/B/C/D" instrument art — NO third-party product images/trademarks; crop intent (exports → Import & Convert) preserved |
| time-effort.webp | 1094×616 | 70,982 | Problem tab 3 | In-house illustrative composition |
| cross-technique.webp | 1083×591 | 60,308 | Problem tab 4 | In-house illustrative composition |

Other public-facing artwork on the route: `public/favicon.png`, `public/logo/`, plus self-hosted fonts in `public/fonts/` (Inter + serif display; origin per repository records / `THIRD_PARTY_NOTICES.md`; no webfont CDN calls observed). `public/og-banner.png` is legacy and no longer referenced after the L01 metadata fix.

## Redistribution limitations and decisions required

1. Product screenshots and brand artwork are believed DIFARYX-owned/in-house. This is provenance evidence, **NOT legal clearance** — final redistribution approval is yours/founder's.
2. The four 1920×1080 technique/feature screenshots derive from the 2026-12-14 verified capture run whose manifest records `VISUAL_INSPECTION_UNAVAILABLE` at capture time; L01 has now visually inspected the final WebP assets (screenshots show honest demo states with validation boundaries visible). Founder visual sign-off still recommended before public release.
3. No third-party licensed material identified in the landing set. No ICDD material. NIST FTIR reference data is an APP-BUNDLE question already on your desk from FRONTEND MAIN — unrelated to the landing inventory above.
4. `public/og-banner.png` (legacy) — decide keep/remove from the release candidate.
5. **robots.txt is missing** and `vercel.json` rewrites all paths to the SPA shell, so `/robots.txt` serves HTML (Lighthouse SEO 0.83). Add a robots.txt (+ optionally sitemap) to the public candidate — your publication surface.
6. `index.html` metadata now names `https://difaryx.tech` exclusively (canonical + OG + Twitter). The alternate domain `difaryx.dfryxlab.xyz` is no longer referenced — confirm that matches the intended public URL strategy.
