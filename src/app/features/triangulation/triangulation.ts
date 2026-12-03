import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  calculateTriangularArbitrage,
  computeNormalizedTriangularWaterfall,
  evaluateTriangularSlippageRisk,
  resolveTriangularAssetVolatility,
  DEFAULT_TRIANGULAR_PRESETS,
  type ExchangeLeg,
  type NormalizedTriangularWaterfall,
  type Operation,
  type SlippageRiskGuardResult,
  type TriangularArbitrageResult,
  type TriangularRoutePreset,
} from '@p2p/core';
import { StorageService } from '../../core/storage';
import { ToastService } from '../../core/toast.service';
import { AccountsService } from '../../core/accounts.service';
import { McpService } from '../../core/mcp.service';
import {
  TriangulationIntelligenceService,
  formatLiveRate,
  type LegFeedStatus,
  type LiveRate,
  type McpTacticalReport,
} from '../../core/triangulation-intelligence.service';
import { SyntheticStablesTabComponent } from './components/synthetic-stables-tab.component';
import { CrossExchangeTabComponent } from './components/cross-exchange-tab.component';

export type TriangulationHubTab = 'routes' | 'synthetic' | 'cross-exchange';

export interface ScannedRouteRow {
  preset: TriangularRoutePreset;
  result: TriangularArbitrageResult;
  legStatuses: [LegFeedStatus, LegFeedStatus, LegFeedStatus];
  liveLegCount: number;
  isFullyLive: boolean;
}

export interface McpRiskAuditResult {
  checkedAt: string;
  approved: boolean;
  riskVerdict: string;
  volatilityLabel: string;
  summary: string;
  degraded: boolean;
}

const OPS_KEY = 'p2p.operations';

@Component({
  selector: 'app-triangulation',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SyntheticStablesTabComponent,
    CrossExchangeTabComponent,
  ],
  templateUrl: './triangulation.html',
  styleUrls: ['./triangulation.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
})
export class Triangulation implements OnInit, OnDestroy {
  private readonly storage = inject(StorageService);
  private readonly toast = inject(ToastService);
  private readonly accountsService = inject(AccountsService);
  private readonly mcp = inject(McpService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  readonly intelligence = inject(TriangulationIntelligenceService);

  readonly presets = DEFAULT_TRIANGULAR_PRESETS;
  readonly activeTab = signal<TriangulationHubTab>('routes');
  readonly selectedPresetId = signal<string>(this.presets[0].id);

  readonly initialAmount = signal<number>(1000);
  readonly isSettling = signal<boolean>(false);
  readonly lastSettledId = signal<string | null>(null);
  readonly isAuditingRisk = signal<boolean>(false);
  readonly mcpRiskAudit = signal<McpRiskAuditResult | null>(null);

  // Spot fee tier & IGTF 3% toggle
  readonly spotFeeTiers = [
    { label: '0% Promo', value: 0 },
    { label: '0.075% BNB', value: 0.075 },
    { label: '0.10% Estándar', value: 0.1 },
  ] as const;
  readonly selectedSpotFeePct = signal<number>(0.1);
  readonly igtfEnabled = signal<boolean>(false);

  // Auto-Sync en vivo cada 30 segundos
  readonly autoSync = signal<boolean>(false);
  private autoSyncTimer: ReturnType<typeof setInterval> | null = null;

  // Flight Plan (Checklist de ejecución de 3 tramos)
  readonly step1Done = signal<boolean>(false);
  readonly step2Done = signal<boolean>(false);
  readonly step3Done = signal<boolean>(false);

  readonly activePreset = computed<TriangularRoutePreset>(() => {
    const found = this.presets.find((p) => p.id === this.selectedPresetId());
    return found ?? this.presets[0];
  });

  // Editable legs for What-If tuning
  readonly leg1Price = signal<number>(this.presets[0].legs[0].price);
  readonly leg1Fee = signal<number>(this.presets[0].legs[0].feePct);
  readonly leg1BankingFee = signal<number>(this.presets[0].legs[0].bankingFeePct ?? 0);

  readonly leg2Price = signal<number>(this.presets[0].legs[1].price);
  readonly leg2Fee = signal<number>(this.presets[0].legs[1].feePct);
  readonly leg2BankingFee = signal<number>(this.presets[0].legs[1].bankingFeePct ?? 0);

  readonly leg3Price = signal<number>(this.presets[0].legs[2].price);
  readonly leg3Fee = signal<number>(this.presets[0].legs[2].feePct);
  readonly leg3BankingFee = signal<number>(this.presets[0].legs[2].bankingFeePct ?? 0);

  private readonly manualOverrides = signal<[boolean, boolean, boolean]>([false, false, false]);

  readonly settlementMinutes = signal<number>(25);

  formatRate(rate: LiveRate | undefined, digits = 2): string {
    if (!rate) return 'no disponible';
    return formatLiveRate(rate, digits);
  }

  absentHint(rate: LiveRate | undefined): string | null {
    if (!rate) return 'Sin fuente configurada';
    if (rate.value !== null) {
      return rate.source ? `Fuente: ${rate.source}` : null;
    }
    const reason = rate.unavailableReason ? ` (${rate.unavailableReason})` : '';
    return `Sin dato: se tomaría de ${rate.expectedSource}${reason}`;
  }

  clampPositive(raw: unknown, fallback = 0.0001): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return n;
  }

