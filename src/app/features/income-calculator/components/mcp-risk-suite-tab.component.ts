import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FORMAT_PIPES } from '../../../core/format';

export interface NormalizedTradeImpactView {
  verdict: 'SAFE_TO_EXECUTE' | 'REQUIRES_REDUCTION' | 'UNAVAILABLE';
  limitExceeded: boolean | null;
  currentExposureUsdt: number | null;
  projectedExposureUsdt: number | null;
  exposureUtilizationPct: number | null;
  maxSafeRemainingUsdt: number | null;
  wouldTrigger: string[];
  unavailableReason: string | null;
  suggestedAction: string;
}

export interface NormalizedRebalanceAllocationView {
  custodian: string;
  recommendedPct: number;
  allocatedCapitalUsdt: number;
  saturationLabel: string;
  saturationTone: 'emerald' | 'cyan' | 'amber' | 'violet' | 'danger';
}

export interface NormalizedRebalanceView {
  riskMode: string;
  referenceRate: number | null;
  regime: string;
  allocations: NormalizedRebalanceAllocationView[];
  unavailableReason: string | null;
}

export interface NormalizedOrderbookPressureView {
  bias: string;
  imbalancePct: number;
  bidSharePct: number;
}

export interface NormalizedDeltaHedgeView {
  hedgeRatioPct: number;
  shortPerpUsdt: number;
  netDelta: number;
  devaluationProtectionPct: number;
  summary: string;
}

export interface CompoundBridgePreview {
  initialCapitalUsdt: number;
  projected30dUsdt: number;
  netMarginPct: number;
  cyclesPerDay: number;
  svgPath: string;
  svgAreaPath: string;
  hasBankingWall: boolean;
  bankingWallMessage: string | null;
}

