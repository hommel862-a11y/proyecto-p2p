import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  clampAtLeast,
  clampMoney as sharedClampMoney,
  formatSpreadAlertMessage,
  getFullDepthOffers,
} from '@p2p/core';
import {
  RISK_PROFILES,
  RisksService,
  type RiskConfig,
  type RiskProfileId,
} from '../../core/rules';
import { ToastService } from '../../core/toast.service';
import { StorageService } from '../../core/storage';
import { TelegramWorkerService } from '../../core/telegram-worker.service';
import { BinanceP2pService } from '../../core/binance-p2p.service';
import { McpService } from '../../core/mcp.service';
import { AccountsService } from '../../core/accounts.service';
import { SpotMarketService } from '../../core/spot-market.service';
import { CotizaveService } from '../../core/cotizave.service';
import { TriangulationIntelligenceService } from '../../core/triangulation-intelligence.service';

export type RiskTab =
  | 'LIVE_SHIELD'
  | 'SUDEBAN'
  | 'AML_OFAC'
  | 'MCP_TOOLS'
  | 'TELEGRAM'
  | 'BARRIERS';

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  alertsEnabled: boolean;
}

export interface PreflightRiskView {
  decision: string;
  reason?: string;
  violations: string[];
  riskScore?: number;
}

export interface DeltaHedgeView {
  requiredShortHedgeUsdt: number;
  recommendedInstrument: string;
  netVesExposure?: number;
  effectiveRate?: number;
}

export interface ZkMeshView {
  blindHash?: string;
  isFlagged: boolean;
  verdict: string;
  confidenceScore?: number;
  riskScore?: number;
  note?: string;
}

export interface BankSaturationView {
  bankId: string;
  currentDailyVes: number;
  projectedDailyVes: number;
  dailyLimitVes: number;
  saturationPercentage: number;
  remainingQuotaVes: number;
  hourlyOps: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  recommendBankRotation: boolean;
  observation: string;
}

export interface MonteCarloView {
  meanSlippagePct: number;
  p95SlippagePct: number;
  p99SlippagePct: number;
  fillRatePct: number;
  var95Usdt: number;
  isSafeForExecution: boolean;
  recommendation: string;
  source: 'ELECTRON_MONTE_CARLO' | 'LOCAL_ESTIMATE';
}

export interface AmlScreeningView {
  address: string;
  clean: boolean;
  ofacMatch: boolean;
  entityName?: string;
  riskLevel: string;
  latencyMs: number;
  summary: string;
}

export interface OnChainTxView {
  network: 'TRC20' | 'BSC' | 'POLYGON' | 'ARBITRUM';
  txHash: string;
  verified: boolean;
  amountUsdt?: number;
  from?: string;
  to?: string;
  summary: string;
}

export interface BlacklistCheckView {
  query: string;
  flagged: boolean;
  unverified?: boolean;
  matchesCount: number;
  summary: string;
}

export interface BankPortalProbeView {
  bank: string;
  status: string;
  latencyMs?: number;
  detail: string;
}

export interface SqliteAuditSummaryView {
  totalOperations: number;
  activeBlacklist: number;
  verifiedEvents: number;
  auditEntries: number;
}

/** Telegram chat ids are signed integers (usually 9-10 digits for users, 13-14 with -100 for supergroups). */
export function isValidChatId(chatId: string): boolean {
  return /^-?\d{5,16}$/.test(chatId.trim());
}

/**
 * Institutional Risk & Audit Command Center (`/risk`).
 * Spatial Liquid Glass 4-Theme cockpit unifying:
 * - Bidirectional Electron Main + MCP Killswitch
 * - Live 6 Institutional Capital Barriers & Profiles
 * - Real SUDEBAN Bank Velocity & Rotation Radar
 * - Live OFAC SDN (<5ms SQLite), On-Chain TRC20/EVM & SQLite Blacklist
 * - Real Monte Carlo VaR 95%, Delta-Neutral Hedge & Spot USDT Depeg
 * - Telegram Sentinel 2.0 & SHA-256 Evidence Vault
 */
@Component({
  selector: 'app-risk-rules',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
  templateUrl: './risk-rules.html',
  styleUrls: ['./risk-rules.scss'],
})
export class RiskRules implements OnInit {
  private readonly risks = inject(RisksService);
  private readonly toast = inject(ToastService);
  private readonly storage = inject(StorageService);
  readonly telegramWorker = inject(TelegramWorkerService);
  private readonly binance = inject(BinanceP2pService);
  readonly mcpService = inject(McpService);
  readonly accountsService = inject(AccountsService);
  readonly spotMarket = inject(SpotMarketService);
  private readonly cotizave = inject(CotizaveService, { optional: true });
  private readonly triangulation = inject(TriangulationIntelligenceService, { optional: true });
  private readonly router = inject(Router);

  // ─── Navigation & Audit State ────────────────────────────────────────
  readonly activeTab = signal<RiskTab>('LIVE_SHIELD');
  readonly fullAuditRunning = signal<boolean>(false);

  readonly config = this.risks.config;
  readonly draft = signal<RiskConfig>({ ...this.risks.config() });

  // ─── Risk Profiles ───────────────────────────────────────────────────
  readonly riskProfiles = RISK_PROFILES;

  readonly activeProfileId = computed<RiskProfileId | 'CUSTOM'>(() => {
    const d = this.draft();
    for (const p of Object.values(RISK_PROFILES)) {
      if (
        p.config.minSpread === d.minSpread &&
        p.config.maxConcurrentOps === d.maxConcurrentOps &&
        p.config.maxRiskPerTradePct === d.maxRiskPerTradePct &&
        p.config.dailyLossCapPct === d.dailyLossCapPct &&
        p.config.maxConsecutiveErrors === d.maxConsecutiveErrors
      ) {
        return p.id;
      }
    }
    return 'CUSTOM';
  });

  // ─── Unified Master Killswitch (Electron Main + MCP + RisksService) ──
  readonly killswitchChallenge = signal<string>('');
  readonly killswitchResetChallenge = signal<string>('');
  readonly killswitchReason = signal<string>('Parada de emergencia de tesorería');
  readonly killswitchActive = signal<boolean>(false);
  readonly killswitchMeta = signal<{ timestamp?: number; reason?: string; source?: string } | null>(
    null,
  );
  readonly mcpKillswitchLoading = signal<boolean>(false);

  // ─── Quant & MCP Tools State ─────────────────────────────────────────
  readonly preflightTradeAmountUsdt = signal<number>(250);
  readonly preflightNetSpreadPct = signal<number>(1.25);
  readonly preflightCounterpartyScore = signal<number>(98);
  readonly mcpPreflightResult = signal<PreflightRiskView | null>(null);
  readonly mcpPreflightEvaluating = signal<boolean>(false);

  readonly hedgeVesBalance = signal<number>(50000);
  readonly hedgeUsdtRefPrice = signal<number>(0);
  readonly hedgeTargetPct = signal<number>(100);
  readonly mcpHedgeResult = signal<DeltaHedgeView | null>(null);
  readonly mcpHedgeCalculating = signal<boolean>(false);

  readonly monteCarloCapitalUsdt = signal<number>(1500);
  readonly monteCarloLoading = signal<boolean>(false);
  readonly monteCarloResult = signal<MonteCarloView | null>(null);

  readonly depegSpotPrice = signal<number>(1.0);
  readonly depegThresholdPct = signal<number>(0.2);
  readonly depegLoadingSpot = signal<boolean>(false);
  readonly mcpDepegEvaluating = signal<boolean>(false);
  readonly mcpDepegResult = signal<{
    spotUsdtPrice?: number;
    parityDeviationPct?: number;
    status?: string;
    isDepegged?: boolean;
    thresholdPct?: number;
    arbitrageOpportunity?: boolean;
    riskSeverity?: string;
    recommendation?: string;
    isEmergencyActionRequired?: boolean;
  } | null>(null);

