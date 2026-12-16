# L01 → FRONTEND MAIN — Landing Page Integration Handoff
Date: 2026-12-16 (ICT). From: L01 (OpenCode, landing acceptance). Status: LANDING FROZEN.

## Exact modified file paths (mine only)

- `index.html` — added `<link rel="canonical" href="https://difaryx.tech/">`; corrected `og:url`, `og:image`, `twitter:image` from `difaryx.dfryxlab.xyz` → `difaryx.tech`. Landing metadata ownership only.
- NO changes to `src/pages/Landing.tsx`, `src/components/landing/finalLanding.css`, `public/landing-final/*` — Codex implementation preserved verbatim.

## Landing Page implementation status

COMPLETE and FROZEN. All seven sections, 4 Problem states, 5 Feature tabs, 11 screenshot mappings, brand identity, anchors, CTA placement, footer links verified working on a production build of the current source.

## Responsive verification (production build, iframe-emulated viewports)

1440×900 / 1280×800 / 768×1024 / 390×844 / 360×800: zero horizontal overflow in all; breakpoints behave as designed (vertical problem tabs + visible header nav ≥768; horizontal tabs + hidden nav ≤760). Evidence: `output/emergency-release/landing/screenshots/L01-landing-*.jpeg`.

## Accessibility verification

Lighthouse a11y 1.00, Best Practices 1.00 (SEO 0.83 solely from missing robots.txt — see below). Keyboard roving-tabindex tabs verified live; focus-visible + reduced-motion rules present; contrast 6.1:1–17.98:1 (AA+). Minor note: feature tab labels 10.24 px at ≤390 px (flagged, not changed).

## CTA verification

Fresh session → "Try Interactive Preview" → `/dashboard?mode=demo` → h1 "Home" + "Demo Showcase — Read only", no auth gate, only `demoAuth`+`demoProfile` written. Landing auth interplay unchanged (guest demo entry only when NOT server mode).

## Public metadata status

Title/description/OG/Twitter/canonical/favicon all consistent with `https://difaryx.tech` and honest preview wording. og:image asset exists in build.

## REQUIRED ACTIONS FOR FRONTEND MAIN (release-critical)

1. **REBUILD REQUIRED.** `dist/` (09:19) predates Codex's Landing rewrite (10:24). Current `dist/` does NOT contain the new Landing. Your handoff note "No Landing source changes → no rebuild" is outdated.
2. **Duplicate dev server.** Two Vite processes listen on :5173 — PID 3324 (canonical `--host 127.0.0.1 --strictPort`) and PID 18332 (bare `vite` under an `npm run dev:all` chain bound to `[::1]`). `localhost` resolves `::1` first, so browser sessions hit the SECOND server. Remove the dev:all chain.
3. **Watcher is broken.** Both servers served a stale transform of `src/pages/Landing.tsx` even after the file changed. Cause: `vite.config.js` `server.watch.ignored` contains `'**/DIFARYX-demo/**'`, which matches the repo root itself (`C:/DIFARYX-demo/**`), so chokidar ignores the entire app root. Replace with the intended junction exclusion (e.g. `'**/real-app/**'`). Global build config — I did not touch it, per ownership.
4. Optional pre-deploy smoke after rebuild: `/` renders h1 "End-to-End Scientific Intelligence Workflow Platform.", CTA count 4 (all `/dashboard?mode=demo`), zero console errors.

## Remaining defects

None in Landing source. Cross-cutting items live in `output/emergency-release/landing/L01-ACCEPTANCE-REPORT-2026-12-16.md` §14.

## Required production assets

None missing. `public/landing-final/` (17 webp) + `public/fonts/` + favicon are already part of the candidate; CORE Systems candidate already includes the current Landing files.