@Component({
  selector: 'app-mcp-risk-suite-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, ...FORMAT_PIPES],
  template: `
    <div class="ic-mcp-grid">
      <!-- Column 1: Impacto en Libro & Límite Diario (MCP: simulate_trade_impact) -->
      <article class="ic-glass-card ic-mcp-card">
        <header class="ic-card-head">
          <h3 class="ic-card-title">Impacto en Libro & Límite Diario</h3>
          <span class="ic-pill ic-pill-muted font-mono">MCP: simulate_trade_impact</span>
        </header>

        <!-- Semi-circular Radial Gauge -->
        <div class="ic-gauge-wrap">
          <svg class="ic-gauge-svg" viewBox="0 0 220 128" aria-label="Uso de límite diario">
            <path
              class="ic-gauge-track"
              d="M 24 110 A 86 86 0 0 1 196 110"
              fill="none"
              stroke-width="14"
              stroke-linecap="round"
            />
            <path
              class="ic-gauge-arc"
              [class.ic-arc-emerald]="impactTone() === 'emerald'"
              [class.ic-arc-danger]="impactTone() === 'danger'"
              [class.ic-arc-amber]="impactTone() === 'amber'"
              d="M 24 110 A 86 86 0 0 1 196 110"
              fill="none"
              stroke-width="14"
              stroke-linecap="round"
              [attr.stroke-dasharray]="gaugeDashArray()"
              [attr.stroke-dashoffset]="gaugeDashOffset()"
            />
          </svg>
          <div class="ic-gauge-center">
            <strong class="ic-gauge-pct font-mono">
              @if (gaugePct() !== null) {
                {{ gaugePct() | number: '1.0-1' }}%
              } @else {
                —
              }
            </strong>
            <span class="ic-gauge-label">Uso Diario</span>
            <span class="ic-gauge-sub font-mono">
              {{ projectedExposureDisplay() | usdt }} / {{ impactExposureLimitUsdt() | usdt }}
            </span>
          </div>
        </div>

        <!-- Verdict & Book Pressure Strip -->
        <div class="ic-verdict-row">
          <span
            class="ic-pill"
            [class.ic-pill-emerald]="impactTone() === 'emerald'"
            [class.ic-pill-danger]="impactTone() === 'danger'"
            [class.ic-pill-amber]="impactTone() === 'amber'"
          >
            {{ impactVerdictLabel() }}
          </span>
          @if (orderbookPressure(); as press) {
            <div class="ic-pressure-mini">
              <span class="ic-pressure-text font-mono">
                Presión: {{ press.bias }} {{ press.imbalancePct >= 0 ? '+' : '' }}{{ press.imbalancePct | number: '1.0-1' }}%
              </span>
              <div class="ic-bar-track ic-bar-thin">
                <div class="ic-bar-fill ic-fill-cyan" [style.width.%]="press.bidSharePct"></div>
              </div>
            </div>
          }
        </div>

        <div class="ic-form-grid ic-three-col">
          <label class="ic-field-compact">
            <span>Orden (USDT)</span>
            <input
              type="number"
              min="1"
              class="ic-input ic-input-sm font-mono"
              [value]="impactTradeSizeUsdt()"
              (input)="impactTradeSizeChange.emit(+$any($event.target).value)"
            />
          </label>
          <label class="ic-field-compact">
            <span>Exposición Hoy</span>
            <input
              type="number"
              min="0"
              class="ic-input ic-input-sm font-mono"
              [value]="impactCurrentExposureUsdt()"
              (input)="impactCurrentExposureChange.emit(+$any($event.target).value)"
            />
          </label>
          <label class="ic-field-compact">
            <span>Límite Diario</span>
            <input
              type="number"
              min="1"
              class="ic-input ic-input-sm font-mono"
              [value]="impactExposureLimitUsdt()"
              (input)="impactExposureLimitChange.emit(+$any($event.target).value)"
            />
          </label>
        </div>

        <div class="ic-metric-rows">
          <div class="ic-metric-row">
            <span>Orden Propuesta</span>
            <strong class="font-mono">{{ impactTradeSizeUsdt() | usdt }}</strong>
          </div>
          <div class="ic-metric-row">
            <span>Exposición Proyectada</span>
            <strong class="font-mono">
              @if (tradeImpact()?.projectedExposureUsdt !== null && tradeImpact()?.projectedExposureUsdt !== undefined) {
                {{ tradeImpact()!.projectedExposureUsdt! | usdt }}
              } @else {
                Sin medir
              }
            </strong>
          </div>
          <div class="ic-metric-row">
            <span>Slippage VWAP Real</span>
            <strong class="font-mono">
              @if (measuredVwapSlippagePct() !== null) {
                {{ measuredVwapSlippagePct() | number: '1.2-3' }}%
              } @else {
                Sin libro L2
              }
            </strong>
          </div>
        </div>

        @if (tradeImpact()?.suggestedAction; as act) {
          <p class="ic-footnote">{{ act }}</p>
        }

        <button
          type="button"
          class="ic-btn ic-btn-primary ic-btn-full"
          [disabled]="loading()"
          (click)="runImpact.emit()"
        >
          {{ loading() ? 'Simulando...' : 'Simular Impacto & Presión L2' }}
        </button>
      </article>

      <!-- Column 2: Rebalanceo Multi-Bancario (MCP: rebalance_capital_allocation) -->
      <article class="ic-glass-card ic-mcp-card">
        <header class="ic-card-head">
          <h3 class="ic-card-title">Rebalanceo Multi-Bancario</h3>
          <span class="ic-pill ic-pill-muted font-mono">MCP: rebalance_capital</span>
        </header>

        <div class="ic-form-grid">
          <label class="ic-field-compact">
            <span>Capital Total (USDT)</span>
            <input
              type="number"
              min="100"
              class="ic-input ic-input-sm font-mono"
              [value]="rebalanceCapitalUsdt()"
              (input)="rebalanceCapitalChange.emit(+$any($event.target).value)"
            />
          </label>
          <label class="ic-field-compact">
            <span>Perfil de Riesgo</span>
            <select
              class="ic-select ic-input-sm"
              [value]="rebalanceRiskMode()"
              (change)="rebalanceRiskModeChange.emit($any($event.target).value)"
            >
              <option value="CONSERVATIVE">Conservador</option>
              <option value="BALANCED">Equilibrado</option>
              <option value="AGGRESSIVE">Agresivo</option>
            </select>
          </label>
        </div>

        @if (rebalance(); as reb) {
          @if (reb.unavailableReason) {
            <div class="ic-alert-banner ic-alert-amber">
              Sin tasa de referencia viva ({{ reb.unavailableReason }}). Sincroniza Binance L2 o Cotizave.
            </div>
          } @else {
            <div class="ic-alloc-list">
              @for (item of reb.allocations; track item.custodian) {
                <div class="ic-alloc-row">
                  <div class="ic-alloc-head">
                    <span class="ic-alloc-name">
                      {{ item.custodian }} ·
                      <strong class="font-mono">{{ item.recommendedPct }}%</strong> ·
                      <span class="font-mono">{{ item.allocatedCapitalUsdt | usdt }}</span>
                    </span>
                    <span
                      class="ic-pill ic-pill-xs"
                      [class.ic-pill-emerald]="item.saturationTone === 'emerald'"
                      [class.ic-pill-cyan]="item.saturationTone === 'cyan'"
                      [class.ic-pill-amber]="item.saturationTone === 'amber'"
                      [class.ic-pill-violet]="item.saturationTone === 'violet'"
                      [class.ic-pill-danger]="item.saturationTone === 'danger'"
                    >
                      {{ item.saturationLabel }}
                    </span>
                  </div>
                  <div class="ic-bar-track">
                    <div
                      class="ic-bar-fill"
                      [class.ic-fill-emerald]="item.saturationTone === 'emerald'"
                      [class.ic-fill-cyan]="item.saturationTone === 'cyan'"
                      [class.ic-fill-amber]="item.saturationTone === 'amber'"
                      [class.ic-fill-violet]="item.saturationTone === 'violet'"
                      [class.ic-fill-danger]="item.saturationTone === 'danger'"
                      [style.width.%]="item.recommendedPct"
                    ></div>
                  </div>
                </div>
              }
            </div>
            <p class="ic-footnote font-mono">
              Referencia Viva:
              {{ reb.referenceRate ? (reb.referenceRate | number: '1.2-2') + ' Bs' : 'N/A' }} ·
              Perfil {{ reb.riskMode }} · {{ reb.regime }}
            </p>
          }
        } @else {
          <p class="ic-empty-note">
            Ejecuta el optimizador para distribuir tu capital entre custodios y bancos con tasa viva.
          </p>
        }

        <button
          type="button"
          class="ic-btn ic-btn-ghost ic-btn-full"
          [disabled]="loading()"
          (click)="runRebalance.emit()"
        >
          {{ loading() ? 'Rebalanceando...' : 'Optimizar Distribución Multi-Bancaria' }}
        </button>
      </article>

      <!-- Column 3: Delta-Neutral Hedge + Compound Growth Bridge -->
      <div class="ic-mcp-stack">
        <article class="ic-glass-card">
          <header class="ic-card-head">
            <h3 class="ic-card-title">Cobertura Delta-Neutral</h3>
            <span class="ic-pill ic-pill-muted font-mono">MCP: delta_hedge</span>
          </header>

          <div class="ic-segmented" role="group" aria-label="Porcentaje de cobertura">
            @for (ratio of [0, 50, 100]; track ratio) {
              <button
                type="button"
                class="ic-seg-btn font-mono"
                [class.is-active]="hedgeRatioPct() === ratio"
                (click)="hedgeRatioChange.emit(ratio)"
              >
                {{ ratio }}%
              </button>
            }
          </div>

          @if (deltaHedge(); as dh) {
            <div class="ic-hedge-grid">
              <div class="ic-hedge-stat">
                <span class="ic-mini-label">Short Perp</span>
                <strong class="font-mono">{{ dh.shortPerpUsdt | usdt }}</strong>
              </div>
              <div class="ic-hedge-stat">
                <span class="ic-mini-label">Net Delta</span>
                <strong class="font-mono">{{ dh.netDelta | number: '1.2-2' }}</strong>
              </div>
              <div class="ic-hedge-stat">
                <span class="ic-mini-label">Protección Deval.</span>
                <strong class="font-mono ic-tone-emerald">
                  +{{ dh.devaluationProtectionPct | number: '1.0-0' }}%
                </strong>
              </div>
            </div>
          }
        </article>

        <!-- Bridge Card to /growth-projector (eliminates Mode C duplication) -->
        <article class="ic-glass-card ic-bridge-card">
          <header class="ic-card-head">
            <div>
              <h3 class="ic-card-title">Puente a Proyector Compuesto</h3>
              @if (compoundBridge(); as cb) {
                <p class="ic-card-sub font-mono">
                  {{ cb.initialCapitalUsdt | usdt }} →
                  <strong class="ic-tone-cyan">{{ cb.projected30dUsdt | usdt }}</strong> · 30d
                  ({{ cb.netMarginPct | number: '1.2-2' }}% × {{ cb.cyclesPerDay }}v/día)
                </p>
              }
            </div>
          </header>

          @if (compoundBridge(); as cb) {
            <svg class="ic-spark-svg" viewBox="0 0 260 88" aria-label="Curva compuesta 30 días">
              <defs>
                <linearGradient id="icBridgeArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.35" />
                  <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
                </linearGradient>
              </defs>
              @if (cb.svgAreaPath) {
                <path [attr.d]="cb.svgAreaPath" fill="url(#icBridgeArea)" />
              }
              @if (cb.svgPath) {
                <path
                  [attr.d]="cb.svgPath"
                  fill="none"
                  stroke="var(--accent)"
                  stroke-width="2.5"
                  stroke-linecap="round"
                />
              }
            </svg>
            @if (cb.hasBankingWall && cb.bankingWallMessage) {
              <div class="ic-alert-banner ic-alert-amber">{{ cb.bankingWallMessage }}</div>
            }
          }

          <button
            type="button"
            class="ic-btn ic-btn-primary ic-btn-full"
            (click)="openGrowthProjector.emit()"
          >
            Abrir en /growth-projector →
          </button>
        </article>
      </div>
    </div>
  `,
})
export class McpRiskSuiteTabComponent {
  readonly loading = input<boolean>(false);
  readonly tradeImpact = input<NormalizedTradeImpactView | null>(null);
  readonly orderbookPressure = input<NormalizedOrderbookPressureView | null>(null);
  readonly measuredVwapSlippagePct = input<number | null>(null);
  readonly impactTradeSizeUsdt = input.required<number>();
  readonly impactCurrentExposureUsdt = input.required<number>();
  readonly impactExposureLimitUsdt = input.required<number>();

