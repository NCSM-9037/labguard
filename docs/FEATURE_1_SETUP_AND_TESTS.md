# Feature 1: Automatic Windows Kiosk Login — Testing & Deployment Guide

## Stage 5: Verification & Test Cases (Feature 1)

### 1. Automated Unit & Integration Tests (Backend)
Run inside `web/`:
```powershell
npm test
```
Covered cases in `tests/kioskService.test.ts`:
- Valid and invalid machine Bearer token authentication.
- Bootstrap payload excludes `password_hash` and sorts students.
- First-time password setup enforces `>= 4` characters and blocks overwrite (`409 PASSWORD_ALREADY_SET`).
- Concurrent student login across 2 PCs is rejected (`409 ALREADY_LOGGED_IN`) until logout.
- 5 consecutive wrong password attempts lock the student for 60 seconds (`429 ACCOUNT_LOCKED`).
- Heartbeat detects external session closure (`force_logout: true`).

### 2. Manual End-to-End Functional & Visual Test Cases (Local Dev Mode)
> **Important:** Keep `"EnforceKioskLock": false` in `config.dev.json` during development so you can close the window freely on your own PC.

1. **Setup Supabase & Local Backend:**
   - Run `supabase/migrations/001_feature1_core.sql` in Supabase SQL Editor.
   - Run `supabase/seed_example.sql` for sample batches and students.
   - In `web/`, run `npm run register-pc LAB-PC-01`, execute the printed `INSERT` SQL in Supabase, and copy the printed `Machine Token` into `windows/LabGuard.Service/config.dev.json`.
   - Copy `web/.env.example` to `web/.env.local`, fill in your Supabase URL & Service Role Key, and start `npm run dev`.
2. **Start Windows Service & Kiosk:**
   - Terminal 1: `dotnet run --project "b:\Lab Mangaent\windows\LabGuard.Service"`
   - Terminal 2: `dotnet run --project "b:\Lab Mangaent\windows\LabGuard.Kiosk"`
3. **Verify Test Cases:**
   - **TC-1.1 (UI & 3D Character):** Kiosk opens showing white sky, rolling green daisy hills, centered white card, and the 3D boy running across the meadow and periodically jumping onto the top of the card to sit.
   - **TC-1.2 (Batch & Student Selection):** Selecting `CS-2026-Batch-A` lists students; `New password` badge appears for first-time students.
   - **TC-1.3 (Eye-Cover Animation):** Focusing the Password or Confirm Password input causes the 3D boy to smoothly raise both hands to cover his eyes; blurring lowers his hands.
   - **TC-1.4 (First-Time Password):** Entering `< 4` chars or mismatched confirmation shows an inline error. Entering `>= 4` chars creates the password hash in Supabase, starts an `active` session, hides the Kiosk window, and displays the system tray icon (`LabGuard — Monitoring Active`).
   - **TC-1.5 (Logout):** Right-clicking the tray icon → `Log Out & Lock PC` closes the session (`logout_reason = 'normal'`) and immediately brings back the Kiosk login window.
   - **TC-1.6 (Returning Login & Lockout):** Entering an incorrect password 5 times locks the student for 60 seconds; entering the correct password unlocks.

---

## Stage 6: Lab Deployment (Preview — Full Rollout in Phase F)

1. **Deploy Cloud Backend:** Push `web/` to GitHub and import into Vercel (Hobby ₹0); add `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Vercel Environment Variables.
2. **Prepare Shared Windows Account on Each Lab PC:**
   - Create a Standard local user account (`LabStudent`), configure Windows AutoLogon (`Sysinternals Autologon` or `Winlogon` registry keys) to sign into `LabStudent`.
3. **Install Service & Kiosk:**
   - Publish `LabGuard.Service` and `LabGuard.Kiosk` (`dotnet publish -c Release`) to `C:\Program Files\LabGuard\`.
   - Place each PC's unique token in `C:\ProgramData\LabGuard\config.json` with `"EnforceKioskLock": true` and restrict NTFS permissions on `C:\ProgramData\LabGuard\` to `SYSTEM` and `Administrators` only.
   - Register `LabGuard.Service` via `sc create LabGuardService binPath= "C:\Program Files\LabGuard\LabGuard.Service.exe" start= auto` and configure crash recovery (`sc failure LabGuardService reset= 86400 actions= restart/1000/restart/1000/restart/1000`).