  clampPct(raw: unknown, max = 20): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(max, n);
  }

  clampCapital(raw: unknown): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 1) return 1;
    return Math.min(100_000_000, n);
  }

  onLegPriceEdit(legIndex: 0 | 1 | 2, raw: unknown): void {
    const safe = this.clampPositive(raw, 0.0001);
    if (legIndex === 0) this.leg1Price.set(safe);
    if (legIndex === 1) this.leg2Price.set(safe);
    if (legIndex === 2) this.leg3Price.set(safe);
    this.manualOverrides.update((cur) => {
      const next: [boolean, boolean, boolean] = [...cur];
      next[legIndex] = true;
      return next;
    });
  }

  applySpotFeeTier(feePct: number): void {
    this.selectedSpotFeePct.set(feePct);
    const p = this.activePreset();
    p.legs.forEach((leg, idx) => {
      if (leg.platform.toLowerCase().includes('spot')) {
        if (idx === 0) this.leg1Fee.set(feePct);
        if (idx === 1) this.leg2Fee.set(feePct);
        if (idx === 2) this.leg3Fee.set(feePct);
      }
    });
  }

  toggleIgtf(): void {
    const next = !this.igtfEnabled();
    this.igtfEnabled.set(next);
    const p = this.activePreset();
    p.legs.forEach((leg, idx) => {
      const isForeignFiatLeg =
        leg.fromCurrency === 'USD' ||
        leg.toCurrency === 'USD' ||
        leg.fromCurrency === 'EUR' ||
        leg.toCurrency === 'EUR';
      if (!isForeignFiatLeg) return;
      const baseBank = leg.bankingFeePct ?? 0;
      const nextFee = next ? baseBank + 3 : baseBank;
      if (idx === 0) this.leg1BankingFee.set(nextFee);
      if (idx === 1) this.leg2BankingFee.set(nextFee);
      if (idx === 2) this.leg3BankingFee.set(nextFee);
    });
  }

  readonly liveP2pBooksCount = computed<number>(() => {
    const r = this.intelligence.liveRates();
    let count = 0;
    if (r.binanceVesBuy.status === 'live' && r.binanceVesSell.status === 'live') count++;
    if (r.binanceUsdcVesBuy?.status === 'live' && r.binanceUsdcVesSell?.status === 'live') count++;
    if (r.binanceFdusdVesBuy?.status === 'live' && r.binanceFdusdVesSell?.status === 'live') count++;
    if (r.binanceEurVesBuy?.status === 'live' && r.binanceEurVesSell?.status === 'live') count++;
    return count;
  });

  readonly bcvPhaseLabel = computed<string>(() => {
    const bcv = this.intelligence.bcvStatus();
    if (bcv.inWindow) return `VENTANA ACTIVA (${bcv.intensity})`;
    if (bcv.intensity === 'HIGH' || bcv.intensity === 'EXTREME') return `PRE-INTERVENCIÓN (${bcv.intensity})`;
    if (bcv.intensity === 'MEDIUM') return 'FASE MEDIA';
    return 'FUERA DE VENTANA';
  });

  /**
   * Scanner Matrix: Computes live arbitrage & provenance for all preset routes simultaneously.
   */
  readonly scannedRouteRows = computed<ScannedRouteRow[]>(() => {
    const rates = this.intelligence.liveRates();
    return this.presets.map((p) => {
      const amount = this.defaultCapitalForCurrency(p.initialCurrency);
      const applied = this.intelligence.applyLiveRatesWithProvenance(
        [{ ...p.legs[0] }, { ...p.legs[1] }, { ...p.legs[2] }],
        rates,
        p.id,
      );
      const result = calculateTriangularArbitrage(p.id, p.name, amount, applied.legs);
      return {
        preset: p,
        result,
        legStatuses: applied.legStatuses,
        liveLegCount: applied.liveLegCount,
        isFullyLive: applied.isFullyLive,
      };
    });
  });

  readonly scannedRoutes = computed<TriangularArbitrageResult[]>(() =>
    this.scannedRouteRows().map((row) => row.result),
  );

  /**
   * Identifies the Golden Route: prioritizes fully-live profitable routes first.
   */
  readonly goldenRouteId = computed<string>(() => {
    const rows = this.scannedRouteRows();
    if (rows.length === 0) return this.presets[0].id;

    const liveProfitable = rows.filter((r) => r.isFullyLive && r.result.isProfitable);
    if (liveProfitable.length > 0) {
      return [...liveProfitable].sort((a, b) => b.result.hourlyRoiPct - a.result.hourlyRoiPct)[0].preset.id;
    }

    const fullyLive = rows.filter((r) => r.isFullyLive);
    if (fullyLive.length > 0) {
      return [...fullyLive].sort((a, b) => b.result.roiPct - a.result.roiPct)[0].preset.id;
    }

    const profitable = rows.filter((r) => r.result.isProfitable);
    if (profitable.length > 0) {
      return [...profitable].sort((a, b) => b.result.hourlyRoiPct - a.result.hourlyRoiPct)[0].preset.id;
    }

    return [...rows].sort((a, b) => b.result.roiPct - a.result.roiPct)[0].preset.id;
  });

  readonly goldenRouteRow = computed<ScannedRouteRow | null>(() => {
    const id = this.goldenRouteId();
    return this.scannedRouteRows().find((r) => r.preset.id === id) ?? null;
  });

  readonly activeLegs = computed<[ExchangeLeg, ExchangeLeg, ExchangeLeg]>(() => {
    const p = this.activePreset();
    return [
      {
        ...p.legs[0],
        price: Math.max(0.000001, this.leg1Price()),
        feePct: Math.max(0, this.leg1Fee()),
        bankingFeePct: Math.max(0, this.leg1BankingFee()),
      },
      {
        ...p.legs[1],
        price: Math.max(0.000001, this.leg2Price()),
        feePct: Math.max(0, this.leg2Fee()),
        bankingFeePct: Math.max(0, this.leg2BankingFee()),
      },
      {
        ...p.legs[2],
        price: Math.max(0.000001, this.leg3Price()),
        feePct: Math.max(0, this.leg3Fee()),
        bankingFeePct: Math.max(0, this.leg3BankingFee()),
      },
    ];
  });

  readonly activeLegStatuses = computed<[LegFeedStatus, LegFeedStatus, LegFeedStatus]>(() => {
    const p = this.activePreset();
    const rates = this.intelligence.liveRates();
    const base = this.intelligence.applyLiveRatesWithProvenance(
      [{ ...p.legs[0] }, { ...p.legs[1] }, { ...p.legs[2] }],
      rates,
      p.id,
    ).legStatuses;
    const overrides = this.manualOverrides();
    return [
      overrides[0] ? 'MANUAL' : base[0],
      overrides[1] ? 'MANUAL' : base[1],
      overrides[2] ? 'MANUAL' : base[2],
    ];
  });

  readonly activeVerifiedLegCount = computed<number>(
    () => this.activeLegStatuses().filter((s) => s !== 'UNAVAILABLE').length,
  );

  readonly calculationResult = computed<TriangularArbitrageResult>(() => {
    const p = this.activePreset();
    return calculateTriangularArbitrage(
      p.id,
      p.name,
      Math.max(0, this.initialAmount()),
      this.activeLegs(),
    );
  });

  readonly tacticalReport = computed<McpTacticalReport>(() =>
    this.intelligence.generateTacticalReport(this.calculationResult()),
  );

  /**
   * Asset-class volatility guard (replaces hardcoded BTC 60%).
   */
  readonly routeVolatility = computed(() => {
    const legs = this.activeLegs();
    const currencies = legs.flatMap((l) => [l.fromCurrency, l.toCurrency]);
    return resolveTriangularAssetVolatility(currencies);
  });

  readonly slippageGuard = computed<SlippageRiskGuardResult>(() => {
    const res = this.calculationResult();
    const vol = this.routeVolatility();
    return evaluateTriangularSlippageRisk({
      initialSpreadPct: res.roiPct,
      volatileAsset: vol.volatileAsset,
      estimatedSettlementMinutes: this.settlementMinutes(),
      annualizedVolatilityPct: vol.annualizedVolatilityPct,
    });
  });

  /**
   * FX-normalized waterfall in initialCurrency (zero cross-currency summation bug).
   */
  readonly feeWaterfall = computed<NormalizedTriangularWaterfall>(() =>
    computeNormalizedTriangularWaterfall(this.calculationResult(), this.activeLegs()),
  );

  readonly bottleneckInfo = computed<{ legNumber: number; reason: string }>(() => {
    const wf = this.feeWaterfall();
    const legNumber = wf.bottleneckLegIndex + 1;
    return {
      legNumber,
      reason: `Mayor impacto normalizado en ${wf.currency} ubicado en el Tramo ${legNumber}.`,
    };
  });

  readonly capitalLimits = computed(() => {
    const cur = this.activePreset().initialCurrency;
    if (cur === 'USDT') {
      return { min: 100, max: 10000, step: 50, presets: [250, 500, 1000, 2500, 5000] };
    }
    if (cur === 'COP') {
      return {
        min: 500000,
        max: 50000000,
        step: 250000,
        presets: [1000000, 2500000, 5000000, 10000000, 20000000],
      };
    }
    return { min: 5000, max: 500000, step: 2500, presets: [25000, 50000, 100000, 250000, 500000] };
  });

  readonly capitalUsdNormalized = computed<number>(() => {
    const cur = this.activePreset().initialCurrency;
    const amt = this.initialAmount();
    if (cur === 'USDT' || cur === 'USDC' || cur === 'FDUSD' || cur === 'USD') return amt;
    const vesRate = this.intelligence.liveRates().binanceVesSell.value;
    if (cur === 'VES' && vesRate && vesRate > 0) return Math.round(amt / vesRate);
    return 1000;
  });

  readonly flightPlanProgressPct = computed<number>(() => {
    let count = 0;
    if (this.step1Done()) count++;
    if (this.step2Done()) count++;
    if (this.step3Done()) count++;
    return Math.round((count / 3) * 100);
  });

  readonly institutionalVerdict = computed<{
    label: string;
    tone: 'live' | 'warn' | 'danger' | 'blocked';
    detail: string;
  }>(() => {
    const res = this.calculationResult();
    if (!res.isValidCycle) {
      return {
        label: 'CICLO DISCONTINUO',
        tone: 'danger',
        detail: res.cycleValidationError ?? 'Las divisas de los 3 tramos no cierran un ciclo continuo.',
      };
    }

    const report = this.tacticalReport();
    const guard = this.slippageGuard();
    const riskAudit = this.mcpRiskAudit();
    const verifiedCount = this.activeVerifiedLegCount();

    if (verifiedCount < 3) {
      return {
        label: `FEED PARCIAL (${verifiedCount}/3)`,
        tone: 'blocked',
        detail: 'Faltan puntas en vivo o confirmación manual en uno o más tramos antes de operar.',
      };
    }
    if (riskAudit && !riskAudit.approved) {
      return {
        label: 'BLOQUEADO POR RIESGO MCP',
        tone: 'danger',
        detail: riskAudit.summary,
      };
    }
    if (!report.executionAllowed || guard.recommendation === 'NO_OPERAR_RIESGO_VOLATILIDAD') {
      return {
        label: 'NO OPERAR',
        tone: 'danger',
        detail: guard.rationale,
      };
    }
    if (res.riskLevel === 'MEDIUM' || res.riskLevel === 'HIGH') {
      return {
        label: 'OPERAR CON CAUTELA',
        tone: 'warn',
        detail: guard.rationale,
      };
    }
    return {
      label: 'EJECUTABLE · APROBADO',
      tone: 'live',
      detail: `Margen neto +${res.roiPct.toFixed(2)}% supera VaR 95% (${guard.worstCaseSlippagePct.toFixed(2)}%).`,
    };
  });

  ngOnInit(): void {
    const tabParam = this.route?.snapshot.queryParamMap.get('tab');
    if (tabParam === 'synthetic' || tabParam === 'cross-exchange' || tabParam === 'routes') {
      this.activeTab.set(tabParam);
    }
    void this.syncRatesWithMcp(true);
  }

  ngOnDestroy(): void {
    this.stopAutoSync();
  }

  setTab(tab: TriangulationHubTab): void {
    this.activeTab.set(tab);
  }

  openRemittances(): void {
    void this.router?.navigate(['/remittances']);
  }

  private defaultCapitalForCurrency(currency: string): number {
    if (currency === 'USDT' || currency === 'USDC' || currency === 'FDUSD' || currency === 'USD') {
      return 1000;
    }
    if (currency === 'COP') return 5_000_000;
    return 50_000;
  }

  toggleAutoSync(): void {
    const next = !this.autoSync();
    this.autoSync.set(next);
    if (next) {
      this.toast.info('Sincronización en vivo activada (cada 30s).', 'MCP Stream');
      this.autoSyncTimer = setInterval(() => {
        if (this.autoSync() && !this.intelligence.isSyncingMarket()) {
          void this.syncRatesWithMcp(true);
        }
      }, 30000);
    } else {
      this.stopAutoSync();
      this.toast.info('Sincronización automática pausada.', 'MCP Stream');
    }
  }

  stopAutoSync(): void {
    this.autoSync.set(false);
    if (this.autoSyncTimer) {
      clearInterval(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
  }

  onSelectPreset(presetId: string): void {
    this.selectedPresetId.set(presetId);
    const p = this.activePreset();
    const rates = this.intelligence.liveRates();
    const applied = this.intelligence.applyLiveRatesWithProvenance(
      [{ ...p.legs[0] }, { ...p.legs[1] }, { ...p.legs[2] }],
      rates,
      p.id,
    );

    this.leg1Price.set(applied.legs[0].price);
    this.leg1Fee.set(applied.legs[0].feePct);
    this.leg1BankingFee.set(applied.legs[0].bankingFeePct ?? 0);

    this.leg2Price.set(applied.legs[1].price);
    this.leg2Fee.set(applied.legs[1].feePct);
    this.leg2BankingFee.set(applied.legs[1].bankingFeePct ?? 0);

    this.leg3Price.set(applied.legs[2].price);
    this.leg3Fee.set(applied.legs[2].feePct);
    this.leg3BankingFee.set(applied.legs[2].bankingFeePct ?? 0);

    this.manualOverrides.set([false, false, false]);
    this.igtfEnabled.set(false);
    this.initialAmount.set(this.defaultCapitalForCurrency(p.initialCurrency));
    this.resetFlightPlan();
  }

  setQuickAmount(amount: number): void {
    this.initialAmount.set(this.clampCapital(amount));
  }

  toggleStep(step: 1 | 2 | 3): void {
    if (step === 1) this.step1Done.update((v) => !v);
    if (step === 2) this.step2Done.update((v) => !v);
    if (step === 3) this.step3Done.update((v) => !v);
  }

  resetFlightPlan(): void {
    this.step1Done.set(false);
    this.step2Done.set(false);
    this.step3Done.set(false);
  }

  async syncRatesWithMcp(_silent = false): Promise<void> {
    const p = this.activePreset();
    const updated = await this.intelligence.syncLiveRates(this.activeLegs(), p.id);
    if (updated) {
      this.leg1Price.set(updated[0].price);
      this.leg2Price.set(updated[1].price);
      this.leg3Price.set(updated[2].price);
      this.manualOverrides.set([false, false, false]);
    }
  }

  applyLivePricesToCurrentRoute(): void {
    const p = this.activePreset();
    const rates = this.intelligence.liveRates();
    const applied = this.intelligence.applyLiveRatesWithProvenance(
      [{ ...p.legs[0] }, { ...p.legs[1] }, { ...p.legs[2] }],
      rates,
      p.id,
    );
    this.leg1Price.set(applied.legs[0].price);
    this.leg2Price.set(applied.legs[1].price);
    this.leg3Price.set(applied.legs[2].price);
    this.manualOverrides.set([false, false, false]);
    this.toast.info(
      `Precios en vivo aplicados (${applied.liveLegCount}/3 tramos con feed verificado).`,
      'Precios en Vivo',
    );
  }

  async runMcpRiskAudit(): Promise<void> {
    if (this.isAuditingRisk()) return;
    this.isAuditingRisk.set(true);
    try {
      await this.syncRatesWithMcp(true);
      const res = this.calculationResult();
      const rates = this.intelligence.liveRates();
      const tradeUsdt = this.capitalUsdNormalized();

      const riskPromise = this.mcp.evaluateTradeRisk({
        tradeAmountUsdt: tradeUsdt,
        fiatCurrency: res.initialCurrency,
        currentCapitalUsdt: Math.max(tradeUsdt * 2, 2000),
        currentSpreadPct: res.roiPct,
      });

      const volPromise =
        rates.parallelAvg.value !== null && rates.bcvUsd.value !== null
          ? this.mcp.forecastVolatilityWindow({
              parallelRate: rates.parallelAvg.value,
              bcvRate: rates.bcvUsd.value,
              currentSpreadPct: res.roiPct,
            })
          : Promise.resolve(null);

      const [riskRes, volRes] = await Promise.all([riskPromise, volPromise]);
      const riskObj =
        riskRes?.success && riskRes.result && typeof riskRes.result === 'object'
          ? (riskRes.result as Record<string, unknown>)
          : null;
      const volObj =
        volRes?.success && volRes.result && typeof volRes.result === 'object'
          ? (volRes.result as Record<string, unknown>)
          : null;

      const approved =
        riskObj && typeof riskObj['allowed'] === 'boolean'
          ? (riskObj['allowed'] as boolean)
          : riskObj && typeof riskObj['approved'] === 'boolean'
            ? (riskObj['approved'] as boolean)
            : res.isProfitable && this.slippageGuard().recommendation === 'OPERAR';

      const riskVerdict = riskObj
        ? String(riskObj['riskLevel'] ?? riskObj['verdict'] ?? (approved ? 'APROBADO' : 'BLOQUEADO'))
        : 'LOCAL_ONLY';

      const volatilityLabel = volObj
        ? String(volObj['regime'] ?? volObj['volatilityLevel'] ?? volObj['riskLevel'] ?? 'ESTABLE')
        : 'SIN_FEED_BCV';

      const summary =
        riskObj && typeof riskObj['reason'] === 'string'
          ? (riskObj['reason'] as string)
          : approved
            ? `Riesgo MCP aprobado para ${tradeUsdt} USDT (ROI ${res.roiPct.toFixed(2)}%, régimen ${volatilityLabel}).`
            : `Operación observada por guardia de riesgo (ROI ${res.roiPct.toFixed(2)}%, régimen ${volatilityLabel}).`;

      this.mcpRiskAudit.set({
        checkedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        approved,
        riskVerdict,
        volatilityLabel,
        summary,
        degraded: !riskObj,
      });

      this.toast.info('Auditoría de riesgo y volatilidad MCP completada.', 'Riesgo MCP');
    } finally {
      this.isAuditingRisk.set(false);
    }
  }

  copyCycleSummary(): void {
    const res = this.calculationResult();
    const report = this.tacticalReport();
    const wf = this.feeWaterfall();
    const text = `[PLAN DE VUELO - TRIANGULACIÓN MULTIDIVISA]
Ruta: ${res.routeName} (${res.initialCurrency})
Capital Inicial: ${res.initialAmount.toLocaleString('es-VE')} ${res.initialCurrency}
Capital Final: ${res.finalAmount.toLocaleString('es-VE')} ${res.initialCurrency}
Retorno Neto: ${res.netProfit >= 0 ? '+' : ''}${res.netProfit.toFixed(2)} ${res.initialCurrency} (ROI: ${res.roiPct.toFixed(2)}% | ${res.hourlyRoiPct.toFixed(2)}%/h)
Costos Normalizados: ${wf.totalFees.toFixed(2)} ${wf.currency} (Plataforma ${wf.platformFees.toFixed(2)}, Banco ${wf.bankingFees.toFixed(2)}, Fijo ${wf.fixedFees.toFixed(2)})
Duración Estimada: ${res.totalDurationMinutes} min | Breakeven Tramo 3: ${res.breakevenPriceLeg3.toFixed(4)}
Riesgo: ${res.riskLevel} | Fase BCV: ${this.bcvPhaseLabel()}
Cobertura: ${report.hedgeAdvice.needed ? report.hedgeAdvice.reason : 'No requerida'}`;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    this.toast.info('Resumen del plan de vuelo copiado al portapapeles.', 'Plan de Vuelo');
  }

  /**
   * Settle to Ledger with strict currency normalization:
   * - Never writes raw VES/COP into `usdtAmount`
   * - Derives authentic `pair` ('EUR' | 'USDT')
   * - Computes real leg `durationMs` from `estimatedDurationMinutes`
   */
  settleCycleToLedger(): void {
    const res = this.calculationResult();
    const legs = this.activeLegs();
    if (!res || res.steps.length < 3 || !res.isValidCycle || res.initialAmount <= 0) {
      this.toast.error('No se puede liquidar un ciclo inválido o con monto en cero.', 'Bitácora');
      return;
    }

    this.isSettling.set(true);
    const cycleTag = crypto.randomUUID().slice(0, 8).toUpperCase();
    const now = new Date().toISOString();
    const liveVesRate = this.intelligence.liveRates().binanceVesSell.value;

    try {
      const opsToInsert: Operation[] = res.steps.map((step, idx) => {
        const leg = legs[idx];
        const isVesLeg = step.fromCurrency === 'VES' || step.toCurrency === 'VES';
        const isEurLeg = step.fromCurrency === 'EUR' || step.toCurrency === 'EUR';
        const pair: 'USDT' | 'EUR' = isEurLeg ? 'EUR' : 'USDT';

        const opType: 'buy' | 'sell' | 'assign' =
          step.toCurrency === 'VES' && (step.fromCurrency === 'USDT' || step.fromCurrency === 'USDC' || step.fromCurrency === 'FDUSD' || step.fromCurrency === 'EUR')
            ? 'sell'
            : step.fromCurrency === 'VES' && (step.toCurrency === 'USDT' || step.toCurrency === 'USDC' || step.toCurrency === 'FDUSD' || step.toCurrency === 'EUR')
              ? 'buy'
              : 'assign';

        const vesAmount = isVesLeg
          ? step.fromCurrency === 'VES'
            ? step.inputAmount
            : step.outputAmount
          : 0;

        let usdtAmount = 0;
        if (step.fromCurrency === 'USDT') {
          usdtAmount = step.inputAmount;
        } else if (step.toCurrency === 'USDT') {
          usdtAmount = step.outputAmount;
        } else if (
          step.fromCurrency === 'USDC' ||
          step.fromCurrency === 'FDUSD' ||
          step.fromCurrency === 'USD'
        ) {
          usdtAmount = step.inputAmount;
        } else if (
          step.toCurrency === 'USDC' ||
          step.toCurrency === 'FDUSD' ||
          step.toCurrency === 'USD'
        ) {
          usdtAmount = step.outputAmount;
        } else if (vesAmount > 0 && liveVesRate && liveVesRate > 0) {
          usdtAmount = vesAmount / liveVesRate;
        }

        const rawFees = step.percentageFeeAmount + step.bankingFeeAmount + step.fixedFeeAmount;
        const feesVes = isVesLeg
          ? step.toCurrency === 'VES'
            ? rawFees
            : step.price > 0
              ? rawFees * step.price
              : 0
          : liveVesRate && liveVesRate > 0 && usdtAmount > 0
            ? rawFees * liveVesRate
            : 0;

        const durationMs = Math.max(1, leg?.estimatedDurationMinutes ?? 1) * 60_000;

        return {
          id: crypto.randomUUID(),
          timestamp: now,
          type: opType,
          pair,
          vesAmount: Math.round(vesAmount * 100) / 100,
          usdtAmount: Math.round(usdtAmount * 100) / 100,
          price: step.price,
          merchantNote: `Ciclo #${cycleTag}: ${step.platform} (${step.paymentMethod})`,
          fees: Math.round(feesVes * 100) / 100,
          notes: `[Triangulación ${res.routeName}] Tramo ${idx + 1}/3: ${step.fromCurrency} -> ${step.toCurrency} | PnL Ciclo: ${res.netProfit >= 0 ? '+' : ''}${res.netProfit.toFixed(2)} ${res.initialCurrency} (ROI ${res.roiPct.toFixed(2)}%)`,
          errorFree: true,
          durationMs,
        };
      });

      const currentOps: Operation[] = this.storage.get<Operation[]>(OPS_KEY) ?? [];
      this.storage.set(OPS_KEY, [...currentOps, ...opsToInsert]);
      this.accountsService.refreshLedger();

      this.lastSettledId.set(cycleTag);
      this.toast.success(
        `Ciclo #${cycleTag} asentado en Bitácora (${res.netProfit >= 0 ? '+' : ''}${res.netProfit.toFixed(2)} ${res.initialCurrency} PnL).`,
        'Bitácora',
      );
      this.step1Done.set(true);
      this.step2Done.set(true);
      this.step3Done.set(true);
    } catch {
      this.toast.error('Error al asentar el ciclo en la bitácora contable.', 'Bitácora');
    } finally {
      this.isSettling.set(false);
    }
  }
}
