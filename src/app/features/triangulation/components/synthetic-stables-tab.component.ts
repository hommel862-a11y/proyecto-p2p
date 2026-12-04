import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  scanSyntheticStableCurves,
  type StableCrossQuote,
  type SyntheticStableOpportunity,
} from '@p2p/core';
import {
  formatLiveRate,
  type LiveMarketRatesSnapshot,
  type LiveRate,
} from '../../../core/triangulation-intelligence.service';
import { McpService } from '../../../core/mcp.service';
import { ToastService } from '../../../core/toast.service';

export interface McpDepegStatusView {
  status: string;
  severity: 'NORMAL' | 'WARNING' | 'CRITICAL' | 'NO_FEED';
  deviationPct: number | null;
  impliedUsdtUsd: number | null;
  message: string;
}

export interface McpSyntheticAuditView {
  checkedAt: string;
  actionableCount: number;
  summary: string;
  latencyMs: number;
  degraded: boolean;
}

@Component({
  selector: 'app-synthetic-stables-tab',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="tri-tab-section" aria-label="Arbitraje Sintético de Stablecoins">
      <!-- Top Peg Monitor Strip -->
      <div class="tri-kpi-grid">
        <article class="tri-kpi-card ai-kpi-aura tone-emerald">
          <div class="tri-kpi-head">
            <span class="tri-kpi-label">PARIDAD SPOT USDC/USDT</span>
            <span
              class="tri-badge"
              [class.is-live]="liveRates().spotUsdcUsdt.status === 'live'"
              [class.is-blocked]="liveRates().spotUsdcUsdt.status !== 'live'"
            >
              {{ liveRates().spotUsdcUsdt.status === 'live' ? 'ASK EN VIVO' : 'SIN FEED' }}
            </span>
          </div>
          <div class="tri-kpi-value mono">
            {{ formatRate(liveRates().spotUsdcUsdt, 4) }}
          </div>
          <div class="tri-kpi-sub">
            {{ liveRates().spotUsdcUsdt.source || liveRates().spotUsdcUsdt.expectedSource }}
          </div>
        </article>

        <article class="tri-kpi-card ai-kpi-aura tone-violet">
          <div class="tri-kpi-head">
            <span class="tri-kpi-label">PARIDAD SPOT FDUSD/USDT</span>
            <span
              class="tri-badge"
              [class.is-live]="liveRates().spotFdusdUsdt?.status === 'live'"
              [class.is-blocked]="liveRates().spotFdusdUsdt?.status !== 'live'"
            >
              {{ liveRates().spotFdusdUsdt?.status === 'live' ? 'ASK EN VIVO' : 'SIN FEED' }}
            </span>
          </div>
          <div class="tri-kpi-value mono">
            {{ liveRates().spotFdusdUsdt ? formatRate(liveRates().spotFdusdUsdt!, 4) : 'no disponible' }}
          </div>
          <div class="tri-kpi-sub">
            {{ liveRates().spotFdusdUsdt?.source || 'Binance Spot bookTicker (FDUSDUSDT)' }}
          </div>
        </article>

        <article
          class="tri-kpi-card ai-kpi-aura"
          [class.tone-emerald]="depegView().severity === 'NORMAL'"
          [class.tone-gold]="depegView().severity === 'WARNING'"
          [class.tone-danger]="depegView().severity === 'CRITICAL' || depegView().severity === 'NO_FEED'"
        >
          <div class="tri-kpi-head">
            <span class="tri-kpi-label">MONITOR DEPEG USDT</span>
            <span
              class="tri-badge"
              [class.is-live]="depegView().severity === 'NORMAL'"
              [class.is-warn]="depegView().severity === 'WARNING'"
              [class.is-danger]="depegView().severity === 'CRITICAL'"
              [class.is-blocked]="depegView().severity === 'NO_FEED'"
            >
              {{ depegView().status }}
            </span>
          </div>
          <div class="tri-kpi-value mono">
            @if (depegView().impliedUsdtUsd !== null) {
              {{ depegView().impliedUsdtUsd | number: '1.4-4' }}
            } @else {
              SIN FEED
            }
          </div>
          <div class="tri-kpi-sub">{{ depegView().message }}</div>
        </article>

        <article
          class="tri-kpi-card ai-kpi-aura"
          [class.tone-emerald]="actionableCount() > 0"
          [class.tone-gold]="opportunities().length > 0 && actionableCount() === 0"
          [class.tone-danger]="opportunities().length === 0"
        >
          <div class="tri-kpi-head">
            <span class="tri-kpi-label">CURVAS MEDIDAS</span>
            <span
              class="tri-badge"
              [class.is-live]="actionableCount() > 0"
              [class.is-warn]="opportunities().length > 0 && actionableCount() === 0"
              [class.is-blocked]="opportunities().length === 0"
            >
              {{ actionableCount() }}/{{ opportunities().length }} EJECUTABLES
            </span>
          </div>
          <div class="tri-kpi-value mono">
            @if (bestNetSpreadPct() !== null) {
              {{ bestNetSpreadPct()! >= 0 ? '+' : '' }}{{ bestNetSpreadPct() | number: '1.2-2' }}%
            } @else {
              NO_MEASURED_CURVE
            }
          </div>
          <div class="tri-kpi-sub">
            Capital evaluado: {{ capitalUsd() | number: '1.0-0' }} USDT (costos explícitos)
          </div>
        </article>
      </div>

      <!-- Explicit Friction Controls & MCP Scan CTA -->
      <section class="tri-panel ai-content-card">
        <header class="tri-panel-header">
          <div>
            <h2 class="tri-panel-title">Parámetros de Fricción Explícita & Auditoría MCP</h2>
            <p class="tri-panel-subtitle">
              El motor fail-closed bloquea cualquier curva sintética si falta tarifa Spot, comisión P2P o fricción bancaria.
            </p>
          </div>
          <div class="tri-inline-actions">
            <button
              type="button"
              class="tri-btn tri-btn-primary"
              (click)="runMcpSyntheticAudit()"
              [disabled]="isAuditingMcp()"
            >
              {{ isAuditingMcp() ? 'Auditando MCP...' : 'Escanear Curvas & Depeg en MCP' }}
            </button>
          </div>
        </header>

        <div class="tri-controls-grid">
          <div class="tri-field" role="group" aria-label="Comisión Spot">
            <span class="tri-field-label">Comisión Spot (%)</span>
            <div class="tri-chip-row">
              @for (tier of spotFeeTiers; track tier.value) {
                <button
                  type="button"
                  class="tri-chip"
                  [class.is-active]="spotFeePct() === tier.value"
                  (click)="spotFeePct.set(tier.value)"
                >
                  {{ tier.label }}
                </button>
              }
            </div>
          </div>

          <label class="tri-field">
            <span class="tri-field-label">Comisión P2P Maker (%)</span>
            <input
              type="number"
              class="tri-input mono"
              step="0.01"
              min="0"
              max="5"
              [ngModel]="p2pMakerFeePct()"
              (ngModelChange)="p2pMakerFeePct.set(clampPct($event, 5))"
            />
          </label>

          <label class="tri-field">
            <span class="tri-field-label">Fricción Bancaria / Cash-out (%)</span>
            <input
              type="number"
              class="tri-input mono"
              step="0.05"
              min="0"
              max="10"
              [ngModel]="transferFrictionPct()"
              (ngModelChange)="transferFrictionPct.set(clampPct($event, 10))"
            />
          </label>

          <label class="tri-field">
            <span class="tri-field-label">Umbral Neto Mínimo (%)</span>
            <input
              type="number"
              class="tri-input mono"
              step="0.05"
              min="0.05"
              max="10"
              [ngModel]="minNetThresholdPct()"
              (ngModelChange)="minNetThresholdPct.set(clampPct($event, 10, 0.05))"
            />
          </label>
        </div>

        @if (mcpAudit(); as audit) {
          <div class="tri-callout" [class.is-warn]="audit.degraded" [class.is-live]="!audit.degraded">
            <div class="tri-callout-head">
              <strong>Auditoría MCP (scan_synthetic_stable_arbitrage + detect_usdt_depeg)</strong>
              <span class="mono">{{ audit.latencyMs }} ms · {{ audit.checkedAt }}</span>
            </div>
            <p class="tri-callout-body">{{ audit.summary }}</p>
          </div>
        }
      </section>

      <!-- Measured Curves Table -->
      <section class="tri-panel ai-content-card">
        <header class="tri-panel-header">
          <div>
            <h2 class="tri-panel-title">Curvas Sintéticas Stables vs P2P VES</h2>
            <p class="tri-panel-subtitle">
              Solo se evalúan pares con tasa Spot en vivo y libro P2P VES real en ambos lados. Sin estimaciones sintéticas.
            </p>
          </div>
        </header>

        @if (opportunities().length > 0) {
          <div class="tri-table-wrap">
            <table class="tri-table">
              <thead>
                <tr>
                  <th>Activo / Par</th>
                  <th>Spot Ask</th>
                  <th>Equiv. Sintético (Bs)</th>
                  <th>P2P Mercado (Bs)</th>
                  <th>Bruto %</th>
                  <th>Costos %</th>
                  <th>Neto %</th>
                  <th>Utilidad Est.</th>
                  <th>Guardia Slippage</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                @for (opp of opportunities(); track opp.targetAsset) {
                  <tr [class.is-highlighted]="opp.isActionable">
                    <td>
                      <strong>{{ opp.targetAsset }}</strong>
                      <div class="tri-cell-sub mono">{{ opp.spotPair }}</div>
                    </td>
                    <td class="mono">{{ opp.spotRate | number: '1.4-4' }}</td>
                    <td class="mono">{{ opp.syntheticP2pEquivalentRate | number: '1.2-2' }}</td>
                    <td class="mono">{{ opp.p2pTargetMarketRate | number: '1.2-2' }}</td>
                    <td class="mono">{{ opp.grossSpreadPct | number: '1.2-2' }}%</td>
                    <td class="mono">
                      {{ opp.estimatedFeesPct !== null ? (opp.estimatedFeesPct | number: '1.2-2') + '%' : '--' }}
                    </td>
                    <td
                      class="mono"
                      [class.is-positive]="(opp.netSpreadPct ?? -1) > 0"
                      [class.is-negative]="(opp.netSpreadPct ?? 0) < 0"
                    >
                      @if (opp.netSpreadPct !== null) {
                        {{ opp.netSpreadPct >= 0 ? '+' : '' }}{{ opp.netSpreadPct | number: '1.2-2' }}%
                      } @else {
                        BLOQUEADO
                      }
                    </td>
                    <td class="mono">
                      {{ opp.isActionable ? ('+$' + (opp.projectedProfitUsd | number: '1.2-2')) : '$0.00' }}
                    </td>
                    <td>
                      <span
                        class="tri-badge"
                        [class.is-live]="opp.slippageGuard.recommendation === 'OPERAR'"
                        [class.is-danger]="opp.slippageGuard.recommendation === 'NO_OPERAR_RIESGO_VOLATILIDAD'"
                      >
                        {{ opp.slippageGuard.recommendation === 'OPERAR' ? 'OPERAR' : 'NO OPERAR' }}
                      </span>
                    </td>
                    <td>
                      <span
                        class="tri-badge"
                        [class.is-live]="opp.isActionable"
                        [class.is-blocked]="!opp.isActionable"
                      >
                        {{ opp.isActionable ? 'EJECUTABLE' : 'NO EJECUTABLE' }}
                      </span>
                    </td>
                  </tr>
                  <tr class="tri-directive-row">
                    <td colspan="10">
                      <span class="tri-directive-text">{{ opp.actionDirective }}</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="tri-empty-state">
            <span class="tri-badge is-blocked">NO_MEASURED_CURVE · FAIL-CLOSED</span>
            <h3>Sin curvas sintéticas completas en vivo</h3>
            <p>
              Para emitir una señal sintética real se requiere tasa Spot ejecutable (USDCUSDT / FDUSDUSDT) y libros P2P VES en vivo para USDT y el activo destino.
            </p>
            @if (missingFeeds().length > 0) {
              <ul class="tri-missing-list">
                @for (feed of missingFeeds(); track feed) {
                  <li>{{ feed }}</li>
                }
              </ul>
            }
          </div>
        }
      </section>
    </section>
  `,
})
export class SyntheticStablesTabComponent {
  private readonly mcp = inject(McpService);
  private readonly toast = inject(ToastService);

  readonly liveRates = input.required<LiveMarketRatesSnapshot>();
  readonly capitalUsd = input<number>(1000);

  readonly spotFeeTiers = [
    { label: '0% Promo', value: 0 },
    { label: '0.075% BNB', value: 0.075 },
    { label: '0.10% Estándar', value: 0.1 },
  ] as const;

  readonly spotFeePct = signal<number>(0.075);
  readonly p2pMakerFeePct = signal<number>(0.2);
  readonly transferFrictionPct = signal<number>(0.35);
  readonly minNetThresholdPct = signal<number>(0.45);
  readonly isAuditingMcp = signal<boolean>(false);
  readonly mcpAudit = signal<McpSyntheticAuditView | null>(null);
  private readonly mcpDepegOverride = signal<McpDepegStatusView | null>(null);

  formatRate(rate: LiveRate, digits = 4): string {
    return formatLiveRate(rate, digits);
  }

  clampPct(raw: unknown, max: number, min = 0): number {
    const n = Number(raw);
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  readonly missingFeeds = computed<string[]>(() => {
    const r = this.liveRates();
    const missing: string[] = [];
    if (r.binanceVesBuy.value === null || r.binanceVesSell.value === null) {
      missing.push('Binance P2P USDT/VES (libro L2 bid/ask)');
    }
    if (r.spotUsdcUsdt.value === null) {
      missing.push('Binance Spot USDCUSDT');
    }
    if (!r.binanceUsdcVesBuy || r.binanceUsdcVesBuy.value === null) {
      missing.push('Binance P2P USDC/VES (libro L2)');
    }
    if (!r.spotFdusdUsdt || r.spotFdusdUsdt.value === null) {
      missing.push('Binance Spot FDUSDUSDT');
    }
    if (!r.binanceFdusdVesBuy || r.binanceFdusdVesBuy.value === null) {
      missing.push('Binance P2P FDUSD/VES (libro L2)');
    }
    return missing;
  });

  readonly measuredQuotes = computed<StableCrossQuote[]>(() => {
    const r = this.liveRates();
    // Conservative executable sides: ASK to re-buy USDT in VES, BID to liquidate target stable in VES
    const usdtVesAsk = r.binanceVesSell.value;
    if (usdtVesAsk === null || usdtVesAsk <= 0) return [];

    const quotes: StableCrossQuote[] = [];
    const capital = Math.max(100, this.capitalUsd());

    if (r.spotUsdcUsdt.value !== null && r.binanceUsdcVesBuy?.value) {
      quotes.push({
        targetAsset: 'USDC',
        spotPair: 'USDCUSDT',
        spotRate: r.spotUsdcUsdt.value,
        spotFeePct: this.spotFeePct(),
        p2pMakerFeePct: this.p2pMakerFeePct(),
        transferOrCashFrictionPct: this.transferFrictionPct(),
        p2pUsdtRateFiat: usdtVesAsk,
        p2pTargetRateFiat: r.binanceUsdcVesBuy.value,
        fiatCurrency: 'VES',
        tradingCapitalUsd: capital,
      });
    }

    if (r.spotFdusdUsdt?.value && r.binanceFdusdVesBuy?.value) {
      quotes.push({
        targetAsset: 'FDUSD',
        spotPair: 'FDUSDUSDT',
        spotRate: r.spotFdusdUsdt.value,
        spotFeePct: this.spotFeePct(),
        p2pMakerFeePct: this.p2pMakerFeePct(),
        transferOrCashFrictionPct: this.transferFrictionPct(),
        p2pUsdtRateFiat: usdtVesAsk,
        p2pTargetRateFiat: r.binanceFdusdVesBuy.value,
        fiatCurrency: 'VES',
        tradingCapitalUsd: capital,
      });
    }

    return quotes;
  });

  readonly opportunities = computed<SyntheticStableOpportunity[]>(() => {
    const quotes = this.measuredQuotes();
    if (quotes.length === 0) return [];
    return scanSyntheticStableCurves(quotes, this.minNetThresholdPct());
  });

  readonly actionableCount = computed<number>(
    () => this.opportunities().filter((o) => o.isActionable).length,
  );

  readonly bestNetSpreadPct = computed<number | null>(() => {
    const opps = this.opportunities();
    if (opps.length === 0) return null;
    return opps[0].netSpreadPct;
  });

  readonly depegView = computed<McpDepegStatusView>(() => {
    const override = this.mcpDepegOverride();
    if (override) return override;

    const spotUsdcUsdt = this.liveRates().spotUsdcUsdt.value;
    if (spotUsdcUsdt === null || spotUsdcUsdt <= 0) {
      return {
        status: 'SIN FEED',
        severity: 'NO_FEED',
        deviationPct: null,
        impliedUsdtUsd: null,
        message: 'Conecta Binance Spot USDCUSDT para auditar el peg de USDT.',
      };
    }

    const impliedUsdtUsd = 1 / spotUsdcUsdt;
    const deviationPct = Math.abs(impliedUsdtUsd - 1) * 100;
    if (deviationPct >= 0.8) {
      return {
        status: 'DEPEG CRÍTICO',
        severity: 'CRITICAL',
        deviationPct,
        impliedUsdtUsd,
        message: `Desviación de ${deviationPct.toFixed(2)}% frente a paridad $1.00 USD.`,
      };
    }
    if (deviationPct >= 0.35) {
      return {
        status: 'ALERTA PEG',
        severity: 'WARNING',
        deviationPct,
        impliedUsdtUsd,
        message: `Desviación moderada (${deviationPct.toFixed(2)}%) — vigilar liquidez Spot.`,
      };
    }
    return {
      status: 'PEG ESTABLE',
      severity: 'NORMAL',
      deviationPct,
      impliedUsdtUsd,
      message: `Desviación controlada (${deviationPct.toFixed(2)}%) vía Spot USDCUSDT.`,
    };
  });

  async runMcpSyntheticAudit(): Promise<void> {
    if (this.isAuditingMcp()) return;
    this.isAuditingMcp.set(true);

    const started = Date.now();
    try {
      const quotes = this.measuredQuotes();
      const spotUsdc = this.liveRates().spotUsdcUsdt.value;

      const depegPromise =
        spotUsdc !== null && spotUsdc > 0
          ? this.mcp.detectUsdtDepeg({ spotUsdtPrice: 1 / spotUsdc, thresholdPct: 0.35 })
          : Promise.resolve(null);

      const synthPromise =
        quotes.length > 0
          ? this.mcp.testTool('scan_synthetic_stable_arbitrage', {
              pairs: quotes,
              minNetSpreadPct: this.minNetThresholdPct(),
            })
          : Promise.resolve(null);

      const [depegRes, synthRes] = await Promise.all([depegPromise, synthPromise]);

      if (depegRes?.success && depegRes.result && typeof depegRes.result === 'object') {
        const d = depegRes.result as Record<string, unknown>;
        const rawStatus = String(d['status'] ?? d['riskLevel'] ?? 'NORMAL').toUpperCase();
        const isCritical = rawStatus.includes('CRIT') || rawStatus.includes('DEPEG');
        const isWarn = rawStatus.includes('WARN') || rawStatus.includes('ALERT');
        const implied = spotUsdc ? 1 / spotUsdc : null;
        const dev =
          typeof d['deviationPct'] === 'number'
            ? d['deviationPct']
            : implied !== null
              ? Math.abs(implied - 1) * 100
              : null;
        this.mcpDepegOverride.set({
          status: rawStatus,
          severity: isCritical ? 'CRITICAL' : isWarn ? 'WARNING' : 'NORMAL',
          deviationPct: dev,
          impliedUsdtUsd: implied,
          message: String(d['message'] ?? d['recommendation'] ?? 'Peg auditado vía MCP.'),
        });
      }

      const checkedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const latencyMs = Math.max(1, Date.now() - started);

      if (quotes.length === 0) {
        this.mcpAudit.set({
          checkedAt,
          actionableCount: 0,
          latencyMs,
          degraded: true,
          summary:
            'Fail-Closed: no se envió escaneo sintético al MCP porque faltan libros P2P VES en vivo para USDC/FDUSD.',
        });
        this.toast.warn('Sin libros P2P completos para escaneo sintético MCP.', 'Arbitraje Sintético');
        return;
      }

      if (synthRes?.success && synthRes.result && typeof synthRes.result === 'object') {
        const payload = synthRes.result as Record<string, unknown>;
        const opportunities = Array.isArray(payload['opportunities']) ? payload['opportunities'] : [];
        const actionable = opportunities.filter(
          (item) => typeof item === 'object' && item !== null && (item as Record<string, unknown>)['isActionable'] === true,
        ).length;
        this.mcpAudit.set({
          checkedAt,
          actionableCount: actionable,
          latencyMs: synthRes.executionTimeMs || latencyMs,
          degraded: false,
          summary: `MCP evaluó ${quotes.length} curva(s) medida(s): ${actionable} ejecutable(s) tras fricción explícita.`,
        });
        this.toast.success('Auditoría sintética y monitor de depeg completados.', 'MCP Sintético');
      } else {
        this.mcpAudit.set({
          checkedAt,
          actionableCount: this.actionableCount(),
          latencyMs,
          degraded: true,
          summary: `Evaluación local determinística activa (${this.actionableCount()} ejecutable). MCP no devolvió payload vivo.`,
        });
      }
    } finally {
      this.isAuditingMcp.set(false);
    }
  }
}
