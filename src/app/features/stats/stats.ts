import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { StorageService } from '../../core/storage';
import { SessionService } from '../../core/session.service';
import { AccountsService } from '../../core/accounts.service';
import { CounterpartyService } from '../../core/counterparty.service';
import { CotizaveService } from '../../core/cotizave.service';
import { P2PRadarService } from '../../core/p2p-radar.service';
import { DecisionJournalService } from '../../core/decision-journal.service';
import { AuditLoggerService } from '../../core/audit-logger.service';
import { ToastService } from '../../core/toast.service';
import { fmtVes, fmtUsd } from '../../core/format';
import {
  computeStats,
  aggregateSessions,
  generateComplianceStatement,
  buildCalendarMonthView,
  computeFifoAccounting,
  auditTradingDisciplineAndSpreadCompliance,
  analyzeHourlyRiskDistribution,
  operationsToCsv,
  downloadReport,
  formatDuration as sharedFormatDuration,
  type Operation,
  type PeriodKind,
  type PeriodStat,
  type SessionSummary,
  type ComplianceReportMetadata,
  type ComplianceStatement,
  type CalendarMonthView,
  type CalendarDayStat,
  type FifoAccountingSummary,
  type ForensicOperationRecord,
  type SpreadDisciplineResult,
  type DecisionSelfAudit,
} from '@p2p/core';
import { McpService } from '../../core/mcp.service';

export type ExtendedPeriodKind = PeriodKind | 'session' | 'calendar';
export type StatsWorkspaceTab =
  | 'overview'
  | 'fiscal'
  | 'calendar'
  | 'forensic'
  | 'session'
  | 'stress';

const STATS_UI_KEY = 'p2p.stats.ui';
const COMPLIANCE_META_KEY = 'p2p.stats.compliance-meta';

const DEFAULT_COMPLIANCE_META: ComplianceReportMetadata = {
  operatorName: 'Operador P2P Independiente',
  documentId: 'V-00.000.000',
  economicActivity: 'Intercambio y corretaje de criptoactivos en plataforma P2P',
  targetBank: 'Banesco Banco Universal',
  targetAccountNumber: '',
};

const PERIODS: readonly ExtendedPeriodKind[] = ['day', 'month', 'quarter', 'session', 'calendar'];
const WORKSPACE_TABS: readonly StatsWorkspaceTab[] = [
  'overview',
  'fiscal',
  'calendar',
  'forensic',
  'session',
  'stress',
];
const PAIR_FILTERS: readonly ('all' | 'USDT' | 'EUR')[] = ['all', 'USDT', 'EUR'];

/** 100% theme-aware CSS token palette (zero hardcoded hexes). */
const BANK_PALETTE = [
  'var(--ok)',
  'var(--ai-cyan)',
  'var(--gold)',
  'var(--accent)',
  'var(--warn)',
  'var(--muted)',
] as const;

interface StatsUiState {
  period: ExtendedPeriodKind;
  pairFilter: 'all' | 'USDT' | 'EUR';
  workspaceTab?: StatsWorkspaceTab;
}

export interface LiveMarketRateInfo {
  rate: number | null;
  source: 'cotizave' | 'radar' | 'none';
  label: string;
}

export interface BankSliceViewModel {
  key: string;
  label: string;
  count: number;
  volumeUsdt: number;
  sharePct: number;
  color: string;
  dashArray: string;
  dashOffset: number;
}

export interface FlowPointViewModel {
  period: string;
  shortLabel: string;
  pnlVes: number;
  cumPnlVes: number;
  volumeUsdt: number;
  barHeightPct: number;
  isPositive: boolean;
  svgX: number;
  svgY: number;
}

export interface ComplianceTelemetrySnapshot {
  totalOps: number;
  ocrCount: number;
  ocrCoveragePct: number | null;
  errorFreePct: number | null;
  topCounterpartyAlias: string | null;
  topCounterpartySharePct: number | null;
  maxBankUsagePct: number;
  compositeScore: number | null;
  verdictLabel: 'CONFORME' | 'ALERTA' | 'SIN DATOS';
}

export interface CounterpartyShareRow {
  alias: string;
  volumeUsdt: number;
  trades: number;
  sharePct: number;
  exceedsLimit: boolean;
}

export interface FifoLedgerRow {
  lotId: string;
  timestamp: string;
  pair: 'USDT' | 'EUR';
  volumeUsdt: number;
  costBasisVes: number;
  pnlUsdt: number;
  pnlVes: number;
  receiptReference: string;
  status: 'CERRADO FIFO' | 'ABIERTO';
}

export interface HourlyHeatCell {
  hour: number;
  label: string;
  count: number;
  level: 'ok' | 'warn' | 'crit';
}

function sanitizeStatsUi(raw: StatsUiState | null): StatsUiState | null {
  if (!raw) return null;
  const period = PERIODS.includes(raw.period) ? raw.period : null;
  const pairFilter = PAIR_FILTERS.includes(raw.pairFilter) ? raw.pairFilter : null;
  if (!period || !pairFilter) return null;
  const workspaceTab =
    raw.workspaceTab && WORKSPACE_TABS.includes(raw.workspaceTab)
      ? raw.workspaceTab
      : period === 'calendar'
        ? 'calendar'
        : period === 'session'
          ? 'session'
          : 'overview';
  return { period, pairFilter, workspaceTab };
}

