import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import type { Operation } from '@p2p/core';
import {
  VoiceDictationService,
  type ParsedFinance360VoiceCommand,
  type ParsedP2pVoiceCommand,
  type VoiceIntentTarget,
} from '../../core/voice-dictation.service';
import { Finance360Service } from '../../core/finance-360.service';
import {
  computeTriMonetaryAmount,
  todayVetIso,
  type PaymentChannel,
} from '../../core/models/finance-360.models';
import { StorageService } from '../../core/storage';
import { AccountsService } from '../../core/accounts.service';
import { ToastService } from '../../core/toast.service';

const OPS_KEY = 'p2p.operations';

@Component({
  selector: 'app-mobile-voice-assistant',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .mva-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1200;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding: 12px;
        background: color-mix(in srgb, var(--bg-0) 76%, transparent);
        backdrop-filter: blur(10px);
      }
      .mva-sheet {
        width: 100%;
        max-width: 460px;
        max-height: 88vh;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 16px;
        border-radius: var(--radius-lg);
        background: var(--panel);
        border: 1px solid var(--line-strong);
        box-shadow: var(--shadow-lg);
        color: var(--text);
      }
      .mva-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .mva-title {
        margin: 0;
        font-size: 0.96rem;
        font-weight: 700;
      }
      .mva-sub {
        margin: 2px 0 0;
        font-size: 0.74rem;
        color: var(--muted);
      }
      .mva-close {
        appearance: none;
        min-width: 40px;
        min-height: 40px;
        border-radius: 999px;
        border: 1px solid var(--line-strong);
        background: var(--panel-2);
        color: var(--text);
        font-size: 1rem;
        cursor: pointer;
      }
      .mva-mic-btn {
        appearance: none;
        width: 100%;
        min-height: 48px;
        border-radius: var(--radius);
        border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--line-strong));
        background: color-mix(in srgb, var(--accent) 16%, var(--panel-2));
        color: var(--text);
        font-size: 0.88rem;
        font-weight: 700;
        cursor: pointer;
      }
      .mva-mic-btn.is-recording {
        border-color: var(--danger);
        background: color-mix(in srgb, var(--danger) 20%, var(--panel-2));
        color: var(--danger);
      }
      .mva-textarea {
        width: 100%;
        box-sizing: border-box;
        min-height: 76px;
        padding: 10px 12px;
        border-radius: var(--radius);
        border: 1px solid var(--line-strong);
        background: var(--input-bg);
        color: var(--text);
        font-size: 16px;
        resize: vertical;
      }
      .mva-examples {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .mva-chip {
        appearance: none;
        padding: 6px 10px;
        border-radius: 999px;
        font-size: 0.72rem;
        font-weight: 600;
        border: 1px solid var(--line);
        background: var(--panel-2);
        color: var(--muted);
        cursor: pointer;
      }
      .mva-preview {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border-radius: var(--radius);
        background: color-mix(in srgb, var(--accent) 9%, var(--panel-2));
        border: 1px solid color-mix(in srgb, var(--accent) 44%, var(--line));
      }
      .mva-preview-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 0.78rem;
      }
      .mva-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 0.8rem;
        color: var(--muted);
      }
      .mva-row strong {
        color: var(--text);
      }
      .mva-badges {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .mva-badge {
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 0.69rem;
        font-weight: 700;
        background: var(--panel);
        border: 1px solid var(--line-strong);
        color: var(--text);
      }
      .mva-actions {
        display: grid;
        grid-template-columns: 1fr 1.6fr;
        gap: 8px;
      }
      .mva-btn {
        appearance: none;
        min-height: 46px;
        border-radius: var(--radius);
        font-size: 0.82rem;
        font-weight: 700;
        cursor: pointer;
        border: 1px solid var(--line-strong);
        background: var(--panel-2);
        color: var(--text);
      }
      .mva-btn-primary {
        border-color: var(--accent);
        background: var(--accent);
        color: var(--bg-0);
      }
      .mva-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    `,
  ],
  template: `
    <div class="mva-backdrop" role="dialog" aria-modal="true" aria-label="Asistente de Dictado por Voz">
      <div class="mva-sheet">
        <header class="mva-head">
          <div>
            <h2 class="mva-title">Asistente de Voz Universal</h2>
            <p class="mva-sub">Asienta gastos sin ticket, nómina, ingresos o trades P2P en 1 toque.</p>
          </div>
          <button type="button" class="mva-close" aria-label="Cerrar asistente de voz" (click)="closed.emit()">
            ✕
          </button>
        </header>

        <button
          type="button"
          class="mva-mic-btn"
          [class.is-recording]="voice.isListening()"
          (click)="toggleMic()"
        >
          @if (voice.isRecording()) {
            ⏹️ Detener y Procesar Audio...
          } @else if (voice.isTranscribing()) {
            ⏳ Transcribiendo audio...
          } @else {
            🎙️ Hablar Ahora (Micrófono)
          }
        </button>

        <textarea
          class="mva-textarea"
          placeholder="También puedes dictar con el micrófono del teclado Android o escribir: Ej. Gasté 35 dólares en gasolina por pago móvil sin ticket"
          [ngModel]="transcript()"
          (ngModelChange)="transcript.set($event)"
        ></textarea>

        <div class="mva-examples">
          @for (ex of quickExamples; track ex.label) {
            <button type="button" class="mva-chip" (click)="transcript.set(ex.text)">
              {{ ex.label }}
            </button>
          }
        </div>

        @if (transcript().trim().length >= 3) {
          <section class="mva-preview" aria-label="Vista previa del asiento detectado">
            <div class="mva-preview-head">
              <strong>Destino: {{ intentLabel() }}</strong>
              <span class="mva-badge">1 TOQUE</span>
            </div>

            @if (intent() === 'finance360') {
              @if (parsedF360(); as f) {
                <div class="mva-row">
                  <span>Concepto</span>
                  <strong>{{ f.title }}</strong>
                </div>
                <div class="mva-row">
                  <span>Monto</span>
                  <strong>{{ f.pillar === 'income' ? '+' : '-' }}{{ f.amount | number: '1.2-2' }} {{ f.currency }}</strong>
                </div>
                <div class="mva-row">
                  <span>Categoría / Ámbito</span>
                  <strong>{{ f.pillar === 'income' ? f.incomeCategory : f.expenseCategory }} · {{ f.scope === 'business' ? 'Pyme' : 'Personal' }}</strong>
                </div>
                <div class="mva-row">
                  <span>Comprobante</span>
                  <strong>{{ f.sinTicket ? 'Sin ticket (Declarado por voz)' : (f.referenceNumber || 'Opcional') }}</strong>
                </div>
                <div class="mva-badges">
                  @for (b of f.summaryBadges; track b) {
                    <span class="mva-badge">{{ b }}</span>
                  }
                </div>
              }
            } @else if (intent() === 'p2p') {
              @if (parsedP2p(); as p) {
                <div class="mva-row">
                  <span>Operación P2P</span>
                  <strong>{{ (p.type || 'buy') === 'sell' ? 'VENTA' : 'COMPRA' }} {{ p.pair || 'USDT' }}</strong>
                </div>
                <div class="mva-row">
                  <span>Volumen / Tasa</span>
                  <strong>{{ p.usdtAmount || 0 }} USDT @ {{ p.price || 0 }} Bs</strong>
                </div>
                <div class="mva-badges">
                  @for (b of p.summaryBadges; track b) {
                    <span class="mva-badge">{{ b }}</span>
                  }
                </div>
              }
            } @else {
              <div class="mva-row">
                <span>Acción</span>
                <strong>Abrir Cotizador de Remesas Express</strong>
              </div>
            }
          </section>

          <div class="mva-actions">
            <button type="button" class="mva-btn" (click)="transcript.set('')">
              Limpiar
            </button>
            <button
              type="button"
              class="mva-btn mva-btn-primary"
              [disabled]="!canConfirm()"
              (click)="confirmAndSettle()"
            >
              Confirmar y Asentar
            </button>
          </div>
        }
      </div>
    </div>
  `,
})
export class MobileVoiceAssistantComponent {
  readonly voice = inject(VoiceDictationService);
  private readonly finance360 = inject(Finance360Service);
  private readonly storage = inject(StorageService);
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router, { optional: true });

  readonly closed = output<void>();
  readonly transcript = signal<string>('');

  readonly quickExamples = [
    {
      label: '⛽ Gasolina sin ticket',
      text: 'Gasté 35 dólares en gasolina por pago móvil sin ticket',
    },
    {
      label: '👥 Nómina María',
      text: 'Pagué nómina a María 200 dólares en efectivo sin ticket',
    },
    {
      label: '🪙 Compra USDT P2P',
      text: 'Compré 250 USDT a 98.20 por Banesco ref 884210',
    },
  ] as const;

  readonly intent = computed<VoiceIntentTarget>(() =>
    this.voice.classifyVoiceIntent(this.transcript()),
  );

  readonly intentLabel = computed<string>(() => {
    const i = this.intent();
    if (i === 'finance360') return 'Finanzas 360';
    if (i === 'p2p') return 'Bitácora P2P';
    return 'Remesas Express';
  });

  readonly parsedF360 = computed<ParsedFinance360VoiceCommand | null>(() => {
    const t = this.transcript().trim();
    if (!t || this.intent() !== 'finance360') return null;
    return this.voice.parseFinance360Command(t, this.finance360.currentBcvRate());
  });

  readonly parsedP2p = computed<ParsedP2pVoiceCommand | null>(() => {
    const t = this.transcript().trim();
    if (!t || this.intent() !== 'p2p') return null;
    return this.voice.parseP2pCommand(t);
  });

  readonly canConfirm = computed<boolean>(() => {
    const i = this.intent();
    if (i === 'remittance') return this.transcript().trim().length >= 3;
    if (i === 'finance360') return (this.parsedF360()?.amount ?? 0) > 0;
    if (i === 'p2p') {
      const p = this.parsedP2p();
      return Boolean(p && ((p.usdtAmount ?? 0) > 0 || (p.vesAmount ?? 0) > 0));
    }
    return false;
  });

  async toggleMic(): Promise<void> {
    if (this.voice.isRecording()) {
      this.voice.stopListening();
      return;
    }
    await this.voice.startListening('finance360', (finalText: string) => {
      this.transcript.set(finalText);
    });
  }

  confirmAndSettle(): void {
    const i = this.intent();
    if (i === 'remittance') {
      this.closed.emit();
      void this.router?.navigate(['/remittances']);
      return;
    }

    if (i === 'finance360') {
      const parsed = this.parsedF360();
      if (!parsed || parsed.amount <= 0) return;

      const bcv = this.finance360.currentBcvRate();
      const parallel = this.finance360.currentParallelRate();
      const eurUsd = this.finance360.currentEurUsdRate();
      const tri = computeTriMonetaryAmount(parsed.amount, parsed.currency, bcv, parallel, eurUsd);
      const channel: PaymentChannel =
        parsed.vaultHint === 'zelle'
          ? 'zelle'
          : parsed.vaultHint === 'bs_bank'
            ? 'bs_bank'
            : parsed.vaultHint === 'crypto'
              ? 'crypto'
              : 'cash';

      const targetVault = this.finance360
        .assets()
        .find((v) => v.channel === channel || v.currency === parsed.currency);

      const notes = [
        parsed.sinTicket ? 'Sin ticket (Declarado por voz)' : 'Registrado por voz móvil',
        `Transcripción: "${parsed.rawTranscript}"`,
      ].join(' · ');

      if (parsed.pillar === 'income') {
        this.finance360.addIncome({
          title: parsed.title,
          scope: parsed.scope,
          category: parsed.incomeCategory,
          channel,
          vaultId: targetVault?.id,
          triMonetary: tri,
          date: todayVetIso(),
          referenceNumber: parsed.referenceNumber,
          notes,
        });
      } else {
        this.finance360.addExpense({
          title: parsed.title,
          scope: parsed.scope,
          category: parsed.expenseCategory,
          channel,
          vaultId: targetVault?.id,
          triMonetary: tri,
          date: todayVetIso(),
          referenceNumber: parsed.referenceNumber,
          notes,
        });
      }

      this.toast.success(`Asentado en Finanzas 360: ${parsed.title}`, 'Voz 1-Toque');
      this.transcript.set('');
      this.closed.emit();
      return;
    }

    if (i === 'p2p') {
      const p = this.parsedP2p();
      if (!p) return;
      const usdt = p.usdtAmount ?? (p.vesAmount && p.price ? p.vesAmount / p.price : 0);
      const ves = p.vesAmount ?? (p.usdtAmount && p.price ? p.usdtAmount * p.price : 0);
      const price = p.price ?? (usdt > 0 && ves > 0 ? ves / usdt : 0);

      const op: Operation = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        type: p.type ?? 'buy',
        pair: p.pair ?? 'USDT',
        vesAmount: Math.round(ves * 100) / 100,
        usdtAmount: Math.round(usdt * 100) / 100,
        price: Math.round(price * 100) / 100,
        merchantNote: p.bankCode ? `Voz Móvil (${p.bankCode})` : 'Voz Móvil P2P',
        fees: 0,
        notes: `[Voz Móvil] ${p.rawTranscript}`,
        errorFree: true,
        receiptReference: p.reference,
      };
      const existing = this.storage.get<Operation[]>(OPS_KEY) ?? [];
      this.storage.set(OPS_KEY, [...existing, op]);
      this.accounts.refreshLedger();
      this.toast.success('Operación P2P asentada en Bitácora por voz.', 'Voz 1-Toque');
      this.transcript.set('');
      this.closed.emit();
    }
  }
}