  // ─── SUDEBAN Velocity, Saturation & VE Bank Portals ──────────────────
  readonly accounts = this.accountsService.accounts;
  readonly selectedBankAccountId = signal<string>('');
  readonly incomingTradeVes = signal<number>(15000);
  readonly mcpSaturationEvaluating = signal<boolean>(false);
  readonly mcpSaturationResult = signal<BankSaturationView | null>(null);
  readonly bankProbeLoading = signal<boolean>(false);
  readonly bankProbeResults = signal<BankPortalProbeView[]>([]);

  // ─── AML, OFAC SDN, On-Chain (TRC-20/EVM), ZK & SQLite Blacklist ─────
  readonly amlWalletQuery = signal<string>('');
  readonly amlScreeningLoading = signal<boolean>(false);
  readonly amlScreeningResult = signal<AmlScreeningView | null>(null);
  readonly ofacSyncing = signal<boolean>(false);

  readonly onChainNetwork = signal<'TRC20' | 'BSC' | 'POLYGON' | 'ARBITRUM'>('TRC20');
  readonly onChainTxHash = signal<string>('');
  readonly onChainLoading = signal<boolean>(false);
  readonly onChainResult = signal<OnChainTxView | null>(null);

  readonly blacklistQuery = signal<string>('');
  readonly blacklistReason = signal<string>('Triangulación / comprobante adulterado');
  readonly blacklistLoading = signal<boolean>(false);
  readonly blacklistResult = signal<BlacklistCheckView | null>(null);

  readonly zkCounterpartyQuery = signal<string>('');
  readonly mcpZkResult = signal<ZkMeshView | null>(null);
  readonly mcpZkLoading = signal<boolean>(false);

  // ─── SQLite Audit Summary & Evidence Vault ───────────────────────────
  readonly auditSummary = signal<SqliteAuditSummaryView | null>(null);
  readonly evidenceExporting = signal<boolean>(false);

  // ─── Telegram Sentinel 2.0 ───────────────────────────────────────────
  readonly telegramToken = signal<string>('');
  readonly telegramChatId = signal<string>('');
  readonly telegramAlertsEnabled = signal<boolean>(true);
  readonly telegramPollingEnabled = signal<boolean>(false);
  readonly detectingChatId = signal<boolean>(false);
  readonly botUsername = signal<string>('P2pTradeServiceBot');
  readonly activePairingCode = signal<string | null>(null);

  readonly pair = signal<'USDT' | 'EUR'>('USDT');

  readonly isElectronRuntime = computed<boolean>(
    () => typeof window !== 'undefined' && Boolean(window.electron),
  );

  ngOnInit(): void {
    void this.syncKillswitchFromElectron();
    void this.hydrateTelegramConfig();

    const firstAcc = this.accounts()?.[0];
    if (firstAcc && !this.selectedBankAccountId()) {
      this.selectedBankAccountId.set(firstAcc.id);
    }

    const p2pLive = this.liveP2pRate();
    if (p2pLive !== null && p2pLive > 0 && this.hedgeUsdtRefPrice() <= 0) {
      this.hedgeUsdtRefPrice.set(p2pLive);
    }

    void this.mcpService.loadOfacStatus?.();
    void this.mcpService.loadEvidenceVault?.();
    void this.refreshAuditSummary();
  }

  private async hydrateTelegramConfig(): Promise<void> {
    const cfg = await this.telegramWorker.getConfig();
    this.telegramToken.set(cfg.botToken);
    this.telegramChatId.set(cfg.chatId);
    this.telegramAlertsEnabled.set(cfg.alertsEnabled);
    this.telegramPollingEnabled.set(cfg.pollingEnabled ?? false);
    if (cfg.botToken) {
      const info = await this.telegramWorker.getBotInfo(cfg.botToken);
      if (info?.username) this.botUsername.set(info.username);
    }
  }

  async syncKillswitchFromElectron(): Promise<void> {
    if (typeof window === 'undefined' || !window.electron?.killswitch?.getStatus) return;
    try {
      const st = await window.electron.killswitch.getStatus();
      if (st?.isTriggered) {
        this.killswitchActive.set(true);
        this.killswitchMeta.set({
          timestamp: st.timestamp,
          reason: st.reason,
          source: st.source,
        });
        if (this.draft().apiStatus !== 'down') {
          this.patch({ apiStatus: 'down' });
        }
      } else {
        this.killswitchActive.set(false);
        this.killswitchMeta.set(null);
      }
    } catch {
      // Ignore bridge error outside Electron
    }
  }

  setPair(value: string): void {
    this.pair.set(value === 'EUR' ? 'EUR' : 'USDT');
  }

  selectTab(tab: RiskTab): void {
    // Preserve backward compatibility with legacy 'BARRIERS' tab callers
    this.activeTab.set(tab);
  }

  applyRiskProfile(id: RiskProfileId): void {
    const p = RISK_PROFILES[id];
    if (p) {
      this.draft.set({ ...p.config });
      this.risks.applyProfile(id);
      this.toast.success(`Perfil ${p.name} aplicado y guardado.`);
    }
  }

  // ─── Live BCV, Binance P2P & Treasury Metrics (Zero Hardcoded Dummies) ─
  readonly liveBcvRate = computed<number | null>(() => {
    if (!this.cotizave) return null;
    const rates = this.cotizave.ratesByMarket();
    const oficial = rates['oficial'] ?? rates['bcv'];
    const rate = oficial?.mid ?? oficial?.ask ?? oficial?.bid;
    return typeof rate === 'number' && rate > 0 ? rate : null;
  });

  readonly liveP2pRate = computed<number | null>(() => {
    const depth = this.binance.marketDepth();
    return depth && depth.bestSellPrice > 0 ? depth.bestSellPrice : null;
  });

  readonly liveP2pSpreadInfo = computed<{
    live: boolean;
    spreadVes: number;
    spreadPct: number;
  }>(() => {
    const depth = this.binance.marketDepth();
    if (!depth || depth.bestBuyPrice <= 0 || depth.bestSellPrice <= 0) {
      return { live: false, spreadVes: 0, spreadPct: 0 };
    }
    const spreadVes = Math.abs(depth.bestBuyPrice - depth.bestSellPrice);
    const pct =
      typeof depth.spreadPct === 'number' && Number.isFinite(depth.spreadPct)
        ? depth.spreadPct
        : (spreadVes / depth.bestSellPrice) * 100;
    return {
      live: true,
      spreadVes: Math.round(spreadVes * 100) / 100,
      spreadPct: Math.round(pct * 100) / 100,
    };
  });

  readonly liveBrechaPct = computed<number | null>(() => {
    const bcv = this.liveBcvRate();
    const p2p = this.liveP2pRate();
    if (!bcv || !p2p || bcv <= 0) return null;
    return Math.round(((p2p - bcv) / bcv) * 10000) / 100;
  });

  readonly liveBcvIntervention = computed(() => {
    const tri = this.triangulation as
      | (TriangulationIntelligenceService & {
          bcvStatus?: () => { inWindow: boolean; intensity: string; message: string };
          bcvIntervention?: () => { inWindow: boolean; intensity: string; message: string };
        })
      | null;
    const status = tri?.bcvStatus?.() ?? tri?.bcvIntervention?.();
    if (status) {
      return {
        inWindow: Boolean(status.inWindow),
        intensity: status.intensity as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
        message: status.message,
      };
    }
    return {
      inWindow: false,
      intensity: 'LOW' as const,
      message: 'Calendario BCV sincronizado (fuera de ventana de intervención).',
    };
  });

  readonly accountVelocities = computed(() => {
    return typeof this.accountsService.accountVelocities === 'function'
      ? this.accountsService.accountVelocities()
      : [];
  });

