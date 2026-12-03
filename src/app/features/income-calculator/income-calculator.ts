import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import {
  DEFAULT_DAYS_PER_YEAR,
  MAKER_FEE_RATES,
  OPS_KEY,
  VENEZUELAN_BANK_FEES,
  auditOperatorPerformance,
  buildTeamAllocationPlan,
  capitalFromDailyIncome,
  clampMoney as sharedClampMoney,
  computeArbitrageCycle,
  computeDashboard,
  computeDynamicOrderLimits,
  computeFifoAccounting,
  evaluateGoldenSpread,
  planReverseGoal,
  projectVelocityEarnings,
  resolveRoleOrientedBookPrices,
  simulateCompoundGrowth,
  solveTargetSellPriceForNetRoi,
  toBs,
  type ArbitrageCycleResult,
  type BankCode,
  type CompoundSimulationResult,
  type GoldenSpreadCheck,
  type MakerMerchantLevel,
  type Operation,
  type OperatorAuditResult,
  type OperatorProfile,
  type OrderbookVwapResult,
  type P2PRole,
  type ReverseGoalResult,
  type TeamAllocationPlan,
} from '@p2p/core';
import { FORMAT_PIPES } from '../../core/format';
import { BinanceP2pService } from '../../core/binance-p2p.service';
import { BinanceAccountProfileService } from '../../core/binance-account-profile.service';
import { AccountsService } from '../../core/accounts.service';
import { ToastService } from '../../core/toast.service';
import { StorageService } from '../../core/storage';
import { McpService } from '../../core/mcp.service';
import { Finance360Service } from '../../core/finance-360.service';
import { AdComposerService } from '../../core/ad-composer.service';
import { TradeTimerService } from '../../core/trade-timer.service';
import { CotizaveService } from '../../core/cotizave.service';
import { MarketHistoryService } from '../../core/market-history.service';
import { RisksService } from '../../core/rules';
import { SpreadQualityService } from '../../core/spread-quality.service';
import {
  computeTriMonetaryAmount,
  generateFinanceId,
  todayVetIso,
} from '../../core/models/finance-360.models';
import {
  ReversePlannerTabComponent,
  type ClassicTableRowView,
  type ReverseScenarioItemView,
  type ReverseSolverSummaryView,
} from './components/reverse-planner-tab.component';
import {
  TeamDeskTabComponent,
  type OperatorSettlementItemView,
} from './components/team-desk-tab.component';
import {
  McpRiskSuiteTabComponent,
  type CompoundBridgePreview,
  type NormalizedDeltaHedgeView,
  type NormalizedOrderbookPressureView,
  type NormalizedRebalanceAllocationView,
  type NormalizedRebalanceView,
  type NormalizedTradeImpactView,
} from './components/mcp-risk-suite-tab.component';

export type CalcViewMode = 'cycle' | 'reverse' | 'compound' | 'team' | 'classic' | 'mcp-portfolio';

const CALC_UI_KEY = 'p2p.income-calculator.ui';
export const ACTIVE_DAILY_GOAL_KEY = 'p2p.active-daily-goal';
const DAILY_TARGET_LEGACY_KEY = 'p2p.daily-target';
const OPERATOR_SETTLEMENTS_KEY = 'p2p.income-calculator.operator-settlements';

const CALC_MODES: readonly CalcViewMode[] = [
  'cycle',
  'reverse',
  'compound',
  'team',
  'classic',
  'mcp-portfolio',
];

const REINVEST_RATES: readonly number[] = [100, 70, 50, 30, 0];
const VELOCITY_CYCLE_STEPS: readonly number[] = [1, 2, 3, 4, 5, 10];

export interface ActiveDailyGoalState {
  targetGoalUsd: number;
  availableCapitalUsdt: number;
  desiredCyclesPerDay: number;
  requiredSellPriceVes: number;
  requiredNetRoiPct: number;
  updatedAt: string;
}

export type OperatorSettlementRecord = OperatorSettlementItemView;

export interface EnhancedVelocityRow {
  cyclesPerDay: number;
  label: string;
  linearDailyUsd: number;
  linearDailyVes: number;
  compoundDailyUsd: number;
  compoundRoiDayPct: number;
  weeklyGainUsd: number;
  monthlyGainUsd: number;
  dailyBankVolumeVes: number;
  bankQuotaUsagePct: number;
  quotaStatus: 'SAFE' | 'WARNING' | 'EXCEEDED';
}

export type ReverseScenarioRow = ReverseScenarioItemView;

export interface WaterfallStageView {
  key: string;
  label: string;
  sublabel: string;
  valueLabel: string;
  heightPct: number;
  offsetPct: number;
  tone: 'base' | 'cost' | 'breakeven' | 'profit' | 'loss';
}

export interface DevalCurvePoint {
  devalPct: number;
  label: string;
  realNetUsdt: number;
  erosionUsdt: number;
  barPct: number;
}

interface CalcUiState {
  activeMode: CalcViewMode;
  compoundReinvestmentRate: number;
  merchantLevel?: MakerMerchantLevel;
  devaluationSlippagePct?: number;
  holdHoursInVes?: number;
  igtfEnabled?: boolean;
  networkFeeEnabled?: boolean;
  networkFeeUsdt?: number;
  interbankSenderOnly?: boolean;
  teamDeskCapital?: number;
  teamExpectedSpreadPct?: number;
  leaderDailyCycles?: number;
  teamOperators?: OperatorProfile[];
}

function sanitizeCalcUi(raw: CalcUiState | null): CalcUiState | null {
  if (!raw) return null;
  const activeMode = CALC_MODES.includes(raw.activeMode) ? raw.activeMode : 'cycle';
  const compoundReinvestmentRate = REINVEST_RATES.includes(raw.compoundReinvestmentRate)
    ? raw.compoundReinvestmentRate
    : 50;
  return {
    activeMode,
    compoundReinvestmentRate,
    merchantLevel: raw.merchantLevel,
    devaluationSlippagePct:
      typeof raw.devaluationSlippagePct === 'number' && Number.isFinite(raw.devaluationSlippagePct)
        ? Math.max(0, Math.min(20, raw.devaluationSlippagePct))
        : 0.5,
    holdHoursInVes:
      typeof raw.holdHoursInVes === 'number' && Number.isFinite(raw.holdHoursInVes)
        ? Math.max(0, Math.min(72, raw.holdHoursInVes))
        : 2,
    igtfEnabled: raw.igtfEnabled === true,
    networkFeeEnabled: raw.networkFeeEnabled !== false,
    networkFeeUsdt:
      typeof raw.networkFeeUsdt === 'number' && Number.isFinite(raw.networkFeeUsdt)
        ? Math.max(0, Math.min(50, raw.networkFeeUsdt))
        : 1,
    interbankSenderOnly: raw.interbankSenderOnly !== false,
    teamDeskCapital:
      typeof raw.teamDeskCapital === 'number' && Number.isFinite(raw.teamDeskCapital)
        ? Math.max(0, raw.teamDeskCapital)
        : 10000,
    teamExpectedSpreadPct:
      typeof raw.teamExpectedSpreadPct === 'number' && Number.isFinite(raw.teamExpectedSpreadPct)
        ? Math.max(0.1, raw.teamExpectedSpreadPct)
        : 0.9,
    leaderDailyCycles:
      typeof raw.leaderDailyCycles === 'number' && Number.isFinite(raw.leaderDailyCycles)
        ? Math.max(0, raw.leaderDailyCycles)
        : 2.0,
    teamOperators:
      Array.isArray(raw.teamOperators) && raw.teamOperators.length > 0
        ? raw.teamOperators
        : undefined,
  };
}

/**
 * Institutional P2P Pricing, VWAP & Sizing Hub (`/income`).
 * 4-Theme Spatial Liquid Glass architecture with deferred sub-tabs and fail-closed MCP contracts.
 */