  readonly rebalance = input<NormalizedRebalanceView | null>(null);
  readonly rebalanceCapitalUsdt = input.required<number>();
  readonly rebalanceRiskMode = input.required<'CONSERVATIVE' | 'AGGRESSIVE' | 'BALANCED'>();

  readonly hedgeRatioPct = input<number>(50);
  readonly deltaHedge = input<NormalizedDeltaHedgeView | null>(null);
  readonly compoundBridge = input<CompoundBridgePreview | null>(null);

  readonly impactTradeSizeChange = output<number>();
  readonly impactCurrentExposureChange = output<number>();
  readonly impactExposureLimitChange = output<number>();
  readonly runImpact = output<void>();

  readonly rebalanceCapitalChange = output<number>();
  readonly rebalanceRiskModeChange = output<'CONSERVATIVE' | 'AGGRESSIVE' | 'BALANCED'>();
  readonly runRebalance = output<void>();

  readonly hedgeRatioChange = output<number>();
  readonly openGrowthProjector = output<void>();

  private readonly ARC_LEN = Math.PI * 86;

  readonly projectedExposureDisplay = computed<number>(() => {
    const imp = this.tradeImpact();
    if (imp?.projectedExposureUsdt !== null && imp?.projectedExposureUsdt !== undefined) {
      return imp.projectedExposureUsdt;
    }
    return this.impactCurrentExposureUsdt() + this.impactTradeSizeUsdt();
  });

