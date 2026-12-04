import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ViewEncapsulation,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_REMITTANCE_CORRIDORS,
  REMITTANCE_MAX_PCT,
  calculateRemittanceQuote,
  convertUsdVes,
  formatCurrencyAmount,
  formatQuoteRate,
  formatRemittanceWhatsAppMessage,
  type RemittanceCorridorConfig,
  type RemittanceQuoteResult,
  type UsdVesConversionLine,
  type UsdVesConversionResult,
  type UsdVesDirection,
} from '@p2p/core';
import { BinanceP2pService } from '../../core/binance-p2p.service';
import { CotizaveService } from '../../core/cotizave.service';
import { ToastService } from '../../core/toast.service';
import { McpService } from '../../core/mcp.service';
import { FintechPayrollTabComponent } from './components/fintech-payroll-tab.component';
import {
  ComplianceLedgerTabComponent,
  type RemittanceSettlementDraft,
} from './components/compliance-ledger-tab.component';
import { PlatformCapabilityService } from '../../core/platform-capability.service';
import { MobileRemittancesViewComponent } from './components/mobile-remittances-view.component';

export type RemittanceWorkspaceTab =
  | 'USD_VES_DUAL'
  | 'CORRIDORS'
  | 'FINTECH_PAYROLL'
  | 'COMPLIANCE_LEDGER';

export type RateFeedProvenance = 'LIVE' | 'MANUAL' | 'REFERENCE' | 'UNAVAILABLE';

@Component({
  selector: 'app-remittances',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    FintechPayrollTabComponent,
    ComplianceLedgerTabComponent,
    MobileRemittancesViewComponent,
  ],
  templateUrl: './remittances.component.html',
  styleUrl: './remittances.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
})
export class RemittancesComponent {
  readonly platform = inject(PlatformCapabilityService, { optional: true });
  private readonly binanceService = inject(BinanceP2pService);
  private readonly cotizaveService = inject(CotizaveService, { optional: true });
  private readonly toastService = inject(ToastService);
  private readonly mcpService = inject(McpService, { optional: true });
  private readonly destroyRef = inject(DestroyRef, { optional: true });

  readonly corridors = DEFAULT_REMITTANCE_CORRIDORS;

  /** Active workspace tab (defaults to USD_VES_DUAL for backward compatibility). */
  readonly activeTab = signal<RemittanceWorkspaceTab>('USD_VES_DUAL');

  /** Tracks which quote tab (Dual vs Corridors) initiated the settlement handoff to Tab 4. */
  readonly lastQuoteSource = signal<'USD_VES_DUAL' | 'CORRIDORS'>('USD_VES_DUAL');

  /** Reactive wall-clock ms refreshed every 30s and on copy/dispatch (never impure Date.now() in computed). */
  readonly clockMs = signal<number>(Date.now());

  // ─── Shared Desk & Validity Settings ───
  readonly deskName = signal<string>('Mesa P2P Caracas');
  readonly contactNumber = signal<string>('');
  readonly validityMinutes = signal<number>(15);
  readonly igtfEnabled = signal<boolean>(false);
  readonly isSyncingMarket = signal<boolean>(false);
  readonly isDispatchingMcp = signal<boolean>(false);
  readonly lastSettledOpTag = signal<string | null>(null);

  // ─── Tab 1: USD ⇄ VES Dual Converter State ───
  readonly usdVesDirection = signal<UsdVesDirection>('USD_TO_VES');
  readonly usdVesAmount = signal<number>(100);
  readonly usdVesDeskMarginPct = signal<number>(2.5);
  readonly usdVesCustomBcvRate = signal<number | null>(null);
  readonly usdVesCustomP2pRate = signal<number | null>(null);
  readonly usdVesCopied = signal<boolean>(false);