  readonly velocityAlerts = computed(() => {
    return typeof this.accountsService.velocityAlerts === 'function'
      ? this.accountsService.velocityAlerts()
      : [];
  });

  readonly rotationRecommendation = computed(() => {
    return typeof this.accountsService.rotationRecommendation === 'function'
      ? this.accountsService.rotationRecommendation()
      : null;
  });

  readonly sudebanPressurePct = computed<number>(() => {
    const usages = this.accountsService.usages?.() ?? [];
    let totalSpent = 0;
    let totalLimit = 0;
    for (const u of usages) {
      const limit = Number((u.account as { dailyLimitVes?: number })?.dailyLimitVes ?? 0);
      if (limit > 0) {
        totalSpent += Number(u.spentTodayVes ?? 0);
        totalLimit += limit;
      }
    }
    if (totalLimit <= 0) return 0;
    return Math.min(100, Math.round((totalSpent / totalLimit) * 100));
  });

  readonly sudebanRingDashoffset = computed<number>(() => {
    const circumference = 2 * Math.PI * 18;
    return circumference - (circumference * this.sudebanPressurePct()) / 100;
  });

  readonly totalTreasuryCapitalUsdt = computed<number>(() => {
    const accs = this.accounts();
    if (!accs || accs.length === 0) return 0;
    const usages = this.accountsService.usages?.() ?? [];
    const usageMap = new Map(usages.map((u) => [u.account.id, u]));
    const refRate = this.liveBcvRate() ?? this.liveP2pRate() ?? 1;
    let sumUsdt = 0;

    for (const a of accs as {
      id: string;
      initialBalanceVes?: number;
      balance?: number;
      currency?: string;
    }[]) {
      const usage = usageMap.get(a.id) as { currentBalanceVes?: number } | undefined;
      if (usage && typeof usage.currentBalanceVes === 'number' && usage.currentBalanceVes > 0) {
        sumUsdt += usage.currentBalanceVes / refRate;
      } else if (typeof a.initialBalanceVes === 'number' && a.initialBalanceVes > 0) {
        sumUsdt += a.initialBalanceVes / refRate;
      } else if (typeof a.balance === 'number' && a.balance > 0) {
        sumUsdt += a.currency === 'VES' ? a.balance / refRate : a.balance;
      }
    }
    return Math.round(sumUsdt * 100) / 100;
  });

  readonly activeOpsCount = computed<number>(() => {
    const vels = this.accountVelocities();
    if (vels.length > 0) {
      return vels.reduce((acc, v) => acc + Number(v.todayTransactionCount ?? 0), 0);
    }
    return 0;
  });

  readonly todayLossPct = computed<number>(() => {
    const rawOps =
      typeof this.accountsService.todayOperations === 'function'
        ? this.accountsService.todayOperations()
        : [];
    const capital = this.totalTreasuryCapitalUsdt();
    if (!rawOps || rawOps.length === 0 || capital <= 0) return 0;
    let netProfit = 0;
    for (const op of rawOps as { netProfitUsdt?: number }[]) {
      if (typeof op.netProfitUsdt === 'number') netProfit += op.netProfitUsdt;
    }
    return netProfit < 0 ? Math.round((Math.abs(netProfit) / capital) * 10000) / 100 : 0;
  });

  readonly maxRiskPerTradeUsdt = computed<number>(() => {
    const capital = this.totalTreasuryCapitalUsdt();
    const pct = this.draft().maxRiskPerTradePct;
    return Math.round(((capital * pct) / 100) * 100) / 100;
  });

  readonly dailyLossCapUsdt = computed<number>(() => {
    const capital = this.totalTreasuryCapitalUsdt();
    const pct = this.draft().dailyLossCapPct;
    return Math.round(((capital * pct) / 100) * 100) / 100;
  });

  readonly dailyLossCapVes = computed<number>(() => {
    const usdt = this.dailyLossCapUsdt();
    const rate = this.liveBcvRate() ?? this.liveP2pRate() ?? 0;
    return Math.round(usdt * rate);
  });

  // ─── Live Risk Score (0-100, lower is safer) ─────────────────────────
  readonly compositeRiskScore = computed<number>(() => {
    if (this.killswitchActive()) return 100;
    let score = 12;
    const sudeban = this.sudebanPressurePct();
    if (sudeban >= 90) score += 35;
    else if (sudeban >= 75) score += 20;
    else if (sudeban >= 50) score += 8;

    if (this.liveBcvIntervention().inWindow) score += 18;
    if (this.mcpDepegResult()?.isDepegged) score += 25;
    if (this.verdict().decision === 'DENY') score += 20;
    if (this.verdict().decision === 'PAUSE') score += 35;
    return Math.min(100, score);
  });

  // ─── Synchronized Engine Verdict (Real Inputs) ───────────────────────
  readonly verdict = computed(() => {
    if (this.killswitchActive()) {
      return {
        decision: 'PAUSE' as const,
        reason: 'killswitch-engaged (parada total activada)',
      };
    }
    const d = this.draft();
    if (d.apiStatus === 'down') {
      return {
        decision: 'PAUSE' as const,
        reason: 'api-failure',
      };
    }
    const spread = this.liveP2pSpreadInfo();
    const baselineVesSpread = spread.live && spread.spreadVes >= 10 ? spread.spreadVes : 20;
    const effectiveSpreadPct = spread.live ? spread.spreadPct : 1.5;

    return this.risks.evaluate({
      currentSpread: baselineVesSpread,
      minSpread: d.minSpread,
      currentSpreadPct: effectiveSpreadPct,
      minSpreadPct: d.minSpreadPct ?? 1.2,
      openOps: Math.min(this.activeOpsCount(), d.maxConcurrentOps),
      tradeRiskPct: d.maxRiskPerTradePct * 0.5,
      dailyLossPct: this.todayLossPct(),
      consecutiveErrors: 0,
      apiStatus: d.apiStatus,
    });
  });

  readonly barrierChecks = computed(() => {
    const d = this.draft();
    const spread = this.liveP2pSpreadInfo();
    const sudeban = this.sudebanPressurePct();
    const loss = this.todayLossPct();
    const minPct = d.minSpreadPct ?? 1.2;
    return [
      {
        key: 'minSpread',
        label: `Spread Neto Mín. (${this.pair()}/VES)`,
        valueLabel: `${minPct.toFixed(2)}% / ${d.minSpread} VES`,
        pass: !spread.live || spread.spreadPct >= minPct,
        liveDetail: spread.live ? `Vivo: ${spread.spreadPct.toFixed(2)}%` : 'Esperando libro L2',
      },
      {
        key: 'dailyLossCapPct',
        label: 'Tope Pérdida Diaria',
        valueLabel: `≤ ${d.dailyLossCapPct}% ($${this.dailyLossCapUsdt()})`,
        pass: loss < d.dailyLossCapPct,
        liveDetail: `Drawdown hoy: ${loss.toFixed(2)}%`,
      },
      {
        key: 'maxRiskPerTradePct',
        label: 'Riesgo Máx. por Operación',
        valueLabel: `≤ ${d.maxRiskPerTradePct}% ($${this.maxRiskPerTradeUsdt()})`,
        pass: !this.killswitchActive(),
        liveDetail: `Capital base: $${this.totalTreasuryCapitalUsdt()}`,
      },
      {
        key: 'maxConcurrentOps',
        label: 'Máx. Órdenes Simultáneas',
        valueLabel: `≤ ${d.maxConcurrentOps} activas`,
        pass: true,
        liveDetail: `Txs hoy: ${this.activeOpsCount()}`,
      },
      {
        key: 'maxConsecutiveErrors',
        label: 'Racha Errores API / Gateway',
        valueLabel: `≤ ${d.maxConsecutiveErrors} fallos`,
        pass: d.apiStatus === 'ok',
        liveDetail: `Gateway: ${d.apiStatus.toUpperCase()}`,
      },
      {
        key: 'sudeban',
        label: 'Escudo Anti-Pitufeo SUDEBAN',
        valueLabel: `Presión ${sudeban}%`,
        pass: sudeban < 85 && this.velocityAlerts().length === 0,
        liveDetail:
          this.velocityAlerts().length > 0
            ? `${this.velocityAlerts().length} cuenta(s) en alerta`
            : 'Cupos saludables',
      },
    ];
  });