  readonly gaugePct = computed<number | null>(() => {
    const imp = this.tradeImpact();
    if (imp?.exposureUtilizationPct !== null && imp?.exposureUtilizationPct !== undefined) {
      return imp.exposureUtilizationPct;
    }
    const lim = this.impactExposureLimitUsdt();
    if (lim <= 0) return null;
    return Number(((this.projectedExposureDisplay() / lim) * 100).toFixed(1));
  });

  readonly gaugeDashArray = computed<string>(() => `${this.ARC_LEN.toFixed(1)} ${this.ARC_LEN.toFixed(1)}`);

  readonly gaugeDashOffset = computed<string>(() => {
    const pct = Math.min(100, Math.max(0, this.gaugePct() ?? 0));
    return (this.ARC_LEN * (1 - pct / 100)).toFixed(1);
  });

  readonly impactTone = computed<'emerald' | 'danger' | 'amber'>(() => {
    const imp = this.tradeImpact();
    if (!imp) return 'amber';
    if (imp.verdict === 'REQUIRES_REDUCTION' || imp.limitExceeded === true) return 'danger';
    if (imp.verdict === 'SAFE_TO_EXECUTE' && imp.limitExceeded === false) return 'emerald';
    return 'amber';
  });

  readonly impactVerdictLabel = computed<string>(() => {
    const imp = this.tradeImpact();
    if (!imp) return 'PENDIENTE DE AUDITORÍA';
    if (imp.verdict === 'REQUIRES_REDUCTION' || imp.limitExceeded === true) {
      return 'VEREDICTO: REDUCIR / EXCEDE LÍMITE';
    }
    if (imp.verdict === 'SAFE_TO_EXECUTE' && imp.limitExceeded === false) {
      return 'VEREDICTO: VIABLE';
    }
    return 'VEREDICTO: NO VERIFICADO';
  });
}
