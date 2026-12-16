# L01 — Pending Tracker Updates (connectors unavailable)
Date: 2026-12-16 (ICT).
Sheet: `1sfSGpcDw60MozN6WCdouAYb-_i-mSSLerb9BA1Lsqm4` / tab `19_Activity_and_Changes`.
Drive screenshot folder: `1ueWkUDiFJm1QoAx1cgPj38BEzL71CX2t`.
Status: Google Sheets/Drive connectors NOT available in this session (no MCP resources/templates; no connector tools; browser route hits Google sign-in). Rows below are staged per the established workflow (same convention as `output/emergency-release/frontend/TRACKER-PENDING-final-2026-12-16.md`). READ A175:D200 AND APPEND FROM THE FIRST EMPTY ROW — never overwrite.
Context: FRONTEND MAIN deployed https://difaryx.tech at 11:45 from CORE's public-candidate-final staging (which includes the current Codex Landing and the corrected index.html metadata). This recovery session's remaining release-critical item for the LIVE dev environment is recorded below.

## Rows to append

| Timestamp (ICT) | Actor | Area | Milestone | Evidence |
|---|---|---|---|---|
| 2026-12-16 ~12:00 | L01 (OpenCode) | Landing Page | L01 final acceptance complete — all 7 sections, 4 problem states, 5 feature tabs, 11 screenshots, 5 viewports (0 overflow), Lighthouse a11y 1.00, CTA journey to /dashboard?mode=demo verified on production build of current source; 1 metadata defect fixed (canonical + og/twitter host → difaryx.tech); implementation frozen | output/emergency-release/landing/L01-ACCEPTANCE-REPORT-2026-12-16.md |
| 2026-12-16 ~12:00 | L01 (OpenCode) | Frontend | REBUILD REQUIRED: dist/ (09:19) predates Landing rewrite (10:24); duplicate Vite on :5173 (::1 stale graph); vite.config watch.ignored matches repo root and kills source watching | output/emergency-release/landing/L01-HANDOFF-FRONTEND-MAIN-2026-12-16.md |
| 2026-12-16 ~12:00 | L01 (OpenCode) | Core Systems | Landing asset inventory + provenance delivered (17 webp, no third-party material identified; robots.txt missing = SEO deduction; og-banner.png legacy decision open) | output/emergency-release/landing/L01-HANDOFF-CORE-SYSTEMS-MAIN-2026-12-16.md |
| 2026-12-16 ~12:20 | L01 (OpenCode) | Landing/Frontend | P0 runtime sync recovery COMPLETE: root cause = vite.config.js watch.ignored glob '**/DIFARYX-demo/**' matched the repo root itself → chokidar ignored entire app → both Vite servers on :5173 served stale pre-rewrite Landing. Fix: glob → '**/DIFARYX-demo/real-app/**'; duplicate dev:all frontend chain terminated (backend tsx preserved); ONE canonical server restarted (dual-stack, serves localhost + 127.0.0.1); npm run build exit 0 (dist now contains approved Landing + difaryx.tech metadata); both URLs browser-verified white landing w/ 7 sections, 4+5 tabs, working Demo CTA; no legacy dark hero/waitlist/agent-reasoning | output/emergency-release/landing/L01-RECOVERY-REPORT-2026-12-16.md |

## Screenshots staged for Drive upload (folder 1ueWkUDiFJm1QoAx1cgPj38BEzL71CX2t)

- output/emergency-release/landing/screenshots/L01-landing-desktop-fullpage-1440w.jpeg
- output/emergency-release/landing/screenshots/L01-landing-mobile-fullpage-480w.jpeg
(Upload blocked in this session; local paths are authoritative.)
