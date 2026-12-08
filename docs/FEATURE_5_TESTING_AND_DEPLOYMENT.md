# Feature 5: Student Login and Session History — Testing & Deployment Guide

## Stage 5: Verification & Test Cases

1. **Run SQL Migration:** Execute `supabase/migrations/005_feature5_session_history.sql` in your Supabase SQL Editor.
2. **Automated Tests:**
   - Web (`npm test`): `tests/sessionHistoryService.test.ts` verifies duration math, `unexpected_shutdown` recovery on reboot, and session detail lookups.
   - Windows (`dotnet test`): `LabGuard.Tests`.
3. **Manual End-to-End Cases:**
   - **Normal Logout:** Log in on `LabGuard.Kiosk`, open Notepad for ~10s, then right-click tray → `Log Out & Lock PC`. Open `/dashboard/sessions` and verify `NORMAL LOGOUT`, exact duration, and Notepad under **DETAILS**.
   - **Forced Logout:** Log in and click `FORCE LOCK` on `/dashboard/computers`. Verify `/dashboard/sessions` records `FORCED LOGOUT`.
   - **Unexpected Shutdown / Crash:** Log in, kill `LabGuard.Service` abruptly (`Stop-Process -Name LabGuard.Service -Force`), then start `LabGuard.Service` again. Verify `/dashboard/sessions` recovers the unclosed session as `UNEXPECTED SHUTDOWN`.
   - **Network Disconnect:** Unplug Ethernet / disable Wi-Fi for > 90s while logged in; verify `/dashboard/computers` marks the PC `OFFLINE` and `/dashboard/sessions` records `NETWORK DISCONNECT` (and updates back to `NORMAL LOGOUT` if network returns and student logs out normally).

## Stage 6: Deployment Notes
- Session records and usage breakdown stay in Supabase within your 3-month retention window (90 days), indexed on `login_time desc` and `(student_id, login_time desc)`.