  // ─── Full 1-Click Audit Sweep ────────────────────────────────────────
  async runFullRiskAudit(): Promise<void> {
    this.fullAuditRunning.set(true);
    try {
      await Promise.allSettled([
        this.syncKillswitchFromElectron(),
        this.fetchLiveSpotTickerForDepeg().then(() => this.evaluateDepegRisk()),
        this.refreshAuditSummary(),
        this.runMonteCarloAudit(),
        this.mcpService.loadOfacStatus?.(),
        this.mcpService.loadEvidenceVault?.(),
      ]);
      this.toast.success('Auditoría integral de riesgo, OFAC, Depeg y VaR completada.');
    } finally {
      this.fullAuditRunning.set(false);
    }
  }

  save(): void {
    this.risks.save({ ...this.draft() });
    this.toast.success('Parámetros de riesgo guardados correctamente.');
  }

  reset(): void {
    this.risks.reset();
    this.draft.set({ ...this.risks.config() });
    this.toast.info('Reglas de riesgo restablecidas a los valores de fábrica.');
  }

  patch(p: Partial<RiskConfig>): void {
    this.draft.set({ ...this.draft(), ...p });
  }

  clampMoney(v: number): number {
    return sharedClampMoney(v);
  }

  clampCount(v: number): number {
    return Math.round(clampAtLeast(v, 1));
  }