@Component({
  selector: 'app-income-calculator',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    ...FORMAT_PIPES,
    ReversePlannerTabComponent,
    TeamDeskTabComponent,
    McpRiskSuiteTabComponent,
  ],
  templateUrl: './income-calculator.html',
  styleUrl: './income-calculator.scss',
})
export class IncomeCalculator implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  readonly binance = inject(BinanceP2pService);
  private readonly binanceProfile = inject(BinanceAccountProfileService, { optional: true });
  readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  private readonly storage = inject(StorageService);
  readonly mcpService = inject(McpService);
  readonly finance360 = inject(Finance360Service);
  readonly adComposer = inject(AdComposerService);
  private readonly tradeTimer = inject(TradeTimerService);
  readonly cotizave = inject(CotizaveService);
  readonly marketHistory = inject(MarketHistoryService);
  private readonly riskRules = inject(RisksService, { optional: true });
  private readonly spreadQuality = inject(SpreadQualityService, { optional: true });

  private readonly restoredUi: CalcUiState | null = sanitizeCalcUi(
    this.storage.get<CalcUiState>(CALC_UI_KEY),
  );

  // ─── Reactive Ledger Tick (replaces stale synchronous storage reads inside computed) ───
  private readonly ledgerVersion = signal<number>(0);
  private ledgerRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private readonly onStorageOrFocus = (): void => {
    this.ledgerVersion.update((v) => v + 1);
  };

  readonly activeMode = signal<CalcViewMode>(this.restoredUi?.activeMode ?? 'cycle');
  readonly activePair = signal<'USDT' | 'EUR'>('USDT');
  readonly syncingLive = signal<boolean>(false);
  readonly autoSyncLiveOrderbook = signal<boolean>(true);
  readonly marketPriceSource = signal<string>('Sin cotización en vivo');

  // ─── Global Merchant VIP Level (hydrated from BinanceAccountProfileService) ───
  readonly merchantLevel = signal<MakerMerchantLevel>(
    this.binanceProfile?.merchantLevel() ?? this.restoredUi?.merchantLevel ?? 'STANDARD',
  );

  readonly makerFeeRate = computed<number>(
    () => MAKER_FEE_RATES[this.merchantLevel()] ?? MAKER_FEE_RATES.STANDARD,
  );
  readonly makerFeePct = computed<number>(() => Number((this.makerFeeRate() * 100).toFixed(3)));

  // ─── Tab 1: Cycle & VWAP Parameters ───
  readonly capitalUsdt = signal<number>(2500);
  readonly buyPrice = signal<number>(0);
  readonly sellPrice = signal<number>(0);
  readonly buyRole = signal<P2PRole>('MAKER');
  readonly sellRole = signal<P2PRole>('MAKER');
  readonly sourceBank = signal<BankCode>('BANESCO');
  readonly targetBank = signal<BankCode>('BANESCO');
  readonly isInterbank = signal<boolean>(false);
  readonly interbankSenderOnly = signal<boolean>(this.restoredUi?.interbankSenderOnly ?? true);
  readonly igtfEnabled = signal<boolean>(this.restoredUi?.igtfEnabled ?? false);
  readonly networkFeeEnabled = signal<boolean>(this.restoredUi?.networkFeeEnabled ?? false);
  readonly networkFeeUsdt = signal<number>(this.restoredUi?.networkFeeUsdt ?? 1.0);
  readonly extraFixedFeeVes = signal<number>(0);

  // ─── VES Hold Devaluation Stress (now wired into core cycle math!) ───
  readonly devaluationSlippagePct = signal<number>(
    this.restoredUi?.devaluationSlippagePct ?? 0.5,
  );
  readonly holdHoursInVes = signal<number>(this.restoredUi?.holdHoursInVes ?? 2);

  readonly bankCodes: readonly BankCode[] = Object.keys(VENEZUELAN_BANK_FEES) as BankCode[];
  readonly bankFeeMap = VENEZUELAN_BANK_FEES;

  // ─── Tab 2: Reverse 360° & Classic APR Benchmark ───
  private readonly savedDailyGoal = this.storage.get<ActiveDailyGoalState>(ACTIVE_DAILY_GOAL_KEY);
  readonly activeDailyGoal = signal<ActiveDailyGoalState | null>(this.savedDailyGoal);
  readonly targetGoalUsd = signal<number>(this.savedDailyGoal?.targetGoalUsd ?? 200);
  readonly availableCapitalGoal = signal<number>(
    this.savedDailyGoal?.availableCapitalUsdt ?? 2500,
  );
  readonly desiredCyclesPerDay = signal<number>(this.savedDailyGoal?.desiredCyclesPerDay ?? 4);
  readonly operationalShiftHours = signal<number>(8);

  // Classic APR Benchmark (preserves public API + unit test contract)
  readonly targetUsd = signal<number>(20);
  readonly aprPct = signal<number>(10);
  readonly daysPerYear = signal<number>(DEFAULT_DAYS_PER_YEAR);
  readonly rate = signal<number>(0);
  readonly bands = [10, 20, 30, 50, 80, 120] as const;
  private readonly classicTargets = [15, 20, 35, 50, 100] as const;

  readonly result = computed(() => {
    const t = this.clampMoney(this.targetUsd());
    const a = this.clampMoney(this.aprPct());
    const d = Math.max(1, Math.round(this.clampMoney(this.daysPerYear())));
    if (t <= 0 || a <= 0) return null;
    return capitalFromDailyIncome(t, a / 100, d);
  });

  readonly annual = computed<number>(() => this.result()?.annual ?? 0);
  readonly capital = computed<number>(() => this.result()?.capital ?? 0);
  readonly capitalBs = computed<number>(() => {
    const cap = this.capital();
    const r = this.clampMoney(this.rate());
    return cap > 0 && r > 0 ? toBs(cap, r) : 0;
  });

  readonly table = computed<ClassicTableRowView[]>(() => {
    const d = Math.max(1, Math.round(this.clampMoney(this.daysPerYear())));
    return this.classicTargets.map((target) => ({
      target,
      cells: this.bands.map((apr) => {
        const res = capitalFromDailyIncome(target, apr / 100, d);
        return res.capital;
      }),
    }));
  });

  // ─── Compound Preview Inputs (powers /growth-projector Bridge Card) ───
  readonly compoundInitialCapital = signal<number>(2500);
  readonly compoundNetMarginPct = signal<number>(1.2);
  readonly compoundCyclesPerDay = signal<number>(2);
  readonly compoundOperationalDays = signal<number>(30);
  readonly compoundReinvestmentRate = signal<number>(
    this.restoredUi?.compoundReinvestmentRate ?? 100,
  );
  readonly compoundReferenceRate = signal<number>(0);

  // ─── Tab 3: Team Desk & Real Operator Audits ───
  readonly teamDeskCapital = signal<number>(this.restoredUi?.teamDeskCapital ?? 10000);
  readonly teamReferenceRate = signal<number>(0);
  readonly teamExpectedSpreadPct = signal<number>(this.restoredUi?.teamExpectedSpreadPct ?? 0.9);
  readonly leaderDailyCycles = signal<number>(this.restoredUi?.leaderDailyCycles ?? 2.0);
  readonly teamOperators = signal<OperatorProfile[]>(
    this.restoredUi?.teamOperators ?? [
      {
        id: 'op-william',
        name: 'Operador 1 (Principal)',
        assignedCapitalUsdt: 5000,
        commissionSplitPct: 30,
        targetDailyCycles: 2.5,
        active: true,
      },
      {
        id: 'op-secondary',
        name: 'Cajero 2 (Banesco / Mercantil)',
        assignedCapitalUsdt: 3000,
        commissionSplitPct: 25,
        targetDailyCycles: 2.0,
        active: true,
      },
    ],
  );
  readonly operatorSettlements = signal<OperatorSettlementRecord[]>(
    this.storage.get<OperatorSettlementRecord[]>(OPERATOR_SETTLEMENTS_KEY) ?? [],
  );

  // ─── Tab 4: MCP Risk & Liquidity Suite (Strictly Typed & Fail-Closed) ───
  readonly mcpIncomeLoading = signal<boolean>(false);
  readonly rebalanceCapitalUsdt = signal<number>(10000);
  readonly rebalanceRiskMode = signal<'CONSERVATIVE' | 'AGGRESSIVE' | 'BALANCED'>('BALANCED');
  readonly impactTradeSizeUsdt = signal<number>(2500);
  readonly impactCurrentExposureUsdt = signal<number>(3700);
  readonly impactExposureLimitUsdt = signal<number>(10000);
  readonly hedgeRatioPct = signal<number>(50);

  readonly mcpTradeImpactResult = signal<NormalizedTradeImpactView | null>(null);
  readonly mcpRebalanceResult = signal<NormalizedRebalanceView | null>(null);
  readonly mcpOrderbookPressure = signal<NormalizedOrderbookPressureView | null>(null);
  readonly mcpDeltaHedgeResult = signal<NormalizedDeltaHedgeView | null>(null);
  readonly mcpRunwayResult = signal<{
    operationalDays: number;
    projectedFinalCapitalUsdt: number | null;
    totalNetProfitUsdt: number | null;
    hasReachedBankingWall: boolean;
    bankingWallMessage: string | null;
  } | null>(null);
  readonly mcpTradeRiskVerdict = signal<{
    approved: boolean | null;
    score: number | null;
    reason: string;
  } | null>(null);

  // ─── Role-Accurate L2 Orderbook VWAP Computation ───
  readonly roleBookPrices = computed(() => {
    const depth = this.binance.marketDepth();
    if (!depth || depth.bestBuyPrice <= 0 || depth.bestSellPrice <= 0) return null;
    return resolveRoleOrientedBookPrices(
      depth,
      this.buyRole(),
      this.sellRole(),
      Math.max(1, this.clampMoney(this.capitalUsdt())),
    );
  });

  readonly activeBuyVwap = computed<OrderbookVwapResult | null>(
    () => this.roleBookPrices()?.buyVwap ?? null,
  );
  readonly activeSellVwap = computed<OrderbookVwapResult | null>(
    () => this.roleBookPrices()?.sellVwap ?? null,
  );

  readonly measuredVwapSlippagePct = computed<number | null>(() => {
    const rb = this.roleBookPrices();
    if (!rb) return null;
    const total = rb.buyVwap.slippagePct + rb.sellVwap.slippagePct;
    return Number(total.toFixed(3));
  });

  readonly isLivePricesSynced = computed<boolean>(() => {
    const rb = this.roleBookPrices();
    if (!rb) return false;
    return (
      Math.abs(this.buyPrice() - rb.buyPrice) < 0.02 &&
      Math.abs(this.sellPrice() - rb.sellPrice) < 0.02
    );
  });

  readonly effectiveReferenceRateVes = computed<number>(() => {
    if (this.sellPrice() > 0) return this.sellPrice();
    if (this.buyPrice() > 0) return this.buyPrice();
    const rb = this.roleBookPrices();
    if (rb && rb.askTop > 0) return rb.askTop;
    const par = this.finance360.currentParallelRate();
    if (par > 0) return par;
    const rates = this.cotizave.ratesByMarket();
    const cRate = rates['binance']?.ask ?? rates['parallel']?.mid ?? rates['oficial']?.mid ?? 0;
    return cRate > 0 ? cRate : 0;
  });

  // ─── Reactive Ledger Telemetry & Daily Goal Progress ───
  readonly reactiveOperations = computed<Operation[]>(() => {
    this.ledgerVersion(); // subscribe to tick
    return this.storage.get<Operation[]>(OPS_KEY) ?? [];
  });

  readonly treasuryTelemetry = computed(() => {
    const ops = this.reactiveOperations();
    const fifo = computeFifoAccounting(ops);
    const summary = this.accounts.treasurySummary();
    const totalDailyLimitVes = summary.accountsUsage.reduce(
      (s, u) => s + (u.account.dailyLimitVes || 0),
      0,
    );
    const remainingDailyLimitVes = summary.accountsUsage.reduce(
      (s, u) => s + (u.remainingLimitVes || 0),
      0,
    );
    return {
      openFifoUsdt: Number(fifo.openInventoryAmount.toFixed(2)),
      openFifoAvgVes: Number(fifo.openInventoryAvgPriceVes.toFixed(2)),
      realizedProfitVes: Number(fifo.realizedPnlVes.toFixed(2)),
      totalBalanceVes: summary.totalBalanceVes,
      totalDailyLimitVes,
      remainingDailyLimitVes,
      accountsUsage: summary.accountsUsage,
    };
  });

  readonly liveDailyGoalTracker = computed(() => {
    const ops = this.reactiveOperations();
    const refRate = this.effectiveReferenceRateVes();
    const dash = computeDashboard(ops);
    const goal = this.activeDailyGoal();
    const targetUsd = goal?.targetGoalUsd ?? this.clampMoney(this.targetGoalUsd());
    const earnedUsd =
      dash.today.pnlUsdt !== 0
        ? Number(dash.today.pnlUsdt.toFixed(2))
        : refRate > 0
          ? Number((dash.today.pnlVes / refRate).toFixed(2))
          : 0;
    const pct = targetUsd > 0 ? Math.min(100, Math.max(0, (earnedUsd / targetUsd) * 100)) : 0;
    const remainingUsd = Math.max(0, Number((targetUsd - earnedUsd).toFixed(2)));
    const perCycleUsd = this.cycleResult()?.netGainUsd ?? 0;
    const remainingCycles =
      perCycleUsd > 0 ? Math.ceil(remainingUsd / perCycleUsd) : 0;
    return {
      targetUsd,
      earnedUsd,
      pct: Number(pct.toFixed(1)),
      remainingUsd,
      remainingCycles,
      todayOpsCount: dash.today.operations,
    };
  });

  // ─── Core Arbitrage Cycle (Exact Multiplicative Cascade) ───
  readonly activeIgtfFraction = computed<number>(() => (this.igtfEnabled() ? 0.03 : 0));
  readonly activeNetworkFeeUsdt = computed<number>(() =>
    this.networkFeeEnabled() ? this.clampMoney(this.networkFeeUsdt()) : 0,
  );

  readonly cycleResult = computed<ArbitrageCycleResult | null>(() => {
    const cap = this.clampMoney(this.capitalUsdt());
    const buy = this.clampMoney(this.buyPrice());
    const sell = this.clampMoney(this.sellPrice());
    if (cap <= 0 || buy <= 0 || sell <= 0) return null;
    try {
      return computeArbitrageCycle({
        capitalUsdt: cap,
        buyPrice: buy,
        sellPrice: sell,
        buyRole: this.buyRole(),
        sellRole: this.sellRole(),
        sourceBank: this.sourceBank(),
        targetBank: this.targetBank(),
        isInterbank: this.isInterbank(),
        makerFeeRate: this.makerFeeRate(),
        interbankSenderOnly: this.interbankSenderOnly(),
        igtfPct: this.activeIgtfFraction(),
        networkFeeUsdt: this.activeNetworkFeeUsdt(),
        extraFixedFeeVes: this.clampMoney(this.extraFixedFeeVes()),
        holdHoursInVes: this.clampMoney(this.holdHoursInVes()),
        dailyDevaluationPct: this.clampMoney(this.devaluationSlippagePct()),
      });
    } catch {
      return null;
    }
  });

  readonly targetSolveSnapshot = computed(() => {
    const cap = this.clampMoney(this.capitalUsdt());
    const buy = this.clampMoney(this.buyPrice());
    if (cap <= 0 || buy <= 0) return null;
    return solveTargetSellPriceForNetRoi({
      capitalUsdt: cap,
      buyPrice: buy,
      buyRole: this.buyRole(),
      sellRole: this.sellRole(),
      sourceBank: this.sourceBank(),
      targetBank: this.targetBank(),
      isInterbank: this.isInterbank(),
      makerFeeRate: this.makerFeeRate(),
      interbankSenderOnly: this.interbankSenderOnly(),
      igtfPct: this.activeIgtfFraction(),
      networkFeeUsdt: this.activeNetworkFeeUsdt(),
      extraFixedFeeVes: this.clampMoney(this.extraFixedFeeVes()),
      targetNetRoiPct: Math.max(0.5, this.riskRules?.config().minSpreadPct ?? 1.2),
    });
  });

  readonly cycleBreakEvenSellPrice = computed<number>(() => {
    const be = this.cycleResult()?.breakEvenSellPrice ?? this.targetSolveSnapshot()?.breakEvenSellPrice ?? 0;
    return Number(be.toFixed(2));
  });

  readonly goldenSpreadCheck = computed<GoldenSpreadCheck | null>(() => {
    const c = this.cycleResult();
    if (!c) return null;
    return evaluateGoldenSpread(c.roiCyclePct);
  });

  // ─── Institutional Risk & SQS Verdict (RiskRulesService + SpreadQualityService) ───
  readonly sqs4hSnapshot = computed(
    () => this.spreadQuality?.currentMarketQuality(this.buyRole(), this.sellRole())() ?? null,
  );

  readonly institutionalVerdict = computed<{
    label: string;
    tone: 'emerald' | 'amber' | 'danger';
    detail: string;
    capacityPct: number;
  }>(() => {
    const c = this.cycleResult();
    const rulesCfg = this.riskRules?.config();
    const tel = this.treasuryTelemetry();
    const capacityPct =
      tel.totalDailyLimitVes > 0
        ? Math.min(
            100,
            Math.round(((tel.totalDailyLimitVes - tel.remainingDailyLimitVes) / tel.totalDailyLimitVes) * 100),
          )
        : 0;

    if (!c) {
      return {
        label: 'SIN PRECIOS',
        tone: 'amber',
        detail: 'Sincroniza Binance L2 o ingresa precios de ciclo',
        capacityPct,
      };
    }

    if (rulesCfg?.apiStatus === 'down') {
      return {
        label: 'PAUSA KILLSWITCH',
        tone: 'danger',
        detail: 'Reglas de Riesgo en modo pausa',
        capacityPct,
      };
    }

    const minSpreadPct = rulesCfg?.minSpreadPct ?? 0.6;
    if (c.roiCyclePct <= 0 || c.realNetGainUsdt !== undefined && c.realNetGainUsdt <= 0) {
      return {
        label: 'INVIABLE',
        tone: 'danger',
        detail: 'Comisiones o erosión VES absorben el margen',
        capacityPct,
      };
    }
    if (c.roiCyclePct < minSpreadPct) {
      return {
        label: 'CAUTELA',
        tone: 'amber',
        detail: `Spread ${c.roiCyclePct.toFixed(2)}% < mínimo RiskRules (${minSpreadPct}%)`,
        capacityPct,
      };
    }
    if (capacityPct >= 85) {
      return {
        label: 'CUPO CRÍTICO',
        tone: 'amber',
        detail: `Capacidad bancaria al ${capacityPct}%`,
        capacityPct,
      };
    }
    return {
      label: 'APROBADO',
      tone: 'emerald',
      detail: `RiskRules OK · Capacidad ${capacityPct}%`,
      capacityPct,
    };
  });

  // ─── Stepped Cost Waterfall Chart Data (Matches Hero Mockup 1) ───
  readonly costWaterfallStages = computed<WaterfallStageView[]>(() => {
    const c = this.cycleResult();
    const buy = this.buyPrice();
    if (!c || buy <= 0) return [];
    const sell = this.sellPrice();
    const binancePct = c.capitalUsdt > 0 ? (c.binanceFeeUsdt / c.capitalUsdt) * 100 : 0;
    const bankPct = c.capitalVesInvested > 0 ? (c.bankFeesVes / c.capitalVesInvested) * 100 : 0;
    const igtfPct = c.capitalVesInvested > 0 ? ((c.igtfFeeVes ?? 0) / c.capitalVesInvested) * 100 : 0;
    const netFeePct =
      c.capitalVesInvested > 0
        ? (((c.networkFeeVes ?? 0) + (c.extraFixedFeeVes ?? 0)) / c.capitalVesInvested) * 100
        : 0;
    const be = this.cycleBreakEvenSellPrice();
    const netRoi = c.roiCyclePct;

    const stages: WaterfallStageView[] = [
      {
        key: 'base',
        label: 'Compra Base',
        sublabel: `${buy.toFixed(2)} Bs`,
        valueLabel: `${buy.toFixed(2)} Bs`,
        heightPct: 78,
        offsetPct: 0,
        tone: 'base',
      },
      {
        key: 'binance',
        label: 'Fee Binance',
        sublabel: `${this.buyRole()}/${this.sellRole()}`,
        valueLabel: `-${binancePct.toFixed(2)}%`,
        heightPct: Math.max(10, Math.min(34, binancePct * 24)),
        offsetPct: 54,
        tone: 'cost',
      },
      {
        key: 'bank',
        label: this.isInterbank() ? 'Pago Móvil' : 'Mismo Banco',
        sublabel: this.sourceBank(),
        valueLabel: `-${bankPct.toFixed(2)}%`,
        heightPct: Math.max(8, Math.min(34, bankPct * 24)),
        offsetPct: 44,
        tone: 'cost',
      },
    ];

    if (igtfPct > 0 || netFeePct > 0) {
      const combined = igtfPct + netFeePct;
      stages.push({
        key: 'extra',
        label: igtfPct > 0 ? 'IGTF + Red' : 'Red / Fijo',
        sublabel: this.networkFeeEnabled() ? `TRC20 $${this.activeNetworkFeeUsdt()}` : 'Fijo',
        valueLabel: `-${combined.toFixed(2)}%`,
        heightPct: Math.max(10, Math.min(38, combined * 14)),
        offsetPct: 34,
        tone: 'cost',
      });
    }

    stages.push(
      {
        key: 'breakeven',
        label: 'Break-Even',
        sublabel: 'Piso Exacto',
        valueLabel: `${be.toFixed(2)} Bs`,
        heightPct: 52,
        offsetPct: 0,
        tone: 'breakeven',
      },
      {
        key: 'net',
        label: 'Margen Limpio',
        sublabel: `${sell.toFixed(2)} Bs`,
        valueLabel: `${netRoi >= 0 ? '+' : ''}${netRoi.toFixed(2)}%`,
        heightPct: Math.max(16, Math.min(82, Math.abs(netRoi) * 26)),
        offsetPct: 0,
        tone: netRoi >= 0 ? 'profit' : 'loss',
      },
    );

    return stages;
  });

  // ─── VES Devaluation Erosion Curve (0% / 0.5% / 1.5% / 3.0% daily rate at holdHoursInVes) ───
  readonly devaluationCurve = computed<DevalCurvePoint[]>(() => {
    const cap = this.clampMoney(this.capitalUsdt());
    const buy = this.clampMoney(this.buyPrice());
    const sell = this.clampMoney(this.sellPrice());
    if (cap <= 0 || buy <= 0 || sell <= 0) return [];
    const holdH = Math.max(0.5, this.clampMoney(this.holdHoursInVes()));
    const scenarios = [0, 0.5, 1.5, 3.0];

    const raw = scenarios.map((devalPct) => {
      const sim = computeArbitrageCycle({
        capitalUsdt: cap,
        buyPrice: buy,
        sellPrice: sell,
        buyRole: this.buyRole(),
        sellRole: this.sellRole(),
        sourceBank: this.sourceBank(),
        targetBank: this.targetBank(),
        isInterbank: this.isInterbank(),
        makerFeeRate: this.makerFeeRate(),
        interbankSenderOnly: this.interbankSenderOnly(),
        igtfPct: this.activeIgtfFraction(),
        networkFeeUsdt: this.activeNetworkFeeUsdt(),
        extraFixedFeeVes: this.clampMoney(this.extraFixedFeeVes()),
        holdHoursInVes: holdH,
        dailyDevaluationPct: devalPct,
      });
      return {
        devalPct,
        label: `${devalPct}%`,
        realNetUsdt: Number((sim.realNetGainUsdt ?? sim.netGainUsd).toFixed(2)),
        erosionUsdt: Number((sim.vesHoldErosionUsdt ?? 0).toFixed(2)),
      };
    });

    const maxGain = Math.max(1, ...raw.map((r) => Math.abs(r.realNetUsdt)));
    return raw.map((r) => ({
      ...r,
      barPct: Math.max(8, Math.min(100, Math.round((Math.max(0, r.realNetUsdt) / maxGain) * 100))),
    }));
  });

  // ─── Velocity Projections (reuses projectVelocityEarnings from @p2p/core) ───
  readonly velocityProjections = computed<EnhancedVelocityRow[]>(() => {
    const c = this.cycleResult();
    if (!c) return [];
    const baseList = projectVelocityEarnings(c, [...VELOCITY_CYCLE_STEPS]);
    const totalDailyLimitVes = this.treasuryTelemetry().totalDailyLimitVes;
    const labels: Record<number, string> = {
      1: '1× Conservador',
      2: '2× Estándar',
      3: '3× Activo',
      4: '4× Desk Pro',
      5: '5× Alta Rotación',
      10: '10× Institucional',
    };

    return baseList.map((row) => {
      const r = c.roiCyclePct / 100;
      const compoundFactor = r > -0.99 ? Math.pow(1 + r, row.cyclesPerDay) - 1 : 0;
      const compoundDailyUsd = Number((c.capitalUsdt * compoundFactor).toFixed(2));
      const bankQuotaUsagePct =
        totalDailyLimitVes > 0
          ? Number(((row.dailyBankVolumeVes / totalDailyLimitVes) * 100).toFixed(1))
          : 0;
      const quotaStatus: 'SAFE' | 'WARNING' | 'EXCEEDED' =
        bankQuotaUsagePct > 100 ? 'EXCEEDED' : bankQuotaUsagePct >= 75 ? 'WARNING' : 'SAFE';

      return {
        cyclesPerDay: row.cyclesPerDay,
        label: labels[row.cyclesPerDay] ?? `${row.cyclesPerDay}×`,
        linearDailyUsd: Number(row.dailyGainUsd.toFixed(2)),
        linearDailyVes: Number(row.dailyGainVes.toFixed(2)),
        compoundDailyUsd,
        compoundRoiDayPct: Number((compoundFactor * 100).toFixed(2)),
        weeklyGainUsd: Number(row.weeklyGainUsd.toFixed(2)),
        monthlyGainUsd: Number(row.monthlyGainUsd.toFixed(2)),
        dailyBankVolumeVes: Number(row.dailyBankVolumeVes.toFixed(2)),
        bankQuotaUsagePct,
        quotaStatus,
      };
    });
  });

  // ─── Anti-SUDEBAN Ticket Split (reuses computeDynamicOrderLimits from @p2p/core) ───
  readonly antiSudebanSplitPlan = computed(() => {
    const cap =
      this.activeMode() === 'reverse'
        ? this.clampMoney(this.availableCapitalGoal())
        : this.clampMoney(this.capitalUsdt());
    const sell = this.clampMoney(this.sellPrice());
    if (cap <= 0 || sell <= 0) return null;

    const dyn = computeDynamicOrderLimits(cap, new Date().getHours(), sell);
    const minTicketUsdt = Math.min(cap, Math.max(25, dyn.minTicketUsdt));
    const maxTicketUsdt = Math.min(cap, Math.max(minTicketUsdt, Math.min(dyn.maxTicketUsdt, 650)));
    const ticketCount = Math.max(1, Math.ceil(cap / maxTicketUsdt));
    const avgTicketUsdt = Number((cap / ticketCount).toFixed(2));
    const tickets = Array.from({ length: Math.min(6, ticketCount) }, (_, idx) => ({
      index: idx + 1,
      amountUsdt: avgTicketUsdt,
      amountVes: Number((avgTicketUsdt * sell).toFixed(2)),
      status: avgTicketUsdt <= 650 ? 'Seguro' : 'Revisar',
    }));

    return {
      regime: dyn.regime,
      antiPitufeoRule: dyn.antiPitufeoRule,
      minTicketUsdt,
      maxTicketUsdt,
      estimatedOrdersPerCycle: ticketCount,
      avgTicketUsdt,
      tickets,
    };
  });

  // ─── Tab 2: Exact Multiplicative Reverse Goal Solver ───
  readonly reverseGoalResult = computed<ReverseGoalResult | null>(() => {
    const target = this.clampMoney(this.targetGoalUsd());
    const cap = this.clampMoney(this.availableCapitalGoal());
    const buy = this.clampMoney(this.buyPrice());
    const sell = this.clampMoney(this.sellPrice());
    if (target <= 0 || cap <= 0 || buy <= 0 || sell <= 0) return null;
    try {
      return planReverseGoal({
        dailyTargetUsd: target,
        availableCapitalUsdt: cap,
        buyPrice: buy,
        sellPrice: sell,
        bankCode: this.targetBank(),
        buyRole: this.buyRole(),
        sellRole: this.sellRole(),
        isInterbank: this.isInterbank(),
        makerFeeRate: this.makerFeeRate(),
        interbankSenderOnly: this.interbankSenderOnly(),
        igtfPct: this.activeIgtfFraction(),
        networkFeeUsdt: this.activeNetworkFeeUsdt(),
        extraFixedFeeVes: this.clampMoney(this.extraFixedFeeVes()),
      });
    } catch {
      return null;
    }
  });

  readonly reverseSolverMatrix = computed<ReverseSolverSummaryView | null>(() => {
    const target = this.clampMoney(this.targetGoalUsd());
    const cap = this.clampMoney(this.availableCapitalGoal());
    const cycles = Math.max(1, Math.round(this.clampMoney(this.desiredCyclesPerDay())));
    const buy = this.clampMoney(this.buyPrice());
    const shiftH = Math.max(1, this.clampMoney(this.operationalShiftHours()));
    if (target <= 0 || cap <= 0 || buy <= 0) return null;

    const requiredProfitPerCycleUsd = target / cycles;
    const requiredNetRoiPerCyclePct = (requiredProfitPerCycleUsd / cap) * 100;

    const solved = solveTargetSellPriceForNetRoi({
      capitalUsdt: cap,
      buyPrice: buy,
      buyRole: this.buyRole(),
      sellRole: this.sellRole(),
      sourceBank: this.sourceBank(),
      targetBank: this.targetBank(),
      isInterbank: this.isInterbank(),
      makerFeeRate: this.makerFeeRate(),
      interbankSenderOnly: this.interbankSenderOnly(),
      igtfPct: this.activeIgtfFraction(),
      networkFeeUsdt: this.activeNetworkFeeUsdt(),
      extraFixedFeeVes: this.clampMoney(this.extraFixedFeeVes()),
      targetNetRoiPct: requiredNetRoiPerCyclePct,
    });

    const curCycle = this.cycleResult();
    const curRoiFrac = curCycle && curCycle.roiCyclePct > 0 ? curCycle.roiCyclePct / 100 : 0;
    const requiredCapitalForDesiredCyclesUsdt =
      curRoiFrac > 0 ? target / (cycles * curRoiFrac) : cap;
    const capitalGapUsdt = Math.max(0, requiredCapitalForDesiredCyclesUsdt - cap);
    const dailyBankVolumeVes = (cap * buy + cap * solved.targetSellPrice) * cycles;

    return {
      requiredCyclesAtCurrentSpread: this.reverseGoalResult()?.requiredCycles ?? cycles,
      requiredCapitalForDesiredCyclesUsdt: Number(requiredCapitalForDesiredCyclesUsdt.toFixed(2)),
      capitalGapUsdt: Number(capitalGapUsdt.toFixed(2)),
      requiredSellPriceVes: Number(solved.targetSellPrice.toFixed(2)),
      requiredNetRoiPerCyclePct: Number(requiredNetRoiPerCyclePct.toFixed(2)),
      breakEvenSellPriceVes: Number(solved.breakEvenSellPrice.toFixed(2)),
      dailyBankVolumeVes: Number(dailyBankVolumeVes.toFixed(2)),
      minutesPerCycle: Number(((shiftH * 60) / cycles).toFixed(0)),
      isFeasible: cycles <= 10 && requiredNetRoiPerCyclePct <= 5.0,
    };
  });

  readonly reverseCycleScenarios = computed<ReverseScenarioRow[]>(() => {
    const target = this.clampMoney(this.targetGoalUsd());
    const cap = this.clampMoney(this.availableCapitalGoal());
    const buy = this.clampMoney(this.buyPrice());
    const shiftH = Math.max(1, this.clampMoney(this.operationalShiftHours()));
    if (target <= 0 || cap <= 0 || buy <= 0) return [];

    const curCycle = this.cycleResult();
    const curRoiFrac = curCycle && curCycle.roiCyclePct > 0 ? curCycle.roiCyclePct / 100 : 0;

    return [1, 2, 3, 4, 6, 8].map((cycles) => {
      const reqRoiPct = (target / (cycles * cap)) * 100;
      const solved = solveTargetSellPriceForNetRoi({
        capitalUsdt: cap,
        buyPrice: buy,
        buyRole: this.buyRole(),
        sellRole: this.sellRole(),
        sourceBank: this.sourceBank(),
        targetBank: this.targetBank(),
        isInterbank: this.isInterbank(),
        makerFeeRate: this.makerFeeRate(),
        interbankSenderOnly: this.interbankSenderOnly(),
        igtfPct: this.activeIgtfFraction(),
        networkFeeUsdt: this.activeNetworkFeeUsdt(),
        extraFixedFeeVes: this.clampMoney(this.extraFixedFeeVes()),
        targetNetRoiPct: reqRoiPct,
      });
      const reqCap = curRoiFrac > 0 ? target / (cycles * curRoiFrac) : cap;
      return {
        cycles,
        label: `${cycles} vueltas/día`,
        requiredCapitalUsdt: Number(reqCap.toFixed(2)),
        capitalGapUsdt: Number(Math.max(0, reqCap - cap).toFixed(2)),
        requiredSellPriceVes: Number(solved.targetSellPrice.toFixed(2)),
        requiredNetRoiPct: Number(reqRoiPct.toFixed(2)),
        dailyBankVolumeVes: Number(((cap * buy + cap * solved.targetSellPrice) * cycles).toFixed(2)),
        minutesPerCycle: Number(((shiftH * 60) / cycles).toFixed(0)),
        isFeasibleWithCurrentCapital: reqCap <= cap * 1.05,
      };
    });
  });

  // ─── Tab 3: Team Allocation Plan (reuses buildTeamAllocationPlan from @p2p/core) ───
  readonly teamPlan = computed<TeamAllocationPlan | null>(() => {
    const cap = this.clampMoney(this.teamDeskCapital());
    const spread = this.clampMoney(this.teamExpectedSpreadPct());
    const refRate = this.clampMoney(this.teamReferenceRate()) || this.effectiveReferenceRateVes() || 1;
    if (cap <= 0 || spread <= 0) return null;
    const base = buildTeamAllocationPlan(cap, this.teamOperators(), refRate, spread);
    // Honor configurable leaderDailyCycles cleanly
    const leaderCycles = this.clampMoney(this.leaderDailyCycles());
    const leaderProfit = Number(
      (base.deskOwnerRetainedCapitalUsdt * (spread / 100) * leaderCycles).toFixed(2),
    );
    const opsTotal = base.operatorsAllocations.reduce((s, a) => s + a.targetDailyProfitUsdt, 0);
    const ownerFromOps = base.operatorsAllocations.reduce((s, a) => s + a.ownerDailyTakeUsdt, 0);
    const totalDailyOwnerProfitUsdt = Number((leaderProfit + ownerFromOps).toFixed(2));
    return {
      ...base,
      totalDailyEstimatedProfitUsdt: Number((leaderProfit + opsTotal).toFixed(2)),
      totalDailyOwnerProfitUsdt,
      monthlyProjectedDeskProfitUsdt: Number((totalDailyOwnerProfitUsdt * 30).toFixed(2)),
    };
  });

  // Strictly real operator attribution: NEVER attribute unrelated ops via generic words or hardcoded fallback IDs
  readonly operatorAudits = computed<OperatorAuditResult[]>(() => {
    const ops = this.reactiveOperations();
    const refRate = this.clampMoney(this.teamReferenceRate()) || this.effectiveReferenceRateVes();
    return this.teamOperators().map((op) => {
      if (refRate <= 0) {
        return auditOperatorPerformance(op, [], 1, 10);
      }
      const idLower = op.id.trim().toLowerCase();
      const fullNameLower = op.name.trim().toLowerCase();
      const matched = ops.filter((o) => {
        if (o.operatorId && o.operatorId.trim().toLowerCase() === idLower) return true;
        if (o.operatorName && o.operatorName.trim().toLowerCase() === fullNameLower) return true;
        const note = (o.notes ?? '').toLowerCase();
        if (!note) return false;
        return note.includes(idLower) || (fullNameLower.length >= 4 && note.includes(fullNameLower));
      });
      return auditOperatorPerformance(op, matched, refRate, 10);
    });
  });

  // ─── Compound Preview & SVG Sparkline for /growth-projector Bridge ───
  readonly compoundResult = computed<CompoundSimulationResult | null>(() => {
    const cap = Math.max(10, this.clampMoney(this.capitalUsdt()));
    const margin = Math.max(0.05, this.cycleResult()?.roiCyclePct ?? this.clampMoney(this.compoundNetMarginPct()));
    const cycles = Math.max(1, this.clampMoney(this.compoundCyclesPerDay()));
    const refRate = this.effectiveReferenceRateVes();
    const bankLimit = this.treasuryTelemetry().totalDailyLimitVes;
    try {
      return simulateCompoundGrowth({
        initialCapitalUsdt: cap,
        netMarginPctPerCycle: margin,
        cyclesPerDay: cycles,
        operationalDays: 30,
        reinvestmentRatePct: this.compoundReinvestmentRate(),
        dailyBankLimitVes: bankLimit > 0 ? bankLimit : undefined,
        referenceRateVes: refRate > 0 ? refRate : undefined,
      });
    } catch {
      return null;
    }
  });

  readonly compoundBridgePreview = computed<CompoundBridgePreview | null>(() => {
    const sim = this.compoundResult();
    if (!sim || sim.dailyProjection.length < 2) return null;
    const pts = sim.dailyProjection;
    const minVal = Math.min(...pts.map((p) => p.endingCapitalUsdt));
    const maxVal = Math.max(minVal + 1, ...pts.map((p) => p.endingCapitalUsdt));
    const width = 260;
    const height = 78;
    const coords = pts.map((p, i) => {
      const x = (i / (pts.length - 1)) * (width - 12) + 6;
      const y = height - ((p.endingCapitalUsdt - minVal) / (maxVal - minVal)) * (height - 14) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const svgPath = `M ${coords.join(' L ')}`;
    const svgAreaPath = `${svgPath} L ${(width - 6).toFixed(1)},${height} L 6,${height} Z`;
    const mcpRunway = this.mcpRunwayResult();
    return {
      initialCapitalUsdt: sim.initialCapitalUsdt,
      projected30dUsdt: mcpRunway?.projectedFinalCapitalUsdt ?? sim.finalWorkingCapitalUsdt,
      netMarginPct: Number(
        (this.cycleResult()?.roiCyclePct ?? this.compoundNetMarginPct()).toFixed(2),
      ),
      cyclesPerDay: this.compoundCyclesPerDay(),
      svgPath,
      svgAreaPath,
      hasBankingWall: Boolean(mcpRunway?.hasReachedBankingWall || sim.bankingWallAlert),
      bankingWallMessage:
        mcpRunway?.bankingWallMessage ??
        (sim.bankingWallAlert
          ? `Muro bancario estimado en día ${sim.bankingWallAlert.firstDayExceeded}.`
          : null),
    };
  });

  // ─── Fail-Closed BCV Purchasing Power (NO hardcoded 400 Bs fallback) ───
  readonly bcvPurchasingPowerBridge = computed(() => {
    const c = this.cycleResult();
    const p2pSell = this.clampMoney(this.sellPrice());
    if (!c || p2pSell <= 0) return null;
    const cotizaveRates = this.cotizave.ratesByMarket();
    const oficialRate = cotizaveRates['oficial'] ?? cotizaveRates['bcv'];
    const liveBcv =
      oficialRate?.mid ?? oficialRate?.ask ?? oficialRate?.bid ?? this.finance360.currentBcvRate();
    if (!liveBcv || liveBcv <= 0) return null;
    return {
      bcvRate: Number(liveBcv.toFixed(2)),
      gapPct: Number((((p2pSell - liveBcv) / liveBcv) * 100).toFixed(2)),
      bcvEquivalentProfitUsd: Number((c.netGainVes / liveBcv).toFixed(2)),
    };
  });

  // ─── Reactive Effects (Profile Sync, L2 VWAP Auto-Sync, UI Persistence) ───
  private readonly profileFeeSyncEffect = effect(() => {
    const level = this.binanceProfile?.merchantLevel();
    if (level) {
      this.merchantLevel.set(level);
    }
  });

  private readonly liveBookSyncEffect = effect(() => {
    const isAuto = this.autoSyncLiveOrderbook();
    const rb = this.roleBookPrices();
    if (isAuto && rb && rb.buyPrice > 0 && rb.sellPrice > 0) {
      this.buyPrice.set(rb.buyPrice);
      this.sellPrice.set(rb.sellPrice);
      this.compoundReferenceRate.set(rb.askTop);
      this.teamReferenceRate.set(rb.askTop);
      this.rate.set(rb.askTop);
      this.marketPriceSource.set('Binance L2 VWAP');
    }
  });

  private readonly persistUiEffect = effect(() => {
    const snapshot: CalcUiState = {
      activeMode: this.activeMode(),
      compoundReinvestmentRate: this.compoundReinvestmentRate(),
      merchantLevel: this.merchantLevel(),
      devaluationSlippagePct: this.devaluationSlippagePct(),
      holdHoursInVes: this.holdHoursInVes(),
      igtfEnabled: this.igtfEnabled(),
      networkFeeEnabled: this.networkFeeEnabled(),
      networkFeeUsdt: this.networkFeeUsdt(),
      interbankSenderOnly: this.interbankSenderOnly(),
      teamDeskCapital: this.teamDeskCapital(),
      teamExpectedSpreadPct: this.teamExpectedSpreadPct(),
      leaderDailyCycles: this.leaderDailyCycles(),
      teamOperators: this.teamOperators(),
    };
    this.storage.set(CALC_UI_KEY, snapshot);
  });

  constructor() {
    const init = this.resolveBestAvailableMarketPrices();
    this.marketPriceSource.set(init.source);
    if (init.buy > 0 && init.sell > 0) {
      this.buyPrice.set(init.buy);
      this.sellPrice.set(init.sell);
      this.compoundReferenceRate.set(init.sell);
      this.teamReferenceRate.set(init.sell);
      this.rate.set(init.sell);
    }
  }

  ngOnInit(): void {
    // Do NOT call stopAutoRefresh in ngOnDestroy (singleton belongs to the app shell).
    const depth = this.binance.marketDepth();
    if (!depth || depth.bestBuyPrice <= 0 || depth.bestSellPrice <= 0) {
      void this.loadBinancePrices(false);
    }
    this.updateLocalDeltaHedge(this.hedgeRatioPct());
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', this.onStorageOrFocus);
      window.addEventListener('focus', this.onStorageOrFocus);
      this.ledgerRefreshTimer = setInterval(() => {
        this.ledgerVersion.update((v) => v + 1);
      }, 30_000);
    }
  }

  ngOnDestroy(): void {
    if (this.ledgerRefreshTimer) {
      clearInterval(this.ledgerRefreshTimer);
      this.ledgerRefreshTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this.onStorageOrFocus);
      window.removeEventListener('focus', this.onStorageOrFocus);
    }
  }

  // ─── Market Price Resolution (Fail-Closed: NO hardcoded 980/1005 Bs!) ───
  resolveBestAvailableMarketPrices(): { buy: number; sell: number; source: string } {
    const rb = this.roleBookPrices();
    if (rb && rb.buyPrice > 0 && rb.sellPrice > 0) {
      return { buy: rb.buyPrice, sell: rb.sellPrice, source: 'Binance L2 VWAP' };
    }

    const history = this.marketHistory.history();
    if (history.length > 0) {
      const latest = history[history.length - 1];
      if (latest.bestBuyPrice > 0 && latest.bestSellPrice > 0) {
        const oriented = resolveRoleOrientedBookPrices(
          { bestBuyPrice: latest.bestBuyPrice, bestSellPrice: latest.bestSellPrice },
          this.buyRole(),
          this.sellRole(),
          Math.max(1, this.clampMoney(this.capitalUsdt())),
        );
        return {
          buy: oriented.buyPrice,
          sell: oriented.sellPrice,
          source: 'Historial de Mercado',
        };
      }
    }

    const parallel = this.finance360.currentParallelRate();
    if (parallel > 0) {
      return {
        buy: Number(parallel.toFixed(2)),
        sell: Number((parallel * 1.015).toFixed(2)),
        source: 'Paralelo Finanzas 360',
      };
    }

    const cotizaveRates = this.cotizave.ratesByMarket();
    const binanceRate = cotizaveRates['binance']?.ask ?? cotizaveRates['binance']?.bid;
    if (binanceRate && binanceRate > 0) {
      return {
        buy: Number(binanceRate.toFixed(2)),
        sell: Number((binanceRate * 1.015).toFixed(2)),
        source: 'Cotizave P2P',
      };
    }

    return { buy: 0, sell: 0, source: 'Sin cotización en vivo' };
  }

  clampMoney(v: number): number {
    return sharedClampMoney(v);
  }

  clampAtLeast(v: number, min: number): number {
    return Math.max(min, this.clampMoney(v));
  }

  // ─── Interactive Handlers ───
  setPair(pair: 'USDT' | 'EUR'): void {
    this.activePair.set(pair);
    void this.loadBinancePrices(true);
  }

  toggleRolePreset(): void {
    const isMM = this.buyRole() === 'MAKER' && this.sellRole() === 'MAKER';
    if (isMM) {
      this.buyRole.set('TAKER');
      this.sellRole.set('MAKER');
    } else {
      this.buyRole.set('MAKER');
      this.sellRole.set('MAKER');
    }
  }

  onBuyPriceManualChange(val: number): void {
    this.autoSyncLiveOrderbook.set(false);
    this.buyPrice.set(this.clampMoney(val));
    this.marketPriceSource.set('Manual');
  }

  onSellPriceManualChange(val: number): void {
    this.autoSyncLiveOrderbook.set(false);
    this.sellPrice.set(this.clampMoney(val));
    this.marketPriceSource.set('Manual');
  }

  applyLiveBuyPrice(): void {
    const rb = this.roleBookPrices();
    if (rb && rb.buyPrice > 0) {
      this.buyPrice.set(rb.buyPrice);
      this.marketPriceSource.set('Binance L2 VWAP');
    }
  }

  applyLiveSellPrice(): void {
    const rb = this.roleBookPrices();
    if (rb && rb.sellPrice > 0) {
      this.sellPrice.set(rb.sellPrice);
      this.marketPriceSource.set('Binance L2 VWAP');
    }
  }

  toggleAutoSyncLiveOrderbook(): void {
    const next = !this.autoSyncLiveOrderbook();
    this.autoSyncLiveOrderbook.set(next);
    if (next) {
      const rb = this.roleBookPrices();
      if (rb && rb.buyPrice > 0 && rb.sellPrice > 0) {
        this.buyPrice.set(rb.buyPrice);
        this.sellPrice.set(rb.sellPrice);
        this.marketPriceSource.set('Binance L2 VWAP');
      }
    }
  }

  applyQuickNetMarginTarget(targetNetPct: number): void {
    const cap = this.clampMoney(this.capitalUsdt());
    const buy = this.clampMoney(this.buyPrice());
    if (cap <= 0 || buy <= 0) return;
    const solved = solveTargetSellPriceForNetRoi({
      capitalUsdt: cap,
      buyPrice: buy,
      buyRole: this.buyRole(),
      sellRole: this.sellRole(),
      sourceBank: this.sourceBank(),
      targetBank: this.targetBank(),
      isInterbank: this.isInterbank(),
      makerFeeRate: this.makerFeeRate(),
      interbankSenderOnly: this.interbankSenderOnly(),
      igtfPct: this.activeIgtfFraction(),
      networkFeeUsdt: this.activeNetworkFeeUsdt(),
      extraFixedFeeVes: this.clampMoney(this.extraFixedFeeVes()),
      targetNetRoiPct: targetNetPct,
    });
    if (solved.targetSellPrice > 0) {
      this.autoSyncLiveOrderbook.set(false);
      this.sellPrice.set(Number(solved.targetSellPrice.toFixed(2)));
      this.marketPriceSource.set(`Objetivo +${targetNetPct}%`);
    }
  }

  async loadBinancePrices(forceFetch = true): Promise<void> {
    this.syncingLive.set(true);
    try {
      let depth = this.binance.marketDepth();
      if (forceFetch || !depth || depth.bestBuyPrice <= 0 || depth.bestSellPrice <= 0) {
        await this.binance.fetchMarketDepth(this.activePair(), 'VES', false);
        depth = this.binance.marketDepth();
      }
      if (depth && depth.bestBuyPrice > 0 && depth.bestSellPrice > 0) {
        const rb = resolveRoleOrientedBookPrices(
          depth,
          this.buyRole(),
          this.sellRole(),
          Math.max(1, this.clampMoney(this.capitalUsdt())),
        );
        this.autoSyncLiveOrderbook.set(true);
        this.buyPrice.set(rb.buyPrice);
        this.sellPrice.set(rb.sellPrice);
        this.compoundReferenceRate.set(rb.askTop);
        this.teamReferenceRate.set(rb.askTop);
        this.rate.set(rb.askTop);
        this.marketPriceSource.set('Binance L2 VWAP');
        if (forceFetch) {
          this.toast.success(
            `Libro L2 VWAP sincronizado (${this.buyRole()}→${this.sellRole()}): Compra ${rb.buyPrice.toFixed(2)} Bs | Venta ${rb.sellPrice.toFixed(2)} Bs`,
          );
        }
        return;
      }

      const fallback = this.resolveBestAvailableMarketPrices();
      this.marketPriceSource.set(fallback.source);
      if (fallback.buy > 0 && fallback.sell > 0) {
        this.buyPrice.set(fallback.buy);
        this.sellPrice.set(fallback.sell);
        this.compoundReferenceRate.set(fallback.sell);
        this.teamReferenceRate.set(fallback.sell);
        this.rate.set(fallback.sell);
      } else if (forceFetch) {
        this.toast.warn(
          this.binance.error() ||
            'Sin cotización en vivo disponible. Ingresa precios manuales para simular.',
        );
      }
    } finally {
      this.syncingLive.set(false);
    }
  }

  loadInventoryAndTreasuryCapital(): void {
    const tel = this.treasuryTelemetry();
    if (tel.openFifoUsdt > 0) {
      this.capitalUsdt.set(tel.openFifoUsdt);
      this.availableCapitalGoal.set(tel.openFifoUsdt);
      if (tel.openFifoAvgVes > 0) {
        this.onBuyPriceManualChange(tel.openFifoAvgVes);
      }
      this.toast.success(
        `Inventario FIFO cargado: ${tel.openFifoUsdt} USDT a costo promedio ${tel.openFifoAvgVes} Bs.`,
      );
      return;
    }

    const refRate = this.effectiveReferenceRateVes();
    if (tel.totalBalanceVes > 0 && refRate > 0) {
      const eqUsdt = Number((tel.totalBalanceVes / refRate).toFixed(2));
      if (eqUsdt > 0) {
        this.capitalUsdt.set(eqUsdt);
        this.availableCapitalGoal.set(eqUsdt);
        this.toast.success(`Tesorería cargada: ~${eqUsdt} USDT equivalentes.`);
        return;
      }
    }
    this.toast.info('Sin lotes FIFO abiertos ni saldo VES disponible en Tesorería.');
  }

  // ─── Cross-Module Bridges (Ad Composer, Operation Log, Growth Projector) ───
  async sendCycleToAdStudio(side: 'BUY' | 'SELL', customPriceOverride?: number): Promise<void> {
    const isReverse = this.activeMode() === 'reverse';
    const cap = isReverse
      ? this.clampMoney(this.availableCapitalGoal())
      : this.clampMoney(this.capitalUsdt());
    const price =
      customPriceOverride && customPriceOverride > 0
        ? customPriceOverride
        : side === 'BUY'
          ? this.clampMoney(this.buyPrice())
          : isReverse
            ? (this.reverseSolverMatrix()?.requiredSellPriceVes ?? this.clampMoney(this.sellPrice()))
            : this.clampMoney(this.sellPrice());
    if (cap <= 0 || price <= 0) {
      this.toast.warn('Define capital y precio válidos antes de enviar al Ad Composer.');
      return;
    }
    const split = this.antiSudebanSplitPlan();
    await this.adComposer.stageFromExternal({
      side,
      customPriceVes: price,
      breakEvenSellPrice: side === 'SELL' ? this.cycleBreakEvenSellPrice() : undefined,
      maxBuyPrice: side === 'BUY' ? price : undefined,
      targetAssetAmountUsdt: cap,
      minTicketUsdt: split?.minTicketUsdt ?? 25,
      preferredBank: this.targetBank(),
      sourceLabel: isReverse
        ? `Planificador Reverso ($${this.targetGoalUsd()}/día)`
        : `Calculadora P2P (${cap} USDT)`,
    });
    void this.router.navigate(['/spread'], { queryParams: { mode: 'repricer' } });
  }

  launchCycleInOperationLog(type: 'buy' | 'sell'): void {
    const cap = this.clampMoney(this.capitalUsdt());
    const price = type === 'buy' ? this.clampMoney(this.buyPrice()) : this.clampMoney(this.sellPrice());
    if (cap <= 0 || price <= 0) return;
    this.tradeTimer.start({
      pair: this.activePair(),
      type,
      price: Number(price.toFixed(2)),
      usdtAmount: Number(cap.toFixed(2)),
      vesAmount: Number((cap * price).toFixed(2)),
      merchantNote: `Ciclo Calculadora P2P (+${this.cycleResult()?.roiCyclePct.toFixed(2) ?? '0'}% neto)`,
    });
    this.toast.success(`Orden ${type.toUpperCase()} enviada a Bitácora con cronómetro activo.`);
    void this.router.navigate(['/log']);
  }

  openGrowthProjectorWithCycle(): void {
    const cap = Math.max(10, this.clampMoney(this.capitalUsdt()));
    const margin = Math.max(0.1, Number((this.cycleResult()?.roiCyclePct ?? 1.2).toFixed(2)));
    const cycles = Math.max(1, this.clampMoney(this.desiredCyclesPerDay()));
    void this.router.navigate(['/growth-projector'], {
      queryParams: {
        capital: cap,
        netMarginPct: margin,
        cycles,
      },
    });
  }

  // ─── Reverse Goal Actions ───
  commitDailyGoalToDashboard(): void {
    const solver = this.reverseSolverMatrix();
    if (!solver) return;
    const nextGoal: ActiveDailyGoalState = {
      targetGoalUsd: this.clampMoney(this.targetGoalUsd()),
      availableCapitalUsdt: this.clampMoney(this.availableCapitalGoal()),
      desiredCyclesPerDay: Math.max(1, Math.round(this.clampMoney(this.desiredCyclesPerDay()))),
      requiredSellPriceVes: solver.requiredSellPriceVes,
      requiredNetRoiPct: solver.requiredNetRoiPerCyclePct,
      updatedAt: new Date().toISOString(),
    };
    this.activeDailyGoal.set(nextGoal);
    this.storage.set(ACTIVE_DAILY_GOAL_KEY, nextGoal);
    this.storage.set(DAILY_TARGET_LEGACY_KEY, nextGoal.targetGoalUsd);
    this.toast.success(`Meta diaria activa fijada en $${nextGoal.targetGoalUsd} USDT/día.`);
  }

  clearActiveDailyGoal(): void {
    this.activeDailyGoal.set(null);
    this.storage.remove(ACTIVE_DAILY_GOAL_KEY);
    this.toast.info('Meta diaria personalizada desacoplada.');
  }

  applyReverseScenarioToCycle(row: ReverseScenarioRow): void {
    this.desiredCyclesPerDay.set(row.cycles);
    if (row.requiredSellPriceVes > 0) {
      this.onSellPriceManualChange(row.requiredSellPriceVes);
      this.toast.success(
        `Escenario ${row.cycles}v aplicado (${row.requiredSellPriceVes.toFixed(2)} Bs).`,
      );
    }
  }

  applyRequiredCapitalToGoal(): void {
    const solver = this.reverseSolverMatrix();
    if (!solver || !Number.isFinite(solver.requiredCapitalForDesiredCyclesUsdt)) return;
    const nextCap = Math.ceil(solver.requiredCapitalForDesiredCyclesUsdt);
    this.availableCapitalGoal.set(nextCap);
    this.capitalUsdt.set(nextCap);
    this.toast.success(`Capital sincronizado en ${nextCap} USDT.`);
  }

  applyRequiredSellPriceToCycle(): void {
    const solver = this.reverseSolverMatrix();
    if (!solver || solver.requiredSellPriceVes <= 0) return;
    this.onSellPriceManualChange(solver.requiredSellPriceVes);
    this.toast.success(`Precio de venta fijado en ${solver.requiredSellPriceVes.toFixed(2)} Bs.`);
  }

  // ─── Team Desk Actions ───
  addTeamOperator(): void {
    const current = this.teamOperators();
    const idx = current.length + 1;
    this.teamOperators.set([
      ...current,
      {
        id: `op-${Date.now()}`,
        name: `Operador ${idx}`,
        assignedCapitalUsdt: 2000,
        commissionSplitPct: 25,
        targetDailyCycles: 2,
        active: true,
      },
    ]);
  }

  removeTeamOperator(id: string): void {
    this.teamOperators.update((list) => list.filter((op) => op.id !== id));
  }

  updateTeamOperatorField(ev: {
    id: string;
    field: 'name' | 'assignedCapitalUsdt' | 'commissionSplitPct' | 'targetDailyCycles' | 'active';
    value: string | number | boolean;
  }): void {
    this.teamOperators.update((list) =>
      list.map((op) => {
        if (op.id !== ev.id) return op;
        if (ev.field === 'name') return { ...op, name: String(ev.value) };
        if (ev.field === 'active') return { ...op, active: Boolean(ev.value) };
        if (ev.field === 'assignedCapitalUsdt') {
          return { ...op, assignedCapitalUsdt: this.clampMoney(Number(ev.value)) };
        }
        if (ev.field === 'commissionSplitPct') {
          return { ...op, commissionSplitPct: Math.min(90, this.clampMoney(Number(ev.value))) };
        }
        return { ...op, targetDailyCycles: Math.max(0.5, this.clampMoney(Number(ev.value))) };
      }),
    );
  }

  settleOperatorCommission(operatorId: string): void {
    const plan = this.teamPlan();
    const alloc = plan?.operatorsAllocations.find((a) => a.operator.id === operatorId);
    if (!alloc || alloc.operatorDailyTakeUsdt <= 0) {
      this.toast.warn('El operador no tiene comisión liquidable hoy.');
      return;
    }
    const rate = this.effectiveReferenceRateVes();
    if (rate <= 0) {
      this.toast.warn('Se requiere una tasa de referencia viva para liquidar comisiones.');
      return;
    }
    const bcv = this.finance360.currentBcvRate() || rate;
    const expenseId = generateFinanceId('exp');
    const tri = computeTriMonetaryAmount(alloc.operatorDailyTakeUsdt, 'USD', bcv, rate);
    const amountVes = Number((alloc.operatorDailyTakeUsdt * rate).toFixed(2));
    this.finance360.addExpense({
      title: `Comisión P2P — ${alloc.operator.name}`,
      date: todayVetIso(),
      scope: 'business',
      category: 'payroll',
      channel: 'crypto',
      triMonetary: tri,
      notes: `Liquidación comisión P2P (${alloc.operator.commissionSplitPct}%)`,
    });
    const rec: OperatorSettlementRecord = {
      id: generateFinanceId('settle'),
      operatorId: alloc.operator.id,
      operatorName: alloc.operator.name,
      commissionSplitPct: alloc.operator.commissionSplitPct,
      allocatedCapitalUsdt: alloc.allocatedCapitalUsdt,
      cycles: alloc.operator.targetDailyCycles,
      amountUsd: alloc.operatorDailyTakeUsdt,
      amountVes,
      rateAppliedVes: rate,
      expenseId,
      settledAt: new Date().toISOString(),
    };
    const next = [rec, ...this.operatorSettlements()].slice(0, 40);
    this.operatorSettlements.set(next);
    this.storage.set(OPERATOR_SETTLEMENTS_KEY, next);
    this.toast.success(
      `Liquidación registrada: $${rec.amountUsd.toFixed(2)} USD para ${rec.operatorName}.`,
    );
  }

  // ─── Tab 4: Fail-Closed MCP Suite Runners ───
  onImpactTradeSizeChange(val: number): void {
    this.impactTradeSizeUsdt.set(this.clampMoney(val));
    this.mcpTradeImpactResult.set(null);
  }

  onImpactCurrentExposureChange(val: number): void {
    this.impactCurrentExposureUsdt.set(this.clampMoney(val));
    this.mcpTradeImpactResult.set(null);
  }

  onImpactExposureLimitChange(val: number): void {
    this.impactExposureLimitUsdt.set(this.clampMoney(val));
    this.mcpTradeImpactResult.set(null);
  }

  async runFullMcpAudit(): Promise<void> {
    await Promise.all([
      this.runMcpSimulateTradeImpact(),
      this.runMcpRebalance(),
      this.runMcpDeltaHedge(this.hedgeRatioPct()),
      this.runMcpCompoundRunway(),
    ]);
  }

  async runMcpSimulateTradeImpact(): Promise<void> {
    this.mcpIncomeLoading.set(true);
    try {
      const proposed = this.clampMoney(this.impactTradeSizeUsdt());
      const current = this.clampMoney(this.impactCurrentExposureUsdt());
      const limit = this.clampMoney(this.impactExposureLimitUsdt());

      const [impRes, riskRes] = await Promise.all([
        this.mcpService.simulateTradeImpact({
          proposedTradeAmountUsdt: proposed,
          currentExposureUsdt: current,
          maxDailyExposureLimitUsdt: limit,
        }),
        this.mcpService.evaluateTradeRisk({
          tradeAmountUsdt: proposed,
          fiatCurrency: 'VES',
          currentCapitalUsdt: Math.max(1, this.clampMoney(this.capitalUsdt())),
          currentSpreadPct: this.cycleResult()?.roiCyclePct ?? 0,
          openOps: this.liveDailyGoalTracker().todayOpsCount,
          dailyLossPct: 0,
          consecutiveErrors: 0,
        }),
      ]);

      if (impRes.success && impRes.result) {
        const raw = impRes.result as Record<string, unknown>;
        const rawVerdict = String(raw['verdict'] ?? 'UNAVAILABLE');
        const verdict: NormalizedTradeImpactView['verdict'] =
          rawVerdict === 'SAFE_TO_EXECUTE'
            ? 'SAFE_TO_EXECUTE'
            : rawVerdict === 'REQUIRES_REDUCTION'
              ? 'REQUIRES_REDUCTION'
              : 'UNAVAILABLE';
        const limitExceeded =
          typeof raw['limitExceeded'] === 'boolean' ? raw['limitExceeded'] : null;

        this.mcpTradeImpactResult.set({
          verdict,
          limitExceeded,
          currentExposureUsdt:
            typeof raw['currentExposureUsdt'] === 'number' ? raw['currentExposureUsdt'] : null,
          projectedExposureUsdt:
            typeof raw['projectedExposureUsdt'] === 'number' ? raw['projectedExposureUsdt'] : null,
          exposureUtilizationPct:
            typeof raw['exposureUtilizationPct'] === 'number'
              ? raw['exposureUtilizationPct']
              : null,
          maxSafeRemainingUsdt:
            typeof raw['maxSafeRemainingUsdt'] === 'number' ? raw['maxSafeRemainingUsdt'] : null,
          wouldTrigger: Array.isArray(raw['wouldTrigger'])
            ? (raw['wouldTrigger'] as string[])
            : [],
          unavailableReason:
            typeof raw['unavailableReason'] === 'string' ? raw['unavailableReason'] : null,
          suggestedAction:
            typeof raw['suggestedAction'] === 'string'
              ? raw['suggestedAction']
              : 'Verifica los límites diarios configurados.',
        });
      } else {
        this.mcpTradeImpactResult.set({
          verdict: 'UNAVAILABLE',
          limitExceeded: null,
          currentExposureUsdt: null,
          projectedExposureUsdt: null,
          exposureUtilizationPct: null,
          maxSafeRemainingUsdt: null,
          wouldTrigger: [],
          unavailableReason: impRes.error ?? 'mcp_impact_unavailable',
          suggestedAction: 'No se pudo verificar el impacto MCP; operación no autorizada (fail-closed).',
        });
      }

      if (riskRes.success && riskRes.result) {
        const r = riskRes.result as Record<string, unknown>;
        const decision = String(r['decision'] ?? 'UNAVAILABLE');
        this.mcpTradeRiskVerdict.set({
          approved: decision === 'PROCEED' ? true : decision === 'PAUSE' || decision === 'BLOCK' ? false : null,
          score: typeof r['tradeRiskPct'] === 'number' ? r['tradeRiskPct'] : null,
          reason: String(r['reason'] ?? decision),
        });
      }

      // Also analyze live orderbook pressure when depth offers are available
      const depth = this.binance.marketDepth();
      if (depth && (depth.buyOffers.length > 0 || depth.sellOffers.length > 0)) {
        const bidDepth = depth.sellOffers.reduce((s, o) => s + (o.surplusAmount ?? 0), 0);
        const askDepth = depth.buyOffers.reduce((s, o) => s + (o.surplusAmount ?? 0), 0);
        if (bidDepth > 0 || askDepth > 0) {
          const pressRes = await this.mcpService.analyzeOrderbookPressure({
            fiat: 'VES',
            bidDepthUsdt: Number(bidDepth.toFixed(2)),
            askDepthUsdt: Number(askDepth.toFixed(2)),
          });
          if (pressRes.success && pressRes.result) {
            const pr = pressRes.result as Record<string, unknown>;
            const total = Math.max(1, bidDepth + askDepth);
            const bidSharePct = Number(((bidDepth / total) * 100).toFixed(1));
            const imbalancePct = Number((((bidDepth - askDepth) / total) * 100).toFixed(1));
            this.mcpOrderbookPressure.set({
              bias: String(
                pr['dominantSide'] ?? pr['pressureBias'] ?? (imbalancePct >= 0 ? 'BID DOMINANT' : 'ASK DOMINANT'),
              ),
              imbalancePct:
                typeof pr['imbalancePct'] === 'number' ? pr['imbalancePct'] : imbalancePct,
              bidSharePct,
            });
          }
        }
      }
    } catch (err: unknown) {
      this.mcpTradeImpactResult.set({
        verdict: 'UNAVAILABLE',
        limitExceeded: null,
        currentExposureUsdt: null,
        projectedExposureUsdt: null,
        exposureUtilizationPct: null,
        maxSafeRemainingUsdt: null,
        wouldTrigger: [],
        unavailableReason: err instanceof Error ? err.message : 'mcp_impact_error',
        suggestedAction: 'Fallo al consultar impacto MCP; operación no verificada (fail-closed).',
      });
      this.toast.error(err instanceof Error ? err.message : 'Error al simular impacto MCP');
    } finally {
      this.mcpIncomeLoading.set(false);
    }
  }

  async runMcpRebalance(): Promise<void> {
    this.mcpIncomeLoading.set(true);
    try {
      const cap = this.clampMoney(this.rebalanceCapitalUsdt());
      const refRate = this.effectiveReferenceRateVes();
      if (refRate <= 0) {
        this.mcpRebalanceResult.set({
          riskMode: this.rebalanceRiskMode(),
          referenceRate: null,
          regime: 'SIN_TASA',
          allocations: [],
          unavailableReason: 'missing_live_reference_rate',
        });
        this.toast.warn('Se requiere una tasa de referencia viva para rebalancear capital.');
        return;
      }

      const res = await this.mcpService.rebalanceCapitalAllocation({
        totalCapitalUsdt: cap,
        referenceRate: refRate,
        riskMode: this.rebalanceRiskMode(),
        hourOfDay: new Date().getHours(),
      });

      if (res.success && res.result) {
        const raw = res.result as Record<string, unknown>;
        const rawAllocs = Array.isArray(raw['allocations'])
          ? (raw['allocations'] as Record<string, unknown>[])
          : [];
        const usages = this.accounts.usages();

        const allocations: NormalizedRebalanceAllocationView[] = rawAllocs
          .filter((a) => Number(a['recommendedPct'] ?? 0) > 0)
          .map((a) => {
            const custodian = String(a['custodian'] ?? a['bankCode'] ?? 'Custodio');
            const pct = Number(a['recommendedPct'] ?? 0);
            const assigned = Number(a['allocatedCapitalUsdt'] ?? 0);
            const matchedUsage = usages.find((u) =>
              custodian.toUpperCase().includes(u.account.bankCode.toUpperCase()),
            );

            let saturationLabel = 'ÓPTIMO';
            let saturationTone: NormalizedRebalanceAllocationView['saturationTone'] = 'emerald';
            if (/vault|reserve|cold|colch/i.test(custodian)) {
              saturationLabel = 'COLCHÓN';
              saturationTone = 'violet';
            } else if (/binance|hot/i.test(custodian)) {
              saturationLabel = 'LIQUIDEZ';
              saturationTone = 'cyan';
            } else if (matchedUsage) {
              const usedPct = Math.round(matchedUsage.consumedLimitPct);
              if (usedPct >= 90) {
                saturationLabel = `SAT ${usedPct}%`;
                saturationTone = 'danger';
              } else if (usedPct >= 70) {
                saturationLabel = `SAT ${usedPct}%`;
                saturationTone = 'amber';
              } else {
                saturationLabel = usedPct > 0 ? `USO ${usedPct}%` : 'DISPONIBLE';
                saturationTone = usedPct > 0 ? 'emerald' : 'cyan';
              }
            }

            return {
              custodian,
              recommendedPct: pct,
              allocatedCapitalUsdt: assigned,
              saturationLabel,
              saturationTone,
            };
          });

        const dynLim = raw['dynamicLimits'] as Record<string, unknown> | undefined;
        this.mcpRebalanceResult.set({
          riskMode: String(raw['riskMode'] ?? this.rebalanceRiskMode()),
          referenceRate:
            typeof raw['referenceRate'] === 'number' ? raw['referenceRate'] : refRate,
          regime: String(dynLim?.['regime'] ?? 'OPERATIVO'),
          allocations,
          unavailableReason:
            typeof raw['unavailableReason'] === 'string' ? raw['unavailableReason'] : null,
        });
      }
    } catch (err: unknown) {
      this.toast.error(err instanceof Error ? err.message : 'Error al rebalancear capital MCP');
    } finally {
      this.mcpIncomeLoading.set(false);
    }
  }

  async runMcpDeltaHedge(ratioPct: number): Promise<void> {
    const safeRatio = Math.min(100, Math.max(0, Math.round(ratioPct)));
    this.hedgeRatioPct.set(safeRatio);
    this.updateLocalDeltaHedge(safeRatio);
    const refRate = this.effectiveReferenceRateVes();
    const cap = this.clampMoney(this.capitalUsdt());
    if (refRate <= 0 || cap <= 0) return;
    try {
      const res = await this.mcpService.calculateDeltaNeutralHedge({
        vesBalance: Number((cap * refRate).toFixed(2)),
        usdtReferencePrice: refRate,
        targetHedgePct: safeRatio,
      });
      if (res.success && res.result) {
        const raw = res.result as Record<string, unknown>;
        const shortPerp = Number(
          raw['requiredShortHedgeUsdt'] ?? (cap * safeRatio) / 100,
        );
        const netDelta = Number((1 - safeRatio / 100).toFixed(2));
        this.mcpDeltaHedgeResult.set({
          hedgeRatioPct: safeRatio,
          shortPerpUsdt: Number(shortPerp.toFixed(2)),
          netDelta,
          devaluationProtectionPct: safeRatio,
          summary: String(
            raw['recommendedInstrument'] ??
              raw['humanInTheLoopNotice'] ??
              `Cobertura ${safeRatio}% calculada`,
          ),
        });
      }
    } catch {
      // Local deterministic fallback already updated above
    }
  }

  private updateLocalDeltaHedge(ratioPct: number): void {
    const safeRatio = Math.min(100, Math.max(0, Math.round(ratioPct)));
    const cap = this.clampMoney(this.capitalUsdt());
    this.mcpDeltaHedgeResult.set({
      hedgeRatioPct: safeRatio,
      shortPerpUsdt: Number(((cap * safeRatio) / 100).toFixed(2)),
      netDelta: Number((1 - safeRatio / 100).toFixed(2)),
      devaluationProtectionPct: safeRatio,
      summary: `Cobertura ${safeRatio}% sobre capital operativo`,
    });
  }

  async runMcpCompoundRunway(): Promise<void> {
    const refRate = this.effectiveReferenceRateVes();
    if (refRate <= 0) return;
    try {
      const res = await this.mcpService.projectCompoundRunway({
        initialCapitalUsdt: Math.max(10, this.clampMoney(this.capitalUsdt())),
        netMarginPctPerCycle: Math.max(0.1, this.cycleResult()?.roiCyclePct ?? 1.2),
        cyclesPerDay: Math.max(1, this.clampMoney(this.desiredCyclesPerDay())),
        operationalDays: 30,
        reinvestmentRatePct: this.compoundReinvestmentRate(),
        dailyBankLimitVes: this.treasuryTelemetry().totalDailyLimitVes || undefined,
        referenceRateVes: refRate,
      });
      if (res.success && res.result) {
        const raw = res.result as Record<string, unknown>;
        const wall = raw['bankingWallAlert'] as Record<string, unknown> | null | undefined;
        const firstDay = wall?.['firstDayExceeded'];
        const wallMsg = wall
          ? String(
              wall['recommendation'] ??
                `Muro bancario estimado en día ${typeof firstDay === 'number' ? firstDay : '?'}.`,
            )
          : null;
        this.mcpRunwayResult.set({
          operationalDays: Number(raw['operationalDays'] ?? 30),
          projectedFinalCapitalUsdt:
            typeof raw['projectedFinalCapitalUsdt'] === 'number'
              ? raw['projectedFinalCapitalUsdt']
              : null,
          totalNetProfitUsdt:
            typeof raw['totalNetProfitUsdt'] === 'number' ? raw['totalNetProfitUsdt'] : null,
          hasReachedBankingWall: Boolean(raw['hasReachedBankingWall'] || wall),
          bankingWallMessage: wallMsg,
        });
      }
    } catch {
      // Non-blocking preview enrichment
    }
  }
}
