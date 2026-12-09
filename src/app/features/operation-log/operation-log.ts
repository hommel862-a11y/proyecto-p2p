import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  computeLogSummary,
  clampNonNegative,
  roundMoney,
  OPS_KEY,
  clampMoney as sharedClampMoney,
  assessCounterpartyRisk,
  parseBinanceCsvFills,
  parseBankNotification,
  executeDesktopRpaReconciliation,
  syncGoogleSheetsLiveLedger,
  getTodayOperations,
  type Operation,
  type Counterparty,
  type AntiTriangulationAssessment,
  type DesktopRpaResult,
} from '@p2p/core';
import { CommonModule } from '@angular/common';
import { StorageService } from '../../core/storage';
import { ToastService } from '../../core/toast.service';
import { AuditLoggerService } from '../../core/audit-logger.service';
import { TradeTimerService } from '../../core/trade-timer.service';
import { SessionService } from '../../core/session.service';
import { AccountsService } from '../../core/accounts.service';
import { CounterpartyService } from '../../core/counterparty.service';
import { FORMAT_PIPES } from '../../core/format';
import { OperationFormComponent, type OpDraft, type PreTradeMcpAuditSummary } from './operation-form.component';
import { OperationTableComponent } from './operation-table.component';
import { BackupPanelComponent } from './backup-panel.component';
import { OperationTimerBannerComponent } from './operation-timer-banner.component';
import { InvoiceModalComponent } from './invoice-modal.component';
import { SpatialTilt3dDirective } from '../../shared/ui/spatial-tilt-3d.directive';
import { McpService } from '../../core/mcp.service';
import { Finance360Service } from '../../core/finance-360.service';
import { BinanceP2pService } from '../../core/binance-p2p.service';
import { BinanceAccountProfileService } from '../../core/binance-account-profile.service';
import {
  InboundPaymentQueueService,
  matchPaymentToSlots,
  findDuplicateOperationForPayment,
  type InboundPaymentItem,
} from '../../core/inbound-payment-queue.service';

/** CSV header row (es-VE) for the operation-ledger export. */
export const CSV_HEADER =
  'Fecha/Hora;Tipo;Par;Monto VES;Monto USDT;Precio;Comisiones;Sin errores;Comercio;Notas';

/** Extended accounting CSV header row with bank, payer ID, counterparty, and duration. */
export const EXTENDED_CSV_HEADER =
  'Fecha/Hora;Tipo;Par;Monto VES;Monto USDT;Precio;Comisiones;Cuenta Bancaria;Titular/Cédula;Contraparte CRM;Duración (s);Sin errores;Comercio;Notas';

