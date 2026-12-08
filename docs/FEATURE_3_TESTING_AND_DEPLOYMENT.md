# Feature 3: Administrator Permission System — Testing & Deployment Guide

## Stage 5: Verification & Test Cases

### 1. Automated Tests
- **Web (`npm test`):** `tests/permissionService.test.ts` + `tests/kioskService.test.ts` (10 tests: HMAC Admin token sign/verify, duplicate request conflict, configurable duration validation, automatic expiry, early revocation).
- **Windows (`dotnet test`):** `LabGuard.Tests` (28 tests).

### 2. End-to-End Functional Test
1. **Run SQL Migration:** Execute `supabase/migrations/003_feature3_permissions.sql` in your Supabase SQL Editor.
2. **Set Your Admin Password:** In `web/.env.local`, change `ADMIN_PASSWORD=...` and `ADMIN_SESSION_SECRET=...` to your own values.
3. **Start Stack:** Run `scripts\start-dev.ps1`.
4. **Admin Login & 3D Doll:**
   - Open `http://localhost:3000/login` — verify the Neo-Brutalist login card, `doll.glb` animations, and sign in with `ADMIN_PASSWORD`.
   - On `/dashboard` and `/dashboard/permissions`, verify the 3D doll hangs, jumps, bounces, peeks, and dances across the sidebar and KPI cards without blocking clicks.
5. **Request & Approve Flow:**
   - Sign in as a student on `LabGuard.Kiosk`.
   - Right-click the **LabGuard** shield icon in the Windows system tray → **Request Admin Permission...**
   - Pick **Task Manager** (or **USB Storage**), enter a reason, and click **Send Request to Administrator**.
   - On `/dashboard/permissions`, verify the pending request appears automatically within 3 seconds, choose e.g. **5m**, and click **APPROVE**.
   - Verify the student dialog updates to `[APPROVED] task_manager (5m left)`, and verify clicking **REVOKE NOW** immediately revokes the grant.

## Stage 6: Deployment Notes
- Add `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` to your Vercel Project Environment Variables before deploying.
- In production (`EnforceKioskLock: true` + `LabGuard.Service` running as `LocalSystem`), approving `task_manager`, `settings`, `usb_storage`, or `command_prompt` lifts only that registry restriction for the `LabStudent` SID and terminates the opened tool automatically on expiry, revocation, or logout.
