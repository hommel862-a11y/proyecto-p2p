# ODD Feature: Mobile Android Institutional Overhaul, Universal Voice Assistant & APK Delivery
Branch: `feat/p2p-decision-tool-mvp`
Scope: `src/app/core/platform-capability.service.ts`, `src/app/core/auth.service.ts`, `src/app/core/voice-dictation.service.ts`, `src/app/shared/components/mobile-voice-assistant.component.ts`, `src/app/app.{ts,html,scss,config.ts}`, `src/app/features/finance-360/`, `src/styles.scss`, `capacitor.config.ts`, `android/`

## Specs
- S1: Prune 6 dead/desktop-only routes (`/agencia-360`, `/mcp`, `/agents`, `/copilot`, `/growth-projector`, `/guide`) from mobile navigation; replace cramped 6-tab bottom bar with clean 5-tab bar (`Inicio`, `Spread`, `Operar`, `Remesas`, `Más`) + Mobile-Lite menu; eliminate portrait horizontal overflows and GPU-heavy blurs on `< 768px`; keep `Finanzas 360` clean on mobile (hide 2,069-line `pyme-manager` & 1,004-line `quote-builder` desktop-only tabs).
- S2: Upgrade `VoiceDictationService` + build global 1-tap `MobileVoiceAssistantComponent` supporting universal intent routing (Finanzas 360 expenses/income/payroll with explicit `"sin ticket"` & beneficiary extraction, P2P `p2p.operations`, and Remesas Express) plus offline keyboard-dictation fallback.
- S3: Add `AuthService` (Google Sign-In ready + Offline-First Local Mode + Profile card in `Más`), harden Android/Capacitor (`app.config.ts` excluding `Capacitor.isNativePlatform()` from NGSW, `capacitor.config.ts` `appName: 'P2P Decisor'`, `AndroidManifest.xml` `POST_NOTIFICATIONS` + `CAMERA` + `allowBackup="false"`), verify tests/lint/build, build Android APK, and copy installer to user's Desktop.

## Tasks
- [x] T1 (S1, S3) [inline] — Create `PlatformCapabilityService` and `AuthService` (Google Sign-In ready + Offline-First profile), harden `app.config.ts`, `capacitor.config.ts`, and `AndroidManifest.xml` | Risk: high (items 2, 5) | Commit: `f618813`
- [x] T2 (S2) [inline] — Upgrade `VoiceDictationService` with `classifyVoiceIntent()`, `"sin ticket"` detection, and payroll beneficiary extraction + unit tests, and build `MobileVoiceAssistantComponent` (1-tap confirmation & auto-settlement to `Finance360Service` / `p2p.operations` / `/remittances`) | Risk: high (items 1, 3) | Commit: `cde2915`
- [x] T3 (S1, S2, S3) [inline] — Rebuild mobile shell (`app.{ts,html,scss}`) with 5-tab bottom nav, pruned `Más` drawer + Account card + Global Voice trigger, simplify `Finanzas 360` on mobile (hide desktop-only Pyme/Quotes tabs & Drive MCP), and enforce portrait zero-overflow & 44px touch targets in `styles.scss` / `dashboard.scss` | Risk: none
- [x] T4 (S1, S2, S3) [inline] — Verified ESLint (0/0), `npm run typecheck` (5/5), `ng test p2p` (9/9), `npm run build`, `npx cap sync android`, signed Gradle `assembleRelease` (JDK 21), and copied installer to `C:\Users\DELL 3310\Desktop\P2P-Decisor-v1.5.1-Mobile.apk` (10.44 MB)

## Log
- L1: User reviewed mobile audit, 6-screen mockups, universal voice dictation design, and interactive Finanzas 360 mobile prototype, and authorized full implementation + Desktop APK installer: "implementa todo y dejame el instalador en el escritorio".
- L2: Verification passed: ESLint 0/0, typecheck 5/5 targets, Vitest/Angular 9/9 tests (`platform-capability.service.spec.ts` 3/3, `finance-360.component.spec.ts` 6/6), `ng build` OK, `npx cap sync android` OK, `.\gradlew.bat assembleRelease` BUILD SUCCESSFUL, APK delivered to `C:\Users\DELL 3310\Desktop\P2P-Decisor-v1.5.1-Mobile.apk` (10,949,649 bytes).
