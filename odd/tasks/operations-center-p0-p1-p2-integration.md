# ODD Feature: operations-center-p0-p1-p2-integration
Branch: `feat/p2p-decision-tool-mvp`
Status: `COMPLETED`
Scope: `packages/mcp-server/`, `scripts/typecheck.cjs`, `src/index.html`, `electron/main/`, `electron/preload/`, `electron/shared/types.ts`, `projects/core/src/lib/log.ts`, `src/app/core/`, `src/app/features/operation-log/`, `src/app/features/guide/`

## Specs
- S1 (P0 #2): Fix all 8 strict TypeScript errors in `packages/mcp-server` (`market.ts:28`, `cotizave-official-reader.ts:236`, `enterprise_mcp_tools.ts:294`, `external_connectors_tools.ts:453-479`), add `packages/mcp-server/tsconfig.json` to `scripts/typecheck.cjs`, and add `https://api.binance.com` to `connect-src` in both `src/index.html` and `electron/main/index.ts`.
- S2 (P0 #1): Build a unified Inbound Bank Payment Queue (`p2p:db-list-inbound-bank-events`, push `p2p:inbound-bank-payment`, `InboundPaymentQueueService`) unifying Electron IMAP/DB events, Inbound Gateway SSE, and Clipboard detection into `/log` with automatic 3-slot matching, anti-replay duplicate reference protection, and mandatory human confirmation before recording.
- S3 (P1 #3): Surface active Binance Merchant SAPI orders (`TRADING`, `BUYER_PAYED`, `APPEAL`) from `BinanceAccountProfileService.syncedOrders()` directly inside `/log` with 1-click hydration into the 3 Transit Slots and automatic `runPreTradeMcpGate()` execution.
- S4 (P1 #4): Add optional Evidence Vault 1:1 link fields (`evidenceFilename`, `evidenceSha256`, `evidenceSavedAt`, `binanceOrderNumber`) to `Operation` (`@p2p/core` + vendor sync), archive receipt evidence via `exportEvidenceDossier` on save when native vault is available, and add a 1-click Dispute Dossier action per row in `OperationTableComponent` (`compileDisputeDossier` + `exportEvidenceDossier` + preview modal).
- S5 (P2 #5): Wire native Electron SQLite WAL operations sync (`listOperationRecords`, `saveOperationRecord`, `deleteOperationRecord`) into `OperationLog` with lossless merge alongside `localStorage`, and generate an immutable SHA-256 **Acta de Corte de Turno** (`ShiftClosureReport`) on `closeShiftSession()` with FIFO opening/closing summary, per-bank summary, Evidence Vault archival, JSON export, and 1-click Finanzas 360 profit sweep.
- S6 (Compile & Organize): Sync `/guide`, pass `check:vendor`, full `typecheck` (all 6 targets + Electron), `build:preload`, `mcp:build`, `mcp:test`, `inbound:build`, `telegram:daemon:build`, targeted Angular + Electron unit specs, production `ng build` (`< 700 kB`), and clean git history with atomic Conventional Commits.

## Tasks
- [x] T1 (S1) [inline] — Fix 8 strict TS errors in `packages/mcp-server`, add to `scripts/typecheck.cjs`, and sync `https://api.binance.com` CSP in `src/index.html` + `electron/main/index.ts` (`mcp:build` + `317/317` PASS) | Commit: `0f04080`
- [x] T2 (S2) [inline] — Expose Electron `listRecentInboundBankEvents` + `p2p:inbound-bank-payment` push, create `InboundPaymentQueueService` + unit specs, and wire matched inbound payment banner into `/log` 3 Slots (`30/30` Angular + `27/27` preload PASS) | Commit: `0a0b8fe`
- [x] T3 (S3, S4) [inline] — Extend `Operation` with Evidence Vault & Binance order link fields (+ `sync:vendor` `28/28`), wire active SAPI `IN_TRANSIT` order hydration into `/log` 3 Slots, and add Evidence Vault archival + per-row Dispute Dossier modal (`29/29` PASS) | Commit: `67af28c`
- [x] T4 (S5) [inline] — Add `deleteOperationRecord` IPC/preload, wire SQLite WAL hydration/mirroring into `OperationLog`, and implement immutable SHA-256 Shift Closure Report (`Acta de Corte de Turno`) on shift close (`31/31` Angular + `38/38` Electron DB/preload PASS) | Commit: `94628b3`
- [x] T5 (S6) [inline] — Sync `/guide`, fix `handlers.ts` IMAP narrowing, run full workspace compilation (`check:vendor` 28/28, `typecheck` 6/6, Electron Main + Preload + `mcp:build` + `inbound:build` + `telegram:daemon:build`), verify `846/846` tests + production `ng build` (`Initial total: 626.29 kB < 700 kB`), close ODD logbook & Engram | Commit: closing slice

## Log
- L1: User explicitly authorized full plan execution: `"aplica el plan completo y copila todo dejatodo bien organizado"`.