/** Wrap a CSV field in double quotes if it contains `;`, `"`, `\n` or `\r` (doubling embedded quotes). */
function csvQuote(value: unknown): string {
  const s = value == null ? '' : String(value);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Serialize operations to an Excel/es-VE-friendly CSV. Emits a UTF-8 BOM (`\uFEFF`), uses `;`
 * as the field delimiter, CRLF line endings, and proper CSV quoting. Pure — unit-testable.
 */
export function buildOperationsCsv(ops: readonly Operation[]): string {
  const rows = ops.map((o) =>
    [
      o.timestamp,
      o.type === 'buy' ? 'compra' : o.type === 'sell' ? 'venta' : 'asignación',
      o.pair,
      o.vesAmount,
      o.usdtAmount,
      o.price,
      o.fees,
      o.errorFree ? 'sí' : 'no',
      o.merchantNote,
      o.notes,
    ]
      .map(csvQuote)
      .join(';'),
  );
  return `\uFEFF${[CSV_HEADER, ...rows].join('\r\n')}\r\n`;
}

export function buildExtendedOperationsCsv(
  ops: readonly Operation[],
  resolveAccountName: (id?: string) => string,
  resolveCounterpartyName: (id?: string) => string,
): string {
  const rows = ops.map((o) =>
    [
      o.timestamp,
      o.type === 'buy' ? 'compra' : o.type === 'sell' ? 'venta' : 'asignación',
      o.pair,
      o.vesAmount,
      o.usdtAmount,
      o.price,
      o.fees,
      resolveAccountName(o.bankAccountId),
      o.payerName ?? '',
      resolveCounterpartyName(o.counterpartyId),
      o.durationMs ? Math.round(o.durationMs / 1000) : '',
      o.errorFree ? 'sí' : 'no',
      o.merchantNote,
      o.notes,
    ]
      .map(csvQuote)
      .join(';'),
  );
  return `\uFEFF${[EXTENDED_CSV_HEADER, ...rows].join('\r\n')}\r\n`;
}

function extractBankRefToken(text?: string): string {
  if (!text) return '';
  const explicit = text.match(/(?:ref(?:erencia)?[:.\s#-]*)([0-9]{5,14})/i);
  if (explicit) return explicit[1];
  const standalone = text.match(/\b([0-9]{6,14})\b/);
  return standalone ? standalone[1] : '';
}

const EMPTY_DRAFT: OpDraft = {
  type: 'buy',
  pair: 'USDT',
  vesAmount: 0,
  usdtAmount: 0,
  price: 0,
  merchantNote: '',
  fees: 0,
  notes: '',
  errorFree: false,
  bankAccountId: '',
  counterpartyId: '',
  payerName: '',
};

export interface ShiftClosureReport {
  readonly reportId: string;
  readonly sessionId: string;
  readonly startedAt: string;
  readonly closedAt: string;
  readonly operationsCount: number;
  readonly realizedPnlVes: number;
  readonly realizedPnlUsdt: number;
  readonly winRatePct: number;
  readonly disciplinePct: number;
  readonly closingOpenInventoryUsdt: number;
  readonly closingVwapVes: number;
  readonly bankBalances: readonly {
    readonly bankName: string;
    readonly bankCode: string;
    readonly theoreticalBalanceVes: number;
    readonly spentTodayVes: number;
    readonly receivedTodayVes: number;
  }[];
  readonly sha256Fingerprint: string;
  readonly evidenceFilename?: string;
}

interface ElectronOpsDbBridge {
  saveOperationRecord?: (record: unknown) => Promise<boolean>;
  listOperationRecords?: (params?: { limit?: number }) => Promise<unknown[]>;
  deleteOperationRecord?: (id: string) => Promise<boolean>;
}

const SHIFT_CLOSURES_KEY = 'p2p.shift-closures.v1';

function getElectronOpsDb(): ElectronOpsDbBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { electron?: { db?: ElectronOpsDbBridge } }).electron?.db;
}

async function computeSha256Hex(payload: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(payload);
    const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic non-crypto fallback only if WebCrypto subtle is unavailable
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * C3 — Operation log + PnL panel. Stores records via {@link StorageService}; PnL/capital/
 * exposure/streak all come from the pure {@link computeLogSummary} in `@p2p/core`.
 */
@Component({
  selector: 'app-operation-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FORMAT_PIPES,
    OperationFormComponent,
    OperationTableComponent,
    BackupPanelComponent,
    OperationTimerBannerComponent,
    InvoiceModalComponent,
    SpatialTilt3dDirective,
  ],
  templateUrl: './operation-log.html',
  styleUrl: './operation-log.scss',
})
export class OperationLog {
  private readonly storage = inject(StorageService);
  private readonly toast = inject(ToastService);
  private readonly audit = inject(AuditLoggerService);
  readonly timer = inject(TradeTimerService);
  readonly sessionService = inject(SessionService);
  readonly accountsService = inject(AccountsService);
  readonly crmService = inject(CounterpartyService);
  readonly mcpService = inject(McpService);
  readonly finance360 = inject(Finance360Service);
  readonly binanceP2p = inject(BinanceP2pService);
  readonly accountProfile = inject(BinanceAccountProfileService, { optional: true });
  readonly inboundQueue = inject(InboundPaymentQueueService);

  readonly pendingInboundPayments = computed(() => {
    const ops = this.operations();
    const persistedSlots = this.storage.get<OpDraft[]>('p2p.ops.transit_slots.v1');
    const slots: OpDraft[] =
      Array.isArray(persistedSlots) && persistedSlots.length === 3
        ? persistedSlots
        : [this.form(), { ...EMPTY_DRAFT }, { ...EMPTY_DRAFT }];
    return this.inboundQueue.pendingItems().map((item) => ({
      item,
      duplicateOp: findDuplicateOperationForPayment(item, ops),
      slotMatch: matchPaymentToSlots(item, slots),
    }));
  });

  applyInboundPaymentToSlot(item: InboundPaymentItem): void {
    const dup = findDuplicateOperationForPayment(item, this.operations());
    if (dup) {
      this.toast.error(
        `Bloqueo Anti-Replay: la referencia #${item.reference} ya existe en una operación previa (${dup.vesAmount.toLocaleString('es-VE')} Bs).`,
        'Seguridad Anti-Fraude',
      );
      return;
    }

    const bankNorm = (item.bank || '').trim().toUpperCase();
    const matchedAcc = bankNorm
      ? this.accountsService
          .accounts()
          .find(
            (a) =>
              a.status !== 'DISABLED' &&
              (a.bankCode.toUpperCase() === bankNorm ||
                a.bankName.toUpperCase().includes(bankNorm) ||
                bankNorm.includes(a.bankCode.toUpperCase())),
          )
      : undefined;

    const current = this.form();
    const refLabel = item.reference ? `Ref: ${item.reference}` : '';
    const nextVes = item.amountVes > 0 ? item.amountVes : current.vesAmount;
    const nextUsdt =
      current.price > 0 && nextVes > 0 ? Number((nextVes / current.price).toFixed(4)) : current.usdtAmount;

    this.patchForm({
      vesAmount: nextVes,
      usdtAmount: nextUsdt,
      merchantNote: refLabel ? `${refLabel}${bankNorm ? ` · ${bankNorm}` : ''}` : current.merchantNote,
      receiptReference: item.reference || current.receiptReference,
      payerName: item.payerName || item.payerIdDoc || current.payerName,
      bankAccountId: matchedAcc?.id || current.bankAccountId,
      notes: [current.notes, item.payerIdDoc ? `CI: ${item.payerIdDoc}` : '', `Origen: ${item.source}`]
        .filter(Boolean)
        .join(' · '),
    });

    this.inboundQueue.markApplied(item.id);
    this.toast.success(
      `Pago #${item.reference || 'N/A'} (${nextVes.toLocaleString('es-VE')} Bs) cargado en borrador. Confirma manualmente antes de registrar.`,
      'Cola Bancaria Entrante',
    );
    this.audit.log(
      'DATA_MUTATION',
      'Pago bancario entrante cargado en formulario para confirmación humana',
      { reference: item.reference, bank: item.bank, amountVes: nextVes, source: item.source },
      'info',
    );
    void this.runPreTradeMcpGate();
  }

  dismissInboundPayment(id: string): void {
    this.inboundQueue.dismiss(id);
  }

  async refreshInboundBankQueue(): Promise<void> {
    const added = await this.inboundQueue.refreshFromElectronDb(30);
    this.toast.info(
      added > 0
        ? `Se incorporaron ${added} pagos bancarios pendientes a la cola de confirmación.`
        : 'Cola bancaria actualizada sin nuevos eventos pendientes.',
      'Conciliación Bancaria',
    );
  }

  readonly mcpLedgerSyncState = signal<'STANDBY' | 'NATIVE_SYNCED' | 'LOCAL_ONLY' | 'ERROR'>(
    'STANDBY',
  );
  readonly mcpLedgerSynced = computed(() => this.mcpLedgerSyncState() === 'NATIVE_SYNCED');
  readonly preTradeMcpAudit = signal<PreTradeMcpAuditSummary | null>(null);
  readonly auditingPreTradeMcp = signal<boolean>(false);
  readonly lastF360SweepResult = signal<{
    success: boolean;
    profitUsd: number;
    profitVes: number;
    entryId?: string;
    reason?: string;
  } | null>(null);
  readonly activeDisputeDossier = signal<{
    readonly opId: string;
    readonly orderId: string;
    readonly status: string;
    readonly evidenceFilename: string | null;
    readonly evidenceSha256: string | null;
    readonly appealText: string;
    readonly checklist: readonly string[];
    readonly generatedAt: string;
  } | null>(null);
  readonly compilingDisputeDossier = signal<boolean>(false);
  readonly activeShiftClosureReport = signal<ShiftClosureReport | null>(null);
  readonly sqliteWalHydrated = signal<boolean>(false);

  async hydrateFromSqliteWal(limit = 500): Promise<void> {
    const db = getElectronOpsDb();
    if (!db?.listOperationRecords) return;
    try {
      const rows = await db.listOperationRecords({ limit });
      if (!Array.isArray(rows)) return;
      const fromSqlite: Operation[] = [];
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        if (typeof r['rawJson'] === 'string' && r['rawJson'].trim()) {
          try {
            const parsed = JSON.parse(r['rawJson']) as Operation;
            if (parsed && parsed.id && parsed.timestamp) {
              fromSqlite.push(parsed);
              continue;
            }
          } catch {
            // Fall through to structured column reconstruction
          }
        }
        if (r['id'] && r['timestamp']) {
          const rawSide = String(r['side'] ?? 'BUY').toUpperCase();
          fromSqlite.push({
            id: String(r['id']),
            timestamp: String(r['timestamp']),
            type: rawSide === 'SELL' ? 'sell' : rawSide === 'ASSIGN' ? 'assign' : 'buy',
            pair: 'USDT',
            vesAmount: Number(r['fiatAmount'] ?? 0),
            usdtAmount: Number(r['cryptoAmount'] ?? 0),
            price: Number(r['price'] ?? 0),
            merchantNote: String(r['reference'] ?? ''),
            fees: 0,
            notes: '',
            errorFree: true,
            payerName: r['counterparty'] ? String(r['counterparty']) : undefined,
          });
        }
      }

      if (fromSqlite.length > 0) {
        const byId = new Map<string, Operation>();
        for (const op of this.operations()) {
          byId.set(op.id, op);
        }
        for (const op of fromSqlite) {
          if (!byId.has(op.id)) {
            byId.set(op.id, op);
          }
        }
        const merged = Array.from(byId.values()).sort(
          (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
        );
        this.operations.set(merged);
        this.persist(merged);
      }
      this.sqliteWalHydrated.set(true);
      this.mcpLedgerSyncState.set('NATIVE_SYNCED');
    } catch {
      // Non-blocking: localStorage ledger remains fully operational
    }
  }

  private mirrorOperationToSqlite(op: Operation): void {
    const db = getElectronOpsDb();
    if (!db?.saveOperationRecord) return;
    void db
      .saveOperationRecord(op)
      .then((ok) => {
        if (ok) {
          this.mcpLedgerSyncState.set('NATIVE_SYNCED');
        }
      })
      .catch(() => {
        // Non-blocking SQLite mirror
      });
  }

  private deleteOperationFromSqlite(id: string): void {
    const db = getElectronOpsDb();
    if (!db?.deleteOperationRecord) return;
    void db.deleteOperationRecord(id).catch(() => {
      // Non-blocking SQLite mirror
    });
  }

  downloadShiftClosureJson(): void {
    const report = this.activeShiftClosureReport();
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `acta-corte-turno-${report.sessionId.slice(0, 12)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.toast.success('Acta inmutable de corte de turno descargada en JSON.');
  }

  readonly activeSapiInTransitOrders = computed(() => {
    const orders = this.accountProfile?.syncedOrders() ?? [];
    return orders.filter(
      (o) =>
        o.orderStatus === 'TRADING' ||
        o.orderStatus === 'BUYER_PAYED' ||
        o.orderStatus === 'APPEAL',
    );
  });

  hydrateActiveSapiOrderToSlot(order: {
    orderNumber: string;
    tradeType: 'BUY' | 'SELL';
    asset: string;
    totalPrice: number;
    amount: number;
    unitPrice: number;
    counterpartyNickname?: string;
    orderStatus: string;
    advNo?: string;
  }): void {
    const matchedCp = order.counterpartyNickname
      ? this.crmService.findByQuery(order.counterpartyNickname)
      : undefined;

    this.editingOpId.set(null);
    this.patchForm({
      type: order.tradeType === 'SELL' ? 'sell' : 'buy',
      pair: order.asset === 'EUR' ? 'EUR' : 'USDT',
      vesAmount: clampNonNegative(order.totalPrice),
      usdtAmount: clampNonNegative(order.amount),
      price: clampNonNegative(order.unitPrice),
      payerName: order.counterpartyNickname || '',
      counterpartyId: matchedCp?.id ?? '',
      merchantNote: order.counterpartyNickname
        ? `${order.counterpartyNickname} (Orden #${order.orderNumber})`
        : `Binance #${order.orderNumber}`,
      notes: `SAPI En Tránsito (${order.orderStatus}) · Orden: ${order.orderNumber}${order.advNo ? ` · Ad: ${order.advNo}` : ''}`,
      binanceOrderNumber: order.orderNumber,
      errorFree: true,
    });

    this.toast.info(
      `Orden SAPI #${order.orderNumber} (${order.orderStatus}) hidratada en formulario. Ejecutando auditoría MCP...`,
      'Binance SAPI En Tránsito',
    );
    void this.runPreTradeMcpGate();
  }

  async archiveOperationEvidence(op: Operation): Promise<void> {
    if (!op.receiptImage && !op.receiptReference) return;
    try {
      const safeId = op.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'op';
      const filename = `receipt-${safeId}-${op.timestamp.slice(0, 10)}.json`;
      const res = await this.mcpService.exportEvidenceDossier({
        filename,
        kind: 'dossier',
        payload: {
          opId: op.id,
          timestamp: op.timestamp,
          type: op.type,
          pair: op.pair,
          vesAmount: op.vesAmount,
          usdtAmount: op.usdtAmount,
          price: op.price,
          receiptReference: op.receiptReference ?? null,
          merchantNote: op.merchantNote,
          payerName: op.payerName ?? null,
          binanceOrderNumber: op.binanceOrderNumber ?? null,
          hasReceiptImage: Boolean(op.receiptImage),
          receiptImageExcerpt: op.receiptImage ? op.receiptImage.slice(0, 256) : null,
        },
      });
      const resObj = (res.result ?? {}) as Record<string, unknown>;
      const sha = typeof resObj['sha256'] === 'string' && resObj['sha256'].length >= 16 ? resObj['sha256'] : null;
      const savedFile = typeof resObj['filename'] === 'string' ? resObj['filename'] : filename;
      if (res.success && sha && resObj['simulated'] !== true) {
        const savedAt = new Date().toISOString();
        const updatedOps = this.operations().map((item) => {
          if (item.id !== op.id) return item;
          const nextItem: Operation = {
            ...item,
            evidenceFilename: savedFile,
            evidenceSha256: sha,
            evidenceSavedAt: savedAt,
          };
          if (nextItem.receiptImage && nextItem.receiptImage.length > 8192) {
            delete nextItem.receiptImage;
          }
          return nextItem;
        });
        this.operations.set(updatedOps);
        this.persist(updatedOps);
      }
    } catch {
      // Evidence vault archival is non-blocking; local operation remains intact
    }
  }

  async generateDisputeDossierForOp(op: Operation): Promise<void> {
    if (this.compilingDisputeDossier()) return;
    this.compilingDisputeDossier.set(true);
    try {
      const orderId = op.binanceOrderNumber || `OP-${op.id.slice(0, 8).toUpperCase()}`;
      const cp = op.counterpartyId ? this.crmService.getById(op.counterpartyId) : undefined;
      const counterpartyNick = cp?.alias || op.payerName || op.merchantNote || 'Contraparte P2P';

      const [dossierRes, vaultRes] = await Promise.all([
        this.mcpService.compileDisputeDossier({
          orderId,
          disputeReason: 'UNRELEASED_CRYPTO',
          bankReference: op.receiptReference || op.merchantNote || undefined,
          amountUsdt: op.usdtAmount,
          amountVes: op.vesAmount,
          counterpartyNick,
          chatLogSummary: op.notes || undefined,
        }),
        this.mcpService.exportEvidenceDossier({
          filename: `dispute-${orderId.replace(/[^a-zA-Z0-9_-]/g, '')}-${op.timestamp.slice(0, 10)}.json`,
          kind: 'dossier',
          payload: {
            opId: op.id,
            orderId,
            timestamp: op.timestamp,
            type: op.type,
            pair: op.pair,
            vesAmount: op.vesAmount,
            usdtAmount: op.usdtAmount,
            price: op.price,
            counterpartyNick,
            payerName: op.payerName ?? null,
            receiptReference: op.receiptReference ?? null,
            merchantNote: op.merchantNote,
            notes: op.notes,
          },
        }),
      ]);

      const dObj = (dossierRes.result ?? {}) as Record<string, unknown>;
      const vObj = (vaultRes.result ?? {}) as Record<string, unknown>;

      const sha =
        typeof vObj['sha256'] === 'string' && vObj['sha256'].length >= 16
          ? vObj['sha256']
          : op.evidenceSha256 ?? null;
      const file =
        typeof vObj['filename'] === 'string'
          ? vObj['filename']
          : op.evidenceFilename ?? null;

      if (sha && vObj['simulated'] !== true) {
        const savedAt = new Date().toISOString();
        const updated = this.operations().map((item) =>
          item.id === op.id
            ? {
                ...item,
                evidenceFilename: file ?? undefined,
                evidenceSha256: sha,
                evidenceSavedAt: savedAt,
              }
            : item,
        );
        this.operations.set(updated);
        this.persist(updated);
      }

      const appealText =
        typeof dObj['appealDraft'] === 'string'
          ? dObj['appealDraft']
          : typeof dObj['appealMessage'] === 'string'
            ? dObj['appealMessage']
            : `Solicitud de apelación orden ${orderId} por ${op.usdtAmount} ${op.pair} (${op.vesAmount.toLocaleString('es-VE')} Bs). Contraparte: ${counterpartyNick}. Ref: ${op.receiptReference || op.merchantNote || 'Pendiente'}.`;

      const rawChecklist = dObj['evidenceChecklist'];
      const checklist: string[] = Array.isArray(rawChecklist)
        ? rawChecklist.map((x) => String(x))
        : [
            'Adjuntar captura original del Pago Móvil / transferencia con número de referencia visible.',
            'Verificar coincidencia exacta de cédula y titular bancario con el perfil de Binance P2P.',
            'Incluir exportación JSON sellada del Evidence Vault en el ticket de soporte.',
          ];

      this.activeDisputeDossier.set({
        opId: op.id,
        orderId,
        status: String(dObj['dossierStatus'] ?? (sha ? 'VAULT_ARCHIVED' : 'DRAFT_UNVERIFIED')),
        evidenceFilename: file,
        evidenceSha256: sha,
        appealText,
        checklist,
        generatedAt: new Date().toISOString(),
      });

      this.audit.log(
        'SECURITY_ALERT',
        'Dossier de disputa compilado para operación',
        { opId: op.id, orderId, evidenceSha256: sha },
        'warn',
      );
    } catch {
      this.toast.warn('No se pudo compilar el dossier de disputa vía MCP.');
    } finally {
      this.compilingDisputeDossier.set(false);
    }
  }

  copyDisputeAppealText(): void {
    const text = this.activeDisputeDossier()?.appealText;
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => {
      this.toast.success('Texto de apelación copiado al portapapeles.');
    });
  }
  readonly selectedBank = signal<string | null>(null);

  private readonly router = inject(Router);

  readonly operations = signal<Operation[]>(this.load());
  readonly pairFilter = signal<'all' | 'USDT' | 'EUR'>('all');
  readonly typeFilter = signal<'all' | 'buy' | 'sell' | 'assign'>('all');
  readonly searchQuery = signal<string>('');
  readonly onlyTodayFilter = signal<boolean>(false);
  readonly onlyActiveSessionFilter = signal<boolean>(false);

  /** Non-blocking persistence error message, shown in the template; null when all is well. */
  readonly error = signal<string | null>(null);

  /** Modals & Panels state */
  readonly pendingDeleteId = signal<string | null>(null);
  readonly pendingImportOps = signal<Operation[] | null>(null);
  readonly showInvoiceModal = signal<boolean>(false);
  readonly showFifoDetails = signal<boolean>(false);
  readonly fifoControlTab = signal<'lots' | 'cycles' | 'desk'>('lots');
  readonly showRpaModal = signal<boolean>(false);

  readonly disciplinePct = computed<number>(() => {
    const ops = this.visibleOps();
    if (ops.length === 0) return 100;
    const clean = ops.filter((o) => o.errorFree !== false).length;
    return Math.round((clean / ops.length) * 100);
  });

  readonly disciplineRingOffset = computed<number>(() => {
    const circumference = 144.5;
    const pct = Math.max(0, Math.min(100, this.disciplinePct()));
    return +(circumference * (1 - pct / 100)).toFixed(2);
  });

  readonly stockSparklinePath = computed<string>(() => {
    const recent = this.visibleOps().slice(-7);
    if (recent.length === 0) return 'M 0,14 L 84,14';
    if (recent.length === 1) return 'M 0,18 L 84,10';
    const vals = recent.map((o) => Math.max(0, o.usdtAmount || 0));
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const range = max - min || 1;
    const stepX = 84 / (vals.length - 1);
    return vals
      .map((v, idx) => {
        const x = +(idx * stepX).toFixed(1);
        const y = +(24 - ((v - min) / range) * 18).toFixed(1);
        return `${idx === 0 ? 'M' : 'L'} ${x},${y}`;
      })
      .join(' ');
  });
  readonly editingOpId = signal<string | null>(null);

  /** RPA Batch Reconciler state */
  readonly rpaRawStatements = signal<string>('');
  readonly rpaResult = signal<DesktopRpaResult | null>(null);

  /** Shift Session target input */
  readonly targetOpsDraft = signal<number>(20);

  readonly form = signal<OpDraft>({ ...EMPTY_DRAFT });

  /** Treasury assignment form state */
  readonly showTreasuryAssign = signal(false);
  readonly assignDraft = signal<{
    vesAmount: number;
    bankAccountId: string;
    notes: string;
    errorFree: boolean;
  }>({
    vesAmount: 0,
    bankAccountId: '',
    notes: '',
    errorFree: true,
  });

  readonly selectedAccountUsage = computed(() => {
    const accId = this.form().bankAccountId;
    if (!accId) return null;
    return this.accountsService.usages().find((u) => u.account.id === accId) ?? null;
  });

  readonly limitExceededWarning = computed(() => {
    const f = this.form();
    if (f.type !== 'buy' || !f.bankAccountId) return null;
    const usage = this.selectedAccountUsage();
    if (!usage || usage.account.dailyLimitVes === 0) return null;
    const cost = f.vesAmount + f.fees;
    if (cost > usage.remainingLimitVes) {
      return `Atención: Esta compra (${cost.toLocaleString('es-VE')} Bs) supera el cupo diario restante (${usage.remainingLimitVes.toLocaleString('es-VE')} Bs) de ${usage.account.bankName}.`;
    }
    return null;
  });

  readonly duplicateRefWarning = computed<string | null>(() => {
    const f = this.form();
    const candidateRef =
      extractBankRefToken(f.merchantNote) || extractBankRefToken(f.notes);
    if (!candidateRef) return null;

    const currentEditId = this.editingOpId();
    const existing = this.operations().find((o) => {
      if (currentEditId && o.id === currentEditId) return false;
      const r1 = extractBankRefToken(o.merchantNote);
      const r2 = extractBankRefToken(o.notes);
      return r1 === candidateRef || r2 === candidateRef;
    });

    if (existing) {
      return `La referencia bancaria #${candidateRef} ya fue registrada en una operación previa (${existing.timestamp.slice(0, 16).replace('T', ' ')} por ${existing.vesAmount.toLocaleString('es-VE')} Bs). Verifica que no sea un comprobante repetido.`;
    }
    return null;
  });

  readonly selectedCounterparty = computed<Counterparty | null>(() => {
    const id = this.form().counterpartyId;
    if (!id) return null;
    return this.crmService.getById(id) ?? null;
  });

  readonly antiTriangulation = computed<AntiTriangulationAssessment>(() => {
    return assessCounterpartyRisk(this.selectedCounterparty(), this.form().payerName);
  });

  constructor() {
    const router = inject(Router);
    const url = router.parseUrl(router.url);
    const bankParam = url.queryParams['bank'];
    if (bankParam) {
      this.selectedBank.set(bankParam);
    }
    const preset = this.timer.consumePendingPreset();
    if (preset) {
      const matchedCp =
        typeof this.crmService.findByBinanceIdentity === 'function'
          ? this.crmService.findByBinanceIdentity(preset.advertiserNo, preset.merchantName)
          : preset.merchantName
            ? this.crmService.findByQuery(preset.merchantName)
            : undefined;
      const presetBankNorm = (preset.bank ?? '').trim().toLowerCase();
      const matchedAccount = presetBankNorm
        ? this.accountsService
            .accounts()
            .find(
              (a) =>
                a.status !== 'DISABLED' &&
                (a.bankCode.toLowerCase() === presetBankNorm ||
                  a.bankName.toLowerCase().includes(presetBankNorm) ||
                  presetBankNorm.includes(a.bankCode.toLowerCase())),
            )
        : undefined;
      const presetNotes = [
        preset.advNo ? `Adv #${preset.advNo}` : '',
        preset.advertiserNo ? `UID: ${preset.advertiserNo}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      this.form.set({
        ...EMPTY_DRAFT,
        type: preset.type,
        pair: preset.pair,
        price: preset.price,
        vesAmount: preset.vesAmount,
        usdtAmount: preset.usdtAmount,
        merchantNote: preset.merchantNote ?? '',
        payerName: preset.merchantName ?? '',
        counterpartyId: matchedCp?.id ?? '',
        bankAccountId: matchedAccount?.id ?? '',
        notes: presetNotes,
      });
    }

    const autoFillAmount = Number(url.queryParams['autoFillAmount']);
    const autoFillRef = url.queryParams['autoFillRef'];
    const autoFillBank = url.queryParams['autoFillBank'];
    const autoFillPayer = url.queryParams['autoFillPayer'];
    const autoFillPayerId = url.queryParams['autoFillPayerId'];

    if (autoFillAmount > 0 || autoFillRef) {
      this.form.set({
        ...EMPTY_DRAFT,
        vesAmount: autoFillAmount || 0,
        merchantNote: autoFillRef ? `Ref: ${autoFillRef}` : '',
        payerName: autoFillPayer || '',
        notes: [
          autoFillBank ? `Banco: ${autoFillBank}` : '',
          autoFillPayer ? `Pagador: ${autoFillPayer}` : '',
          autoFillPayerId ? `Cédula: ${autoFillPayerId}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      });
      this.toast.info('Formulario de operación prellenado desde el comprobante.');
    }

    void this.hydrateFromSqliteWal();
  }

  readonly filteredOperations = computed(() => {
    let ops = this.operations();

    // 1. Bank filter
    const bank = this.selectedBank();
    if (bank) {
      const matchingAccounts = this.accountsService
        .accounts()
        .filter((a) => a.bankName === bank || a.bankCode === bank);
      const matchingAccountIds = matchingAccounts.map((a) => a.id);
      ops = ops.filter(
        (o) =>
          matchingAccountIds.includes(o.bankAccountId ?? '') ||
          o.merchantNote?.toLowerCase().includes(bank.toLowerCase()),
      );
    }

    // 2. Type filter
    const t = this.typeFilter();
    if (t !== 'all') {
      ops = ops.filter((o) => o.type === t);
    }

    // 3. Only Today filter
    if (this.onlyTodayFilter()) {
      ops = getTodayOperations(ops);
    }

    // 4. Active Session filter
    if (this.onlyActiveSessionFilter()) {
      const activeId = this.sessionService.activeSession()?.id;
      if (activeId) {
        ops = ops.filter((o) => o.sessionId === activeId);
      }
    }

    // 5. Search query filter
    const q = this.searchQuery().trim().toLowerCase();
    if (q) {
      ops = ops.filter((o) => {
        const accName = this.accountsService.getAccountById(o.bankAccountId ?? '')?.bankName ?? '';
        const cpAlias = this.crmService.getById(o.counterpartyId ?? '')?.alias ?? '';
        return (
          o.merchantNote?.toLowerCase().includes(q) ||
          o.notes?.toLowerCase().includes(q) ||
          o.payerName?.toLowerCase().includes(q) ||
          accName.toLowerCase().includes(q) ||
          cpAlias.toLowerCase().includes(q) ||
          String(o.vesAmount).includes(q) ||
          String(o.usdtAmount).includes(q) ||
          String(o.price).includes(q)
        );
      });
    }

    return ops;
  });

  readonly visibleOps = computed(() => {
    const f = this.pairFilter();
    const baseOps = this.filteredOperations();
    return f === 'all' ? baseOps : baseOps.filter((o) => o.pair === f);
  });

  readonly displayOperations = computed(() => this.visibleOps());

  readonly summary = computed(() => computeLogSummary(this.visibleOps()));

  /** Realized PnL summary strictly for today's operations (used by 1-click Profit Sweep to Finanzas 360). */
  readonly todaySummary = computed(() => computeLogSummary(getTodayOperations(this.operations())));

  readonly activeSessionOpsCount = computed(() => {
    const active = this.sessionService.activeSession();
    if (!active) return 0;
    return this.operations().filter((o) => o.sessionId === active.id).length;
  });

  readonly activeSessionProgressPct = computed(() => {
    const active = this.sessionService.activeSession();
    if (!active || !active.targetOps || active.targetOps <= 0) return 0;
    return Math.min(100, Math.round((this.activeSessionOpsCount() / active.targetOps) * 100));
  });

  setPairFilter(p: 'all' | 'USDT' | 'EUR'): void {
    this.pairFilter.set(p);
  }

  setTypeFilter(t: 'all' | 'buy' | 'sell' | 'assign'): void {
    this.typeFilter.set(t);
  }

  setSearchQuery(q: string): void {
    this.searchQuery.set(q);
  }

  toggleOnlyToday(): void {
    this.onlyTodayFilter.update((v) => !v);
  }

  toggleActiveSessionFilter(): void {
    this.onlyActiveSessionFilter.update((v) => !v);
  }

  toggleFifoDetails(): void {
    this.showFifoDetails.update((v) => !v);
  }

  clearBankFilter(): void {
    this.selectedBank.set(null);
    this.router.navigate(['/log']);
  }

  startShiftSession(): void {
    const target = Math.max(1, clampNonNegative(this.targetOpsDraft()));
    this.sessionService.startSession({ targetOps: target });
    this.toast.success(`Turno iniciado (Meta: ${target} operaciones).`, 'Control de Turno');
  }

  async closeShiftSession(): Promise<void> {
    const closed = this.sessionService.closeSession({
      disciplineRating: this.summary().zeroErrorStreak >= 5 ? 5 : 4,
    });
    if (!closed) return;

    this.onlyActiveSessionFilter.set(false);

    const shiftOps = this.operations().filter((o) => o.sessionId === closed.id);
    const shiftSummary = computeLogSummary(shiftOps);
    const overallSummary = this.summary();
    const disciplinePct =
      shiftOps.length === 0
        ? 100
        : Math.round(
            (shiftOps.filter((o) => o.errorFree !== false).length / shiftOps.length) * 100,
          );
    const bankBalances = this.accountsService
      .usages()
      .filter((u) => u.account.status !== 'DISABLED')
      .map((u) => ({
        bankName: u.account.bankName,
        bankCode: u.account.bankCode,
        theoreticalBalanceVes: roundMoney(u.currentBalanceVes, 2),
        spentTodayVes: roundMoney(u.spentTodayVes, 2),
        receivedTodayVes: roundMoney(u.receivedTodayVes, 2),
      }));

    const closedAt = closed.endTime ?? new Date().toISOString();
    const payloadCore = {
      reportId: `SHIFT-${closed.id.slice(0, 8).toUpperCase()}`,
      sessionId: closed.id,
      startedAt: closed.startTime,
      closedAt,
      operationsCount: shiftOps.length,
      realizedPnlVes: shiftSummary.pnlVes,
      realizedPnlUsdt: shiftSummary.pnlUsdt,
      winRatePct: shiftSummary.fifo.winRatePct,
      disciplinePct,
      closingOpenInventoryUsdt: overallSummary.fifo.openInventoryAmount,
      closingVwapVes: overallSummary.fifo.openInventoryAvgPriceVes,
      bankBalances,
    };

    const sha256Fingerprint = await computeSha256Hex(JSON.stringify(payloadCore));
    let evidenceFilename: string | undefined;

    try {
      const vaultRes = await this.mcpService.exportEvidenceDossier({
        filename: `shift-closure-${closed.id.replace(/[^a-zA-Z0-9_-]/g, '')}.json`,
        kind: 'dossier',
        payload: { ...payloadCore, sha256Fingerprint },
      });
      const vObj = (vaultRes.result ?? {}) as Record<string, unknown>;
      if (vaultRes.success && vObj['simulated'] !== true && typeof vObj['filename'] === 'string') {
        evidenceFilename = vObj['filename'];
      }
    } catch {
      // Evidence vault optional in web mode
    }

    const report: ShiftClosureReport = {
      ...payloadCore,
      sha256Fingerprint,
      ...(evidenceFilename ? { evidenceFilename } : {}),
    };
    this.activeShiftClosureReport.set(report);

    try {
      const prev = this.storage.get<ShiftClosureReport[]>(SHIFT_CLOSURES_KEY) ?? [];
      this.storage.set(SHIFT_CLOSURES_KEY, [report, ...prev].slice(0, 30));
    } catch {
      // Keep in-memory report active even if storage quota is full
    }

    this.audit.log(
      'DATA_MUTATION',
      'Acta inmutable de corte de turno emitida',
      {
        sessionId: closed.id,
        operationsCount: shiftOps.length,
        realizedPnlVes: shiftSummary.pnlVes,
        sha256Fingerprint,
      },
      'info',
    );
    this.toast.info(
      `Turno finalizado y sellado (SHA-256: ${sha256Fingerprint.slice(0, 12)}…).`,
      'Fin de Turno',
    );
  }

  prepareLiquidateOpenInventory(): void {
    const fifo = this.summary().fifo;
    if (fifo.openInventoryAmount <= 0) return;

    const exitPrice = roundMoney(fifo.openInventoryAvgPriceVes * 1.01, 2);
    const amountUsdt = roundMoney(fifo.openInventoryAmount, 4);
    const totalVes = roundMoney(amountUsdt * exitPrice, 2);

    this.form.set({
      ...EMPTY_DRAFT,
      type: 'sell',
      pair: 'USDT',
      usdtAmount: amountUsdt,
      price: exitPrice,
      vesAmount: totalVes,
      merchantNote: 'Liquidación de inventario abierto FIFO (+1%)',
    });
    this.toast.info(
      `Inventario abierto (${amountUsdt} USDT) cargado para venta a tasa ${exitPrice} Bs (+1% sobre costo FIFO).`,
      'Liquidación FIFO',
    );
  }

  /** Template helper: collapse NaN/empty/negative money entries to 0. */
  clampMoney(v: number): number {
    return sharedClampMoney(v);
  }

  private load(): Operation[] {
    return this.storage.get<Operation[]>(OPS_KEY) ?? [];
  }

  reload(): void {
    this.operations.set(this.load());
  }

  /** Persist the current ledger, surfacing a non-blocking error if the backend fails. */
  private persist(next: Operation[]): void {
    try {
      this.storage.set(OPS_KEY, next);
      this.error.set(null);
    } catch (e) {
      // Keep the in-memory state so the UI stays consistent for this session; just warn.
      const msg = 'No se pudo guardar en el almacenamiento local: ' + (e as Error).message;
      this.error.set(msg);
      this.toast.error(msg);
    }
    // Keep treasury/velocity derivations fresh after any ledger write (add, assign, remove, restore).
    this.accountsService.refreshLedger();
  }

  /**
   * UI submission handler with strict coherence validation and edit-in-place support.
   */
  submitFromUi(): void {
    const draft = this.form();
    const ves = clampNonNegative(draft.vesAmount);
    const usdt = clampNonNegative(draft.usdtAmount);
    const price = clampNonNegative(draft.price);

    if (ves <= 0 && usdt <= 0) {
      this.toast.error(
        'Ingresa un monto válido en VES o USDT antes de registrar la operación.',
        'Datos Incompletos',
      );
      return;
    }

    if (this.duplicateRefWarning()) {
      this.toast.error(
        'Operación retenida: La referencia bancaria ingresada ya existe en el libro mayor.',
        'Escudo Anti-Replay',
      );
      return;
    }

    const editId = this.editingOpId();
    if (editId) {
      this.saveEditedOperation(editId);
      return;
    }

    this.add();
  }

  add(): void {
    const draft = this.form();
    const durationMs = this.timer.state() !== 'idle' ? this.timer.stop() : undefined;
    const activeSession = this.sessionService.activeSession();

    let vesAmount = clampNonNegative(draft.vesAmount);
    let usdtAmount = clampNonNegative(draft.usdtAmount);
    let price = clampNonNegative(draft.price);

    // Auto-complete missing third leg if 2 legs are positive
    if (price > 0 && vesAmount > 0 && usdtAmount === 0) {
      usdtAmount = Number((vesAmount / price).toFixed(6));
    } else if (price > 0 && usdtAmount > 0 && vesAmount === 0) {
      vesAmount = roundMoney(usdtAmount * price, 2);
    } else if (vesAmount > 0 && usdtAmount > 0 && price === 0) {
      price = roundMoney(vesAmount / usdtAmount, 2);
    }

    const newOp: Operation = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...draft,
      // Money sanitation: never persist NaN/negative amounts into the ledger.
      vesAmount,
      usdtAmount,
      price,
      fees: clampNonNegative(draft.fees),
      durationMs,
      sessionId: activeSession?.id,
      bankAccountId: draft.bankAccountId ? draft.bankAccountId : undefined,
      counterpartyId: draft.counterpartyId ? draft.counterpartyId : undefined,
      payerName: draft.payerName?.trim() ? draft.payerName.trim() : undefined,
    };

    if (this.selectedCounterparty()?.reputation === 'BLOCKED') {
      this.toast.error(
        'Operación bloqueada: La contraparte está en la lista negra.',
        'Seguridad Anti-Fraude',
      );
      return;
    }

    const next: Operation[] = [...this.operations(), newOp];
    this.operations.set(next);
    this.persist(next);
    this.mirrorOperationToSqlite(newOp);
    this.form.set({ ...EMPTY_DRAFT });

    if (newOp.receiptImage || newOp.receiptReference) {
      void this.archiveOperationEvidence(newOp);
    }

    this.toast.success(
      `Operación de ${newOp.type === 'buy' ? 'compra' : 'venta'} (${newOp.pair}) registrada con éxito.`,
    );

    // Herramienta MCP: add_operation_entry (Local cryptographically audited ledger)
    if (newOp.type === 'buy' || newOp.type === 'sell') {
      void this.mcpService
        .addOperationEntry({
          side: newOp.type,
          vesAmount: newOp.vesAmount,
          usdtAmount: newOp.usdtAmount,
          price: newOp.price,
          notes: newOp.merchantNote || newOp.notes,
          humanConfirm: true,
        })
        .then((res) => {
          const resObj = (res.result ?? {}) as Record<string, unknown>;
          if (res.success && resObj['recorded'] === true && resObj['simulated'] !== true) {
            this.mcpLedgerSyncState.set('NATIVE_SYNCED');
          } else if (res.success && !getElectronOpsDb()?.saveOperationRecord) {
            this.mcpLedgerSyncState.set('LOCAL_ONLY');
          } else if (!res.success && !getElectronOpsDb()?.saveOperationRecord) {
            this.mcpLedgerSyncState.set('ERROR');
          }
        })
        .catch(() => {
          if (!getElectronOpsDb()?.saveOperationRecord) {
            this.mcpLedgerSyncState.set('ERROR');
          }
        });
    }

    this.audit.log(
      'DATA_MUTATION',
      'Operación registrada',
      {
        id: newOp.id,
        type: newOp.type,
        pair: newOp.pair,
        vesAmount: newOp.vesAmount,
        usdtAmount: newOp.usdtAmount,
      },
      'info',
    );
  }

  cloneOperation(op: Operation): void {
    this.editingOpId.set(null);
    this.form.set({
      type: op.type === 'assign' ? 'buy' : op.type,
      pair: op.pair,
      vesAmount: op.vesAmount,
      usdtAmount: op.usdtAmount,
      price: op.price,
      fees: op.fees,
      merchantNote: op.merchantNote,
      notes: op.notes,
      errorFree: op.errorFree,
      bankAccountId: op.bankAccountId ?? '',
      counterpartyId: op.counterpartyId ?? '',
      payerName: op.payerName ?? '',
    });
    this.toast.info(
      'Operación clonada en el formulario. Ajusta el monto o referencia y registra.',
      'Clonado Rápido',
    );
  }

  startEditOperation(op: Operation): void {
    this.editingOpId.set(op.id);
    this.form.set({
      type: op.type === 'assign' ? 'buy' : op.type,
      pair: op.pair,
      vesAmount: op.vesAmount,
      usdtAmount: op.usdtAmount,
      price: op.price,
      fees: op.fees,
      merchantNote: op.merchantNote,
      notes: op.notes,
      errorFree: op.errorFree,
      bankAccountId: op.bankAccountId ?? '',
      counterpartyId: op.counterpartyId ?? '',
      payerName: op.payerName ?? '',
    });
    this.toast.info('Editando operación seleccionada.', 'Modo Edición');
  }

  cancelEditOperation(): void {
    this.editingOpId.set(null);
    this.form.set({ ...EMPTY_DRAFT });
  }

  private saveEditedOperation(editId: string): void {
    const draft = this.form();
    const next = this.operations().map((existing) => {
      if (existing.id !== editId) return existing;
      return {
        ...existing,
        ...draft,
        vesAmount: clampNonNegative(draft.vesAmount),
        usdtAmount: clampNonNegative(draft.usdtAmount),
        price: clampNonNegative(draft.price),
        fees: clampNonNegative(draft.fees),
        bankAccountId: draft.bankAccountId ? draft.bankAccountId : undefined,
        counterpartyId: draft.counterpartyId ? draft.counterpartyId : undefined,
        payerName: draft.payerName?.trim() ? draft.payerName.trim() : undefined,
      };
    });

    this.operations.set(next);
    this.persist(next);
    const updatedOp = next.find((o) => o.id === editId);
    if (updatedOp) {
      this.mirrorOperationToSqlite(updatedOp);
    }
    this.editingOpId.set(null);
    this.form.set({ ...EMPTY_DRAFT });

    this.toast.success('Operación actualizada correctamente en el libro mayor.', 'Edición Guardada');
    this.audit.log('DATA_MUTATION', 'Operación editada', { id: editId }, 'info');
  }

  addAssign(): void {
    const draft = this.assignDraft();
    if (draft.vesAmount <= 0) {
      this.toast.error('Ingresa un monto VES válido para la asignación.');
      return;
    }
    if (!draft.bankAccountId) {
      this.toast.error('Selecciona una cuenta bancaria destino.');
      return;
    }

    const newOp: Operation = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      type: 'assign',
      pair: 'USDT',
      vesAmount: clampNonNegative(draft.vesAmount),
      usdtAmount: 0,
      price: 0,
      merchantNote: 'Asignación de tesorería',
      fees: 0,
      notes: draft.notes,
      errorFree: draft.errorFree,
      bankAccountId: draft.bankAccountId,
    };

    const next: Operation[] = [...this.operations(), newOp];
    this.operations.set(next);
    this.persist(next);
    this.assignDraft.set({ vesAmount: 0, bankAccountId: '', notes: '', errorFree: true });
    this.showTreasuryAssign.set(false);

    this.toast.success(
      `Asignación de tesorería (${newOp.vesAmount.toLocaleString('es-VE')} Bs) registrada en ${this.accountsService.getAccountById(newOp.bankAccountId!)?.bankName ?? 'cuenta'}.`,
    );
    this.audit.log(
      'DATA_MUTATION',
      'Asignación de tesorería',
      { id: newOp.id, vesAmount: newOp.vesAmount, bankAccountId: newOp.bankAccountId },
      'info',
    );
  }

  toggleTreasuryAssign(): void {
    this.showTreasuryAssign.update((v) => !v);
  }

  selectCounterparty(id: string): void {
    const cp = this.crmService.getById(id);
    if (cp) {
      this.patchForm({
        counterpartyId: cp.id,
        merchantNote: this.form().merchantNote || cp.alias,
      });
    } else {
      this.patchForm({ counterpartyId: '' });
    }
  }

  requestRemove(id: string): void {
    this.pendingDeleteId.set(id);
  }

  confirmRemove(): void {
    const id = this.pendingDeleteId();
    if (!id) return;
    this.remove(id);
    this.pendingDeleteId.set(null);
  }

  cancelRemove(): void {
    this.pendingDeleteId.set(null);
  }

  remove(id: string): void {
    const target = this.operations().find((o) => o.id === id);
    const next = this.operations().filter((o) => o.id !== id);
    this.operations.set(next);
    this.persist(next);
    this.deleteOperationFromSqlite(id);

    this.toast.info('Operación eliminada del registro.');
    this.audit.log('DATA_MUTATION', 'Operación eliminada', { id, target }, 'info');
  }

  /** Serialize the current ledger to a backup JSON string. */
  serializeBackup(): string {
    return JSON.stringify(
      {
        app: 'p2p-decisor',
        version: 1,
        exportedAt: new Date().toISOString(),
        operationsCount: this.operations().length,
        operations: this.operations(),
      },
      null,
      2,
    );
  }

  /**
   * Parse a backup string into operations, validating shape strictly and preserving
   * all institutional metadata fields (bankAccountId, counterpartyId, payerName, durationMs, sessionId).
   */
  parseBackup(text: string): Operation[] {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('El archivo no es un JSON válido.');
    }

    const ops = Array.isArray(parsed) ? parsed : (parsed as { operations?: unknown })?.operations;

    if (!Array.isArray(ops)) {
      throw new Error('El archivo no contiene un arreglo de operaciones válido.');
    }

    return ops
      .filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null)
      .map((o) => {
        const rawType = String(o['type'] || 'buy');
        const type: Operation['type'] =
          rawType === 'sell' ? 'sell' : rawType === 'assign' ? 'assign' : 'buy';
        const rawPair = String(o['pair'] || 'USDT');
        const pair: 'USDT' | 'EUR' = rawPair === 'EUR' ? 'EUR' : 'USDT';

        const base: Operation = {
          id: typeof o['id'] === 'string' && o['id'] ? o['id'] : crypto.randomUUID(),
          timestamp:
            typeof o['timestamp'] === 'string' && o['timestamp']
              ? o['timestamp']
              : new Date().toISOString(),
          type,
          pair,
          vesAmount: clampNonNegative(Number(o['vesAmount']) || 0),
          usdtAmount: clampNonNegative(Number(o['usdtAmount']) || 0),
          price: clampNonNegative(Number(o['price']) || 0),
          fees: clampNonNegative(Number(o['fees']) || 0),
          merchantNote: String(o['merchantNote'] || ''),
          notes: String(o['notes'] || ''),
          errorFree: Boolean(o['errorFree']),
        };

        if ('durationMs' in o) {
          base.durationMs =
            typeof o['durationMs'] === 'number' ? clampNonNegative(o['durationMs']) : undefined;
        }
        if ('sessionId' in o) {
          base.sessionId = typeof o['sessionId'] === 'string' ? o['sessionId'] : undefined;
        }
        if ('bankAccountId' in o) {
          base.bankAccountId =
            typeof o['bankAccountId'] === 'string' && o['bankAccountId']
              ? o['bankAccountId']
              : undefined;
        }
        if ('counterpartyId' in o) {
          base.counterpartyId =
            typeof o['counterpartyId'] === 'string' && o['counterpartyId']
              ? o['counterpartyId']
              : undefined;
        }
        if ('payerName' in o) {
          base.payerName =
            typeof o['payerName'] === 'string' && o['payerName'] ? o['payerName'] : undefined;
        }
        if ('operatorId' in o && typeof o['operatorId'] === 'string') {
          base.operatorId = o['operatorId'];
        }
        if ('operatorName' in o && typeof o['operatorName'] === 'string') {
          base.operatorName = o['operatorName'];
        }

        return base;
      });
  }

  /** Download the operation ledger as a JSON backup file. */
  downloadBackup(): void {
    const count = this.operations().length;
    const blob = new Blob([this.serializeBackup()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `p2p-operaciones-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);

    this.toast.success(`Respaldo JSON exportado (${count} operaciones).`);
    this.audit.log('DATA_BACKUP', 'Exportación de respaldo JSON', { count }, 'info');
  }

  /** Download the currently filtered operations as an Excel-friendly CSV ledger. */
  downloadCsv(): void {
    const ops = this.visibleOps();
    const csv = buildOperationsCsv(ops);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `p2p-operaciones-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);

    this.toast.success(`Archivo CSV exportado (${ops.length} filas).`);
    this.audit.log('DATA_BACKUP', 'Exportación CSV', { count: ops.length }, 'info');
  }

  /** Download the extended accounting CSV including bank account, payer ID, CRM counterparty and duration. */
  downloadExtendedCsv(): void {
    const ops = this.visibleOps();
    const csv = buildExtendedOperationsCsv(
      ops,
      (accId) => (accId ? (this.accountsService.getAccountById(accId)?.bankName ?? '') : ''),
      (cpId) => (cpId ? (this.crmService.getById(cpId)?.alias ?? '') : ''),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `p2p-auditoria-contable-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);

    this.toast.success(`CSV Contable Completo exportado (${ops.length} filas).`);
    this.audit.log('DATA_BACKUP', 'Exportación CSV Contable Completo', { count: ops.length }, 'info');
  }

  /**
   * Direct ingestion of official Binance P2P CSV export files with automatic deduplication.
   */
  importBinanceCsvFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const fills = parseBinanceCsvFills(String(reader.result));
        const completed = fills.filter((f) => f.status === 'COMPLETED' && f.filledAmountUsdt > 0);

        if (completed.length === 0) {
          this.toast.warn('No se encontraron órdenes COMPLETED válidas en el CSV de Binance.');
          input.value = '';
          return;
        }

        const existingOps = this.operations();
        const existingNotes = new Set<string>();
        for (const op of existingOps) {
          if (op.merchantNote) existingNotes.add(op.merchantNote);
          if (op.notes) existingNotes.add(op.notes);
          existingNotes.add(op.id);
        }

        const importedOps: Operation[] = [];
        let skipped = 0;

        for (const fill of completed) {
          const isDuplicate = Array.from(existingNotes).some(
            (txt) => fill.orderNumber && txt.includes(fill.orderNumber),
          );
          if (isDuplicate) {
            skipped++;
            continue;
          }

          importedOps.push({
            id: crypto.randomUUID(),
            timestamp: new Date(fill.createdAt).toISOString(),
            type: fill.side === 'SELL' ? 'sell' : 'buy',
            pair: fill.asset === 'EUR' ? 'EUR' : 'USDT',
            vesAmount: clampNonNegative(fill.totalFiat),
            usdtAmount: clampNonNegative(fill.filledAmountUsdt),
            price: clampNonNegative(fill.filledPrice),
            fees: roundMoney(fill.commissionUsdt * fill.filledPrice, 2),
            merchantNote: fill.counterpartyNickname
              ? `${fill.counterpartyNickname} (Orden #${fill.orderNumber})`
              : `Binance #${fill.orderNumber}`,
            notes: `Importado desde CSV Binance P2P — Orden: ${fill.orderNumber}`,
            errorFree: true,
          });
        }

        if (importedOps.length > 0) {
          const merged = [...existingOps, ...importedOps].sort(
            (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
          );
          this.operations.set(merged);
          this.persist(merged);
          this.toast.success(
            `Se importaron ${importedOps.length} órdenes de Binance P2P (${skipped} duplicadas omitidas).`,
            'Ingesta Binance P2P',
          );
          this.audit.log(
            'DATA_RESTORE',
            'Importación CSV Binance P2P',
            { imported: importedOps.length, skipped },
            'info',
          );
        } else {
          this.toast.info(
            `Todas las órdenes del CSV (${skipped}) ya estaban registradas en el libro mayor.`,
            'Sin Novedades',
          );
        }
        input.value = '';
      } catch (err) {
        this.toast.error('Error al procesar CSV de Binance: ' + (err as Error).message);
        input.value = '';
      }
    };
    reader.readAsText(file);
  }

  /**
   * Synchronizes completed Binance P2P C2C orders directly from Electron SAPI vault with orderNumber deduplication.
   */
  async syncBinanceSapiOrders(): Promise<void> {
    if (!this.accountProfile) return;
    const synced = await this.accountProfile.syncC2cOrders({ rows: 100 });
    const inTransit = synced.filter(
      (o) =>
        o.orderStatus === 'TRADING' ||
        o.orderStatus === 'BUYER_PAYED' ||
        o.orderStatus === 'APPEAL',
    );
    const completed = synced.filter((o) => o.orderStatus === 'COMPLETED' && o.amount > 0);
    if (completed.length === 0) {
      if (inTransit.length > 0) {
        this.toast.info(
          `Detectadas ${inTransit.length} órdenes activas en tránsito listas para hidratar en Slots.`,
          'Binance SAPI En Tránsito',
        );
      } else if (!this.accountProfile.lastSyncError()) {
        this.toast.info('No se encontraron órdenes COMPLETED nuevas en Binance SAPI.');
      }
      return;
    }

    const existingOps = this.operations();
    const existingNotes = new Set<string>();
    for (const op of existingOps) {
      if (op.merchantNote) existingNotes.add(op.merchantNote);
      if (op.notes) existingNotes.add(op.notes);
      if (op.binanceOrderNumber) existingNotes.add(op.binanceOrderNumber);
      existingNotes.add(op.id);
    }

    const existingList = Array.from(existingNotes);
    const importedOps: Operation[] = [];
    let skipped = 0;

    for (const order of completed) {
      const isDup = existingList.some((txt) => order.orderNumber && txt.includes(order.orderNumber));
      if (isDup) {
        skipped++;
        continue;
      }

      importedOps.push({
        id: crypto.randomUUID(),
        timestamp: new Date(order.createTime > 0 ? order.createTime : Date.now()).toISOString(),
        type: order.tradeType === 'SELL' ? 'sell' : 'buy',
        pair: order.asset === 'EUR' ? 'EUR' : 'USDT',
        vesAmount: clampNonNegative(order.totalPrice),
        usdtAmount: clampNonNegative(order.amount),
        price: clampNonNegative(order.unitPrice),
        fees: roundMoney(order.commission * order.unitPrice, 2),
        merchantNote: order.counterpartyNickname
          ? `${order.counterpartyNickname} (Orden #${order.orderNumber})`
          : `Binance #${order.orderNumber}`,
        notes: `Sincronizado SAPI Binance P2P — Orden: ${order.orderNumber}${order.advNo ? ` · Ad: ${order.advNo}` : ''}`,
        binanceOrderNumber: order.orderNumber,
        errorFree: true,
      });
    }

    if (importedOps.length > 0) {
      const merged = [...existingOps, ...importedOps].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
      this.operations.set(merged);
      this.persist(merged);
      this.toast.success(
        `Sincronizadas ${importedOps.length} órdenes desde Binance SAPI (${skipped} duplicadas omitidas).`,
        'Sync Binance SAPI',
      );
      this.audit.log(
        'DATA_RESTORE',
        'Sincronización Binance SAPI C2C',
        { imported: importedOps.length, skipped },
        'info',
      );
    } else {
      this.toast.info(
        `Todas las órdenes SAPI (${skipped}) ya estaban registradas en el libro mayor.`,
        'Sin Novedades',
      );
    }
  }

  /**
   * Batch RPA Reconciliation of pasted bank statements against the operation ledger.
   */
  runRpaBatchReconciliation(): void {
    const raw = this.rpaRawStatements().trim();
    if (!raw) {
      this.toast.warn('Pega al menos una línea de notificación o movimiento bancario.');
      return;
    }

    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const parsedStatements = lines
      .map((line, idx) => {
        const p = parseBankNotification(line);
        return {
          referenceNumber: p.reference || `SIN-REF-${idx + 1}`,
          amount: p.amountVes,
          beneficiaryOrPayer: p.senderId || 'Desconocido',
          timestamp: p.timestamp,
          bankName: p.bankName,
        };
      })
      .filter((s) => s.amount > 0);

    if (parsedStatements.length === 0) {
      this.toast.error('No se detectaron montos en Bs válidos en el texto pegado.');
      return;
    }

    const registeredP2pOrders = this.operations()
      .filter((o) => o.type !== 'assign')
      .map((o) => ({
        orderId: o.id,
        expectedBankReference:
          extractBankRefToken(o.merchantNote) || extractBankRefToken(o.notes) || o.id,
        expectedAmountFiat: o.vesAmount,
        counterpartyRealName: o.payerName || o.merchantNote || 'Cliente',
      }));

    const result = executeDesktopRpaReconciliation({
      bankName: parsedStatements[0]?.bankName || 'Banca Nacional',
      rawBankStatements: parsedStatements,
      registeredP2pOrders,
    });

    this.rpaResult.set(result);
    this.toast.info(
      `Conciliación RPA: ${result.matchedTransactionsCount}/${result.totalStatementsParsed} movimientos conciliados (${result.autoReconciliationRatePct}%).`,
      'Auditoría RPA',
    );
  }

  loadOrphanDiscrepancyIntoForm(disc: { referenceNumber: string; bankAmount: number }): void {
    this.showRpaModal.set(false);
    this.patchForm({
      vesAmount: disc.bankAmount,
      merchantNote: `Ref: ${disc.referenceNumber}`,
    });
    this.toast.info(
      `Abono huérfano (Ref: ${disc.referenceNumber} por ${disc.bankAmount.toLocaleString('es-VE')} Bs) cargado en el formulario.`,
    );
  }

  /** Read and stage operations from a backup file, asking for user confirmation. */
  importFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const clean = this.parseBackup(String(reader.result));
        this.pendingImportOps.set(clean);
        input.value = '';
      } catch (e) {
        this.toast.error('No se pudo importar el respaldo: ' + (e as Error).message);
        input.value = '';
      }
    };
    reader.readAsText(file);
  }

  confirmImport(): void {
    const ops = this.pendingImportOps();
    if (!ops) return;

    this.operations.set(ops);
    this.persist(ops);
    this.pendingImportOps.set(null);

    this.toast.success(`Respaldo restaurado con éxito: ${ops.length} operaciones cargadas.`);
    this.audit.log('DATA_RESTORE', 'Restauración de respaldo JSON', { count: ops.length }, 'warn');
  }

  cancelImport(): void {
    this.pendingImportOps.set(null);
  }

  patchForm(patch: Partial<OpDraft>): void {
    this.form.set({ ...this.form(), ...patch });
  }

  /** Sincroniza las operaciones más recientes con Google Sheets mediante MCP calculando métricas FIFO reales */
  async syncAllToGoogleSheets(): Promise<void> {
    const list = this.operations().filter((o) => o.type === 'buy' || o.type === 'sell');
    if (list.length === 0) {
      this.toast.info('No hay operaciones comerciales registradas para sincronizar.');
      return;
    }

    const latest = list[list.length - 1];
    const fifo = this.summary().fifo;
    const matchedRecord = fifo.matches.find(
      (m) => m.closingOpId === latest.id || m.openingOpId === latest.id,
    );

    const sheetCalc = syncGoogleSheetsLiveLedger({
      tradeDate: latest.timestamp.slice(0, 10),
      orderId: latest.id,
      counterpartyAlias: latest.merchantNote || 'Cliente P2P',
      tradeType: latest.type === 'buy' ? 'BUY' : 'SELL',
      cryptoAmountUsdt: latest.usdtAmount,
      fiatAmountVes: latest.vesAmount,
      exchangeRate: latest.price,
      platformFeeUsdt: latest.price > 0 ? latest.fees / latest.price : 0,
      bankTransferFeeVes: latest.fees,
    });

    const netProfitUsdt = matchedRecord
      ? matchedRecord.grossPnlUsdt
      : sheetCalc.calculatedGrossProfitUsdt;
    const grossSpreadPct =
      matchedRecord && matchedRecord.openingPriceVes > 0
        ? roundMoney(
            ((matchedRecord.closingPriceVes - matchedRecord.openingPriceVes) /
              matchedRecord.openingPriceVes) *
              100,
            2,
          )
        : sheetCalc.calculatedNetMarginPct;

    try {
      const res = await this.mcpService.gsheetsSyncTrade({
        trade: {
          id: latest.id,
          timestamp: latest.timestamp,
          side: latest.type === 'buy' ? 'BUY' : 'SELL',
          bank:
            this.accountsService.getAccountById(latest.bankAccountId ?? '')?.bankName ||
            latest.merchantNote ||
            'Pago Móvil',
          rate: latest.price,
          vesAmount: latest.vesAmount,
          usdtAmount: latest.usdtAmount,
          grossSpreadPct,
          netProfitUsdt,
          counterparty: latest.payerName || latest.merchantNote || 'Verificado',
          referenceNumber: extractBankRefToken(latest.merchantNote) || 'N/A',
          status: 'COMPLETED',
        },
      });

      if (res.success) {
        this.toast.success(
          `Operación sincronizada con Google Sheets (Spread: ${grossSpreadPct}% · PnL: ${netProfitUsdt} USDT).`,
        );
        this.audit.log(
          'DATA_BACKUP',
          'Sincronización con Google Sheets',
          { opId: latest.id, grossSpreadPct, netProfitUsdt },
          'info',
        );
      } else {
        this.toast.warn('No se pudo completar la sincronización con Google Sheets.');
      }
    } catch {
      this.toast.warn('Error al invocar Google Sheets MCP.');
    }
  }

  /** Respalda el snapshot contable en Google Drive mediante MCP */
  async backupLedgerToGoogleDrive(): Promise<void> {
    try {
      const payload = this.serializeBackup();
      const res = await this.mcpService.gdriveSyncDbBackup({
        backupType: 'ledger_json',
        dataPayload: payload,
      });

      if (res.success) {
        this.toast.success('Snapshot del Ledger respaldado exitosamente en Google Drive (MCP).');
        this.audit.log(
          'DATA_BACKUP',
          'Respaldo en Google Drive',
          { opsCount: this.operations().length },
          'info',
        );
      } else {
        this.toast.warn('No se pudo completar el respaldo en Google Drive.');
      }
    } catch {
      this.toast.warn('Error al invocar Google Drive MCP.');
    }
  }

  /**
   * Auditoría pre-operación vía MCP (Lista negra interna + Saturación SUDEBAN + Motor de riesgo).
   * Fail-closed: nunca inventa tasas ni puntajes si faltan insumos en el formulario o inventario.
   */
  async runPreTradeMcpGate(): Promise<void> {
    if (this.auditingPreTradeMcp()) return;
    this.auditingPreTradeMcp.set(true);

    try {
      const f = this.form();
      const cp = this.selectedCounterparty();
      const usage = this.selectedAccountUsage();
      const depth = this.binanceP2p.marketDepth();
      const sum = this.summary();
      const todaySum = this.todaySummary();

      const cedulaMatch = `${f.payerName ?? ''} ${f.notes} ${f.merchantNote}`.match(
        /\b([VEJG]-?\d{6,10})\b/i,
      );
      const candidateCedula =
        cp?.documentId?.trim() || (cedulaMatch ? cedulaMatch[1].toUpperCase() : undefined);
      const candidateAlias = cp?.alias?.trim() || f.payerName?.trim() || undefined;
      const hasIdentityInputs = Boolean(candidateCedula || cp?.phone || candidateAlias);

      const effectiveRate =
        f.price > 0
          ? f.price
          : depth
            ? f.type === 'sell'
              ? depth.bestSellPrice
              : depth.bestBuyPrice
            : 0;
      const treasuryVes = this.accountsService.treasurySummary().totalBalanceVes;
      const measuredCapitalUsdt =
        effectiveRate > 0 && treasuryVes > 0
          ? roundMoney(treasuryVes / effectiveRate + Math.max(0, sum.fifo.openInventoryAmount))
          : sum.fifo.openInventoryAmount > 0
            ? roundMoney(sum.fifo.openInventoryAmount)
            : undefined;
      const counterpartyScore = cp
        ? cp.reputation === 'BLOCKED'
          ? 10
          : cp.reputation === 'SUSPICIOUS'
            ? 55
            : cp.reputation === 'TRUSTED'
              ? 98
              : cp.reputation === 'VERIFIED'
                ? 92
                : 75
        : undefined;
      const measuredSpreadPct =
        depth && Number.isFinite(depth.spreadPct)
          ? depth.spreadPct
          : f.type === 'sell' && f.price > 0 && sum.fifo.openInventoryAvgPriceVes > 0
            ? roundMoney(
                ((f.price - sum.fifo.openInventoryAvgPriceVes) /
                  sum.fifo.openInventoryAvgPriceVes) *
                  100,
              )
            : undefined;

      let consecutiveErrors = 0;
      const ops = this.operations();
      for (let i = ops.length - 1; i >= 0; i--) {
        if (ops[i].errorFree === false) {
          consecutiveErrors++;
        } else {
          break;
        }
      }
      const dailyLossPct =
        todaySum.pnlVes < 0 && sum.capitalDeployed > 0
          ? roundMoney((Math.abs(todaySum.pnlVes) / sum.capitalDeployed) * 100)
          : 0;

      const velocity = usage
        ? this.accountsService.accountVelocities().find((v) => v.accountId === usage.account.id)
        : undefined;

      const [blRes, satRes, riskRes] = await Promise.all([
        hasIdentityInputs
          ? this.mcpService.checkCounterpartyBlacklist({
              ...(candidateCedula ? { cedula: candidateCedula } : {}),
              ...(cp?.phone ? { phone: cp.phone } : {}),
              ...(candidateAlias ? { alias: candidateAlias } : {}),
            })
          : Promise.resolve(null),
        usage && usage.account.dailyLimitVes > 0
          ? this.mcpService.evaluateAccountSaturation({
              bankId: usage.account.bankCode,
              currentDailyVes: f.type === 'sell' ? usage.receivedTodayVes : usage.spentTodayVes,
              dailyLimitVes: usage.account.dailyLimitVes,
              hourlyTransactionCount: velocity?.todayTransactionCount ?? 0,
              incomingAmountVes: f.vesAmount > 0 ? f.vesAmount : 0,
            })
          : Promise.resolve(null),
        f.usdtAmount > 0 && measuredCapitalUsdt !== undefined
          ? this.mcpService.evaluateTradeRisk({
              tradeAmountUsdt: f.usdtAmount,
              currentCapitalUsdt: measuredCapitalUsdt,
              ...(counterpartyScore !== undefined ? { counterpartyScore } : {}),
              ...(measuredSpreadPct !== undefined ? { currentSpreadPct: measuredSpreadPct } : {}),
              openOps: sum.fifo.openLots.length,
              dailyLossPct,
              consecutiveErrors,
            })
          : Promise.resolve(null),
      ]);

      const blObj = (blRes?.result ?? {}) as Record<string, unknown>;
      const satObj = (satRes?.result ?? {}) as Record<string, unknown>;
      const riskObj = (riskRes?.result ?? {}) as Record<string, unknown>;

      const blacklistFlagged = Boolean(blObj['isFlagged']) || cp?.reputation === 'BLOCKED';
      const saturationPct =
        typeof satObj['saturationPercentage'] === 'number' ? satObj['saturationPercentage'] : null;
      const saturationRiskLevel =
        typeof satObj['riskLevel'] === 'string' ? satObj['riskLevel'] : null;
      const riskDecision = typeof riskObj['decision'] === 'string' ? riskObj['decision'] : null;

      const triSafe = this.antiTriangulation().isSafe;
      const duplicateRef = this.duplicateRefWarning();
      const noCheckableInputs =
        !usage && f.usdtAmount <= 0 && !cp && !candidateCedula && !candidateAlias;

      let verdict: PreTradeMcpAuditSummary['verdict'] = 'GO';
      if (
        blacklistFlagged ||
        riskDecision === 'DENY' ||
        saturationRiskLevel === 'CRITICAL' ||
        !triSafe
      ) {
        verdict = 'BLOCK';
      } else if (
        saturationRiskLevel === 'ELEVATED' ||
        riskDecision === 'CAUTION' ||
        riskDecision === 'INSUFFICIENT_DATA' ||
        riskDecision === 'UNAVAILABLE' ||
        duplicateRef !== null
      ) {
        verdict = 'CAUTION';
      } else if (noCheckableInputs) {
        verdict = 'UNAVAILABLE';
      }

      const details: string[] = [];
      if (blacklistFlagged) {
        details.push(
          `Blacklist / KYC bloqueado${candidateCedula ? ` (${candidateCedula})` : ''}: no liberar ni transferir fondos.`,
        );
      } else if (hasIdentityInputs) {
        details.push(
          `Blacklist interna sin coincidencias${candidateCedula ? ` para ${candidateCedula}` : ''}.`,
        );
      } else {
        details.push('Sin cédula, teléfono ni alias de contraparte para screening de lista negra.');
      }

      if (satRes && usage) {
        details.push(
          `Cupo ${usage.account.bankCode}: ${saturationPct ?? 0}% proyectado (${saturationRiskLevel ?? 'SAFE'}).`,
        );
      } else {
        details.push('Selecciona una cuenta bancaria con cupo diario para medir saturación SUDEBAN.');
      }

      if (riskRes) {
        const riskReason = riskObj['reason'] ? ` — ${String(riskObj['reason'])}` : '';
        details.push(`Motor de riesgo MCP: ${riskDecision ?? 'EVALUADO'}${riskReason}`);
      } else if (f.usdtAmount > 0) {
        details.push(
          'Riesgo cuantitativo sin tasa/capital medido: ingresa precio VES o sincroniza libro L2.',
        );
      }

      if (!triSafe) {
        details.push('Alerta anti-triangulación: el titular pagador no coincide con el CRM.');
      }
      if (duplicateRef) {
        details.push(duplicateRef);
      }

      const headline =
        verdict === 'BLOCK'
          ? 'Orden bloqueada por riesgo crítico o coincidencia en lista negra.'
          : verdict === 'CAUTION'
            ? 'Orden con advertencias: revisa cupo, referencia o evidencia pendiente.'
            : verdict === 'UNAVAILABLE'
              ? 'Completa monto, cuenta o contraparte antes de auditar vía MCP.'
              : 'Orden validada sin bloqueos críticos en blacklist, cupo y riesgo.';

      const summaryOut: PreTradeMcpAuditSummary = {
        checkedAt: new Date().toISOString(),
        verdict,
        headline,
        blacklistFlagged,
        saturationPct,
        saturationRiskLevel,
        riskDecision,
        details,
      };
      this.preTradeMcpAudit.set(summaryOut);

      this.audit.log(
        verdict === 'BLOCK' || verdict === 'CAUTION' ? 'SECURITY_ALERT' : 'DATA_MUTATION',
        `Pre-Trade MCP Gate: ${verdict}`,
        {
          blacklistFlagged,
          saturationPct,
          saturationRiskLevel,
          riskDecision,
        },
        verdict === 'BLOCK' ? 'error' : verdict === 'CAUTION' ? 'warn' : 'info',
      );

      if (verdict === 'BLOCK') {
        this.toast.error(headline, 'MCP Pre-Trade Gate');
      } else if (verdict === 'CAUTION' || verdict === 'UNAVAILABLE') {
        this.toast.warn(headline, 'MCP Pre-Trade Gate');
      } else {
        this.toast.success(headline, 'MCP Pre-Trade Gate');
      }
    } catch {
      this.toast.warn('No se pudo completar la auditoría pre-trade en MCP.');
    } finally {
      this.auditingPreTradeMcp.set(false);
    }
  }

  /** Barre con 1 clic la utilidad P2P realizada del día VET hacia Finanzas 360 ('business'). */
  sweepTodayProfitToFinance360(): void {
    const res = this.finance360.importDailyP2pProfit('business');
    this.lastF360SweepResult.set(res);
    if (res.success) {
      this.toast.success(
        `Utilidad P2P barrida a Finanzas 360: +${res.profitUsd.toFixed(2)} USD (${res.profitVes.toLocaleString('es-VE')} Bs).`,
      );
      this.audit.log(
        'DATA_MUTATION',
        'Barrido diario de utilidad P2P a Finanzas 360',
        {
          entryId: res.entryId,
          profitUsd: res.profitUsd,
          profitVes: res.profitVes,
        },
        'info',
      );
    } else {
      this.toast.warn(
        res.reason === 'NO_POSITIVE_PROFIT'
          ? 'No hay utilidad P2P positiva realizada hoy pendiente de barrer.'
          : res.reason || 'No hay utilidad P2P realizada hoy pendiente de barrer.',
      );
    }
  }

  goToFinanzas360(): void {
    void this.router.navigate(['/finanzas-360']);
  }

  goToMcpHub(): void {
    void this.router.navigate(['/mcp']);
  }
}
