import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import type { Operation } from '@p2p/core';
import { CounterpartyService } from '../../../core/counterparty.service';
import { StorageService } from '../../../core/storage';
import { AccountsService } from '../../../core/accounts.service';
import { McpService } from '../../../core/mcp.service';
import { ToastService } from '../../../core/toast.service';

export interface RemittanceSettlementDraft {
  label: string;
  side: 'buy' | 'sell';
  pair: 'USDT' | 'EUR';
  usdtAmount: number;
  vesAmount: number;
  price: number;
  feesVes: number;
  notes: string;
  isValid: boolean;
}

export interface AmlCheckBadge {
  status: 'PENDING' | 'CLEAN' | 'BLOCKED' | 'UNVERIFIED';
  detail: string;
}

const OPS_KEY = 'p2p.operations';

@Component({
  selector: 'app-compliance-ledger-tab',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="rem-tab-section" aria-label="Compliance Pre-Trade AML, CRM y Bitácora">
      <div class="rem-workspace-grid">
        <!-- Left Card: Pre-Trade AML & Inbound Bank Verification -->
        <section class="rem-panel ai-glass-surface">
          <header class="rem-panel-header">
            <div>
              <h2 class="rem-panel-title">Escudo Pre-Trade AML & Verificación Bancaria</h2>
              <p class="rem-panel-subtitle">
                Verifica lista negra local/MCP, screening OFAC de wallet TRC-20 y conciliación bancaria antes de liberar fondos.
              </p>
            </div>
            <button type="button" class="rem-link-cta" (click)="openReceipts()">
              Verificar Comprobante en /receipts →
            </button>
          </header>

          <div class="rem-controls-grid rem-controls-2col">
            <label class="rem-field">
              <span class="rem-field-label">Cédula / Documento Titular</span>
              <input
                type="text"
                class="rem-input mono"
                placeholder="Ej. V-18450920"
                [ngModel]="documentId()"
                (ngModelChange)="documentId.set($event)"
              />
            </label>

            <label class="rem-field">
              <span class="rem-field-label">Teléfono / Pago Móvil</span>
              <input
                type="text"
                class="rem-input mono"
                placeholder="Ej. 04141234567"
                [ngModel]="phoneNumber()"
                (ngModelChange)="phoneNumber.set($event)"
              />
            </label>

            <label class="rem-field">
              <span class="rem-field-label">Wallet USDT TRC-20 (Opcional)</span>
              <input
                type="text"
                class="rem-input mono"
                placeholder="T..."
                [ngModel]="walletAddress()"
                (ngModelChange)="walletAddress.set($event)"
              />
            </label>

            <label class="rem-field">
              <span class="rem-field-label">Referencia Bancaria Entrante (Opcional)</span>
              <input
                type="text"
                class="rem-input mono"
                placeholder="Últimos 6-8 dígitos"
                [ngModel]="bankReference()"
                (ngModelChange)="bankReference.set($event)"
              />
            </label>
          </div>

          <div class="rem-inline-actions">
            <button
              type="button"
              class="rem-btn rem-btn-primary"
              (click)="runComplianceGate()"
              [disabled]="isCheckingAml()"
            >
              {{ isCheckingAml() ? 'Auditando AML...' : 'Ejecutar Escudo Pre-Trade MCP' }}
            </button>
          </div>

          <!-- 3 AML Check Badges -->
          <div class="rem-aml-stack">
            <div class="rem-aml-row">
              <div>
                <strong>check_counterparty_blacklist</strong>
                <div class="rem-cell-sub">{{ blacklistCheck().detail }}</div>
              </div>
              <span
                class="rem-badge"
                [class.is-live]="blacklistCheck().status === 'CLEAN'"
                [class.is-danger]="blacklistCheck().status === 'BLOCKED'"
                [class.is-warn]="blacklistCheck().status === 'UNVERIFIED'"
                [class.is-muted]="blacklistCheck().status === 'PENDING'"
              >
                {{ blacklistCheck().status }}
              </span>
            </div>

            <div class="rem-aml-row">
              <div>
                <strong>screen_wallet_address (OFAC)</strong>
                <div class="rem-cell-sub">{{ walletCheck().detail }}</div>
              </div>
              <span
                class="rem-badge"
                [class.is-live]="walletCheck().status === 'CLEAN'"
                [class.is-danger]="walletCheck().status === 'BLOCKED'"
                [class.is-warn]="walletCheck().status === 'UNVERIFIED'"
                [class.is-muted]="walletCheck().status === 'PENDING'"
              >
                {{ walletCheck().status }}
              </span>
            </div>

            <div class="rem-aml-row">
              <div>
                <strong>verify_inbound_transfer (IMAP Bancario)</strong>
                <div class="rem-cell-sub">{{ transferCheck().detail }}</div>
              </div>
              <span
                class="rem-badge"
                [class.is-live]="transferCheck().status === 'CLEAN'"
                [class.is-danger]="transferCheck().status === 'BLOCKED'"
                [class.is-warn]="transferCheck().status === 'UNVERIFIED'"
                [class.is-muted]="transferCheck().status === 'PENDING'"
              >
                {{ transferCheck().status }}
              </span>
            </div>
          </div>
        </section>

        <!-- Right Card: CRM Linking & 1-Click HITL Settlement to Ledger -->
        <section class="rem-panel ai-glass-surface">
          <header class="rem-panel-header">
            <div>
              <h2 class="rem-panel-title">Liquidación 1-Click a Bitácora & CRM</h2>
              <p class="rem-panel-subtitle">
                Asienta la remesa en p2p.operations y sincroniza con SQLite WAL (HITL) si estás en Electron.
              </p>
            </div>
            <span
              class="rem-badge"
              [class.is-live]="settlementDraft().isValid && !isAmlBlocked()"
              [class.is-danger]="isAmlBlocked()"
              [class.is-blocked]="!settlementDraft().isValid && !isAmlBlocked()"
            >
              {{ isAmlBlocked() ? 'BLOQUEADO AML' : settlementDraft().isValid ? 'LISTO HITL' : 'COTIZACIÓN INVÁLIDA' }}
            </span>
          </header>

          <label class="rem-field">
            <span class="rem-field-label">Contraparte CRM (Opcional)</span>
            <select
              class="rem-input"
              [ngModel]="selectedCounterpartyId()"
              (ngModelChange)="selectedCounterpartyId.set($event)"
            >
              <option value="">-- Sin vincular a CRM --</option>
              @for (cp of counterparties(); track cp.id) {
                <option [value]="cp.id">{{ cp.alias }} ({{ cp.realName }} · {{ cp.documentId }})</option>
              }
            </select>
          </label>

          <label class="rem-field">
            <span class="rem-field-label">Nombre Titular / Nota de Contraparte</span>
            <input
              type="text"
              class="rem-input"
              placeholder="Ej. Carlos Pérez — Remesa Colombia"
              [ngModel]="merchantNoteDraft()"
              (ngModelChange)="merchantNoteDraft.set($event)"
            />
          </label>

          <!-- Preview of Operation Entry -->
          <div class="rem-ledger-preview">
            <div class="rem-ledger-row">
              <span>Operación</span>
              <strong class="mono">{{ settlementDraft().label }} ({{ settlementDraft().side | uppercase }})</strong>
            </div>
            <div class="rem-ledger-row">
              <span>Par / Volumen USDT</span>
              <strong class="mono">{{ settlementDraft().pair }} · {{ settlementDraft().usdtAmount | number: '1.2-2' }} USDT</strong>
            </div>
            <div class="rem-ledger-row">
              <span>Monto VES</span>
              <strong class="mono">{{ settlementDraft().vesAmount | number: '1.2-2' }} Bs</strong>
            </div>
            <div class="rem-ledger-row">
              <span>Tasa Aplicada</span>
              <strong class="mono">{{ settlementDraft().price | number: '1.4-4' }}</strong>
            </div>
            <div class="rem-ledger-row">
              <span>Comisiones / Fricción (VES)</span>
              <strong class="mono">{{ settlementDraft().feesVes | number: '1.2-2' }} Bs</strong>
            </div>
          </div>

          <label class="rem-confirm-check">
            <input
              type="checkbox"
              [ngModel]="humanConfirmed()"
              (ngModelChange)="humanConfirmed.set($event)"
            />
            <span>Confirmo verificación del titular y autorizo liquidar esta operación en la bitácora (HITL).</span>
          </label>

          <div class="rem-inline-actions">
            <button
              type="button"
              class="rem-btn rem-btn-primary"
              [disabled]="!canSettle() || isSettling()"
              (click)="settleToLedger()"
            >
              {{ isSettling() ? 'Liquidando...' : 'Confirmar y Liquidar en Bitácora (HITL)' }}
            </button>
          </div>

          @if (lastSettledOpId(); as opId) {
            <div class="rem-callout is-live">
              <div class="rem-callout-head">
                <strong>Asentado en p2p.operations</strong>
                <span class="mono">#{{ opId }}</span>
              </div>
              <p class="rem-callout-body">
                Tesorería y saldos actualizados. Puedes auditar el registro en la Bitácora de Operaciones.
              </p>
            </div>
          }
        </section>
      </div>
    </section>
  `,
})
export class ComplianceLedgerTabComponent {
  private readonly counterpartyService = inject(CounterpartyService);
  private readonly storage = inject(StorageService);
  private readonly accountsService = inject(AccountsService);
  private readonly mcp = inject(McpService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router, { optional: true });

  readonly settlementDraft = input.required<RemittanceSettlementDraft>();
  readonly settled = output<string>();

  readonly counterparties = this.counterpartyService.counterparties;

  readonly documentId = signal<string>('');
  readonly phoneNumber = signal<string>('');
  readonly walletAddress = signal<string>('');
  readonly bankReference = signal<string>('');
  readonly selectedCounterpartyId = signal<string>('');
  readonly merchantNoteDraft = signal<string>('');
  readonly humanConfirmed = signal<boolean>(false);

  readonly isCheckingAml = signal<boolean>(false);
  readonly isSettling = signal<boolean>(false);
  readonly lastSettledOpId = signal<string | null>(null);

  readonly blacklistCheck = signal<AmlCheckBadge>({
    status: 'PENDING',
    detail: 'Ingresa cédula o teléfono y ejecuta el escudo pre-trade.',
  });
  readonly walletCheck = signal<AmlCheckBadge>({
    status: 'PENDING',
    detail: 'Opcional: ingresa una dirección TRC-20/ERC-20 para screening OFAC.',
  });
  readonly transferCheck = signal<AmlCheckBadge>({
    status: 'PENDING',
    detail: 'Opcional: ingresa referencia bancaria para conciliar vía IMAP.',
  });

  readonly isAmlBlocked = computed<boolean>(
    () => this.blacklistCheck().status === 'BLOCKED' || this.walletCheck().status === 'BLOCKED',
  );

  readonly canSettle = computed<boolean>(() => {
    const draft = this.settlementDraft();
    return draft.isValid && draft.usdtAmount > 0 && this.humanConfirmed() && !this.isAmlBlocked();
  });

  openReceipts(): void {
    void this.router?.navigate(['/receipts']);
  }

  async runComplianceGate(): Promise<void> {
    if (this.isCheckingAml()) return;
    this.isCheckingAml.set(true);

    try {
      const cedula = this.documentId().trim();
      const phone = this.phoneNumber().trim();
      const wallet = this.walletAddress().trim();
      const ref = this.bankReference().trim();
      const draft = this.settlementDraft();

      // Local CRM lookup first
      const crmMatch = cedula ? this.counterpartyService.findByQuery(cedula) : undefined;
      if (crmMatch && !this.selectedCounterpartyId()) {
        this.selectedCounterpartyId.set(crmMatch.id);
      }

      const [blRes, walletRes, transferRes] = await Promise.all([
        cedula || phone
          ? this.mcp.checkCounterpartyBlacklist({
              cedula: cedula || undefined,
              phone: phone || undefined,
            })
          : Promise.resolve(null),
        wallet
          ? this.mcp.screenWalletAddress({
              address: wallet,
              network: wallet.startsWith('T') ? 'TRC20' : 'ERC20',
              expectedAmountUsdt: draft.usdtAmount,
            })
          : Promise.resolve(null),
        ref && draft.vesAmount > 0
          ? this.mcp.verifyInboundTransfer({
              referenceNumber: ref,
              amountVes: draft.vesAmount,
              senderCedula: cedula || undefined,
              senderPhone: phone || undefined,
            })
          : Promise.resolve(null),
      ]);

      // Evaluate blacklist
      if (!cedula && !phone) {
        this.blacklistCheck.set({
          status: 'UNVERIFIED',
          detail: 'Sin cédula ni teléfono proporcionados para consulta de lista negra.',
        });
      } else if (blRes?.success && blRes.result && typeof blRes.result === 'object') {
        const b = blRes.result as Record<string, unknown>;
        const blocked =
          b['blacklisted'] === true ||
          b['isBlacklisted'] === true ||
          String(b['status'] ?? '').toUpperCase().includes('BLOCK');
        const unverified = String(b['status'] ?? '').toUpperCase().includes('UNVERIFIED');
        this.blacklistCheck.set({
          status: blocked ? 'BLOCKED' : unverified ? 'UNVERIFIED' : 'CLEAN',
          detail: String(
            b['message'] ??
              b['reason'] ??
              (blocked
                ? 'Entidad detectada en lista negra. Operación bloqueada.'
                : unverified
                  ? 'Puente SQLite de lista negra no activo en modo Web.'
                  : 'Sin coincidencias en lista negra.'),
          ),
        });
      } else {
        this.blacklistCheck.set({
          status: 'UNVERIFIED',
          detail: 'Sin respuesta nativa del puente de lista negra; verifica manualmente.',
        });
      }

      // Evaluate wallet OFAC
      if (!wallet) {
        this.walletCheck.set({
          status: 'PENDING',
          detail: 'No aplica (sin dirección de wallet ingresada).',
        });
      } else if (walletRes?.success && walletRes.result && typeof walletRes.result === 'object') {
        const w = walletRes.result as Record<string, unknown>;
        const blocked =
          w['sanctioned'] === true ||
          w['isSanctioned'] === true ||
          String(w['riskLevel'] ?? '').toUpperCase() === 'CRITICAL';
        const unverified = String(w['status'] ?? '').toUpperCase().includes('UNVERIFIED');
        this.walletCheck.set({
          status: blocked ? 'BLOCKED' : unverified ? 'UNVERIFIED' : 'CLEAN',
          detail: String(w['summary'] ?? w['message'] ?? 'Screening OFAC evaluado.'),
        });
      } else {
        this.walletCheck.set({
          status: 'UNVERIFIED',
          detail: 'Screening OFAC no disponible sin Electron.',
        });
      }

      // Evaluate inbound transfer
      if (!ref) {
        this.transferCheck.set({
          status: 'PENDING',
          detail: 'Sin referencia bancaria ingresada.',
        });
      } else if (transferRes?.success && transferRes.result && typeof transferRes.result === 'object') {
        const t = transferRes.result as Record<string, unknown>;
        const verified = t['verified'] === true || String(t['status'] ?? '').toUpperCase() === 'VERIFIED';
        this.transferCheck.set({
          status: verified ? 'CLEAN' : 'UNVERIFIED',
          detail: String(t['message'] ?? t['reason'] ?? 'Conciliación bancaria evaluada.'),
        });
      } else {
        this.transferCheck.set({
          status: 'UNVERIFIED',
          detail: 'Sin telemetría IMAP bancaria; usa /receipts para auditar el comprobante.',
        });
      }

      if (this.blacklistCheck().status === 'BLOCKED' || this.walletCheck().status === 'BLOCKED') {
        this.toast.error('Alerta AML: entidad o wallet bloqueada. Liquidación deshabilitada.', 'Escudo AML');
      } else {
        this.toast.info('Escudo Pre-Trade AML ejecutado.', 'Compliance');
      }
    } finally {
      this.isCheckingAml.set(false);
    }
  }

  async settleToLedger(): Promise<void> {
    if (!this.canSettle() || this.isSettling()) return;
    this.isSettling.set(true);

    const draft = this.settlementDraft();
    const cp = this.selectedCounterpartyId()
      ? this.counterpartyService.getById(this.selectedCounterpartyId())
      : undefined;
    const opId = crypto.randomUUID();
    const shortTag = opId.slice(0, 8).toUpperCase();

    try {
      const op: Operation = {
        id: opId,
        timestamp: new Date().toISOString(),
        type: draft.side,
        pair: draft.pair,
        vesAmount: Math.round(draft.vesAmount * 100) / 100,
        usdtAmount: Math.round(draft.usdtAmount * 100) / 100,
        price: draft.price,
        merchantNote:
          this.merchantNoteDraft().trim() ||
          (cp ? `${cp.alias} (${cp.realName})` : `Remesa #${shortTag}`),
        fees: Math.round(draft.feesVes * 100) / 100,
        notes: `${draft.notes}${this.bankReference().trim() ? ` | Ref: ${this.bankReference().trim()}` : ''}`,
        errorFree: true,
        counterpartyId: cp?.id,
        payerName: cp?.realName || this.merchantNoteDraft().trim() || undefined,
        receiptReference: this.bankReference().trim() || undefined,
      };

      const existing = this.storage.get<Operation[]>(OPS_KEY) ?? [];
      this.storage.set(OPS_KEY, [...existing, op]);
      this.accountsService.refreshLedger();

      // Mirror to Electron SQLite WAL via MCP HITL bridge if available
      if (this.mcp.hasNativeTransport()) {
        await this.mcp.addOperationEntry({
          side: draft.side,
          vesAmount: op.vesAmount,
          usdtAmount: op.usdtAmount,
          price: op.price,
          notes: op.notes,
          humanConfirm: true,
        });
      }

      this.lastSettledOpId.set(shortTag);
      this.humanConfirmed.set(false);
      this.settled.emit(shortTag);
      this.toast.success(`Remesa #${shortTag} asentada en Bitácora.`, 'Bitácora');
    } catch {
      this.toast.error('Error al asentar la remesa en la bitácora.', 'Bitácora');
    } finally {
      this.isSettling.set(false);
    }
  }
}
