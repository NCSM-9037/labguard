# Feature 6: Website Blocking — Testing & Deployment Guide

## Stage 5: Verification & Test Cases

1. **Run SQL Migration:** Execute `supabase/migrations/006_feature6_websites.sql` in your Supabase SQL Editor.
2. **Automated Tests:**
   - Web (`npm test`): `tests/websiteBlockService.test.ts` (domain normalization, protected host rejection, global vs. per-PC rules, hash calculation, duplicate prevention).
   - Windows (`dotnet test`): `HostsBlockBuilderTests` (Chrome/Edge `.` exact-host vs domain filter syntax, Firefox `*://*.domain/*` filter syntax, and safe `hosts` section replacement/cleanup).
3. **Manual Functional Check:**
   - Open `/dashboard/websites`, add `instagram.com` (`Domain + All Subdomains`, `Global`).
   - On a lab PC with `EnforceKioskLock: true` and `LabGuard.Service` running as `LocalSystem`, wait ~5–10 seconds for heartbeat sync, then test navigating to `instagram.com` and `www.instagram.com` in Chrome, Edge, and Firefox—all are blocked.
   - Verify Incognito/Private Browsing and alternative browsers (`brave.exe`, `opera.exe`, `tor.exe`) are disabled for `LabStudent`.
   - Click **REMOVE** on `/dashboard/websites` and verify access restores automatically after sync.

## Stage 6: Rollback
- Running `scripts\Revert-LabPolicies.ps1` as Administrator removes all `LabGuard` browser Registry policies and strips `# LABGUARD-BLOCK-START ... # LABGUARD-BLOCK-END` from `hosts`.