  // ─── Tab 2: Multicurrency Corridors State ───
  readonly selectedCorridorId = signal<string>(DEFAULT_REMITTANCE_CORRIDORS[0].id);
  readonly calculationMode = signal<'BY_SEND_AMOUNT' | 'BY_RECEIVE_AMOUNT'>('BY_SEND_AMOUNT');
  readonly amount = signal<number>(500000);
  readonly originCryptoRate = signal<number>(DEFAULT_REMITTANCE_CORRIDORS[0].typicalOriginCryptoRate);
  readonly destCryptoRate = signal<number>(0);
  readonly operatorMarginPct = signal<number>(DEFAULT_REMITTANCE_CORRIDORS[0].defaultOperatorMarginPct);
  readonly bankingFeePct = signal<number>(DEFAULT_REMITTANCE_CORRIDORS[0].defaultBankingFeePct);
  readonly bankingFixedFee = signal<number>(DEFAULT_REMITTANCE_CORRIDORS[0].defaultBankingFixedFee);
  readonly copied = signal<boolean>(false);

  /** Live multi-fiat P2P rates fetched via MCP get_binance_p2p_orderbook (e.g. COP, PEN, BRL, CLP, EUR). */
  readonly liveFiatBooks = signal<Record<string, { buy: number; sell: number; updatedAt: string }>>({});
  private readonly manualOriginOverride = signal<boolean>(false);
  private readonly manualDestOverride = signal<boolean>(false);

  private usdVesCopyTimer: ReturnType<typeof setTimeout> | null = null;
  private corridorCopyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Hydrate live BCV & Binance P2P on mount (never rely on stale defaults)
    void this.cotizaveService?.refreshIfStale?.();
    if (typeof this.binanceService.fetchMarketDepth === 'function') {
      void this.binanceService.fetchMarketDepth();
    }

    // Reactive clock tick cleaned up via DestroyRef
    const tick = setInterval(() => this.clockMs.set(Date.now()), 30_000);
    this.destroyRef?.onDestroy(() => {
      clearInterval(tick);
      if (this.usdVesCopyTimer) clearTimeout(this.usdVesCopyTimer);
      if (this.corridorCopyTimer) clearTimeout(this.corridorCopyTimer);
    });

