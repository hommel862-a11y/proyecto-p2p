import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FORMAT_PIPES } from '../../core/format';
import { CounterpartyService } from '../../core/counterparty.service';
import { AccountsService } from '../../core/accounts.service';
import type { Operation, Counterparty, TradeMatchRecord } from '@p2p/core';

@Component({
  selector: 'app-operation-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FORMAT_PIPES],
  template: `
    <div class="data-section apple-dock-card" style="padding: 22px 24px;">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 14px;">
        <span class="section-eyebrow" style="margin: 0; font-size: 0.82rem; letter-spacing: 0.04em; display: inline-flex; align-items: center; gap: 8px;">
          <span class="island-pulse-dot" style="width: 7px; height: 7px;"></span>
          HISTORIAL DE OPERACIONES ({{ visibleOps().length }} de {{ operations().length }})
        </span>
      </div>

      <div class="table-toolbar" style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; margin-bottom: 16px;">
        @if (operations().length) {
          <div class="filter-group" style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center;">
            <label class="inline" style="margin: 0; font-size: 0.78rem; display: inline-flex; flex-direction: row !important; align-items: center; gap: 6px;">
              <span class="text-muted">Par:</span>
              <div class="input-control-wrap" style="border-radius: 999px; width: auto; min-width: 145px;">
                <select
                  class="terminal-select"
                  style="font-size: 0.76rem; padding: 5px 28px 5px 12px;"
                  [value]="pairFilter()"
                  (change)="pairFilterChange.emit($any($event.target).value)"
                >
                  <option value="all">Todos los pares</option>
                  <option value="USDT">Solo USDT/VES</option>
                  <option value="EUR">Solo EUR/VES</option>
                </select>
              </div>
            </label>

            <!-- Filtros rápidos por tipo (Apple Pro capsule chips) -->
            <div class="quick-fill-group">
              <button
                type="button"
                class="quick-fill-chip"
                [class.accent]="typeFilter() === 'all'"
                (click)="typeFilterChange.emit('all')"
              >
                Todas
              </button>
              <button
                type="button"
                class="quick-fill-chip"
                [class.accent]="typeFilter() === 'buy'"
                (click)="typeFilterChange.emit('buy')"
              >
                🟢 Compras
              </button>
              <button
                type="button"
                class="quick-fill-chip"
                [class.danger]="typeFilter() === 'sell'"
                (click)="typeFilterChange.emit('sell')"
              >
                🔴 Ventas
              </button>
              <button
                type="button"
                class="quick-fill-chip"
                [class.gold]="typeFilter() === 'assign'"
                (click)="typeFilterChange.emit('assign')"
              >
                💰 Tesorería
              </button>
              <button
                type="button"
                class="quick-fill-chip"
                [class.gold]="onlyTodayFilter()"
                (click)="onlyTodayToggle.emit()"
              >
                📅 Solo Hoy
              </button>
            </div>
          </div>

          <div class="input-control-wrap" style="flex: 1; min-width: 220px; max-width: 340px; border-radius: 999px;">
            <input
              type="search"
              class="terminal-input"
              style="font-size: 0.8rem; padding: 6px 14px;"
              placeholder="🔍 Buscar ref, comercio, cédula o nota..."
              [value]="searchQuery()"
              (input)="searchQueryChange.emit($any($event.target).value)"
            />
          </div>
        }
      </div>

      <div class="table-container">
        <table class="corporate-table" aria-label="Registro de operaciones P2P">
          <thead>
            <tr>
              <th scope="col">Fecha / Hora</th>
              <th scope="col">Tipo</th>
              <th scope="col">Par</th>
              <th scope="col" class="text-right">Monto VES</th>
              <th scope="col" class="text-right">Monto Cripto</th>
              <th scope="col" class="text-right">Precio</th>
              <th scope="col" class="text-right">PnL FIFO</th>
              <th scope="col">Comercio / Titular</th>
              <th scope="col">Cuenta Bancaria</th>
              <th scope="col" class="text-center">Duración</th>
              <th scope="col" class="text-center">Sin errores</th>
              <th scope="col" class="text-center">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @for (o of paginatedOps(); track o.id) {
              <tr>
                <td class="font-mono text-muted">
                  {{ o.timestamp | slice: 0 : 19 | date: 'yyyy-MM-dd HH:mm' }}
                </td>
                <td>
                  <span
                    class="badge"
                    [class.badge-buy]="o.type === 'buy'"
                    [class.badge-sell]="o.type === 'sell'"
                    [class.badge-accent]="o.type === 'assign'"
                  >
                    {{ o.type === 'buy' ? 'Compra' : o.type === 'sell' ? 'Venta' : 'Tesorería' }}
                  </span>
                </td>
                <td>
                  <strong>{{ o.pair }}</strong>
                </td>
                <td class="text-right font-mono">{{ o.vesAmount | ves }}</td>
                <td class="text-right font-mono">{{ o.usdtAmount | usdt }}</td>
                <td class="text-right font-mono">{{ o.price | num }}</td>
                <td class="text-right font-mono">
                  @if (getRowPnlVes(o.id); as rowPnl) {
                    <span
                      [class.positive]="rowPnl.pnlVes > 0"
                      [class.negative]="rowPnl.pnlVes < 0"
                      style="font-size: 0.78rem; font-weight: 600;"
                    >
                      {{ rowPnl.pnlVes > 0 ? '+' : '' }}{{ rowPnl.pnlVes | ves }}
                    </span>
                  } @else {
                    <span class="text-muted" style="font-size: 0.75rem;">—</span>
                  }
                </td>
                <td>
                  <div style="display: flex; flex-direction: column; gap: 3px;">
                    <div>
                      <span>{{ o.merchantNote || '—' }}</span>
                      @if (getCounterpartyReputation(o.counterpartyId); as rep) {
                        <span
                          class="apple-pill-mini"
                          [class.live]="rep === 'TRUSTED' || rep === 'VERIFIED'"
                          [class.badge-danger]="rep === 'BLOCKED'"
                          [class.gold]="rep === 'SUSPICIOUS'"
                          style="margin-left: 5px;"
                        >
                          {{ rep }}
                        </span>
                      }
                    </div>
                    @if (o.payerName) {
                      <span class="font-mono text-muted" style="font-size: 0.7rem;">
                        🪪 Titular: {{ o.payerName }}
                      </span>
                    }
                    @if (o.receiptImage) {
                      <button
                        type="button"
                        class="quick-fill-chip accent"
                        style="width: fit-content; margin-top: 2px;"
                        (click)="selectedReceipt.set(o)"
                        title="Ver captura del comprobante bancario"
                      >
                        📸 Ver Comprobante
                      </button>
                    }
                  </div>
                </td>
                <td>
                  <span class="badge badge-muted" style="font-size: 0.78rem;">{{
                    getAccountName(o.bankAccountId)
                  }}</span>
                </td>
                <td class="text-center">
                  <span class="font-mono text-muted" style="font-size: 0.85em;">{{
                    formatDuration(o.durationMs)
                  }}</span>
                </td>
                <td class="text-center">
                  <span
                    class="badge"
                    [class.badge-accent]="o.errorFree"
                    [class.badge-muted]="!o.errorFree"
                  >
                    {{ o.errorFree ? 'Sí' : 'No' }}
                  </span>
                </td>
                <td class="text-center">
                  <div style="display: inline-flex; gap: 4px; align-items: center;">
                    @if (o.type !== 'assign') {
                      <button
                        type="button"
                        class="apple-pill-btn apple-btn-secondary"
                        style="padding: 4px 8px; font-size: 0.74rem;"
                        (click)="cloneRequest.emit(o)"
                        title="Clonar / Repetir esta operación en el formulario"
                      >
                        🔁
                      </button>
                      <button
                        type="button"
                        class="apple-pill-btn apple-btn-secondary"
                        style="padding: 4px 8px; font-size: 0.74rem; color: var(--text);"
                        (click)="editRequest.emit(o)"
                        title="Editar esta operación"
                      >
                        ✏️
                      </button>
                    }
                    @if (o.evidenceSha256) {
                      <span
                        class="apple-pill-mini live font-mono"
                        style="font-size: 0.64rem; padding: 2px 6px;"
                        [title]="'Evidence Vault: ' + (o.evidenceFilename || 'archivado') + ' · SHA-256: ' + o.evidenceSha256"
                      >
                        🔐 SHA
                      </span>
                    }
                    <button
                      type="button"
                      class="apple-pill-btn apple-btn-secondary"
                      style="padding: 4px 8px; font-size: 0.74rem; color: var(--text);"
                      (click)="disputeDossierRequest.emit(o)"
                      title="Compilar Dossier de Disputa y archivar evidencia SHA-256"
                    >
                      ⚖️
                    </button>
                    <button
                      type="button"
                      class="btn-icon-danger"
                      (click)="removeRequest.emit(o.id)"
                      [title]="
                        'Eliminar registro de ' +
                        (o.type === 'buy' ? 'compra' : 'venta') +
                        ' por ' +
                        (o.vesAmount | ves)
                      "
                      [attr.aria-label]="
                        'Eliminar operación del ' +
                        (o.timestamp | slice: 0 : 10) +
                        ' por ' +
                        (o.vesAmount | ves)
                      "
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <polyline points="3 6 5 6 21 6" />
                        <path
                          d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
                        />
                        <line x1="10" y1="11" x2="10" y2="17" />
                        <line x1="14" y1="11" x2="14" y2="17" />
                      </svg>
                    </button>
                  </div>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="12" class="empty-state">
                  <p>Aún no hay operaciones registradas.</p>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (visibleOps().length > 25) {
        <div
          class="table-pagination-bar"
          style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 0.76rem;"
          aria-label="Paginación de historial de operaciones"
        >
          <div style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;">
            <span class="text-muted">Por página:</span>
            @for (sizeOpt of pageSizeOptions; track sizeOpt) {
              <button
                type="button"
                class="quick-fill-chip font-mono"
                [class.gold]="pageSize() === sizeOpt"
                (click)="setPageSize(sizeOpt)"
              >
                {{ sizeOpt === 0 ? 'Todas' : sizeOpt }}
              </button>
            }
          </div>

          <div class="font-mono" style="display: inline-flex; align-items: center; gap: 8px;">
            <span class="text-muted">
              {{ pageRangeLabel() }} de {{ visibleOps().length }}
            </span>
            @if (pageSize() > 0 && totalPages() > 1) {
              <button
                type="button"
                class="apple-pill-btn apple-btn-secondary"
                style="padding: 4px 10px; font-size: 0.74rem;"
                [disabled]="clampedPage() <= 1"
                (click)="prevPage()"
                aria-label="Página anterior"
              >
                ‹ Anterior
              </button>
              <span style="font-weight: 700;">{{ clampedPage() }}/{{ totalPages() }}</span>
              <button
                type="button"
                class="apple-pill-btn apple-btn-secondary"
                style="padding: 4px 10px; font-size: 0.74rem;"
                [disabled]="clampedPage() >= totalPages()"
                (click)="nextPage()"
                aria-label="Página siguiente"
              >
                Siguiente ›
              </button>
            }
          </div>
        </div>
      }

      <!-- Modal de Visualización de Comprobante / Capture -->
      @if (selectedReceipt(); as receiptOp) {
        <div
          class="modal-backdrop"
          (click)="selectedReceipt.set(null)"
          style="position: fixed; inset: 0; background: color-mix(in srgb, var(--bg-0) 78%, transparent); backdrop-filter: blur(var(--blur-panel)); -webkit-backdrop-filter: blur(var(--blur-panel)); z-index: 99999; display: flex; align-items: center; justify-content: center; padding: 20px;"
        >
          <div
            class="terminal-card"
            (click)="$event.stopPropagation()"
            style="max-width: 480px; width: 100%; max-height: 90vh; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line-strong); border-radius: var(--radius-lg); overflow: hidden; box-shadow: var(--shadow-lg);"
          >
            <div
              style="display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--line);"
            >
              <span
                style="font-weight: 700; font-size: 0.9rem; color: var(--accent); display: flex; align-items: center; gap: 6px;"
              >
                📸 Comprobante Bancario Auditado
              </span>
              <button
                type="button"
                class="btn btn-ghost"
                style="padding: 2px 8px; font-size: 1rem;"
                (click)="selectedReceipt.set(null)"
              >
                ✕
              </button>
            </div>
            <div style="padding: 16px; overflow-y: auto; text-align: center;">
              @if (receiptOp.receiptImage) {
                <img
                  [src]="receiptOp.receiptImage"
                  alt="Comprobante de pago"
                  style="max-width: 100%; max-height: 52vh; border-radius: 8px; border: 1px solid var(--line); object-fit: contain; margin-bottom: 12px;"
                />
              }
              <div
                style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 0.8rem; text-align: left; background: var(--panel-2); border: 1px solid var(--line); padding: 10px; border-radius: var(--radius-sm);"
              >
                <div>
                  <span class="text-muted">Monto:</span>
                  <strong class="font-mono text-positive">{{ receiptOp.vesAmount | ves }}</strong>
                </div>
                <div>
                  <span class="text-muted">Banco:</span>
                  <strong>{{ getAccountName(receiptOp.bankAccountId) || receiptOp.merchantNote }}</strong>
                </div>
                <div>
                  <span class="text-muted">Titular:</span>
                  <strong>{{ receiptOp.payerName || 'No detectado' }}</strong>
                </div>
                <div>
                  <span class="text-muted">Referencia:</span>
                  <strong class="font-mono">{{ receiptOp.receiptReference || 'N/A' }}</strong>
                </div>
              </div>
            </div>
            <div
              style="padding: 10px 16px; border-top: 1px solid var(--line); display: flex; justify-content: flex-end; gap: 8px;"
            >
              <button
                type="button"
                class="apple-pill-btn apple-btn-secondary"
                style="font-size: 0.8rem; padding: 6px 16px;"
                (click)="selectedReceipt.set(null)"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class OperationTableComponent {
  readonly selectedReceipt = signal<Operation | null>(null);

  readonly crmService = inject(CounterpartyService);
  readonly accountsService = inject(AccountsService);

  readonly operations = input.required<readonly Operation[]>();
  readonly visibleOps = input.required<readonly Operation[]>();
  readonly pairFilter = input<'all' | 'USDT' | 'EUR'>('all');
  readonly typeFilter = input<'all' | 'buy' | 'sell' | 'assign'>('all');
  readonly searchQuery = input<string>('');
  readonly onlyTodayFilter = input<boolean>(false);
  readonly fifoMatches = input<readonly TradeMatchRecord[]>([]);

  readonly pairFilterChange = output<'all' | 'USDT' | 'EUR'>();
  readonly typeFilterChange = output<'all' | 'buy' | 'sell' | 'assign'>();
  readonly searchQueryChange = output<string>();
  readonly onlyTodayToggle = output<void>();
  readonly cloneRequest = output<Operation>();
  readonly editRequest = output<Operation>();
  readonly disputeDossierRequest = output<Operation>();
  readonly removeRequest = output<string>();

  readonly pageSizeOptions = [25, 50, 100, 0] as const;
  readonly pageSize = signal<number>(50);
  readonly currentPage = signal<number>(1);

  readonly totalPages = computed<number>(() => {
    const size = this.pageSize();
    const total = this.visibleOps().length;
    if (size <= 0 || total === 0) return 1;
    return Math.max(1, Math.ceil(total / size));
  });

  readonly clampedPage = computed<number>(() => {
    return Math.min(Math.max(1, this.currentPage()), this.totalPages());
  });

  readonly paginatedOps = computed<readonly Operation[]>(() => {
    const ops = this.visibleOps();
    const size = this.pageSize();
    if (size <= 0) return ops;
    const page = this.clampedPage();
    const start = (page - 1) * size;
    return ops.slice(start, start + size);
  });

  readonly pageRangeLabel = computed<string>(() => {
    const total = this.visibleOps().length;
    if (total === 0) return '0';
    const size = this.pageSize();
    if (size <= 0) return `1–${total}`;
    const page = this.clampedPage();
    const start = (page - 1) * size + 1;
    const end = Math.min(total, start + size - 1);
    return `${start}–${end}`;
  });

  setPageSize(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(1);
  }

  prevPage(): void {
    this.currentPage.set(Math.max(1, this.clampedPage() - 1));
  }

  nextPage(): void {
    this.currentPage.set(Math.min(this.totalPages(), this.clampedPage() + 1));
  }

  private readonly rowPnlMap = computed(() => {
    const map = new Map<string, { pnlVes: number; pnlUsdt: number }>();
    for (const m of this.fifoMatches()) {
      const prev = map.get(m.closingOpId) ?? { pnlVes: 0, pnlUsdt: 0 };
      map.set(m.closingOpId, {
        pnlVes: Math.round((prev.pnlVes + m.grossPnlVes) * 100) / 100,
        pnlUsdt: Math.round((prev.pnlUsdt + m.grossPnlUsdt) * 100) / 100,
      });
    }
    return map;
  });

  getRowPnlVes(opId: string): { pnlVes: number; pnlUsdt: number } | undefined {
    return this.rowPnlMap().get(opId);
  }

  formatDuration(ms?: number): string {
    if (!ms || ms <= 0) return '—';
    const totalSec = Math.round(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  getCounterpartyReputation(id?: string): Counterparty['reputation'] | undefined {
    if (!id) return undefined;
    return this.crmService.getById(id)?.reputation;
  }

  getAccountName(id?: string): string {
    if (!id) return '—';
    return this.accountsService.getAccountById(id)?.bankName ?? '—';
  }
}
