# Feature 4: Live Computer Monitoring Dashboard — Testing & Deployment Guide

## Stage 5: Verification & Test Cases

### 1. Automated Tests
- **Web (`npm test`):** `tests/monitoringService.test.ts` + `permissionService.test.ts` + `kioskService.test.ts` (13 tests: domain normalization, app/website delta aggregation, 90s offline timeout + stale session closure, force logout).
- **Windows (`dotnet test`):** `LabGuard.Tests` (`KeyboardPolicyEvaluatorTests` + `DomainNormalizerTests`).

### 2. End-to-End Functional Test
1. **Run SQL Migration:** Execute `supabase/migrations/004_feature4_monitoring.sql` in your Supabase SQL Editor.
2. **Start Stack:** Close any old `LabGuard*` / `node` processes and run `scripts\start-dev.ps1`.
3. **Verify 3D Doll Fix:**
   - Open `http://localhost:3000/dashboard` or `/dashboard/computers`.
   - Click anywhere on empty space or sidebar links: clicks work normally without triggering the doll reaction; clicking directly on the 3D doll triggers the moan sound and reaction animation.
4. **Verify Live Monitoring:**
   - Log in as a student on `LabGuard.Kiosk`.
   - Open `http://localhost:3000/dashboard/computers` — confirm the PC shows **ONLINE**, student name, batch, login time, and live ticking duration.
   - Open **Notepad** and **Chrome/Edge/Firefox** on your desktop and visit a public website (e.g., `github.com`). Wait ~10 seconds (without refreshing the browser page!) and confirm the PC card updates **App**, **Site**, and **Running Apps** automatically.
   - Click **INSPECT** to see per-app and per-website durations.
   - Click **FORCE LOCK** and verify the student session closes and `LabGuard.Kiosk` locks back to the login screen within ~5 seconds.

## Stage 6: Deployment Notes
- On lab PCs, `offline_queue.db` (SQLite) is stored in `C:\ProgramData\LabGuard\` (protected from Standard users by NTFS ACLs) so telemetry deltas survive temporary network drops.