    // Sync live VES book into corridor side ONLY when the operator has not manually overridden it
    try {
      effect(() => {
        const rate = this.liveRateSide();
        if (rate === null || rate <= 0) return;
        const c = this.activeCorridor();
        if (c.destCurrency === 'VES' && !this.manualDestOverride()) {
          this.destCryptoRate.set(rate);
        } else if (c.originCurrency === 'VES' && !this.manualOriginOverride()) {
          this.originCryptoRate.set(rate);
        }
      });
    } catch {
      // Safe fallback when instantiated via plain Injector.create in unit tests
      const rate = this.liveRateSide();
      if (rate !== null && rate > 0) {
        this.destCryptoRate.set(rate);
      }
    }
  }

  // ─── Live Market Rate Resolution (ZERO silent 70/100/98.5 fallbacks) ───

  readonly liveBcvRate = computed<number | null>(() => {
    const rates = this.cotizaveService?.ratesByMarket?.();
    const bcv = rates?.['oficial']?.mid ?? rates?.['bcv']?.mid ?? null;
    return typeof bcv === 'number' && Number.isFinite(bcv) && bcv > 0 ? bcv : null;
  });

  readonly bcvProvenance = computed<'live' | 'restored' | 'none'>(() => {
    if (this.liveBcvRate() === null) return 'none';
    return this.cotizaveService?.ratesProvenance?.() ?? 'live';
  });

  /** Canonical ASK (higher VES price to buy USDT with VES). Null when no live book exists. */
  readonly liveP2pBuyRate = computed<number | null>(() => {
    const depth = this.binanceService.marketDepth();
    if (!depth) return null;
    const buy = depth.bestBuyPrice;
    const sell = depth.bestSellPrice;
    if (!Number.isFinite(buy) || !Number.isFinite(sell) || buy <= 0 || sell <= 0) return null;
    return Math.max(buy, sell);
  });

  /** Canonical BID (lower VES price received when selling USDT for VES). Null when no live book exists. */
  readonly liveP2pSellRate = computed<number | null>(() => {
    const depth = this.binanceService.marketDepth();
    if (!depth) return null;
    const buy = depth.bestBuyPrice;
    const sell = depth.bestSellPrice;
    if (!Number.isFinite(buy) || !Number.isFinite(sell) || buy <= 0 || sell <= 0) return null;
    return Math.min(buy, sell);
  });

  readonly hasLiveBinanceVes = computed<boolean>(
    () => this.liveP2pBuyRate() !== null && this.liveP2pSellRate() !== null,
  );

  readonly effectiveBcvRate = computed<number | null>(() => {
    const custom = this.usdVesCustomBcvRate();
    if (custom !== null && Number.isFinite(custom) && custom > 0) return custom;
    return this.liveBcvRate();
  });

  readonly effectiveP2pBuyRate = computed<number | null>(() => {
    const custom = this.usdVesCustomP2pRate();
    if (custom !== null && Number.isFinite(custom) && custom > 0) return custom;
    return this.liveP2pBuyRate();
  });

  readonly effectiveP2pSellRate = computed<number | null>(() => {
    const custom = this.usdVesCustomP2pRate();
    if (custom !== null && Number.isFinite(custom) && custom > 0) return custom;
    return this.liveP2pSellRate();
  });

  readonly usdVesHasUsableRates = computed<boolean>(() => {
    const dir = this.usdVesDirection();
    const p2p = dir === 'USD_TO_VES' ? this.effectiveP2pSellRate() : this.effectiveP2pBuyRate();
    return p2p !== null || this.effectiveBcvRate() !== null;
  });

  // ─── Tab 1 Computeds ───

  readonly activeIgtfPct = computed<number>(() => (this.igtfEnabled() ? 3.0 : 0));

  readonly usdVesConversion = computed<UsdVesConversionResult>(() =>
    convertUsdVes(
      this.usdVesAmount(),
      this.usdVesDirection(),
      {
        bcv: this.effectiveBcvRate(),
        p2pBuy: this.effectiveP2pBuyRate(),
        p2pSell: this.effectiveP2pSellRate(),
      },
      this.usdVesDeskMarginPct(),
      this.activeIgtfPct(),
    ),
  );

  readonly usdVesBcvLine = computed<UsdVesConversionLine | undefined>(() =>
    this.usdVesConversion().lines.find((l) => l.source === 'BCV'),
  );

  readonly usdVesP2pLine = computed<UsdVesConversionLine | undefined>(() =>
    this.usdVesConversion().lines.find((l) => l.source === 'P2P'),
  );

  readonly usdVesDeskLine = computed<UsdVesConversionLine | undefined>(() =>
    this.usdVesConversion().lines.find((l) => l.source === 'DESK'),
  );

  readonly usdVesQuickAmounts = computed<number[]>(() =>
    this.usdVesDirection() === 'USD_TO_VES'
      ? [20, 50, 100, 250, 500, 1000]
      : [1000, 2500, 5000, 10000, 25000, 50000],
  );

  readonly usdVesDeskProfitUsd = computed<number>(() => {
    const conv = this.usdVesConversion();
    const p2p = this.usdVesP2pLine();
    const desk = this.usdVesDeskLine();
    if (!p2p || !desk || p2p.rate <= 0) return 0;
    if (conv.direction === 'USD_TO_VES') {
      const diffVes = Math.max(0, p2p.result - desk.result);
      return Math.round((diffVes / p2p.rate) * 100) / 100;
    }
    return Math.max(0, Math.round((p2p.result - desk.result) * 100) / 100);
  });

  readonly usdVesWhatsAppMessage = computed<string>(() => {
    const conv = this.usdVesConversion();
    const bcv = this.usdVesBcvLine();
    const p2p = this.usdVesP2pLine();
    const desk = this.usdVesDeskLine();
    const validity = this.validityMinutes();
    const until = new Date(this.clockMs() + validity * 60_000);
    const hh = String(until.getHours()).padStart(2, '0');
    const mm = String(until.getMinutes()).padStart(2, '0');

    const dirLabel =
      conv.direction === 'USD_TO_VES'
        ? '🇺🇸 Dólares (USD) ➔ 🇻🇪 Bolívares (VES)'
        : '🇻🇪 Bolívares (VES) ➔ 🇺🇸 Dólares (USD)';
    const fromFmt = formatCurrencyAmount(conv.amount, conv.fromCurrency);

    const lines: string[] = [
      '💱 *COTIZACIÓN EXPRESS USD ⇄ VES*',
      `🏢 Atendido por: *${this.deskName() || 'Mesa P2P'}*`,
      '────────────────────────────',
      `📍 *Operación*: ${dirLabel}`,
      `💵 *Monto*: ${fromFmt} ${conv.fromCurrency}`,
      '',
    ];

    if (bcv) {
      lines.push(
        `🏛️ *Tasa BCV Oficial* (${formatCurrencyAmount(bcv.rate, 'VES')} Bs/USD): ${formatCurrencyAmount(bcv.result, conv.toCurrency)} ${conv.toCurrency}`,
      );
    }
    if (p2p) {
      lines.push(
        `⚡ *Tasa Binance P2P* (${formatCurrencyAmount(p2p.rate, 'VES')} Bs/USD): ${formatCurrencyAmount(p2p.result, conv.toCurrency)} ${conv.toCurrency}`,
      );
    }
    if (desk) {
      const igtfTag = this.igtfEnabled() ? ' + IGTF 3%' : '';
      lines.push(
        `✅ *Tasa Mesa Efectiva* (${formatCurrencyAmount(desk.rate, 'VES')} Bs/USD${igtfTag}): *${formatCurrencyAmount(desk.result, conv.toCurrency)} ${conv.toCurrency}*`,
      );
    }
    if (conv.exchangeGapPct !== null) {
      const sign = conv.exchangeGapPct >= 0 ? '+' : '';
      lines.push(`📊 *Brecha P2P vs BCV*: ${sign}${conv.exchangeGapPct.toFixed(2)}%`);
    }

    lines.push(
      '',
      `⏱️ *Validez*: ${validity} minutos (hasta ${hh}:${mm})`,
    );
    if (this.contactNumber().trim()) {
      lines.push(`📞 *Contacto*: ${this.contactNumber().trim()}`);
    }
    lines.push(
      '────────────────────────────',
      '🔒 *Solo aceptamos pagos del titular verificado. Cero terceros.*',
      '',
      '¿Confirmas para transferir de inmediato?',
    );

    return lines.join('\n');
  });

  // ─── Tab 2: Multicurrency Corridors Computeds ───

  readonly activeCorridor = computed<RemittanceCorridorConfig>(
    () => this.corridors.find((c) => c.id === this.selectedCorridorId()) ?? this.corridors[0],
  );

  readonly liveRateSide = computed<number | null>(() => {
    const c = this.activeCorridor();
    return c.originCurrency === 'VES' ? this.liveP2pBuyRate() : this.liveP2pSellRate();
  });

  readonly originRateProvenance = computed<RateFeedProvenance>(() => {
    if (this.manualOriginOverride()) return 'MANUAL';
    const cur = this.activeCorridor().originCurrency;
    if (cur === 'VES') return this.liveP2pBuyRate() !== null ? 'LIVE' : 'UNAVAILABLE';
    if (cur === 'USD') return 'LIVE';
    const liveFiat = this.liveFiatBooks()[cur];
    if (liveFiat && liveFiat.buy > 0) return 'LIVE';
    return this.originCryptoRate() > 0 ? 'REFERENCE' : 'UNAVAILABLE';
  });

  readonly destRateProvenance = computed<RateFeedProvenance>(() => {
    if (this.manualDestOverride()) return 'MANUAL';
    const cur = this.activeCorridor().destCurrency;
    if (cur === 'VES') return this.liveP2pSellRate() !== null ? 'LIVE' : 'UNAVAILABLE';
    if (cur === 'USD') return 'LIVE';
    const liveFiat = this.liveFiatBooks()[cur];
    if (liveFiat && liveFiat.sell > 0) return 'LIVE';
    return this.destCryptoRate() > 0 ? 'REFERENCE' : 'UNAVAILABLE';
  });

  readonly quote = computed<RemittanceQuoteResult>(() =>
    calculateRemittanceQuote({
      corridorId: this.selectedCorridorId(),
      calculationMode: this.calculationMode(),
      amount: this.amount(),
      originCryptoRate: this.originCryptoRate(),
      destCryptoRate: this.destCryptoRate(),
      operatorMarginPct: this.operatorMarginPct(),
      bankingFeePct: this.bankingFeePct(),
      bankingFixedFee: this.bankingFixedFee(),
      igtfPct: this.activeIgtfPct(),
    }),
  );

  readonly formattedMessage = computed<string>(() =>
    formatRemittanceWhatsAppMessage(this.quote(), {
      companyOrDeskName: this.deskName(),
      validityMinutes: this.validityMinutes(),
      contactNumber: this.contactNumber().trim() || undefined,
      includeDisclaimer: true,
      issuedAtMs: this.clockMs(),
    }),
  );

  readonly formattedQuoteRateText = computed<string>(() => formatQuoteRate(this.quote()));

  readonly quickAmounts = computed<number[]>(() => {
    const cur =
      this.calculationMode() === 'BY_SEND_AMOUNT'
        ? this.activeCorridor().originCurrency
        : this.activeCorridor().destCurrency;
    if (cur === 'COP') return [200000, 500000, 1000000, 2000000];
    if (cur === 'CLP') return [50000, 100000, 250000, 500000];
    if (cur === 'VES') return [2500, 5000, 10000, 25000];
    return [50, 100, 250, 500, 1000];
  });

  /** Normalized settlement draft passed to Tab 4 (Compliance & Ledger). */
  readonly activeSettlementDraft = computed<RemittanceSettlementDraft>(() => {
    if (this.lastQuoteSource() === 'USD_VES_DUAL') {
      const conv = this.usdVesConversion();
      const desk = this.usdVesDeskLine();
      const p2p = this.usdVesP2pLine();
      const isUsdToVes = conv.direction === 'USD_TO_VES';
      const usdtAmount = isUsdToVes ? conv.amount : (desk?.result ?? 0);
      const vesAmount = isUsdToVes ? (desk?.result ?? 0) : conv.amount;
      const price = desk?.rate ?? p2p?.rate ?? 0;
      const feesVes =
        p2p && desk && isUsdToVes ? Math.max(0, p2p.result - desk.result) : 0;

      return {
        label: isUsdToVes ? 'Remesa USD ➔ VES' : 'Remesa VES ➔ USD',
        side: isUsdToVes ? 'sell' : 'buy',
        pair: 'USDT',
        usdtAmount,
        vesAmount,
        price,
        feesVes,
        notes: `[Remesa Dual USD⇄VES] ${conv.amount} ${conv.fromCurrency} @ ${price.toFixed(2)} Bs (Margen ${this.usdVesDeskMarginPct()}%${this.igtfEnabled() ? ' + IGTF 3%' : ''})`,
        isValid: Boolean(desk && desk.result > 0 && usdtAmount > 0 && vesAmount > 0),
      };
    }

    const q = this.quote();
    const isVesOrigin = q.originCurrency === 'VES';
    const isVesDest = q.destCurrency === 'VES';
    const isEur = q.originCurrency === 'EUR' || q.destCurrency === 'EUR';
    const vesAmount = isVesOrigin ? q.grossOriginAmount : isVesDest ? q.destPayoutAmount : 0;
    const vesRate = isVesOrigin ? q.originCryptoRate : isVesDest ? q.destCryptoRate : (this.liveP2pSellRate() ?? 0);
    const feesVes =
      q.originCryptoRate > 0 && vesRate > 0
        ? ((q.bankingFeeTotal + q.igtfFeeTotal) / q.originCryptoRate) * vesRate
        : 0;

    return {
      label: `Corredor ${q.originCurrency} ➔ ${q.destCurrency}`,
      side: isVesOrigin ? 'buy' : 'sell',
      pair: isEur ? 'EUR' : 'USDT',
      usdtAmount: q.cryptoBaseUsdt,
      vesAmount,
      price: vesRate > 0 ? vesRate : q.effectiveRate,
      feesVes,
      notes: `[Remesa ${q.corridorId}] Envía ${q.grossOriginAmount} ${q.originCurrency} -> Recibe ${q.destPayoutAmount} ${q.destCurrency} | Utilidad mesa: ${q.operatorMarginUsdt.toFixed(2)} USDT`,
      isValid: q.isValid && q.cryptoBaseUsdt > 0,
    };
  });

  // ─── Clamping Helpers (Zero NaN / Out-of-Range) ───

  clampAmount(raw: unknown, max = 500_000_000): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(max, n);
  }

  clampRate(raw: unknown): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(100_000_000, n);
  }

  clampNullableRate(raw: unknown): number | null {
    if (raw === '' || raw === null || raw === undefined) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.min(100_000_000, n);
  }

  clampMarginPct(raw: unknown): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(REMITTANCE_MAX_PCT - 0.01, n);
  }

  clampValidityMinutes(raw: unknown): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 1) return 1;
    return Math.min(240, Math.round(n));
  }

  // ─── Actions ───

  setTab(tab: RemittanceWorkspaceTab): void {
    if (tab === 'USD_VES_DUAL' || tab === 'CORRIDORS') {
      this.lastQuoteSource.set(tab);
    }
    this.activeTab.set(tab);
  }

  toggleUsdVesDirection(): void {
    const next: UsdVesDirection =
      this.usdVesDirection() === 'USD_TO_VES' ? 'VES_TO_USD' : 'USD_TO_VES';
    this.usdVesDirection.set(next);
    this.usdVesAmount.set(next === 'USD_TO_VES' ? 100 : 5000);
  }

  setUsdVesAmount(val: number): void {
    this.usdVesAmount.set(this.clampAmount(val));
  }

  onOriginRateManualEdit(raw: unknown): void {
    this.manualOriginOverride.set(true);
    this.originCryptoRate.set(this.clampRate(raw));
  }

  onDestRateManualEdit(raw: unknown): void {
    this.manualDestOverride.set(true);
    this.destCryptoRate.set(this.clampRate(raw));
  }

  selectCorridor(corridorId: string): void {
    const found = this.corridors.find((c) => c.id === corridorId);
    if (!found) return;

    this.selectedCorridorId.set(corridorId);
    this.manualOriginOverride.set(false);
    this.manualDestOverride.set(false);
    this.operatorMarginPct.set(found.defaultOperatorMarginPct);
    this.bankingFeePct.set(found.defaultBankingFeePct);
    this.bankingFixedFee.set(found.defaultBankingFixedFee);

    const liveBooks = this.liveFiatBooks();
    if (found.originCurrency === 'VES') {
      this.originCryptoRate.set(this.liveP2pBuyRate() ?? 0);
    } else if (liveBooks[found.originCurrency]?.buy) {
      this.originCryptoRate.set(liveBooks[found.originCurrency].buy);
    } else {
      this.originCryptoRate.set(found.typicalOriginCryptoRate);
    }

    if (found.destCurrency === 'VES') {
      this.destCryptoRate.set(this.liveP2pSellRate() ?? 0);
    } else if (liveBooks[found.destCurrency]?.sell) {
      this.destCryptoRate.set(liveBooks[found.destCurrency].sell);
    } else {
      this.destCryptoRate.set(found.typicalDestCryptoRate ?? 1.0);
    }

    if (found.originCurrency === 'COP') this.amount.set(500000);
    else if (found.originCurrency === 'CLP') this.amount.set(100000);
    else if (found.originCurrency === 'VES') this.amount.set(5000);
    else this.amount.set(100);
  }

  setQuickAmount(val: number): void {
    this.amount.set(this.clampAmount(val));
  }

  async syncLiveMarkets(): Promise<void> {
    if (this.isSyncingMarket()) return;
    this.isSyncingMarket.set(true);

    try {
      const jobs: Promise<unknown>[] = [];
      if (typeof this.binanceService.fetchMarketDepth === 'function') {
        jobs.push(this.binanceService.fetchMarketDepth());
      }
      if (typeof this.cotizaveService?.fetchRates === 'function' && this.cotizaveService.apiKey?.()) {
        jobs.push(this.cotizaveService.fetchRates());
      } else if (typeof this.cotizaveService?.refreshIfStale === 'function') {
        jobs.push(this.cotizaveService.refreshIfStale());
      }

      // Fetch live multi-fiat Binance P2P orderbooks for active corridor via MCP
      const c = this.activeCorridor();
      const nonVesFiats = Array.from(
        new Set([c.originCurrency, c.destCurrency].filter((f) => f !== 'VES' && f !== 'USD')),
      );

      if (this.mcpService) {
        for (const fiat of nonVesFiats) {
          jobs.push(
            this.mcpService.getBinanceP2pOrderbook({ fiat, asset: 'USDT', rows: 5 }).then((res) => {
              if (!res.success || !res.result || typeof res.result !== 'object') return;
              const payload = res.result as Record<string, unknown>;
              const rawBuy = Number(payload['bestBuyPrice'] ?? payload['buyPrice'] ?? 0);
              const rawSell = Number(payload['bestSellPrice'] ?? payload['sellPrice'] ?? 0);
              if (Number.isFinite(rawBuy) && rawBuy > 0 && Number.isFinite(rawSell) && rawSell > 0) {
                const buy = Math.max(rawBuy, rawSell);
                const sell = Math.min(rawBuy, rawSell);
                this.liveFiatBooks.update((cur) => ({
                  ...cur,
                  [fiat]: { buy, sell, updatedAt: new Date().toISOString() },
                }));
                if (c.originCurrency === fiat && !this.manualOriginOverride()) {
                  this.originCryptoRate.set(buy);
                }
                if (c.destCurrency === fiat && !this.manualDestOverride()) {
                  this.destCryptoRate.set(sell);
                }
              }
            }),
          );
        }
      }

      await Promise.allSettled(jobs);
      this.clockMs.set(Date.now());
      this.toastService.info('Libros Binance P2P y tasas de referencia sincronizados.', 'Mercado en Vivo');
    } finally {
      this.isSyncingMarket.set(false);
    }
  }

  async copyUsdVesQuote(): Promise<void> {
    if (!this.usdVesHasUsableRates()) {
      this.toastService.warn('Sin tasas en vivo ni tasa personalizada para cotizar.', 'Fail-Closed');
      return;
    }
    this.clockMs.set(Date.now());
    const text = this.usdVesWhatsAppMessage();
    try {
      await navigator.clipboard.writeText(text);
      this.usdVesCopied.set(true);
      this.toastService.success('Cotización USD ⇄ VES copiada al portapapeles.', 'WhatsApp Ready');
      if (this.usdVesCopyTimer) clearTimeout(this.usdVesCopyTimer);
      this.usdVesCopyTimer = setTimeout(() => this.usdVesCopied.set(false), 2500);
    } catch {
      this.toastService.error('No se pudo copiar al portapapeles.', 'Error');
    }
  }

  async copyQuoteToClipboard(): Promise<void> {
    if (!this.quote().isValid) {
      this.toastService.warn('Corrige los parámetros inválidos antes de copiar la cotización.', 'Validación');
      return;
    }
    this.clockMs.set(Date.now());
    const text = this.formattedMessage();
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      this.toastService.success('Cotización de remesa copiada para WhatsApp.', 'WhatsApp Ready');
      if (this.corridorCopyTimer) clearTimeout(this.corridorCopyTimer);
      this.corridorCopyTimer = setTimeout(() => this.copied.set(false), 2500);
    } catch {
      this.toastService.error('No se pudo copiar al portapapeles.', 'Error');
    }
  }

  async dispatchQuoteViaMcp(source: 'USD_VES_DUAL' | 'CORRIDORS'): Promise<void> {
    if (!this.mcpService || this.isDispatchingMcp()) {
      this.toastService.warn('Puente MCP omnicanal no disponible en este entorno.', 'Despacho MCP');
      return;
    }
    if (source === 'USD_VES_DUAL' && !this.usdVesHasUsableRates()) {
      this.toastService.warn('Sin tasas válidas para despachar cotización.', 'Fail-Closed');
      return;
    }
    if (source === 'CORRIDORS' && !this.quote().isValid) {
      this.toastService.warn('La cotización del corredor no es válida.', 'Fail-Closed');
      return;
    }

    this.isDispatchingMcp.set(true);
    this.clockMs.set(Date.now());
    try {
      const message =
        source === 'USD_VES_DUAL' ? this.usdVesWhatsAppMessage() : this.formattedMessage();
      const title =
        source === 'USD_VES_DUAL'
          ? 'Cotización Express USD ⇄ VES'
          : `Cotización Remesa ${this.activeCorridor().originCurrency} ➔ ${this.activeCorridor().destCurrency}`;

      const res = await this.mcpService.sendMultichannelAlert({
        channel: 'ALL',
        priority: 'INFO',
        title,
        messageMarkdown: message,
      });
      if (res.success) {
        this.toastService.success('Cotización despachada vía puente omnicanal MCP.', 'Despacho MCP');
      } else {
        this.toastService.warn(
          res.error || 'Configura Telegram Sentinel o WhatsApp Bridge para enviar.',
          'Despacho Fail-Closed',
        );
      }
    } finally {
      this.isDispatchingMcp.set(false);
    }
  }

  onRemittanceSettled(tag: string): void {
    this.lastSettledOpTag.set(tag);
  }
}