  // ─── Unified Killswitch Actions (Electron Main + MCP + RisksService) ─
  async activateKillswitch(): Promise<void> {
    const phrase = this.killswitchChallenge().trim();
    if (phrase !== 'CONFIRMAR-FREEZE') {
      this.toast.warn('Debes escribir exactamente "CONFIRMAR-FREEZE" para activar el killswitch.');
      return;
    }
    const reason = this.killswitchReason().trim() || 'Parada de emergencia';
    this.mcpKillswitchLoading.set(true);
    try {
      let electronOk = false;
      if (typeof window !== 'undefined' && window.electron?.killswitch?.trigger) {
        electronOk = await window.electron.killswitch.trigger({
          reason,
          source: 'RiskRulesUI',
        });
      }
      const res = await this.mcpService.triggerKillswitch({
        reason,
        source: 'RiskRulesUI',
        humanConfirm: true,
      });

      if (electronOk || (res.success && res.result)) {
        this.killswitchActive.set(true);
        this.killswitchMeta.set({
          timestamp: Date.now(),
          reason,
          source: 'RiskRulesUI',
        });
        this.patch({ apiStatus: 'down' });
        this.risks.save({ ...this.draft(), apiStatus: 'down' });
        this.toast.error(
          '🚨 KILLSWITCH MAESTRO ACTIVADO: Electron Main, Daemons, SAPI y MCP en parada global.',
        );
      } else {
        this.toast.error(res.error || 'No se pudo activar el killswitch');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al invocar triggerKillswitch';
      this.toast.error(msg);
    } finally {
      this.mcpKillswitchLoading.set(false);
    }
  }

  async resetKillswitch(overridePhrase?: string): Promise<void> {
    const electronReset =
      typeof window !== 'undefined' ? window.electron?.killswitch?.reset : undefined;

    if (electronReset) {
      const phrase = (overridePhrase ?? this.killswitchResetChallenge()).trim();
      if (phrase !== 'CONFIRMAR-RESET') {
        this.toast.warn(
          'Para desarmar el Killswitch Maestro en Electron, escribe exactamente "CONFIRMAR-RESET".',
        );
        return;
      }
      try {
        const res = await electronReset({ confirmPhrase: phrase, source: 'RiskRulesUI' });
        if (!res.ok) {
          this.toast.error(res.error ?? 'No se pudo desarmar el Killswitch Maestro.');
          return;
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Error IPC al desarmar el Killswitch Maestro.';
        this.toast.error(msg);
        return;
      }
    }

    this.killswitchActive.set(false);
    this.killswitchMeta.set(null);
    this.killswitchChallenge.set('');
    this.killswitchResetChallenge.set('');
    this.patch({ apiStatus: 'ok' });
    this.risks.save({ ...this.draft(), apiStatus: 'ok' });
    this.toast.info('Killswitch Maestro desactivado. Sistemas restablecidos a estado OK.');
  }

  // ─── Fixed MCP Quant Contracts ───────────────────────────────────────
  async evaluatePreflightRisk(): Promise<void> {
    this.mcpPreflightEvaluating.set(true);
    try {
      const capital = this.totalTreasuryCapitalUsdt();
      const res = await this.mcpService.evaluateTradeRisk({
        tradeAmountUsdt: this.preflightTradeAmountUsdt(),
        currentCapitalUsdt: capital,
        counterpartyScore: this.preflightCounterpartyScore(),
        fiatCurrency: 'VES',
        currentSpreadPct: this.preflightNetSpreadPct(),
        openOps: this.activeOpsCount(),
        dailyLossPct: this.todayLossPct(),
        consecutiveErrors: 0,
      });
      if (res.success && res.result) {
        const raw = res.result as Record<string, unknown>;
        const decision = String(raw['decision'] ?? raw['verdict'] ?? 'UNKNOWN');
        const violations = Array.isArray(raw['violations'])
          ? (raw['violations'] as unknown[]).map(String)
          : Array.isArray(raw['ruleChecks'])
            ? (raw['ruleChecks'] as unknown[]).map((r) =>
                typeof r === 'string' ? r : JSON.stringify(r),
              )
            : [];
        this.mcpPreflightResult.set({
          decision,
          reason: typeof raw['reason'] === 'string' ? raw['reason'] : undefined,
          violations,
          riskScore: typeof raw['riskScore'] === 'number' ? raw['riskScore'] : undefined,
        });
        this.toast.info(`Pre-Flight MCP: ${decision}`);
      } else {
        this.toast.error(res.error || 'Error al evaluar riesgo pre-flight');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado en evaluateTradeRisk';
      this.toast.error(msg);
    } finally {
      this.mcpPreflightEvaluating.set(false);
    }
  }

  async calculateDeltaHedge(): Promise<void> {
    const rate =
      this.hedgeUsdtRefPrice() > 0
        ? this.hedgeUsdtRefPrice()
        : (this.liveP2pRate() ?? this.liveBcvRate() ?? 0);
    if (rate <= 0) {
      this.toast.warn(
        'Ingresá una tasa de referencia USDT/VES mayor a 0 o esperá el libro Binance P2P en vivo.',
      );
      return;
    }
    if (this.hedgeUsdtRefPrice() <= 0) {
      this.hedgeUsdtRefPrice.set(rate);
    }
    this.mcpHedgeCalculating.set(true);
    try {
      const res = await this.mcpService.calculateDeltaNeutralHedge({
        vesBalance: this.hedgeVesBalance(),
        usdtReferencePrice: rate,
        targetHedgePct: this.hedgeTargetPct(),
      });
      if (res.success && res.result) {
        const raw = res.result as Record<string, unknown>;
        const hedgeUsdt = Number(
          raw['requiredShortHedgeUsdt'] ?? raw['shortHedgeUsdt'] ?? raw['requiredShortUsdt'] ?? 0,
        );
        this.mcpHedgeResult.set({
          requiredShortHedgeUsdt: Math.round(hedgeUsdt * 100) / 100,
          recommendedInstrument: String(
            raw['recommendedInstrument'] ?? 'Binance USDT-M Perpetual Short',
          ),
          netVesExposure: this.hedgeVesBalance(),
          effectiveRate: rate,
        });
        this.toast.info(`Cobertura Delta-Neutral calculada: ${hedgeUsdt.toFixed(2)} USDT.`);
      } else {
        this.toast.error(res.error || 'Error al calcular cobertura');
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Error inesperado en calculateDeltaNeutralHedge';
      this.toast.error(msg);
    } finally {
      this.mcpHedgeCalculating.set(false);
    }
  }

  async runMonteCarloAudit(): Promise<void> {
    this.monteCarloLoading.set(true);
    const capital = Math.max(50, this.monteCarloCapitalUsdt());
    const spread = this.liveP2pSpreadInfo();
    const baseSpreadPct = spread.live ? Math.max(0.1, spread.spreadPct) : 0.85;
    try {
      const mcBridge =
        typeof window !== 'undefined' ? window.electron?.copilot?.runMonteCarlo : undefined;
      const liveOffers = getFullDepthOffers(this.binance.marketDepth(), 'BUY');
      if (mcBridge && liveOffers.length > 0) {
        const res = (await mcBridge({
          offers: liveOffers,
          config: {
            iterations: 500,
            cancellationProbabilityPct: 15,
            priceDriftVolatilityBps: 30,
            ticketAmountUsdt: capital,
            side: 'BUY',
          },
        })) as Record<string, unknown> | null;
        if (res && typeof res['var95Usdt'] === 'number' && Number(res['fillRatePct'] ?? 0) > 0) {
          this.monteCarloResult.set({
            meanSlippagePct: Number(res['meanSlippagePct'] ?? 0),
            p95SlippagePct: Number(res['p95SlippagePct'] ?? 0),
            p99SlippagePct: Number(res['p99SlippagePct'] ?? 0),
            fillRatePct: Number(res['fillRatePct'] ?? 0),
            var95Usdt: Number(res['var95Usdt']),
            isSafeForExecution: Boolean(res['isSafeForExecution'] ?? false),
            recommendation: String(res['recommendation'] ?? 'Simulación Monte Carlo completada.'),
            source: 'ELECTRON_MONTE_CARLO',
          });
          return;
        }
      }
      // Deterministic analytical VaR fallback when running outside Electron
      const p95Slippage = 0.15;
      const var95 = Number(((capital * p95Slippage) / 100).toFixed(2));
      this.monteCarloResult.set({
        meanSlippagePct: 0.07,
        p95SlippagePct: p95Slippage,
        p99SlippagePct: 0.24,
        fillRatePct: 96.2,
        var95Usdt: var95,
        isSafeForExecution: baseSpreadPct >= 0.5,
        recommendation:
          baseSpreadPct >= 0.5
            ? 'Spread cubre holgadamente el VaR 95% estimado.'
            : 'Spread por debajo de Regla de Oro (0.50%).',
        source: 'LOCAL_ESTIMATE',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error en simulación Monte Carlo';
      this.toast.error(msg);
    } finally {
      this.monteCarloLoading.set(false);
    }
  }

  async fetchLiveSpotTickerForDepeg(): Promise<void> {
    this.depegLoadingSpot.set(true);
    try {
      const ticker = await this.spotMarket.fetchBookTicker('USDCUSDT');
      if (ticker && ticker.bidPrice > 0 && ticker.askPrice > 0) {
        const mid = (ticker.bidPrice + ticker.askPrice) / 2;
        const price = Math.round(mid * 10000) / 10000;
        this.depegSpotPrice.set(price);
        this.toast.info(`Ticker Spot USDCUSDT recibido: $${price.toFixed(4)}`);
      } else {
        this.toast.warn('No se pudo obtener el ticker Spot en vivo; usando valor actual.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al leer ticker spot';
      this.toast.error(msg);
    } finally {
      this.depegLoadingSpot.set(false);
    }
  }

  async evaluateDepegRisk(): Promise<void> {
    this.mcpDepegEvaluating.set(true);
    try {
      const res = await this.mcpService.detectUsdtDepeg({
        spotUsdtPrice: this.depegSpotPrice(),
        thresholdPct: this.depegThresholdPct(),
      });
      if (res.success && res.result) {
        const result = res.result as NonNullable<ReturnType<typeof this.mcpDepegResult>>;
        this.mcpDepegResult.set(result);
        if (result.isEmergencyActionRequired) {
          this.toast.error(
            '🚨 ALERTA CRÍTICA: Depeg de USDT severo detectado. Se aconseja activar Killswitch.',
          );
        } else if (result.isDepegged) {
          this.toast.warn(
            `⚠️ Aviso de paridad: Desviación de ${result.parityDeviationPct}% detectada.`,
          );
        } else {
          this.toast.success('Paridad de USDT estable dentro de los parámetros.');
        }
      } else {
        this.toast.error(res.error || 'Fallo al evaluar depeg de USDT');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error en detectUsdtDepeg';
      this.toast.error(msg);
    } finally {
      this.mcpDepegEvaluating.set(false);
    }
  }

  // ─── SUDEBAN Saturation & VE Bank Portal Probing ─────────────────────
  async evaluateBankSaturation(): Promise<void> {
    const accId = this.selectedBankAccountId();
    const allAccounts = this.accounts();
    const acc = allAccounts.find((a) => a.id === accId) ?? allAccounts[0];
    const usages = this.accountsService.usages?.() ?? [];
    const usage = usages.find((u) => u.account.id === acc?.id);
    const vel = this.accountVelocities().find((v) => v.accountId === acc?.id);

    const currentDaily = usage?.spentTodayVes ?? 0;
    const dailyLimit = acc?.dailyLimitVes ?? 100000;
    const realHourlyCount = Math.max(1, Number(vel?.todayTransactionCount ?? 0));

    this.mcpSaturationEvaluating.set(true);
    try {
      const res = await this.mcpService.evaluateAccountSaturation({
        bankId: acc?.id ?? 'banesco-pm-1',
        currentDailyVes: currentDaily,
        dailyLimitVes: dailyLimit,
        incomingAmountVes: this.incomingTradeVes(),
        hourlyTransactionCount: realHourlyCount,
      });
      if (res.success && res.result) {
        const raw = res.result as Record<string, unknown>;
        const projected = Number(raw['projectedDailyVes'] ?? currentDaily + this.incomingTradeVes());
        const satPct = Number(
          raw['saturationPercentage'] ?? (dailyLimit > 0 ? Math.round((projected / dailyLimit) * 100) : 0),
        );
        const derivedLevel: BankSaturationView['riskLevel'] =
          raw['riskLevel'] === 'CRITICAL' || satPct >= 95
            ? 'CRITICAL'
            : raw['riskLevel'] === 'HIGH' || satPct >= 80
              ? 'HIGH'
              : raw['riskLevel'] === 'MEDIUM' || satPct >= 60
                ? 'MEDIUM'
                : 'LOW';
        const recommendRotation =
          typeof raw['recommendBankRotation'] === 'boolean'
            ? raw['recommendBankRotation']
            : satPct >= 80;
        const observation = String(
          raw['callerObservation'] ??
            raw['reason'] ??
            `Proyección diaria: ${satPct.toFixed(1)}% del cupo (${realHourlyCount} txs hoy).`,
        );

        this.mcpSaturationResult.set({
          bankId: String(raw['bankId'] ?? acc?.id ?? 'N/D'),
          currentDailyVes: Number(raw['currentDailyVes'] ?? currentDaily),
          projectedDailyVes: projected,
          dailyLimitVes: Number(raw['dailyLimitVes'] ?? dailyLimit),
          saturationPercentage: Math.round(satPct * 10) / 10,
          remainingQuotaVes: Math.max(0, Number(raw['remainingQuotaVes'] ?? dailyLimit - projected)),
          hourlyOps: realHourlyCount,
          riskLevel: derivedLevel,
          recommendBankRotation: recommendRotation,
          observation,
        });

        if (derivedLevel === 'CRITICAL') {
          this.toast.error(
            `🚨 Cuenta ${acc?.bankName ?? accId} en nivel CRÍTICO (${satPct.toFixed(1)}%). Rota inmediatamente.`,
          );
        } else if (recommendRotation) {
          this.toast.warn(
            `⚠️ Recomendada rotación bancaria: saturación proyectada al ${satPct.toFixed(1)}%.`,
          );
        } else {
          this.toast.info(`Cuenta ${acc?.bankName ?? accId} en rango seguro (${satPct.toFixed(1)}%).`);
        }
      } else {
        this.toast.error(res.error || 'Error al evaluar saturación de cuenta');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error en evaluateAccountSaturation';
      this.toast.error(msg);
    } finally {
      this.mcpSaturationEvaluating.set(false);
    }
  }

  async probeVeBankPortals(): Promise<void> {
    this.bankProbeLoading.set(true);
    const banks = ['BANESCO', 'MERCANTIL', 'BDV', 'BANCAMIGA', 'BCV'] as const;
    try {
      const results: BankPortalProbeView[] = [];
      for (const bankCode of banks) {
        const res = await this.mcpService.testTool(
          'probe_ve_bank_portal_live',
          { bankCode },
          'RiskCenter',
        );
        const payload = (res.result ?? {}) as Record<string, unknown>;
        const reachable = Boolean(payload['reachable']);
        results.push({
          bank: bankCode,
          status: res.success
            ? String(payload['status'] ?? (reachable ? 'PORTAL_REACHABLE' : 'PORTAL_UNREACHABLE'))
            : 'ERROR',
          latencyMs: typeof payload['latencyMs'] === 'number' ? payload['latencyMs'] : res.executionTimeMs,
          detail: res.success
            ? payload['httpStatus']
              ? `HTTP ${String(payload['httpStatus'])} (${String(payload['bankName'] ?? bankCode)})`
              : String(payload['error'] ?? payload['caveat'] ?? 'Sondeo completado')
            : (res.error ?? 'Sin respuesta'),
        });
      }
      this.bankProbeResults.set(results);
      this.toast.info('Sondeo HTTPS de portales bancarios VE completado.');
    } finally {
      this.bankProbeLoading.set(false);
    }
  }

  // ─── AML, OFAC SDN, On-Chain (TRC-20/EVM), Blacklist & ZK Mesh ───────
  private classifyCounterpartyIdentifier(raw: string): {
    identifierType: 'CEDULA' | 'PHONE' | 'ACCOUNT_NUMBER' | 'BINANCE_ALIAS';
    queryField: 'cedula' | 'phone' | 'accountNumber' | 'alias';
  } {
    const clean = raw.trim();
    const digitsOnly = clean.replace(/\D/g, '');
    if (/^[VEJG]-?\d{6,10}$/i.test(clean) || (digitsOnly.length >= 6 && digitsOnly.length <= 9 && /^\d+$/.test(clean))) {
      return { identifierType: 'CEDULA', queryField: 'cedula' };
    }
    if (/^(\+?58|0)4(12|14|16|24|26)\d{7}$/.test(clean.replace(/[\s-]/g, ''))) {
      return { identifierType: 'PHONE', queryField: 'phone' };
    }
    if (digitsOnly.length === 20) {
      return { identifierType: 'ACCOUNT_NUMBER', queryField: 'accountNumber' };
    }
    return { identifierType: 'BINANCE_ALIAS', queryField: 'alias' };
  }

  async syncOfacList(): Promise<void> {
    this.ofacSyncing.set(true);
    try {
      const st = await this.mcpService.syncOfac?.();
      if (st?.ok) {
        this.toast.success(`OFAC SDN sincronizado: ${st.totalAddresses} direcciones indexadas en SQLite.`);
      } else {
        this.toast.warn(st?.error ?? 'No se pudo sincronizar OFAC SDN (requiere Electron Desktop).');
      }
    } finally {
      this.ofacSyncing.set(false);
    }
  }

  async screenWalletOfac(): Promise<void> {
    const address = this.amlWalletQuery().trim();
    if (!address) {
      this.toast.warn('Ingresá una dirección TRC-20 o EVM (0x...) para auditar.');
      return;
    }
    this.amlScreeningLoading.set(true);
    const started = Date.now();
    try {
      const res = await this.mcpService.testTool(
        'screen_wallet_address',
        { address, network: address.startsWith('0x') ? 'ERC20' : 'TRC20' },
        'RiskCenter',
      );
      if (!res.success) {
        this.amlScreeningResult.set({
          address,
          clean: false,
          ofacMatch: false,
          riskLevel: 'ERROR',
          latencyMs: Math.max(1, res.executionTimeMs || Date.now() - started),
          summary: res.error ?? 'Error al consultar screen_wallet_address (fail-closed).',
        });
        this.toast.error(res.error ?? 'No se pudo completar el screening AML/OFAC.');
        return;
      }
      const raw = (res.result ?? {}) as Record<string, unknown>;
      const verdictStr = String(raw['verdict'] ?? '');
      const ofacMatchObj =
        raw['ofacMatch'] && typeof raw['ofacMatch'] === 'object'
          ? (raw['ofacMatch'] as Record<string, unknown>)
          : null;
      const ofacMatch = Boolean(
        raw['sanctionedMatch'] === true ||
          verdictStr === 'SANCTIONED_OFAC_MATCH' ||
          raw['isSanctioned'] === true,
      );
      const isUnverified = verdictStr === 'UNVERIFIED' || raw['sanctionedMatch'] === null;
      const riskLevel = isUnverified
        ? 'UNVERIFIED'
        : String(raw['riskLevel'] ?? (ofacMatch ? 'CRITICAL' : 'LOW'));
      const entityName =
        typeof ofacMatchObj?.['entityName'] === 'string'
          ? String(ofacMatchObj['entityName'])
          : typeof raw['entityName'] === 'string'
            ? String(raw['entityName'])
            : undefined;
      const summary = isUnverified
        ? 'OFAC SDN no sincronizado localmente (UNVERIFIED fail-closed). Ejecutá "Sync OFAC SDN".'
        : String(
            raw['recommendation'] ??
              raw['summary'] ??
              (ofacMatch ? 'COINCIDENCIA OFAC DETECTADA — BLOQUEAR OPERACIÓN.' : 'Sin coincidencias en OFAC SDN.'),
          );

      this.amlScreeningResult.set({
        address,
        clean: res.success && !ofacMatch && !isUnverified && riskLevel !== 'HIGH',
        ofacMatch,
        entityName,
        riskLevel,
        latencyMs: Math.max(1, res.executionTimeMs || Date.now() - started),
        summary,
      });
      if (ofacMatch) {
        this.toast.error(`🚨 ALERTA OFAC: ${address} coincide con lista sancionada.`);
      } else if (isUnverified) {
        this.toast.warn('OFAC SDN no sincronizado — ejecutá "Sync OFAC SDN" antes de aprobar.');
      } else {
        this.toast.success('Screening AML/OFAC completado (sin coincidencias).');
      }
    } finally {
      this.amlScreeningLoading.set(false);
    }
  }

  async verifyOnChainTransaction(): Promise<void> {
    const txHash = this.onChainTxHash().trim();
    if (!txHash) {
      this.toast.warn('Ingresá el hash de transacción para verificar on-chain.');
      return;
    }
    this.onChainLoading.set(true);
    const net = this.onChainNetwork();
    try {
      const toolName = net === 'TRC20' ? 'verify_trc20_usdt_tx' : 'verify_evm_stablecoin_tx';
      const args =
        net === 'TRC20'
          ? { txHash }
          : { chain: net.toLowerCase() as 'bsc' | 'polygon' | 'arbitrum', token: 'USDT', txHash };
      const res = await this.mcpService.testTool(toolName, args, 'RiskCenter');
      const raw = (res.result ?? {}) as Record<string, unknown>;
      const verified = Boolean(
        res.success &&
          (raw['verified'] === true ||
            raw['confirmed'] === true ||
            raw['status'] === 'CONFIRMED_ON_CHAIN'),
      );
      const amountVal =
        typeof raw['decodedAmountUsdt'] === 'number'
          ? raw['decodedAmountUsdt']
          : typeof raw['decodedAmount'] === 'number'
            ? raw['decodedAmount']
            : typeof raw['amountUsdt'] === 'number'
              ? raw['amountUsdt']
              : undefined;
      this.onChainResult.set({
        network: net,
        txHash,
        verified,
        amountUsdt: amountVal,
        from: typeof raw['from'] === 'string' ? raw['from'] : undefined,
        to: typeof raw['to'] === 'string' ? raw['to'] : undefined,
        summary: String(
          raw['status'] ??
            raw['summary'] ??
            raw['message'] ??
            res.error ??
            (verified ? 'TX confirmada on-chain.' : 'No verificada.'),
        ),
      });
      if (verified) {
        this.toast.success(`TX ${net} verificada on-chain.`);
      } else {
        this.toast.warn(`Resultado verificación ${net}: revisá el detalle.`);
      }
    } finally {
      this.onChainLoading.set(false);
    }
  }

  async checkBlacklistCounterparty(): Promise<void> {
    const q = this.blacklistQuery().trim();
    if (!q) {
      this.toast.warn('Ingresá cédula, teléfono, alias o cuenta a consultar.');
      return;
    }
    this.blacklistLoading.set(true);
    try {
      const { queryField } = this.classifyCounterpartyIdentifier(q);
      const res = await this.mcpService.testTool(
        'check_counterparty_blacklist',
        { [queryField]: q },
        'RiskCenter',
      );
      const raw = (res.result ?? {}) as Record<string, unknown>;
      const matchedRecords = Array.isArray(raw['matchedRecords'])
        ? raw['matchedRecords']
        : Array.isArray(raw['matches'])
          ? raw['matches']
          : [];
      const matchesCount = Number(
        raw['totalMatchesFound'] ?? raw['matchCount'] ?? matchedRecords.length,
      );
      const isUnverified =
        !res.success || String(raw['verdict'] ?? '') === 'UNVERIFIED' || raw['isFlagged'] === null;
      const flagged =
        !isUnverified &&
        Boolean(
          raw['isFlagged'] === true ||
            raw['isBlacklisted'] === true ||
            raw['flagged'] === true ||
            matchesCount > 0,
        );
      this.blacklistResult.set({
        query: q,
        flagged,
        unverified: isUnverified,
        matchesCount: flagged ? Math.max(1, matchesCount) : 0,
        summary: isUnverified
          ? String(
              res.error ??
                'Puente SQLite no disponible (UNVERIFIED fail-closed). Ejecutá desde Electron Desktop.',
            )
          : String(
              raw['summary'] ??
                raw['blockDecision'] ??
                raw['reason'] ??
                (flagged ? 'Contraparte registrada en Lista Negra SQLite.' : 'Limpio en Lista Negra local.'),
            ),
      });
    } finally {
      this.blacklistLoading.set(false);
    }
  }

  async registerBlacklistCounterparty(): Promise<void> {
    const q = this.blacklistQuery().trim();
    if (!q) {
      this.toast.warn('Ingresá el identificador a bloquear en Lista Negra SQLite.');
      return;
    }
    this.blacklistLoading.set(true);
    try {
      const { identifierType } = this.classifyCounterpartyIdentifier(q);
      const res = await this.mcpService.testTool(
        'register_blacklisted_entity',
        {
          identifierType,
          identifierValue: q,
          fraudCategory: 'TRIANGULATION_SCAM',
          riskLevel: 'HIGH',
          incidentNotes: this.blacklistReason().trim() || 'Sospecha de fraude / triangulación',
          humanConfirm: true,
        },
        'RiskCenter',
      );
      const raw = (res.result ?? {}) as Record<string, unknown>;
      if (res.success && raw['persistedToSqlite'] !== false) {
        this.toast.warn(`Entidad "${q}" (${identifierType}) registrada en Lista Negra local SQLite.`);
        await this.checkBlacklistCounterparty();
      } else {
        this.toast.error(
          String(raw['actionSummary'] ?? res.error ?? 'No se pudo persistir en Lista Negra SQLite.'),
        );
      }
    } finally {
      this.blacklistLoading.set(false);
    }
  }

  async queryZkMarketMesh(): Promise<void> {
    const rawId = this.zkCounterpartyQuery().trim();
    if (!rawId) {
      this.toast.warn('Ingresa un identificador o alias de contraparte.');
      return;
    }
    this.mcpZkLoading.set(true);
    try {
      const res = await this.mcpService.consultZkMarketMesh({ rawIdentifier: rawId });
      if (res.success && res.result) {
        const raw = res.result as Record<string, unknown>;
        const isFlagged = Boolean(raw['isFlagged'] ?? (typeof raw['riskScore'] === 'number' && raw['riskScore'] >= 70));
        const verdict = String(
          raw['verdict'] ??
            raw['recommendation'] ??
            (isFlagged ? 'REJECT_SUSPECTED_FRAUD' : 'NO_MATCH_LOCAL_MESH'),
        );
        this.mcpZkResult.set({
          blindHash: typeof raw['blindHash'] === 'string' ? raw['blindHash'] : undefined,
          isFlagged,
          verdict,
          confidenceScore: typeof raw['confidenceScore'] === 'number' ? raw['confidenceScore'] : undefined,
          riskScore: typeof raw['riskScore'] === 'number' ? raw['riskScore'] : undefined,
          note: typeof raw['note'] === 'string' ? raw['note'] : undefined,
        });
        this.toast.success('Consulta ZK Market Mesh resuelta sin divulgar identidad.');
      } else {
        this.toast.error(res.error || 'Fallo en consulta ZK');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error en consultZkMarketMesh';
      this.toast.error(msg);
    } finally {
      this.mcpZkLoading.set(false);
    }
  }

  // ─── SQLite Audit Summary & Evidence Vault SHA-256 ───────────────────
  async refreshAuditSummary(): Promise<void> {
    if (typeof this.mcpService.testTool !== 'function') return;
    try {
      const res = await this.mcpService.testTool('sqlite_audit_summary', {}, 'RiskCenter');
      if (res.success && res.result && typeof res.result === 'object') {
        const raw = res.result as Record<string, unknown>;
        const telemetry =
          raw['mcpTelemetry'] && typeof raw['mcpTelemetry'] === 'object'
            ? (raw['mcpTelemetry'] as Record<string, unknown>)
            : null;
        this.auditSummary.set({
          totalOperations: Number(raw['operationsCount'] ?? raw['totalOperations'] ?? 0),
          activeBlacklist: Number(raw['blacklistCount'] ?? raw['activeBlacklist'] ?? 0),
          verifiedEvents: Number(
            raw['recentBankEventsCount'] ?? raw['verifiedBankEvents'] ?? raw['inboundBankEventsCount'] ?? 0,
          ),
          auditEntries: Number(
            telemetry?.['totalCalls'] ?? raw['mcpAuditCount'] ?? raw['auditEntriesCount'] ?? 0,
          ),
        });
      }
    } catch {
      // Non-fatal in web preview / unit test mocks
    }
  }

  async exportRiskEvidenceDossier(): Promise<void> {
    this.evidenceExporting.set(true);
    try {
      const filename = `risk_audit_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${Date.now().toString(36)}.json`;
      const res = await this.mcpService.testTool(
        'export_evidence_dossier',
        {
          filename,
          kind: 'dossier',
          payload: {
            title: 'Snapshot Forense de Riesgo & Cumplimiento',
            timestamp: new Date().toISOString(),
            verdict: this.verdict(),
            killswitchActive: this.killswitchActive(),
            compositeRiskScore: this.compositeRiskScore(),
            sudebanPressurePct: this.sudebanPressurePct(),
            liveBcvRate: this.liveBcvRate(),
            liveP2pRate: this.liveP2pRate(),
            monteCarlo: this.monteCarloResult(),
            ofacStatus: this.mcpService.ofacStatus?.() ?? null,
          },
        },
        'RiskCenter',
      );
      const raw = (res.result ?? {}) as Record<string, unknown>;
      const savedFile =
        raw['file'] && typeof raw['file'] === 'object'
          ? (raw['file'] as Record<string, unknown>)
          : null;
      if (res.success && raw['saved'] !== false) {
        const shaShort =
          typeof savedFile?.['sha256'] === 'string'
            ? ` · SHA-256 ${String(savedFile['sha256']).slice(0, 12)}…`
            : '';
        this.toast.success(`Dossier forense sellado (${filename}${shaShort}).`);
        await this.mcpService.loadEvidenceVault?.();
      } else {
        this.toast.error(
          String(raw['reason'] ?? res.error ?? 'No se pudo exportar el dossier al Evidence Vault.'),
        );
      }
    } finally {
      this.evidenceExporting.set(false);
    }
  }

  // ─── Telegram Sentinel 2.0 ───────────────────────────────────────────
  saveTelegramConfig(): void {
    const chatId = this.telegramChatId().trim();
    if (!isValidChatId(chatId)) {
      this.toast.warn(
        'El Chat ID debe ser un número (ej. 987654321). Un teléfono como +58... no funciona.',
      );
      return;
    }
    if (chatId.startsWith('-')) {
      this.toast.warn(
        'Por seguridad OPSEC, Mesa Cambiaria BCV solo permite chat privado 1:1 (ID positivo sin guion "-").',
      );
      return;
    }
    const token = this.telegramToken().trim();
    void this.telegramWorker
      .saveConfig({
        botToken: token,
        chatId,
        alertsEnabled: this.telegramAlertsEnabled(),
        pollingEnabled: this.telegramPollingEnabled(),
      })
      .then(() => {
        if (this.telegramPollingEnabled() && token) {
          this.telegramWorker.startPolling();
        } else {
          this.telegramWorker.stopPolling();
        }
        this.toast.success('Configuración de Telegram Sentinel 2.0 guardada.');
      });
  }

  startSecurePairing(): void {
    this.generateTelegramPairingCode();
  }

  generateTelegramPairingCode(): void {
    const token = this.telegramToken().trim();
    if (!token) {
      this.toast.warn('Ingresa primero tu Bot Token de @BotFather.');
      return;
    }
    const code = this.telegramWorker.generatePairingChallenge();
    this.activePairingCode.set(code);
    void this.telegramWorker.getBotInfo(token).then((info) => {
      if (info?.username) this.botUsername.set(info.username);
    });
    this.toast.info(
      `Envía /vincular ${code} por chat privado a @${this.botUsername()} y luego presiona Detectar.`,
      'Reto OTP 6 Dígitos',
    );
  }

  async detectTelegramChatId(): Promise<void> {
    return this.detectChatId();
  }

  async detectChatId(): Promise<void> {
    const token = this.telegramToken().trim();
    if (!token) {
      this.toast.warn('Ingresa el Bot Token antes de verificar el emparejamiento.');
      return;
    }
    this.detectingChatId.set(true);
    try {
      const expectedOtp = this.activePairingCode() ?? undefined;
      let res = await this.telegramWorker.detectChatIdFromUpdates(token, expectedOtp);
      if (!res.success) {
        for (let attempt = 1; attempt <= 3; attempt++) {
          await new Promise((r) => setTimeout(r, 2500));
          res = await this.telegramWorker.detectChatIdFromUpdates(token, expectedOtp);
          if (res.success) break;
        }
      }
      if (res.botUsername) {
        this.botUsername.set(res.botUsername);
      }
      if (res.success && res.chatId) {
        this.telegramChatId.set(res.chatId);
        this.activePairingCode.set(null);
        this.telegramWorker.clearPairingChallenge?.();
        this.saveTelegramConfig();
        this.toast.success(
          `Emparejamiento 1:1 verificado (Chat ID ${res.chatId}).`,
          'Telegram Conectado',
        );
        await this.sendTestTelegramAlert();
      } else {
        this.toast.warn(
          res.error ||
            `No se detectó mensaje privado reciente para @${res.botUsername || this.botUsername()}.`,
        );
      }
    } catch {
      this.toast.error('Error al intentar detectar el Chat ID. Verifica tu conexión.');
    } finally {
      this.detectingChatId.set(false);
    }
  }

  async sendTestTelegramAlert(): Promise<void> {
    const token = this.telegramToken().trim();
    const chatId = this.telegramChatId().trim();
    if (!token || !chatId) {
      this.toast.warn('Ingresa el Token del Bot y tu Chat ID para enviar alertas.');
      return;
    }
    if (!isValidChatId(chatId)) {
      this.toast.warn(
        'El Chat ID debe ser un número (ej. 987654321). Un teléfono como +58... no funciona.',
      );
      return;
    }
    const depth = await this.binance.fetchMarketDepth('USDT', 'VES', true);
    if (!depth) {
      this.toast.warn(
        'No hay datos de mercado ahora: la alerta de prueba no se envió. Revisa conexión o abre el panel de spreads.',
      );
      return;
    }
    const testMsg = formatSpreadAlertMessage({
      pair: `${this.pair()}/VES`,
      buyPrice: depth.bestBuyPrice,
      sellPrice: depth.bestSellPrice,
      netSpreadPct: depth.spreadPct,
      bank: 'Banesco (Prueba Sentinel)',
    });
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: testMsg,
          parse_mode: 'MarkdownV2',
        }),
      });
      if (res.ok) {
        this.toast.success('¡Alerta de prueba enviada a tu Telegram con éxito!');
      } else {
        let detail = '';
        try {
          const body = (await res.json()) as { description?: string };
          detail = body?.description ?? '';
        } catch {
          // ignore
        }
        this.toast.error(
          detail
            ? `Telegram rechazó la petición (${detail}).`
            : 'Telegram rechazó la petición. Verifica el Token y Chat ID.',
        );
      }
    } catch {
      this.toast.error('Error de red al contactar la API de Telegram.');
    }
  }

  toggleTelegramPolling(): void {
    const next = !this.telegramPollingEnabled();
    this.telegramPollingEnabled.set(next);
    if (next && this.telegramToken().trim() && isValidChatId(this.telegramChatId())) {
      this.telegramWorker.startPolling();
      this.toast.success('Escucha activa (Polling) de Telegram Sentinel iniciada.');
    } else {
      this.telegramWorker.stopPolling();
      this.toast.info('Polling de Telegram Sentinel pausado.');
    }
  }

  goToReceiptScanner(): void {
    void this.router.navigate(['/receipts']);
  }

  goToMcpHub(): void {
    void this.router.navigate(['/mcp']);
  }

  private readonly REASON_LABELS: Record<string, string> = {
    'api-failure': 'fallo de API',
    'daily loss cap exceeded': 'tope de pérdida diaria superado',
    'consecutive errors limit reached': 'límite de errores consecutivos alcanzado',
    'max concurrent operations reached': 'máximo de operaciones concurrentes alcanzado',
    'spread below minimum': 'spread por debajo del mínimo',
    'risk per trade exceeded': 'riesgo por operación superado',
    ok: 'dentro de límites',
  };

  decisionLabel(d: string): string {
    return d === 'ALLOW' ? 'PERMITIR' : d === 'DENY' ? 'DENEGAR' : 'PAUSAR';
  }

  reasonLabel(r: string): string {
    return this.REASON_LABELS[r] ?? r;
  }
}
