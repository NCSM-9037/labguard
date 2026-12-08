# Feature 2: Kiosk Restrictions and Keyboard Control — Testing & Deployment Guide

## Stage 5: Verification & Test Cases

### 1. Automated Unit Tests (`LabGuard.Tests`)
Run:
```powershell
dotnet test "b:\Lab Mangaent\windows\LabGuard.Tests\LabGuard.Tests.csproj"
```
Covers 28 parameterized cases in `KeyboardPolicyEvaluatorTests`:
- Blocks `LWin`/`RWin`, `Win+Tab`, `Win+D`, `Win+Ctrl+Left`, `Win+Ctrl+Right`, `Win+Ctrl+D`, `Win+Ctrl+F4`.
- Blocks `Alt+Tab`, `Ctrl+Alt+Tab`, `Alt+Esc`, `Alt+F4`, `Alt+Space`, `Ctrl+Esc`, `Ctrl+Shift+Esc`.
- Blocks `F11`, `F12`, `PrintScreen`, `Ctrl+R`, `Ctrl+Shift+I`.
- Allows normal letters, digits, `Shift`, `Backspace`, `Enter`, `Tab`, and cursor arrows.

### 2. Safe Functional Test on a Dedicated Test Account or VM
> **Safety:** Never set `"EnforceKioskLock": true` on your personal administrator account during casual testing unless you are testing the lock screen purposefully (and keep `Revert-LabPolicies.ps1` handy).

1. **Authorized-Input Guard (Safe in Dev Mode):**
   - Open `LabGuard.Kiosk`. Press `F5`, `F12`, `Ctrl+R`, or `Ctrl+Shift+I`: nothing reloads or opens DevTools.
   - Click outside the search/password inputs and type letters: nothing happens. Click inside Batch Search or Password: typing works normally.
2. **Pre-Login Keyboard Lockdown (`EnforceKioskLock: true` on Test PC):**
   - Press `Win`, `Win+Tab`, `Win+Ctrl+Left/Right`, `Alt+Tab`, `Alt+F4`, `Ctrl+Shift+Esc`, `Ctrl+Esc`: Kiosk remains locked and fullscreen; secondary monitors remain blacked out.
   - Authenticate as a student: Kiosk hides and `Alt+Tab` / `Win` / `Ctrl+C` / `Ctrl+V` immediately work again inside desktop applications.
   - Click `Log Out & Lock PC` in the tray: Kiosk returns and shortcut lockdown re-engages immediately.
3. **OS-Level Policies (`Apply-LabPolicies.ps1`):**
   - Run `scripts\Apply-LabPolicies.ps1 -StudentUsername LabStudent` as Administrator.
   - Sign in as `LabStudent` and verify Task Manager, Windows Settings, Control Panel, Command Prompt, PowerShell, Registry Editor, and USB flash drives are blocked.
   - Sign in as local `Administrator` and verify Administrator still has full unrestricted access.

---

## Stage 6: Deployment & Rollback

- **Deploy on Lab PCs:**
  1. Create a Standard local account `LabStudent` on each Windows 10 Pro machine.
  2. Run `scripts\Apply-LabPolicies.ps1 -StudentUsername LabStudent` in an elevated Administrator PowerShell.
  3. Set `"EnforceKioskLock": true` and `"StudentWindowsUsername": "LabStudent"` in `C:\ProgramData\LabGuard\config.json`.
  4. Install/start `LabGuard.Service` as `LocalSystem` (which also re-verifies policies on startup).
- **Rollback:**
  - Run `scripts\Revert-LabPolicies.ps1 -StudentUsername LabStudent` in an elevated Administrator PowerShell to cleanly remove all registry policies.