@Component({
  selector: 'app-stats',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './stats.html',
  styleUrl: './stats.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Stats {
  private readonly storage = inject(StorageService);
  private readonly sessionService = inject(SessionService);
  readonly accountsService = inject(AccountsService);
  readonly crmService = inject(CounterpartyService);
  readonly mcpService = inject(McpService);
  private readonly cotizaveService = inject(CotizaveService, { optional: true });
  private readonly radarService = inject(P2PRadarService, { optional: true });
  readonly journalService = inject(DecisionJournalService, { optional: true });
  readonly auditLogger = inject(AuditLoggerService, { optional: true });
  private readonly toast = inject(ToastService, { optional: true });

  // ─── MCP Tool: stress_test_portfolio ─────────────────────────────────
  readonly mcpStressResult = signal<{
    baselinePortfolioValueUsdt?: number;
    totalPortfolioValueUsdt?: number;
    hedgedPct?: number;
    scenarios?: {
      devaluationPct?: number;
      lossUsdt?: number;
      unhedgedLossUsdt?: number;
      portfolioDrawdownPct?: number;
    }[];
  } | null>(null);
  readonly mcpStressTesting = signal<boolean>(false);
  readonly mcpStressError = signal<string | null>(null);
  readonly stressUsdtCapital = signal<number>(0);
  readonly stressVesCapital = signal<number>(0);
  readonly stressRefRate = signal<number>(0);
  readonly stressHedgedPct = signal<0 | 50 | 100>(0);

  // ─── MCP Tool: audit_counterparty_exposure ───────────────────────────
  readonly mcpCounterpartyAuditResult = signal<{
    status?: string;
    complianceVerdict?: string;
    uniqueCounterpartiesCount?: number | null;
    counterpartyRiskScore?: number | null;
    flaggedCounterpartiesCount?: number | null;
    isSafeForInstitutionalTrading?: boolean | null;
    unavailableReason?: string;
    recommendations?: string[] | null;
  } | null>(null);
  readonly mcpAuditing = signal<boolean>(false);
  readonly mcpAuditError = signal<string | null>(null);

  // ─── MCP Forensic Dossier, Dispute & Cloud Sync ──────────────────────
  readonly forensicDossierLoading = signal<boolean>(false);
  readonly forensicDossierResult = signal<{
    executiveVerdict?: string;
    tiltDetected?: boolean;
    sacrificedProfitUsdt?: number;
    peakRiskHour?: number | null;
    recommendations?: string[];
  } | null>(null);
  readonly sqliteLedgerReconcile = signal<{
    connected: boolean;
    sqliteOpsCount: number;
    uiOpsCount: number;
    delta: number;
    buyVolumeUsdt: number;
    sellVolumeUsdt: number;
  } | null>(null);
  readonly evidenceSealing = signal<boolean>(false);
  readonly cloudSyncLoading = signal<boolean>(false);
  readonly disputeDraftLoading = signal<boolean>(false);
  readonly disputeDraftResult = signal<{ summary: string; orderId: string } | null>(null);

  // ─── Decision Journal Self-Audit & SQLite/Evidence Vault Integrity ───
  readonly journalSelfAudit = signal<DecisionSelfAudit | null>(null);
  readonly journalAuditLoading = signal<boolean>(false);
  readonly sqliteAudit = signal<{
    connected: boolean;
    operationsCount: number;
    blacklistCount: number;
    recentBankEventsCount: number;
    totalMcpCalls: number;
  } | null>(null);

  firstRender = true;
  dayAppliedFromParam = false;
  dayParamDate = '';

  private readonly restoredUi: StatsUiState | null = sanitizeStatsUi(
    this.storage.get<StatsUiState>(STATS_UI_KEY),
  );

  readonly period = signal<ExtendedPeriodKind>(this.restoredUi?.period ?? 'day');
  readonly pairFilter = signal<'all' | 'USDT' | 'EUR'>(this.restoredUi?.pairFilter ?? 'all');
  readonly bankFilter = signal<string>('');
  readonly workspaceTab = signal<StatsWorkspaceTab>(this.restoredUi?.workspaceTab ?? 'overview');

  /** Calendar Bitácora state (initialized before query-param resolution). */
  readonly calendarYear = signal<number>(new Date().getUTCFullYear());
  readonly calendarMonth = signal<number>(new Date().getUTCMonth() + 1);
  readonly selectedCalendarDay = signal<CalendarDayStat | null>(null);

  /** Compliance statement generation state */
  readonly showComplianceModal = signal<boolean>(false);
  readonly complianceBankAccountId = signal<string>('');
  readonly complianceMeta = signal<ComplianceReportMetadata>({
    ...DEFAULT_COMPLIANCE_META,
    ...(this.storage.get<Partial<ComplianceReportMetadata>>(COMPLIANCE_META_KEY) ?? {}),
  });
  readonly complianceStartDate = signal<string>('');
  readonly complianceEndDate = signal<string>('');

  constructor() {
    const router = inject(Router);
    const url = router.parseUrl(router.url);
    const dayParam = url.queryParams['day'];
    if (dayParam) {
      const parts = dayParam.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10);
        const day = parseInt(parts[2], 10);
        if (!isNaN(year) && !isNaN(month) && !isNaN(day) && month >= 1 && month <= 12) {
          this.calendarYear.set(year);
          this.calendarMonth.set(month);
          this.dayAppliedFromParam = true;
          this.dayParamDate = dayParam;
          this.period.set('calendar');
          this.workspaceTab.set('calendar');
          const match = this.calendarMonthView().days.find((d) => d?.date === dayParam) ?? null;
          if (match) {
            this.selectedCalendarDay.set(match);
          }
        }
      }
    }
    this.syncLiveCapitalToStress();
    void this.refreshJournalAndIntegrity();
  }

  private readonly persistEffect = effect(() => {
    if (this.firstRender) {
      this.firstRender = false;
      return;
    }
    this.storage.set(STATS_UI_KEY, {
      period: this.period(),
      pairFilter: this.pairFilter(),
      workspaceTab: this.workspaceTab(),
    });
  });

  /** Live operation ledger backed reactively by AccountsService.rawOperations(). */
  readonly rawOperations = computed<Operation[]>(() => {
    const raw = this.accountsService.rawOperations();
    return Array.isArray(raw) ? raw : [];
  });

  /** Filtered trading operations (`buy`/`sell` only, respecting pair and optional bank filters). */
  readonly filteredOps = computed<Operation[]>(() => {
    const pair = this.pairFilter();
    const bankId = this.bankFilter();
    return this.rawOperations().filter(
      (o) =>
        (o.type === 'buy' || o.type === 'sell') &&
        (pair === 'all' || o.pair === pair) &&
        (!bankId || o.bankAccountId === bankId),
    );
  });

  readonly hasActiveFilters = computed<boolean>(
    () => this.pairFilter() !== 'all' || this.bankFilter().length > 0,
  );

  /** Operations strictly matching the Compliance Statement Modal filters (pair + bank + date range). */
  readonly complianceFilteredOps = computed<Operation[]>(() => {
    const bankId = this.complianceBankAccountId();
    const start = this.complianceStartDate();
    const end = this.complianceEndDate();
    return this.filteredOps().filter((o) => {
      if (bankId && o.bankAccountId !== bankId) return false;
      const day = o.timestamp.slice(0, 10);
      if (start && day < start) return false;
      if (end && day > end) return false;
      return true;
    });
  });

  /** Live reference VES rate without fabricated constants (returns null when unavailable/expired). */
  readonly liveMarketRate = computed<LiveMarketRateInfo>(() => {
    if (this.cotizaveService && this.cotizaveService.ratesProvenance() !== 'none') {
      const rates = this.cotizaveService.ratesByMarket();
      const keys =
        this.pairFilter() === 'EUR'
          ? ['eur_reference', 'binance', 'parallel', 'oficial']
          : ['binance', 'parallel', 'oficial'];
      for (const k of keys) {
        const entry = rates[k];
        if (!entry) continue;
        const val =
          entry.mid && entry.mid > 0
            ? entry.mid
            : entry.ask && entry.bid
              ? (entry.ask + entry.bid) / 2
              : entry.ask || entry.bid || 0;
        if (val > 0) {
          return { rate: val, source: 'cotizave', label: `CotizaVe (${k})` };
        }
      }
    }

    const hud = this.radarService?.lastHudPayload();
    if (hud?.bestRoute) {
      const rate = hud.bestRoute.buyPrice > 0 ? hud.bestRoute.buyPrice : hud.bestRoute.sellPrice;
      if (rate > 0) {
        return { rate, source: 'radar', label: 'Radar L2' };
      }
    }

    return { rate: null, source: 'none', label: 'Sin tasa en vivo' };
  });

  readonly complianceStatement = computed<ComplianceStatement>(() => {
    const ops = this.filteredOps();
    const accounts = this.accountsService.accounts();
    const counterparties = this.crmService.counterparties();
    return generateComplianceStatement(ops, accounts, counterparties, this.complianceMeta(), {
      startDate: this.complianceStartDate() || undefined,
      endDate: this.complianceEndDate() || undefined,
      bankAccountId: this.complianceBankAccountId() || undefined,
      pair: this.pairFilter(),
    });
  });

  private readonly summary = computed(() => computeStats(this.filteredOps(), 'all'));

  readonly fifoSummary = computed<FifoAccountingSummary>(() =>
    computeFifoAccounting(this.filteredOps()),
  );

  readonly profitFactorLabel = computed<string>(() => {
    const pf = this.fifoSummary().profitFactor;
    return Number.isFinite(pf) ? pf.toFixed(2) : '∞';
  });

  /** Unified lot-by-lot fiscal FIFO table (closed matches + remaining open lots). */
  readonly fifoLedgerRows = computed<FifoLedgerRow[]>(() => {
    const fifo = this.fifoSummary();
    const opById = new Map(this.filteredOps().map((o) => [o.id, o]));
    const closedRows: FifoLedgerRow[] = [...fifo.matches]
      .reverse()
      .slice(0, 40)
      .map((m, i) => {
        const closeOp = opById.get(m.closingOpId);
        return {
          lotId: `FIFO-C${String(fifo.matches.length - i).padStart(3, '0')}`,
          timestamp: closeOp?.timestamp ?? '',
          pair: m.pair,
          volumeUsdt: m.matchedAmount,
          costBasisVes: m.matchedAmount * m.openingPriceVes,
          pnlUsdt: m.grossPnlUsdt,
          pnlVes: m.grossPnlVes,
          receiptReference: closeOp?.receiptReference || closeOp?.id.slice(0, 10) || 'N/D',
          status: 'CERRADO FIFO',
        };
      });

    const openRows: FifoLedgerRow[] = fifo.openLots.map((lot, idx) => {
      const openOp = opById.get(lot.opId);
      return {
        lotId: `LOT-A${String(idx + 1).padStart(3, '0')}`,
        timestamp: lot.timestamp,
        pair: lot.pair,
        volumeUsdt: lot.remainingAmount,
        costBasisVes: lot.remainingAmount * lot.unitPriceVes,
        pnlUsdt: 0,
        pnlVes: 0,
        receiptReference: openOp?.receiptReference || lot.opId.slice(0, 10),
        status: 'ABIERTO',
      };
    });

    return [...openRows, ...closedRows];
  });

  /** Golden Rule discipline evaluated strictly over closed FIFO trade pairs (NOT_ASSESSED when empty). */
  readonly spreadDiscipline = computed<SpreadDisciplineResult>(() => {
    const ops = this.filteredOps();
    const fifo = this.fifoSummary();
    if (fifo.matches.length === 0) {
      return auditTradingDisciplineAndSpreadCompliance([], 0.5);
    }
    const opById = new Map(ops.map((o) => [o.id, o]));
    const forensicOps: ForensicOperationRecord[] = [];
    for (const m of fifo.matches) {
      if (m.openingPriceVes <= 0 || m.closingPriceVes <= 0 || m.matchedAmount <= 0) continue;
      const closeOp = opById.get(m.closingOpId);
      const openOp = opById.get(m.openingOpId);
      const openingNotionalVes = m.matchedAmount * m.openingPriceVes;
      const spreadPct = openingNotionalVes > 0 ? (m.grossPnlVes / openingNotionalVes) * 100 : 0;
      forensicOps.push({
        id: m.closingOpId,
        timestamp: closeOp?.timestamp ?? openOp?.timestamp ?? new Date().toISOString(),
        side: closeOp?.type,
        cryptoAmount: m.matchedAmount,
        fiatAmount: m.matchedAmount * m.closingPriceVes,
        price: m.closingPriceVes,
        netSpreadPct: Number(spreadPct.toFixed(4)),
        errorFree: (closeOp?.errorFree ?? true) && (openOp?.errorFree ?? true),
      });
    }
    return auditTradingDisciplineAndSpreadCompliance(forensicOps, 0.5);
  });

  readonly hourlyRisk = computed(() => {
    const ops = this.filteredOps();
    const events = ops
      .filter((o) => !o.errorFree || o.price <= 0)
      .map((o) => ({
        id: o.id,
        timestamp: o.timestamp,
        severity: !o.errorFree ? 'error' : 'warn',
        action: o.type,
      }));
    return analyzeHourlyRiskDistribution(events);
  });

  /** 24-hour visual heatmap cells derived from `hourlyRisk()` + operation error density. */
  readonly hourlyHeatCells = computed<HourlyHeatCell[]>(() => {
    const counts = new Array<number>(24).fill(0);
    for (const op of this.filteredOps()) {
      if (!op.errorFree || op.price <= 0) {
        const d = new Date(op.timestamp);
        if (!Number.isNaN(d.getTime())) {
          counts[d.getUTCHours()] += 1;
        }
      }
    }
    return counts.map((count, hour) => ({
      hour,
      label: String(hour).padStart(2, '0'),
      count,
      level: count >= 3 ? 'crit' : count >= 1 ? 'warn' : 'ok',
    }));
  });

  /** Ranked real counterparty concentration breakdown from actual ledger operations. */
  readonly counterpartyBreakdown = computed<CounterpartyShareRow[]>(() => {
    const ops = this.filteredOps();
    if (ops.length === 0) return [];
    const cpMap = new Map(this.crmService.counterparties().map((c) => [c.id, c.alias]));
    const agg = new Map<string, { volumeUsdt: number; trades: number }>();
    let totalVol = 0;

    for (const op of ops) {
      const alias =
        (op.counterpartyId ? cpMap.get(op.counterpartyId) : undefined) ||
        op.payerName?.trim() ||
        op.merchantNote?.trim() ||
        'Sin identificar';
      const vol = Number(op.usdtAmount) || 0;
      if (vol <= 0) continue;
      totalVol += vol;
      const cur = agg.get(alias) ?? { volumeUsdt: 0, trades: 0 };
      cur.volumeUsdt += vol;
      cur.trades += 1;
      agg.set(alias, cur);
    }

    return [...agg.entries()]
      .map(([alias, data]) => {
        const sharePct = totalVol > 0 ? Math.round((data.volumeUsdt / totalVol) * 1000) / 10 : 0;
        return {
          alias,
          volumeUsdt: Math.round(data.volumeUsdt * 100) / 100,
          trades: data.trades,
          sharePct,
          exceedsLimit: agg.size > 1 && sharePct > 20,
        };
      })
      .sort((a, b) => b.volumeUsdt - a.volumeUsdt)
      .slice(0, 8);
  });

  readonly complianceTelemetry = computed<ComplianceTelemetrySnapshot>(() => {
    const ops = this.filteredOps();
    const usages = this.accountsService.usages();
    const velocities = this.accountsService.accountVelocities();
    const maxLimitPct = usages.reduce(
      (max, u) => (u.consumedLimitPct > max ? Math.round(u.consumedLimitPct) : max),
      0,
    );
    const maxVelocityPct = velocities.reduce(
      (max, v) => (v.usedPct > max ? Math.round(v.usedPct) : max),
      0,
    );
    const maxBankUsagePct = Math.max(maxLimitPct, maxVelocityPct);

    if (ops.length === 0) {
      return {
        totalOps: 0,
        ocrCount: 0,
        ocrCoveragePct: null,
        errorFreePct: null,
        topCounterpartyAlias: null,
        topCounterpartySharePct: null,
        maxBankUsagePct,
        compositeScore: null,
        verdictLabel: 'SIN DATOS',
      };
    }

    const ocrCount = ops.filter((o) => Boolean(o.receiptReference?.trim())).length;
    const errorFreeCount = ops.filter((o) => o.errorFree).length;
    const ocrCoveragePct = Math.round((ocrCount / ops.length) * 100);
    const errorFreePct = Math.round((errorFreeCount / ops.length) * 100);
    const topCp = this.counterpartyBreakdown()[0] ?? null;

    const disc = this.spreadDiscipline();
    const disciplineScore =
      disc.assessmentStatus === 'ASSESSED' && disc.complianceRatePct !== null
        ? disc.complianceRatePct
        : errorFreePct;
    const compositeScore = Math.round(
      errorFreePct * 0.45 + disciplineScore * 0.35 + ocrCoveragePct * 0.2,
    );

    return {
      totalOps: ops.length,
      ocrCount,
      ocrCoveragePct,
      errorFreePct,
      topCounterpartyAlias: topCp?.alias ?? null,
      topCounterpartySharePct: topCp ? Math.round(topCp.sharePct) : null,
      maxBankUsagePct,
      compositeScore,
      verdictLabel: compositeScore >= 75 ? 'CONFORME' : 'ALERTA',
    };
  });

  readonly bankBreakdown = computed<BankSliceViewModel[]>(() => {
    const ops = this.filteredOps();
    if (ops.length === 0) return [];
    const accountsMap = new Map(this.accountsService.accounts().map((a) => [a.id, a]));
    const groups = new Map<string, { label: string; count: number; volumeUsdt: number }>();

    for (const op of ops) {
      const acc = op.bankAccountId ? accountsMap.get(op.bankAccountId) : undefined;
      const isBcv = op.merchantNote?.startsWith('MESA_BCV:') || op.notes?.includes('MESA_BCV:');
      const key = acc ? acc.id : isBcv ? 'mesa-bcv' : 'unassigned';
      const label = acc ? acc.bankName : isBcv ? 'Mesa BCV' : 'Sin Asignar';
      const prev = groups.get(key) ?? { label, count: 0, volumeUsdt: 0 };
      prev.count += 1;
      prev.volumeUsdt += Number(op.usdtAmount) || 0;
      groups.set(key, prev);
    }

    const total = Array.from(groups.values()).reduce((s, g) => s + g.volumeUsdt, 0);
    const circumference = 2 * Math.PI * 42;
    let offsetAcc = 0;

    return Array.from(groups.entries())
      .map(([key, g]) => ({ key, ...g }))
      .sort((a, b) => b.volumeUsdt - a.volumeUsdt)
      .slice(0, 6)
      .map((g, idx) => {
        const sharePct = total > 0 ? Math.round((g.volumeUsdt / total) * 100) : 0;
        const arcLen = total > 0 ? (g.volumeUsdt / total) * circumference : 0;
        const slice: BankSliceViewModel = {
          key: g.key,
          label: g.label,
          count: g.count,
          volumeUsdt: g.volumeUsdt,
          sharePct,
          color: BANK_PALETTE[idx % BANK_PALETTE.length],
          dashArray: `${arcLen.toFixed(2)} ${circumference.toFixed(2)}`,
          dashOffset: -offsetAcc,
        };
        offsetAcc += arcLen;
        return slice;
      });
  });

  readonly flowSeries = computed<{
    points: FlowPointViewModel[];
    polylinePoints: string;
    areaPath: string;
  }>(() => {
    const source = [...this.summary().daily].reverse().slice(-14);
    if (source.length === 0) {
      return { points: [], polylinePoints: '', areaPath: '' };
    }
    const maxAbsPnl = Math.max(1, ...source.map((r) => Math.abs(r.pnlVes)));
    let running = 0;
    const cumValues = source.map((r) => {
      running += r.pnlVes;
      return running;
    });
    const minCum = Math.min(0, ...cumValues);
    const maxCum = Math.max(1, ...cumValues);
    const rangeCum = Math.max(1, maxCum - minCum);

    const width = 420;
    const height = 140;
    const padX = 18;
    const padY = 16;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;

    const points: FlowPointViewModel[] = source.map((r, i) => {
      const cumPnlVes = cumValues[i];
      const svgX =
        source.length === 1 ? width / 2 : padX + (i / (source.length - 1)) * usableW;
      const svgY = padY + (1 - (cumPnlVes - minCum) / rangeCum) * usableH;
      return {
        period: r.period,
        shortLabel: r.period.slice(5),
        pnlVes: r.pnlVes,
        cumPnlVes,
        volumeUsdt: r.volumeUsdt,
        barHeightPct: Math.max(8, Math.round((Math.abs(r.pnlVes) / maxAbsPnl) * 100)),
        isPositive: r.pnlVes >= 0,
        svgX: Math.round(svgX * 10) / 10,
        svgY: Math.round(svgY * 10) / 10,
      };
    });

    const polylinePoints = points.map((p) => `${p.svgX},${p.svgY}`).join(' ');
    const baseY = height - padY;
    const areaPath =
      points.length > 0
        ? `M ${points[0].svgX},${baseY} L ${points.map((p) => `${p.svgX},${p.svgY}`).join(' L ')} L ${points[points.length - 1].svgX},${baseY} Z`
        : '';

    return { points, polylinePoints, areaPath };
  });

  readonly rows = computed<PeriodStat[]>(() => {
    const s = this.summary();
    if (this.period() === 'day') return s.daily;
    if (this.period() === 'month') return s.monthly;
    return s.quarterly;
  });

  readonly totals = computed(() => {
    const d = this.summary().daily;
    return {
      operations: d.reduce((a, p) => a + p.operations, 0),
      pnlVes: d.reduce((a, p) => a + p.pnlVes, 0),
      volumeUsdt: d.reduce((a, p) => a + p.volumeUsdt, 0),
      fees: d.reduce((a, p) => a + p.fees, 0),
    };
  });

  readonly sessionSummaries = computed<SessionSummary[]>(() => {
    const sessions = this.sessionService.sessions();
    return aggregateSessions(sessions, this.filteredOps());
  });

  readonly recentAuditEvents = computed(() => (this.auditLogger?.events() ?? []).slice(0, 12));

  readonly calendarMonthView = computed<CalendarMonthView>(() => {
    const refRate = this.liveMarketRate().rate ?? 0;
    return buildCalendarMonthView(
      this.filteredOps(),
      this.calendarYear(),
      this.calendarMonth(),
      refRate,
    );
  });

  readonly selectedDayOps = computed<Operation[]>(() => {
    const day = this.selectedCalendarDay();
    if (!day) return [];
    return this.filteredOps().filter((o) => {
      const d = new Date(o.timestamp);
      if (Number.isNaN(d.getTime())) return false;
      const dateStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      return dateStr === day.date;
    });
  });

  prevMonth(): void {
    if (this.calendarMonth() === 1) {
      this.calendarMonth.set(12);
      this.calendarYear.update((y) => y - 1);
    } else {
      this.calendarMonth.update((m) => m - 1);
    }
    this.selectedCalendarDay.set(null);
  }

  nextMonth(): void {
    if (this.calendarMonth() === 12) {
      this.calendarMonth.set(1);
      this.calendarYear.update((y) => y + 1);
    } else {
      this.calendarMonth.update((m) => m + 1);
    }
    this.selectedCalendarDay.set(null);
  }

  selectDay(day: CalendarDayStat | null): void {
    if (!day) return;
    this.selectedCalendarDay.set(day);
  }

  setWorkspaceTab(tab: StatsWorkspaceTab): void {
    this.workspaceTab.set(tab);
    if (tab === 'calendar') {
      this.period.set('calendar');
    } else if (tab === 'session') {
      this.period.set('session');
    } else if (this.period() === 'calendar' || this.period() === 'session') {
      this.period.set('day');
    }
  }

  setPeriod(p: ExtendedPeriodKind): void {
    this.period.set(p);
    if (p === 'calendar') {
      this.workspaceTab.set('calendar');
    } else if (p === 'session') {
      this.workspaceTab.set('session');
    } else {
      this.workspaceTab.set('overview');
    }
  }

  setPairFilter(p: 'all' | 'USDT' | 'EUR'): void {
    this.pairFilter.set(p);
  }

  setBankFilter(bankId: string): void {
    this.bankFilter.set(bankId);
  }

  resetAllFilters(): void {
    this.pairFilter.set('all');
    this.bankFilter.set('');
  }

  setStressHedgedPct(pct: 0 | 50 | 100): void {
    this.stressHedgedPct.set(pct);
    if (this.mcpStressResult() && this.stressRefRate() > 0) {
      void this.runStressTest();
    }
  }

  clearDayFilter(): void {
    this.dayAppliedFromParam = false;
    this.dayParamDate = '';
    this.selectedCalendarDay.set(null);
    this.calendarYear.set(new Date().getUTCFullYear());
    this.calendarMonth.set(new Date().getUTCMonth() + 1);
  }

  formatDuration(ms: number): string {
    return sharedFormatDuration(ms);
  }

  formatRating(stars?: number): string {
    if (!stars || stars <= 0) return '—';
    return '★'.repeat(Math.min(5, Math.max(1, stars)));
  }

  patchComplianceMeta(partial: Partial<ComplianceReportMetadata>): void {
    this.complianceMeta.update((curr) => {
      const next = { ...curr, ...partial };
      this.storage.set(COMPLIANCE_META_KEY, next);
      return next;
    });
  }

  selectComplianceBankAccount(accountId: string): void {
    this.complianceBankAccountId.set(accountId);
    if (!accountId) return;
    const acc = this.accountsService.getAccountById(accountId);
    if (acc) {
      this.patchComplianceMeta({
        targetBank: acc.bankName,
        targetAccountNumber: acc.accountNumberMasked,
      });
    }
  }

  syncLiveCapitalToStress(): void {
    const usages = this.accountsService.usages();
    const totalVes = usages.reduce((sum, u) => sum + Math.max(0, u.currentBalanceVes), 0);
    if (totalVes > 0) {
      this.stressVesCapital.set(Math.round(totalVes * 100) / 100);
    }
    const openUsdt = Math.max(0, this.fifoSummary().openInventoryAmount);
    if (openUsdt > 0) {
      this.stressUsdtCapital.set(Math.round(openUsdt * 100) / 100);
    }
    const liveRate = this.liveMarketRate().rate;
    if (liveRate && liveRate > 0) {
      this.stressRefRate.set(Math.round(liveRate * 100) / 100);
    }
  }

  openComplianceModal(): void {
    this.showComplianceModal.set(true);
  }

  closeComplianceModal(): void {
    this.showComplianceModal.set(false);
  }

  printComplianceReport(): void {
    window.print();
  }

  exportFilteredCsv(): void {
    const ops = this.filteredOps();
    if (ops.length === 0) {
      this.toast?.warn('No hay operaciones en el filtro actual para exportar.');
      return;
    }
    const csv = operationsToCsv(ops, true);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadReport(csv, `p2p-auditoria-fifo-${stamp}.csv`, 'text/csv;charset=utf-8;');
    this.toast?.success('Extracto fiscal FIFO CSV descargado (sanitizado anti-fórmulas).');
  }

  /** Exports strictly the rows matching the Compliance Modal filters (date range + bank + pair). */
  exportComplianceCsv(): void {
    const ops = this.complianceFilteredOps();
    if (ops.length === 0) {
      this.toast?.warn('No hay operaciones dentro del rango/banco seleccionado en el modal.');
      return;
    }
    const csv = operationsToCsv(ops, true);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadReport(csv, `p2p-origen-fondos-${stamp}.csv`, 'text/csv;charset=utf-8;');
    this.toast?.success(
      `CSV de Origen de Fondos descargado (${ops.length} operaciones filtradas).`,
    );
  }

  // ─── Evidence Vault SHA-256 & Cloud Sync ─────────────────────────────
  async sealFifoDossierToVault(kind: 'fifo_export' | 'dossier' = 'fifo_export'): Promise<void> {
    if (typeof this.mcpService.testTool !== 'function') return;
    this.evidenceSealing.set(true);
    try {
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const prefix = kind === 'fifo_export' ? 'cierre_fifo' : 'origen_fondos';
      const filename = `${prefix}_${stamp}_${Date.now().toString(36)}.json`;
      const res = await this.mcpService.testTool(
        'export_evidence_dossier',
        {
          filename,
          kind,
          payload: {
            sealedAt: new Date().toISOString(),
            pairFilter: this.pairFilter(),
            bankFilter: this.bankFilter() || 'ALL',
            complianceMeta: this.complianceMeta(),
            totals: this.totals(),
            fifoSummary: {
              realizedPnlVes: this.fifoSummary().realizedPnlVes,
              realizedPnlUsdt: this.fifoSummary().realizedPnlUsdt,
              openInventoryAmount: this.fifoSummary().openInventoryAmount,
              openInventoryCostBasisVes: this.fifoSummary().openInventoryCostBasisVes,
              openInventoryAvgPriceVes: this.fifoSummary().openInventoryAvgPriceVes,
              openLotsCount: this.fifoSummary().openLots.length,
              closedMatchesCount: this.fifoSummary().matches.length,
              winRatePct: this.fifoSummary().winRatePct,
            },
            telemetry: this.complianceTelemetry(),
          },
        },
        'StatsCompliance',
      );
      const raw = (res.result ?? {}) as Record<string, unknown>;
      const fileInfo =
        raw['file'] && typeof raw['file'] === 'object'
          ? (raw['file'] as Record<string, unknown>)
          : null;
      if (res.success && raw['saved'] === true && raw['simulated'] !== true) {
        const sha =
          typeof fileInfo?.['sha256'] === 'string'
            ? ` · SHA-256 ${String(fileInfo['sha256']).slice(0, 12)}…`
            : '';
        this.toast?.success(`Dossier sellado en Evidence Vault (${filename}${sha}).`);
        await this.mcpService.loadEvidenceVault?.();
      } else {
        this.toast?.error(
          String(raw['reason'] ?? res.error ?? 'Evidence Vault solo disponible en Electron Desktop.'),
        );
      }
    } finally {
      this.evidenceSealing.set(false);
    }
  }

  async backupLedgerToDrive(): Promise<void> {
    if (typeof this.mcpService.testTool !== 'function') return;
    this.cloudSyncLoading.set(true);
    try {
      const payload = JSON.stringify({
        exportedAt: new Date().toISOString(),
        totals: this.totals(),
        fifo: {
          realizedPnlUsdt: this.fifoSummary().realizedPnlUsdt,
          openInventoryAmount: this.fifoSummary().openInventoryAmount,
        },
        operations: this.filteredOps().slice(0, 200),
      });
      const res = await this.mcpService.testTool(
        'gdrive_sync_db_backup',
        {
          backupType: 'audit_snapshot',
          dataPayload: payload,
          encrypt: true,
        },
        'StatsCompliance',
      );
      const raw = (res.result ?? {}) as Record<string, unknown>;
      if (res.success && raw['liveUploaded'] === true) {
        this.toast?.success(String(raw['message'] ?? 'Respaldo cifrado guardado en Google Drive.'));
      } else if (res.success && raw['simulated'] === true) {
        this.toast?.info(
          String(
            raw['message'] ??
              'Snapshot preparado en modo simulación (configura OAuth Google Drive en Centro MCP).',
          ),
        );
      } else {
        this.toast?.error(String(raw['error'] ?? res.error ?? 'No se pudo respaldar en Drive.'));
      }
    } finally {
      this.cloudSyncLoading.set(false);
    }
  }

  async syncLatestTradeToSheets(): Promise<void> {
    if (typeof this.mcpService.testTool !== 'function') return;
    const latest = this.filteredOps()[0];
    if (!latest) {
      this.toast?.warn('No hay operaciones en el filtro para sincronizar en Google Sheets.');
      return;
    }
    this.cloudSyncLoading.set(true);
    try {
      const res = await this.mcpService.testTool(
        'gsheets_sync_trade',
        {
          sheetName: 'Operaciones P2P',
          trade: {
            id: latest.id,
            timestamp: latest.timestamp,
            side: latest.type === 'sell' ? 'SELL' : 'BUY',
            bank: latest.bankAccountId || latest.merchantNote || 'Pago Móvil',
            rate: Math.max(0.01, latest.price),
            vesAmount: Math.max(0.01, latest.vesAmount),
            usdtAmount: Math.max(0.01, latest.usdtAmount),
            counterparty: latest.payerName || latest.merchantNote || 'Contraparte P2P',
            referenceNumber: latest.receiptReference || 'N/A',
            status: 'COMPLETED',
          },
        },
        'StatsCompliance',
      );
      const raw = (res.result ?? {}) as Record<string, unknown>;
      if (res.success && raw['success'] !== false) {
        this.toast?.info(String(raw['message'] ?? `Operación ${latest.id} sincronizada en Sheets.`));
      } else {
        this.toast?.error(
          String(raw['error'] ?? raw['message'] ?? res.error ?? 'Google Sheets no conectado.'),
        );
      }
    } finally {
      this.cloudSyncLoading.set(false);
    }
  }

  // ─── MCP Stress, Counterparty Audit, Forensic & Dispute ──────────────
  async runStressTest(): Promise<void> {
    this.mcpStressError.set(null);
    if (this.stressRefRate() <= 0) {
      const msg = 'Ingresa una tasa de referencia mayor a 0 Bs para simular estrés.';
      this.mcpStressError.set(msg);
      this.toast?.error(msg);
      return;
    }
    this.mcpStressTesting.set(true);
    try {
      const res = await this.mcpService.stressTestPortfolio({
        usdtCapital: this.stressUsdtCapital(),
        vesCapital: this.stressVesCapital(),
        referenceRate: this.stressRefRate(),
        hedgedPct: this.stressHedgedPct(),
        devaluationScenariosPct: [10, 20, 35],
      });
      if (res.success && res.result) {
        this.mcpStressResult.set(
          res.result as NonNullable<ReturnType<typeof this.mcpStressResult>>,
        );
      } else {
        const msg = res.error || 'No se pudo completar el stress test cambiario.';
        this.mcpStressError.set(msg);
        this.toast?.error(msg);
      }
    } catch (err) {
      console.error('[Stats] Error executing stress test:', err);
      const msg = 'Error inesperado al ejecutar stress test cambiario.';
      this.mcpStressError.set(msg);
      this.toast?.error(msg);
    } finally {
      this.mcpStressTesting.set(false);
    }
  }

  async runCounterpartyAudit(): Promise<void> {
    this.mcpAuditError.set(null);
    this.mcpAuditing.set(true);
    try {
      const ops = this.filteredOps();
      const topAlias = this.complianceTelemetry().topCounterpartyAlias ?? undefined;
      const cpMap = new Map(this.crmService.counterparties().map((c) => [c.id, c.alias]));
      const realOperationsPayload = ops
        .map((o) => ({
          counterparty:
            (o.counterpartyId ? cpMap.get(o.counterpartyId) : undefined) ||
            o.payerName?.trim() ||
            o.merchantNote?.trim() ||
            '',
          usdtAmount: Number(o.usdtAmount) || 0,
          disputed: !o.errorFree,
        }))
        .filter((o) => o.counterparty.length > 0 && o.usdtAmount > 0);

      const res = await this.mcpService.auditCounterpartyExposure({
        counterpartyAlias: topAlias,
        historicalTradesCount: ops.length,
        maxConcentrationPct: 20,
        operations: realOperationsPayload.length > 0 ? realOperationsPayload : undefined,
      });

      if (res.success && res.result) {
        this.mcpCounterpartyAuditResult.set(
          res.result as NonNullable<ReturnType<typeof this.mcpCounterpartyAuditResult>>,
        );
      } else {
        const msg = res.error || 'No se pudo auditar exposición de contrapartes.';
        this.mcpAuditError.set(msg);
        this.toast?.error(msg);
      }
    } catch (err) {
      console.error('[Stats] Error auditing counterparties:', err);
      const msg = 'Error inesperado al auditar exposición de contrapartes.';
      this.mcpAuditError.set(msg);
      this.toast?.error(msg);
    } finally {
      this.mcpAuditing.set(false);
    }
  }

  async runForensicAnalytics(): Promise<void> {
    if (typeof this.mcpService.testTool !== 'function') return;
    this.forensicDossierLoading.set(true);
    try {
      const ops = this.filteredOps();
      const fifo = this.fifoSummary();
      const opById = new Map(ops.map((o) => [o.id, o]));
      const sampleEvents = ops
        .filter((o) => !o.errorFree || o.price <= 0)
        .map((o) => ({
          timestamp: o.timestamp,
          severity: !o.errorFree ? 'error' : 'warn',
          action: o.type,
        }));
      const sampleOperations = fifo.matches.slice(-100).map((m) => {
        const closeOp = opById.get(m.closingOpId);
        const openOp = opById.get(m.openingOpId);
        const openingNotionalVes = m.matchedAmount * m.openingPriceVes;
        const spreadPct =
          openingNotionalVes > 0 ? Number(((m.grossPnlVes / openingNotionalVes) * 100).toFixed(4)) : 0;
        return {
          id: m.closingOpId,
          timestamp: closeOp?.timestamp ?? openOp?.timestamp ?? new Date().toISOString(),
          side: closeOp?.type,
          cryptoAmount: m.matchedAmount,
          fiatAmount: m.matchedAmount * m.closingPriceVes,
          price: m.closingPriceVes,
          netSpreadPct: spreadPct,
        };
      });
      const res = await this.mcpService.testTool(
        'audit_and_risk_analytics',
        {
          timeframeDays: 30,
          minSpreadThresholdPct: 0.5,
          focusArea: 'ALL',
          sampleEvents,
          sampleOperations,
        },
        'StatsForensic',
      );
      if (res.success && res.result && typeof res.result === 'object') {
        const raw = res.result as Record<string, unknown>;
        const dossier =
          raw['dossier'] && typeof raw['dossier'] === 'object'
            ? (raw['dossier'] as Record<string, unknown>)
            : raw;
        const disc =
          dossier['disciplineAudit'] && typeof dossier['disciplineAudit'] === 'object'
            ? (dossier['disciplineAudit'] as Record<string, unknown>)
            : dossier['discipline'] && typeof dossier['discipline'] === 'object'
              ? (dossier['discipline'] as Record<string, unknown>)
              : null;
        const riskDist =
          dossier['hourlyRisk'] && typeof dossier['hourlyRisk'] === 'object'
            ? (dossier['hourlyRisk'] as Record<string, unknown>)
            : dossier['riskDistribution'] && typeof dossier['riskDistribution'] === 'object'
              ? (dossier['riskDistribution'] as Record<string, unknown>)
              : null;
        const directives = Array.isArray(dossier['preventiveDirectives'])
          ? (dossier['preventiveDirectives'] as unknown[]).map(String)
          : Array.isArray(dossier['recommendations'])
            ? (dossier['recommendations'] as unknown[]).map(String)
            : [];
        this.forensicDossierResult.set({
          executiveVerdict: String(dossier['executiveVerdict'] ?? 'ANALIZADO'),
          tiltDetected: Boolean(disc?.['tiltDetected'] ?? false),
          sacrificedProfitUsdt: Number(
            disc?.['estimatedSacrificedProfitUsdt'] ?? disc?.['sacrificedProfitUsdt'] ?? 0,
          ),
          peakRiskHour:
            typeof riskDist?.['peakRiskHour'] === 'number' ? riskDist['peakRiskHour'] : null,
          recommendations: directives,
        });
        this.toast?.info('Auditoría forense MCP completada.');
      } else {
        this.toast?.error(res.error ?? 'No se pudo generar el dossier forense.');
      }
    } finally {
      this.forensicDossierLoading.set(false);
    }
  }

  async compileLatestDisputeDossier(): Promise<void> {
    if (typeof this.mcpService.testTool !== 'function') return;
    const targetOp =
      this.filteredOps().find((o) => !o.errorFree) ?? this.filteredOps()[0] ?? null;
    if (!targetOp) {
      this.toast?.warn('Registra al menos una operación para compilar un expediente de disputa.');
      return;
    }
    this.disputeDraftLoading.set(true);
    try {
      const res = await this.mcpService.testTool(
        'compile_dispute_dossier',
        {
          orderId: targetOp.id,
          disputeReason: 'THIRD_PARTY_PAYMENT',
          bankReference: targetOp.receiptReference || undefined,
          amountUsdt: Math.max(0.01, targetOp.usdtAmount),
          amountVes: Math.max(0.01, targetOp.vesAmount),
          counterpartyNick: targetOp.payerName || targetOp.merchantNote || 'Contraparte',
        },
        'StatsCompliance',
      );
      const raw = (res.result ?? {}) as Record<string, unknown>;
      if (res.success) {
        const draftStatus = String(raw['dossierStatus'] ?? raw['verdict'] ?? 'DRAFT_UNVERIFIED');
        const body = String(
          raw['recommendedAppealStatement'] ??
            raw['executiveSummary'] ??
            raw['dossierMarkdown'] ??
            raw['summary'] ??
            'Borrador de expediente de disputa compilado (revisar evidencias bancarias).',
        );
        this.disputeDraftResult.set({
          orderId: `${targetOp.id} · ${draftStatus}`,
          summary: body,
        });
        this.toast?.info(`Borrador de disputa preparado para orden ${targetOp.id} (${draftStatus}).`);
      } else {
        this.toast?.error(res.error ?? 'Error al compilar expediente de disputa.');
      }
    } finally {
      this.disputeDraftLoading.set(false);
    }
  }

  async refreshJournalAndIntegrity(): Promise<void> {
    this.journalAuditLoading.set(true);
    try {
      const tasks: Promise<unknown>[] = [];
      if (this.journalService?.getSelfAudit) {
        tasks.push(
          this.journalService
            .getSelfAudit()
            .then((audit) => this.journalSelfAudit.set(audit))
            .catch(() => undefined),
        );
      }
      if (typeof this.mcpService.testTool === 'function') {
        tasks.push(
          this.mcpService
            .testTool('sqlite_audit_summary', {}, 'StatsAudit')
            .then((res) => {
              if (!res.success || !res.result || typeof res.result !== 'object') {
                this.sqliteAudit.set(null);
                return;
              }
              const raw = res.result as Record<string, unknown>;
              const isConnected = raw['connected'] === true && raw['simulated'] !== true;
              if (!isConnected) {
                this.sqliteAudit.set(null);
                return;
              }
              const telemetry =
                raw['mcpTelemetry'] && typeof raw['mcpTelemetry'] === 'object'
                  ? (raw['mcpTelemetry'] as Record<string, unknown>)
                  : null;
              this.sqliteAudit.set({
                connected: true,
                operationsCount: Number(raw['operationsCount'] ?? 0),
                blacklistCount: Number(raw['blacklistCount'] ?? 0),
                recentBankEventsCount: Number(raw['recentBankEventsCount'] ?? 0),
                totalMcpCalls: Number(telemetry?.['totalCalls'] ?? 0),
              });
            })
            .catch(() => {
              this.sqliteAudit.set(null);
            }),
        );
        tasks.push(
          this.mcpService
            .testTool('sqlite_query_ledger', { limit: 100, sideFilter: 'ALL' }, 'StatsAudit')
            .then((res) => {
              if (!res.success || !res.result || typeof res.result !== 'object') {
                this.sqliteLedgerReconcile.set(null);
                return;
              }
              const raw = res.result as Record<string, unknown>;
              if (raw['connected'] === true && raw['simulated'] !== true) {
                const sum =
                  raw['summary'] && typeof raw['summary'] === 'object'
                    ? (raw['summary'] as Record<string, unknown>)
                    : null;
                const sqliteCount = Number(raw['totalReturned'] ?? 0);
                const uiCount = this.rawOperations().length;
                this.sqliteLedgerReconcile.set({
                  connected: true,
                  sqliteOpsCount: sqliteCount,
                  uiOpsCount: uiCount,
                  delta: sqliteCount - uiCount,
                  buyVolumeUsdt: Number(sum?.['buyVolumeUsdt'] ?? 0),
                  sellVolumeUsdt: Number(sum?.['sellVolumeUsdt'] ?? 0),
                });
              } else {
                this.sqliteLedgerReconcile.set(null);
              }
            })
            .catch(() => {
              this.sqliteLedgerReconcile.set(null);
            }),
        );
      }
      if (typeof this.mcpService.loadEvidenceVault === 'function') {
        tasks.push(this.mcpService.loadEvidenceVault().catch(() => undefined));
      }
      await Promise.allSettled(tasks);
    } finally {
      this.journalAuditLoading.set(false);
    }
  }

  readonly fmtVes = fmtVes;
  readonly fmtUsd = fmtUsd;
  readonly fmtNum = (v: number): string => v.toLocaleString('es-VE', { maximumFractionDigits: 2 });
}
