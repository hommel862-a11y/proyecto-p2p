import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BinanceP2pService } from '../../../core/binance-p2p.service';
import { ToastService } from '../../../core/toast.service';

interface BankChipOption {
  readonly code: string;
  readonly label: string;
}

const MOBILE_BANK_CHIPS: readonly BankChipOption[] = [
  { code: 'ALL', label: 'Todos' },
  { code: 'Banesco', label: 'Banesco' },
  { code: 'Mercantil', label: 'Mercantil' },
  { code: 'PagoMovil', label: 'Pago Móvil' },
  { code: 'BDV', label: 'BDV' },
];

/**
 * Dedicated portrait-first Mobile Spread Monitor view.
 * Rendered exclusively when PlatformCapabilityService.isMobileMode() is true,
 * keeping the Desktop Spread Monitor completely untouched.
 */
@Component({
  selector: 'app-mobile-spread-view',
  standalone: true,
  imports: [DecimalPipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="m-spread">
      <!-- 1. Bank Filter Chips -->
      <div class="m-bank-row" role="tablist" aria-label="Filtrar por banco">
        @for (bank of bankChips; track bank.code) {
          <button
            type="button"
            role="tab"
            class="m-bank-chip"
            [class.is-active]="selectedBank() === bank.code"
            (click)="selectBank(bank.code)"
          >
            {{ bank.label }}
          </button>
        }
      </div>

      <!-- 2. Hero Spread L2 Card -->
      <section class="m-hero-spread" [class.is-optimal]="isOptimal()">
        <div class="m-spread-top">
          <span class="m-kicker">MONITOR SPREAD L2</span>
          <span class="m-status-badge" [class.is-optimal]="isOptimal()">
            {{ isOptimal() ? 'VENTANA ACTIVA' : hasDepth() ? 'SPREAD COMPRIMIDO' : 'SIN DATOS L2' }}
          </span>
        </div>

        <div class="m-spread-pct font-mono">
          {{ spreadPct() | number: '1.2-2' }}%
        </div>

        <div class="m-dual-prices">
          <div class="m-price-box">
            <span class="m-price-label">COMPRA (MAKER)</span>
            <strong class="font-mono">
              {{ bestBuy() > 0 ? (bestBuy() | number: '1.2-2') : '—' }} <small>Bs</small>
            </strong>
          </div>
          <div class="m-price-box is-sell">
            <span class="m-price-label">VENTA (MAKER)</span>
            <strong class="font-mono">
              {{ bestSell() > 0 ? (bestSell() | number: '1.2-2') : '—' }} <small>Bs</small>
            </strong>
          </div>
        </div>

        <button
          type="button"
          class="m-refresh-btn"
          [disabled]="binance.loading()"
          (click)="refreshLive()"
        >
          {{ binance.loading() ? 'Consultando Binance L2...' : '↻ Actualizar Mercado en Vivo' }}
        </button>
      </section>

      <!-- 3. Quick Profit Calculator -->
      <section class="m-calc-card" aria-label="Calculadora rápida de spread">
        <div class="m-calc-head">
          <h3>Simulador Rápido de Rotación</h3>
          <span class="m-calc-sub font-mono">Neto post-comisión 0.20%</span>
        </div>

        <div class="m-amount-row">
          <label class="sr-only" for="m-spread-usdt">Monto en USDT</label>
          <input
            id="m-spread-usdt"
            type="number"
            min="10"
            step="10"
            class="m-amount-input font-mono"
            [ngModel]="capitalUsdt()"
            (ngModelChange)="setCapital($event)"
          />
          <span class="m-unit font-mono">USDT</span>
        </div>

        <div class="m-preset-row">
          @for (preset of presets; track preset) {
            <button
              type="button"
              class="m-preset-chip font-mono"
              [class.is-active]="capitalUsdt() === preset"
              (click)="capitalUsdt.set(preset)"
            >
              $ {{ preset }}
            </button>
          }
        </div>

        <div class="m-profit-strip">
          <div>
            <span class="m-profit-label">Ganancia estimada / ciclo</span>
            <strong class="m-profit-usd font-mono" [class.is-neg]="estimatedNetUsd() < 0">
              {{ estimatedNetUsd() >= 0 ? '+' : '' }}{{ estimatedNetUsd() | number: '1.2-2' }} USD
            </strong>
          </div>
          <div class="m-profit-ves font-mono">
            ≈ {{ estimatedNetVes() | number: '1.0-0' }} Bs
          </div>
        </div>
      </section>

      <!-- 4. Top 3 Offers Preview (Mobile Cards, Zero Tables) -->
      @if (topBuyOffers().length > 0) {
        <section class="m-offers-card" aria-label="Mejores ofertas de compra">
          <div class="m-section-head">
            <h3>Top Anuncios Compra</h3>
            <span class="m-hint">Toca para copiar tasa</span>
          </div>
          <div class="m-offer-list">
            @for (ad of topBuyOffers(); track $index) {
              <button
                type="button"
                class="m-offer-row"
                (click)="copyRate(ad.price)"
              >
                <div class="m-offer-left">
                  <strong>{{ ad.merchantName }}</strong>
                  <span>{{ ad.minVes | number: '1.0-0' }} – {{ ad.maxVes | number: '1.0-0' }} Bs</span>
                </div>
                <strong class="m-offer-price font-mono">{{ ad.price | number: '1.2-2' }} Bs</strong>
              </button>
            }
          </div>
        </section>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
      }

      .m-spread {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding-bottom: 16px;
        color: var(--text);
      }

      .m-bank-row {
        display: flex;
        gap: 8px;
        overflow-x: auto;
        padding-bottom: 2px;
        scrollbar-width: none;
      }

      .m-bank-chip {
        flex-shrink: 0;
        min-height: 38px;
        padding: 0 14px;
        border-radius: var(--radius-full);
        border: 1px solid var(--line);
        background: color-mix(in srgb, var(--panel-2) 86%, transparent);
        color: var(--muted);
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease;

        &.is-active {
          border-color: var(--gold-border);
          background: color-mix(in srgb, var(--gold) 18%, var(--panel-2));
          color: var(--gold-strong);
        }
      }

      .m-hero-spread {
        padding: 18px 16px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--line-strong);
        background: linear-gradient(
          145deg,
          color-mix(in srgb, var(--panel-2) 90%, transparent),
          color-mix(in srgb, var(--panel) 95%, transparent)
        );
        backdrop-filter: blur(var(--blur-panel)) saturate(1.35);
        -webkit-backdrop-filter: blur(var(--blur-panel)) saturate(1.35);
        box-shadow: var(--shadow);
        display: flex;
        flex-direction: column;
        gap: 12px;

        &.is-optimal {
          border-color: color-mix(in srgb, var(--accent) 48%, var(--line));
        }
      }

      .m-spread-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .m-kicker {
        font-size: 0.66rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: var(--muted);
      }

      .m-status-badge {
        font-size: 0.66rem;
        font-weight: 800;
        padding: 4px 10px;
        border-radius: var(--radius-full);
        background: color-mix(in srgb, var(--gold) 16%, transparent);
        color: var(--gold-strong);

        &.is-optimal {
          background: color-mix(in srgb, var(--accent) 18%, transparent);
          color: var(--accent);
        }
      }

      .m-spread-pct {
        font-size: 2.35rem;
        font-weight: 800;
        color: var(--gold-strong);
        line-height: 1;
      }

      .m-hero-spread.is-optimal .m-spread-pct {
        color: var(--accent);
      }

      .m-dual-prices {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      .m-price-box {
        padding: 12px;
        border-radius: var(--radius);
        background: var(--section-bg);
        border: 1px solid var(--line);
        display: flex;
        flex-direction: column;
        gap: 4px;

        strong {
          font-size: 1.05rem;
          color: var(--accent);
        }

        &.is-sell strong {
          color: var(--gold-strong);
        }
      }

      .m-price-label {
        font-size: 0.64rem;
        font-weight: 700;
        color: var(--muted);
      }

      .m-refresh-btn {
        min-height: 46px;
        border-radius: var(--radius);
        border: 1px solid var(--gold-border);
        background: linear-gradient(
          135deg,
          color-mix(in srgb, var(--gold) 22%, var(--panel-2)),
          color-mix(in srgb, var(--accent) 16%, var(--panel))
        );
        color: var(--text);
        font-size: 0.84rem;
        font-weight: 700;
        cursor: pointer;

        &:disabled {
          opacity: 0.6;
        }
      }

      .m-calc-card,
      .m-offers-card {
        padding: 16px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--line);
        background: color-mix(in srgb, var(--panel) 92%, transparent);
        box-shadow: var(--shadow);
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .m-calc-head,
      .m-section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;

        h3 {
          margin: 0;
          font-size: 0.92rem;
          font-weight: 700;
          color: var(--text);
        }
      }

      .m-calc-sub,
      .m-hint {
        font-size: 0.7rem;
        color: var(--muted);
      }

      .m-amount-row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 14px;
        border-radius: var(--radius);
        background: var(--input-bg);
        border: 1px solid var(--line);
      }

      .m-amount-input {
        flex: 1;
        min-width: 0;
        background: transparent;
        border: none;
        color: var(--text);
        font-size: 1.35rem;
        font-weight: 800;
        outline: none;
      }

      .m-unit {
        font-size: 0.82rem;
        font-weight: 800;
        color: var(--gold);
      }

      .m-preset-row {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
      }

      .m-preset-chip {
        min-height: 38px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--line);
        background: var(--section-bg);
        color: var(--muted);
        font-size: 0.76rem;
        font-weight: 700;
        cursor: pointer;

        &.is-active {
          border-color: color-mix(in srgb, var(--accent) 48%, transparent);
          background: color-mix(in srgb, var(--accent) 16%, transparent);
          color: var(--accent);
        }
      }

      .m-profit-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        border-radius: var(--radius);
        background: color-mix(in srgb, var(--accent) 10%, transparent);
        border: 1px solid color-mix(in srgb, var(--accent) 28%, transparent);
      }

      .m-profit-label {
        display: block;
        font-size: 0.72rem;
        color: var(--muted);
      }

      .m-profit-usd {
        font-size: 1.15rem;
        font-weight: 800;
        color: var(--accent);

        &.is-neg {
          color: var(--danger);
        }
      }

      .m-profit-ves {
        font-size: 0.82rem;
        font-weight: 700;
        color: var(--text);
      }

      .m-offer-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .m-offer-row {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px;
        border-radius: var(--radius);
        border: 1px solid var(--line);
        background: var(--row-bg);
        color: var(--text);
        text-align: left;
        cursor: pointer;
        transition: background-color 0.15s ease, border-color 0.15s ease;

        &:hover {
          background: var(--row-hover);
          border-color: var(--line-strong);
        }
      }

      .m-offer-left {
        display: flex;
        flex-direction: column;
        gap: 2px;

        strong {
          font-size: 0.84rem;
        }

        span {
          font-size: 0.72rem;
          color: var(--muted);
        }
      }

      .m-offer-price {
        font-size: 0.94rem;
        color: var(--gold-strong);
      }

      :host-context([data-theme='light']) {
        .m-bank-chip.is-active,
        .m-status-badge,
        .m-spread-pct,
        .m-price-box.is-sell strong,
        .m-offer-price {
          color: var(--gold-deep);
        }
      }

      :host-context([data-theme='neon-pink']) {
        .m-hero-spread {
          background: var(--grad-panel);
          border-color: var(--gold-border);
        }
      }
    `,
  ],
})
export class MobileSpreadViewComponent {
  readonly binance = inject(BinanceP2pService);
  private readonly toast = inject(ToastService);

  readonly bankChips = MOBILE_BANK_CHIPS;
  readonly presets = [100, 250, 500, 1000] as const;
  readonly selectedBank = signal<string>('ALL');
  readonly capitalUsdt = signal<number>(250);

  readonly hasDepth = computed<boolean>(() => this.binance.marketDepth() !== null);
  readonly spreadPct = computed<number>(() => this.binance.marketDepth()?.spreadPct ?? 0);
  readonly bestBuy = computed<number>(() => this.binance.marketDepth()?.bestBuyPrice ?? 0);
  readonly bestSell = computed<number>(() => this.binance.marketDepth()?.bestSellPrice ?? 0);
  readonly isOptimal = computed<boolean>(() => this.spreadPct() >= 0.5);

  readonly estimatedNetUsd = computed<number>(() => {
    const netPct = (this.spreadPct() - 0.2) / 100;
    return this.capitalUsdt() * netPct;
  });

  readonly estimatedNetVes = computed<number>(() => {
    const refRate = this.bestBuy() || this.bestSell() || 0;
    return this.estimatedNetUsd() * refRate;
  });

  readonly topBuyOffers = computed(() => {
    const depth = this.binance.marketDepth();
    return (depth?.buyOffers ?? []).slice(0, 3);
  });

  selectBank(code: string): void {
    this.selectedBank.set(code);
    this.binance.selectedBank.set(code);
    void this.binance.fetchMarketDepth('USDT', 'VES', false);
  }

  refreshLive(): void {
    void this.binance.fetchMarketDepth('USDT', 'VES', false);
  }

  setCapital(val: number): void {
    const num = Number(val);
    if (Number.isFinite(num) && num >= 0) {
      this.capitalUsdt.set(num);
    }
  }

  copyRate(price: number): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(price.toFixed(2));
      this.toast.success(`Tasa ${price.toFixed(2)} Bs copiada.`, 'Spread L2');
    }
  }
}
