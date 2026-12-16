# L01 — Runtime Synchronization Recovery Report (Port 5173)
Date: 2026-12-16 (ICT). Session: L01 (OpenCode). Trigger: founder P0 — both `http://localhost:5173/` and `http://127.0.0.1:5173/` displayed the legacy dark landing page.

## 1. Root cause (confirmed, single defect)

`vite.config.js` → `server.watch.ignored` contained the glob **`'**/DIFARYX-demo/**'`**. This repository's own root **is** `C:\DIFARYX-demo`, and micromatch `**/` matches zero path segments, so the glob matched **every file in the application root**. Chokidar therefore ignored the entire app: source changes were never detected, module graphs never invalidated, and both running Vite instances kept serving the **stale pre-Codex transform** of `src/pages/Landing.tsx` (11,705 bytes instead of the approved 70,469-byte transform containing the `df-landing` classes).

The glob was originally written to ignore a `DIFARYX-demo/real-app` junction back into this repository. That junction does **not exist** in this checkout (`Test-Path .\real-app` → False; no junction found anywhere on `C:`). The rule was a leftover from another checkout layout and was self-harming here.

Aggravating factor: **two** Vite processes were simultaneously listening on port 5173 (see §2), so even a fixed watcher on one of them would not have been reachable at `localhost` reliably.

## 2. Processes found (before)

| PID | Bind | Started | Command | Disposition |
|---|---|---|---|---|
| 3324 | 127.0.0.1:5173 | 07:47 | `node node_modules/vite/bin/vite.js --port 5173 --host 127.0.0.1 --strictPort` (orphaned; parent 9020 gone) | TERMINATED (stale graph; replaced) |
| 18332 | [::1]:5173 | 10:04 | bare `vite` via `cmd /c vite` ← `npm run dev` ← `concurrently` (`npm run dev:all`) | TERMINATED (duplicate frontend; the whole `dev:all` frontend chain stopped) |
| 7032 / 10164 / 16420 | — | 10:04 | `npm run dev` / `concurrently` / `npm run dev:all` wrappers | TERMINATED (they owned the duplicate frontend) |
| 5220 / 15536 / 18156 | — | 10:04 | `tsx watch server/index.ts` chain (backend API) | **PRESERVED — untouched** |
| 11188 | — | 07:19 | Codex runtime daemon | **PRESERVED — untouched** |

Both terminated Vite processes served the same stale transform: verified `approved=False len=11705` on both address families immediately before termination.

## 3. Repository / branch / source verification

- Repo path: `C:\DIFARYX-demo` (the only approved checkout; router `src/App.tsx:10` imports `./pages/Landing`).
- Branch: `feature/demo-multitechnique-golden-path`, HEAD `e2d135b`.
- Approved sources confirmed present: `src/pages/Landing.tsx` (16,771 B, written 10:59) + `src/components/landing/finalLanding.css` (13,600 B). Landing.tsx contains `df-landing` classes and CTA route `/dashboard?mode=demo`.

## 4. Fix applied

`vite.config.js` — replaced `'**/DIFARYX-demo/**'` with `'**/DIFARYX-demo/real-app/**'` (plus explanatory comment). Verified by loading the config: `watch.ignored = ["**/.venv/**","**/venv/**","**/server/python/**","**/DIFARYX-demo/real-app/**"]`. This pattern can only match a real nested `DIFARYX-demo/real-app` directory and cannot match the repository root.

## 5. Canonical dev server (single, both URL families)

- First restart (PID 3416, default host) bound `::1` only → `localhost` worked but `127.0.0.1` did not. Stopped it.
- Final server: **PID 2876**, `node node_modules/vite/bin/vite.js --port 5173 --strictPort --host` (dual-stack `::` — serves both `localhost`, `127.0.0.1`, and LAN). Working dir `C:\DIFARYX-demo`. Logs: `output/emergency-release/landing/dev5173-recovery.log`.
- Transform check after restart: `localhost` **and** `127.0.0.1` both serve `approved=True len=70469`. HTTP 200 on `/`.

## 6. Production rebuild

`npm run build` → exit 0, built in 12.98 s (12:13:50). Verified `dist/`:
- bundle `main-4zbdzVMp.js` contains `df-landing` and `/dashboard?mode=demo` → approved Landing included.
- `dist/index.html` contains canonical `https://difaryx.tech/`; `dfryxlab.xyz` no longer present.
- `dist/` is gitignored — not part of any commit.

## 7. Browser verification (actual screenshots, both URLs)

- `http://localhost:5173/` — white landing (`rgb(255,255,255)`), h1 "End-to-End Scientific Intelligence Workflow Platform.", 6 `main > section`s + header/footer, problem tabs **Fragmentation / File Compatibility / Time & Effort / Cross-technique**, feature tabs **Projects / Workspace / Fusion / Notebook / Outputs**, 4 CTAs (`/dashboard?mode=demo`), **no legacy dark hero, no "Join Waitlist", no "Agent Reasoning"**. Screenshot: `output/emergency-release/landing/screenshots/L01-RECOVERY-localhost5173-fullpage-1440w.jpeg`.
- `http://127.0.0.1:5173/` — identical results. Screenshot: `.../L01-RECOVERY-127001-5173-fullpage-1440w.jpeg`.
- **CTA journey on the live dev server** (fresh storage): click "Try Interactive Preview" → `/dashboard?mode=demo` → h1 "Home", line **"Demo Showcase — Read only"**, storage keys after: `demoProfile`, `demoAuth` only. PASS.
- Note: two brand images initially reported "incomplete" were lazy-load artifacts of headless capture — the header lockup renders (naturalWidth 811) and full-page screenshots show all artwork correctly.

## 8. Modified files (exact, this recovery)

1. `vite.config.js` — watcher-ignored glob fix (§4). (Global build config; changed under the founder's explicit P0 instruction; FRONTEND MAIN was pre-informed in the L01 handoff.)
2. `dist/` rebuilt (gitignored, not committed).
3. `output/emergency-release/landing/*` — new evidence/report files (untracked outputs).

No landing source, backend, auth, or scientific-engine files touched. No Git resets. Backend processes preserved.

## 9. GitHub / tracker workflow

- Commit: pathspec-scoped to the recovery files only (see commit in repo history) — the index contained large amounts of OTHER sessions' staged work, which was deliberately left untouched.
- Google Sheets: connectors unavailable in this session; rows staged in `output/emergency-release/landing/L01-TRACKER-PENDING-2026-12-16.md` (recovery row appended below in that file).
