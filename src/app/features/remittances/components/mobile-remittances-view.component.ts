import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BinanceP2pService } from '../../../core/binance-p2p.service';
import { Finance360Service } from '../../../core/finance-360.service';
import { ToastService } from '../../../core/toast.service';

interface CorridorOption {
  readonly code: 'USD' | 'EUR' | 'COP' | 'CLP' | 'PEN';
  readonly label: string;
  readonly toUsdFactor: number;
}

const MOBILE_CORRIDORS: readonly CorridorOption[] = [
  { code: 'USD', label: 'USD $', toUsdFactor: 1 },
  { code: 'EUR', label: 'EUR €', toUsdFactor: 1.08 },
  { code: 'COP', label: 'COP', toUsdFactor: 1 / 4150 },
  { code: 'CLP', label: 'CLP', toUsdFactor: 1 / 960 },
  { code: 'PEN', label: 'PEN S/', toUsdFactor: 1 / 3.75 },
];

/**
 * Dedicated portrait-first Mobile Remittances Express view.
 * Rendered exclusively when PlatformCapabilityService.isMobileMode() is true,
 * keeping the Desktop Remittances hub completely untouched.
 */
@Component({
  selector: 'app-mobile-remittances-view',
  standalone: true,
  imports: [DecimalPipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="m-remit">
      <!-- 1. Corridor Currency Chips -->
      <div class="m-chip-row" role="tablist" aria-label="Moneda de origen">
        @for (c of corridors; track c.code) {
          <button
            type="button"
            role="tab"
            class="m-chip"
            [class.is-active]="selectedCorridor().code === c.code"
            (click)="selectCorridor(c)"
          >
            {{ c.label }} → VES
          </button>
        }
      </div>

      <!-- 2. Amount Input Card -->
      <section class="m-input-card" aria-label="Monto a enviar">
        <div class="m-card-head">
          <span class="m-kicker">ENVÍAS ({{ selectedCorridor().code }})</span>
          <span class="m-rate-chip font-mono">
            Tasa: {{ effectiveVesRate() | number: '1.2-2' }} Bs
          </span>
        </div>

        <div class="m-amount-box">
          <label class="sr-only" for="m-remit-amount">Monto a enviar</label>
          <input
            id="m-remit-amount"
            type="number"
            min="1"
            step="5"
            class="m-amount-input font-mono"
            [ngModel]="sendAmount()"
            (ngModelChange)="setSendAmount($event)"
          />
          <span class="m-curr font-mono">{{ selectedCorridor().code }}</span>
        </div>

        @if (selectedCorridor().code === 'USD' || selectedCorridor().code === 'EUR') {
          <div class="m-presets">
            @for (amt of usdPresets; track amt) {
              <button
                type="button"
                class="m-preset font-mono"
                [class.is-active]="sendAmount() === amt"
                (click)="sendAmount.set(amt)"
              >
                {{ amt }}
              </button>
            }
          </div>
        }

        <div class="m-controls-row">
          <div class="m-fee-group">
            <span class="m-control-label">Comisión</span>
            <div class="m-fee-pills">
              @for (pct of feePresets; track pct) {
                <button
                  type="button"
                  class="m-fee-pill font-mono"
                  [class.is-active]="feePct() === pct"
                  (click)="feePct.set(pct)"
                >
                  {{ pct }}%
                </button>
              }
            </div>
          </div>

          <button
            type="button"
            class="m-igtf-toggle"
            [class.is-active]="applyIgtf()"
            (click)="applyIgtf.set(!applyIgtf())"
          >
            <span>IGTF 3%</span>
            <strong>{{ applyIgtf() ? 'ON' : 'OFF' }}</strong>
          </button>
        </div>
      </section>

      <!-- 3. Recipient Hero Card -->
      <section class="m-receive-hero" aria-label="Monto que recibe el beneficiario">
        <span class="m-receive-label">EL BENEFICIARIO RECIBE</span>
        <div class="m-receive-ves font-mono">
          {{ recipientVes() | number: '1.2-2' }} <small>Bs</small>
        </div>

        <div class="m-breakdown">
          <div class="m-b-row">
            <span>Equivalente USD bruto</span>
            <strong class="font-mono">$ {{ grossUsd() | number: '1.2-2' }}</strong>
          </div>
          <div class="m-b-row">
            <span>Comisión ({{ feePct() }}%{{ applyIgtf() ? ' + 3% IGTF' : '' }})</span>
            <strong class="font-mono is-gold">$ {{ totalFeeUsd() | number: '1.2-2' }}</strong>
          </div>
          <div class="m-b-row">
            <span>Tu ganancia neta estimada</span>
            <strong class="font-mono is-green">+ $ {{ operatorProfitUsd() | number: '1.2-2' }}</strong>
          </div>
        </div>

        <button type="button" class="m-whatsapp-btn" (click)="copyWhatsappQuote()">
          📋 Copiar Cotización para WhatsApp
        </button>
      </section>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
      }

      .m-remit {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding-bottom: 16px;
      }

      .m-chip-row {
        display: flex;
        gap: 8px;
        overflow-x: auto;
        scrollbar-width: none;
      }

      .m-chip {
        flex-shrink: 0;
        min-height: 38px;
        padding: 0 14px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(15, 24, 42, 0.85);
        color: var(--muted);
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;

        &.is-active {
          border-color: rgba(47, 208, 143, 0.5);
          background: rgba(47, 208, 143, 0.16);
          color: var(--accent, #2fd08f);
        }
      }

      .m-input-card {
        padding: 16px;
        border-radius: 20px;
        border: 1px solid rgba(255, 255, 255, 0.1);
        background: rgba(13, 22, 38, 0.9);
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .m-card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .m-kicker {
        font-size: 0.66rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: var(--gold, #d8b45c);
      }

      .m-rate-chip {
        font-size: 0.72rem;
        color: var(--muted);
      }

      .m-amount-box {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 14px;
        border-radius: 14px;
        background: rgba(5, 9, 18, 0.6);
        border: 1px solid rgba(255, 255, 255, 0.12);
      }

      .m-amount-input {
        flex: 1;
        min-width: 0;
        background: transparent;
        border: none;
        color: var(--text);
        font-size: 1.5rem;
        font-weight: 800;
        outline: none;
      }

      .m-curr {
        font-size: 0.86rem;
        font-weight: 800;
        color: var(--gold-strong, #f0d48a);
      }

      .m-presets {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
      }

      .m-preset {
        min-height: 38px;
        border-radius: 10px;
        border: 1px solid rgba(255, 255, 255, 0.1);
        background: rgba(255, 255, 255, 0.04);
        color: var(--muted);
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;

        &.is-active {
          border-color: rgba(216, 180, 92, 0.5);
          background: rgba(216, 180, 92, 0.18);
          color: var(--gold-strong, #f0d48a);
        }
      }

      .m-controls-row {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 10px;
      }

      .m-fee-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
        flex: 1;
      }

      .m-control-label {
        font-size: 0.7rem;
        color: var(--muted);
        font-weight: 600;
      }

      .m-fee-pills {
        display: flex;
        gap: 6px;
      }

      .m-fee-pill {
        flex: 1;
        min-height: 38px;
        border-radius: 10px;
        border: 1px solid rgba(255, 255, 255, 0.1);
        background: rgba(255, 255, 255, 0.04);
        color: var(--muted);
        font-size: 0.76rem;
        font-weight: 700;
        cursor: pointer;

        &.is-active {
          border-color: rgba(47, 208, 143, 0.5);
          background: rgba(47, 208, 143, 0.16);
          color: var(--accent, #2fd08f);
        }
      }

      .m-igtf-toggle {
        min-height: 38px;
        padding: 0 12px;
        border-radius: 10px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(255, 255, 255, 0.04);
        color: var(--muted);
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 0.74rem;
        cursor: pointer;

        &.is-active {
          border-color: rgba(216, 180, 92, 0.55);
          background: rgba(216, 180, 92, 0.18);
          color: var(--gold-strong, #f0d48a);
        }
      }

      .m-receive-hero {
        padding: 18px 16px;
        border-radius: 22px;
        border: 1px solid rgba(47, 208, 143, 0.35);
        background: linear-gradient(145deg, rgba(16, 40, 38, 0.9), rgba(10, 17, 32, 0.95));
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .m-receive-label {
        font-size: 0.68rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: var(--accent, #2fd08f);
      }

      .m-receive-ves {
        font-size: 2.1rem;
        font-weight: 800;
        color: var(--text);
        line-height: 1.1;

        small {
          font-size: 1rem;
          color: var(--muted);
        }
      }

      .m-breakdown {
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding: 12px;
        border-radius: 14px;
        background: rgba(5, 9, 18, 0.45);
        border: 1px solid rgba(255, 255, 255, 0.06);
      }

      .m-b-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 0.78rem;
        color: var(--muted);

        strong {
          color: var(--text);
        }

        .is-gold {
          color: var(--gold-strong, #f0d48a);
        }

        .is-green {
          color: var(--accent, #2fd08f);
        }
      }

      .m-whatsapp-btn {
        min-height: 48px;
        border-radius: 14px;
        border: 1px solid rgba(47, 208, 143, 0.55);
        background: linear-gradient(135deg, #2fd08f, #1ca972);
        color: #05110d;
        font-size: 0.88rem;
        font-weight: 800;
        cursor: pointer;
      }
    `,
  ],
})
export class MobileRemittancesViewComponent {
  private readonly binance = inject(BinanceP2pService);
  private readonly finance = inject(Finance360Service);
  private readonly toast = inject(ToastService);

  readonly corridors = MOBILE_CORRIDORS;
  readonly usdPresets = [50, 100, 200, 500] as const;
  readonly feePresets = [3, 5, 7] as const;

  readonly selectedCorridor = signal<CorridorOption>(MOBILE_CORRIDORS[0]);
  readonly sendAmount = signal<number>(100);
  readonly feePct = signal<number>(5);
  readonly applyIgtf = signal<boolean>(false);

  readonly effectiveVesRate = computed<number>(() => {
    const p2pSell = this.binance.marketDepth()?.bestSellPrice ?? 0;
    const p2pBuy = this.binance.marketDepth()?.bestBuyPrice ?? 0;
    if (p2pSell > 0) return p2pSell;
    if (p2pBuy > 0) return p2pBuy;
    return this.finance.currentParallelRate() || this.finance.currentBcvRate() || 100;
  });

  readonly grossUsd = computed<number>(() => this.sendAmount() * this.selectedCorridor().toUsdFactor);

  readonly totalFeeUsd = computed<number>(() => {
    const pct = this.feePct() + (this.applyIgtf() ? 3 : 0);
    return this.grossUsd() * (pct / 100);
  });

  readonly operatorProfitUsd = computed<number>(() => this.grossUsd() * (this.feePct() / 100));

  readonly recipientVes = computed<number>(() => {
    const netUsd = Math.max(0, this.grossUsd() - this.totalFeeUsd());
    return netUsd * this.effectiveVesRate();
  });

  selectCorridor(c: CorridorOption): void {
    this.selectedCorridor.set(c);
    if (c.code === 'COP') this.sendAmount.set(400000);
    else if (c.code === 'CLP') this.sendAmount.set(100000);
    else if (c.code === 'PEN') this.sendAmount.set(350);
    else this.sendAmount.set(100);
  }

  setSendAmount(val: number): void {
    const num = Number(val);
    if (Number.isFinite(num) && num >= 0) {
      this.sendAmount.set(num);
    }
  }

  copyWhatsappQuote(): void {
    const c = this.selectedCorridor();
    const lines = [
      `💸 *Cotización Remesa Express*`,
      `• Envías: *${this.sendAmount().toFixed(2)} ${c.code}*`,
      `• Recibe en Venezuela: *${this.recipientVes().toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs*`,
      `• Tasa aplicada: ${this.effectiveVesRate().toFixed(2)} Bs/USD`,
      `• Comisión: ${this.feePct()}%${this.applyIgtf() ? ' + IGTF 3%' : ''}`,
      `✅ Válido por 15 minutos.`,
    ].join('\n');

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(lines);
      this.toast.success('Cotización copiada para WhatsApp.', 'Remesas');
    }
  }
}
