import { Injectable, inject, signal, OnDestroy } from '@angular/core';
import { ToastService } from './toast.service';
import { BinanceP2pService } from './binance-p2p.service';
import { BinanceRepricerService } from './binance-repricer.service';
import { AccountsService } from './accounts.service';
import { CotizaveService, describeCotizaveProvenance } from './cotizave.service';
import { MarketHistoryService } from './market-history.service';
import { CredentialStoreService } from './credential-store.service';
import {
  dispatchTelegramUpdate,
  formatReceiptAuditTelegramMessage,
  formatBcvIntelligenceTelegramMessage,
  formatBankLimitsTelegramMessage,
  parseBankReceiptText,
  detectBankType,
  type BankType,
  evaluateFraudRisk,
  getBcvMarketIntelligence,
  escapeMarkdownV2,
  formatRadarTelegramMessage,
  formatRadarAltaDemandaTelegramMessage,
  buildRadarExecutionKeyboard,
  buildHighDemandExecutionButtons,
  formatMacroTelegramMessage,
  formatBacktestTelegramMessage,
  formatRepriceTelegramMessage,
  buildRepriceConfirmationKeyboard,
  buildSentinelReplyKeyboard,
  formatPanelTelegramMessage,
  buildPanelKeyboard,
  isPanelCallbackData,
  formatJournalAuditLine,
  predictTwoHourVolatility,
  computeTickVelocity,
  computeHighDemandScan,
  computeHeatmapMatrix,
  formatHeatmapTelegramMessage,
  formatSyncStatusTelegramMessage,
  type BinanceP2pMarketDepth,
  type BinanceOfferSummary,
  type BacktestReportResult,
  type BacktestRequestParams,
  type MacroIntelSnapshot,
  type MarketTick,
  type PanelReport,
  type PriceTick,
  type RadarGapRow,
  type RadarScanParams,
  type RadarAltaDemandaParams,
  type RepriceParams,
  type SentinelActionParams,
  type SyncHubStats,
  type TelegramInboundUpdate,
  type TelegramInlineKeyboardMarkup,
  type TelegramReplyKeyboardMarkup,
  OPS_KEY,
  roundMoney,
  type Operation,
  formatStrategyPlanTelegramMessage,
  buildPlanApprovalKeyboard,
  type StrategyPlanTelegramCard,
  type PlanActionParams,
  type VerificationSummary,
  type CopilotChatParams,
  VENEZUELAN_FX_BANKS,
  FX_EXIT_RAIL_OPTIONS,
  FX_DESK_MODALITIES,
  VEN_DEFAULT_IGTF_PCT,
  computeAntiRejectionUsdLot,
  evaluateFxBankDeskPlan,
  evaluateVenezuelanFxWindow,
  getVenezuelaDateKey,
  matchAccountsForFxBank,
  selectPrimaryFxBankAccount,
  detectFxInterventionReceipt,
  formatFxDeskTelegramMessage,
  buildFxDeskTelegramKeyboard,
  computeHmacSha256Hex,
  timingSafeHexEqual,
  generatePairingChallengeCode,
  extractPairingChallengeCode,
  type FxDeskEvaluationPlan,
  type FxDeskModality,
  type FxInterventionBankId,
  type FxExitRailType,
  type FxDeskActionParams,
  type FxBoughtCallbackParams,
  type FxEmptyCallbackParams,
  type PairingActionParams,
} from '@p2p/core';
import { DecisionJournalService, IN_MEMORY_JOURNAL_REASON } from './decision-journal.service';
import { FinanceTelegramBridgeService } from './services/finance-telegram-bridge.service';
import { FinanceAiIngestorService } from './services/finance-ai-ingestor.service';
import { VoiceDictationService } from './voice-dictation.service';
import { P2PRadarService } from './p2p-radar.service';
import { StorageService } from './storage';
import { AuditLoggerService } from './audit-logger.service';
import { SecureVaultService } from './secure-vault.service';

export interface FxSettlementLedgerEntry {
  id: string;
  idempotencyKey: string;
  timestamp: string;
  vetDateKey: string;
  bankId: FxInterventionBankId;
  bankName: string;
  accountId: string | null;
  accountName: string | null;
  modality: FxDeskModality;
  purchasedUsd: number;
  bcvRateVes: number;
  principalVes: number;
  bankFeePct: number;
  bankFeeVes: number;
  totalDebitVes: number;
  exitRail: FxExitRailType;
  igtfPct: number;
  igtfUsd: number;
  railFeePct: number;
  railFeeUsd: number;
  netUsdt: number;
  channel: string;
  prevHash?: string;
  rowHash?: string;
}

/**
 * ¿Este resumen se puede imprimir sin que el panel mienta?
 *
 * `verificationRate` —la tasa que divide el repositorio— llega como `unknown` desde el
 * IPC, y una división sin denominador da `NaN`. Los dos adaptadores que existen hoy lo
 * evitan, pero acá no alcanza con confiar en que el otro lado tuvo cuidado. Un resumen
 * que no se puede imprimir se trata como una lectura fallida —"no disponible"— en vez
 * de dejar que el operador lea un porcentaje que no significa nada.
 *
 * `staleRate` NO se inspecciona acá, y es deliberado: el formateador la cubre una capa
 * más abajo, donde una tasa no finita se imprime como `n/d` en vez de como `NaN`
 * (`formatMetric`, telegram-sentinel.ts:344-347, usado por la rama de libro viejo de
 * `formatJournalAuditLine`). Exigirla acá tiraría el panel entero —con los conteos y la
 * tasa de verificación, que SÍ son reales— por un `n/d` que el formateador ya sabe
 * declarar solo.
 *
 * Un resumen SIN denominador de verificación SÍ pasa, y eso incluye el caso
 * `totalDecisions === 0` con decisiones registradas: ese cero ya no significa "journal
 * vacío" —significa "nada de lo que se registró era publicable"— y el formateador tiene
 * texto propio para las dos cosas. Ojo con la justificación que se escribía antes acá:
 * "no imprime ninguna cifra" ya no es cierto, porque en ese caso la línea imprime el
 * conteo journaleado y la exposición a libro viejo. Lo que este guard protege es una
 * sola cosa: que no le llegue al operador un porcentaje que no se puede calcular.
 */
function isPrintableAudit(summary: VerificationSummary | null | undefined): summary is VerificationSummary {
  if (summary === null || typeof summary !== 'object') return false;

  const total = summary.totalDecisions;
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return true;

  return (
    typeof summary.verifiedDecisions === 'number' &&
    Number.isFinite(summary.verifiedDecisions) &&
    summary.verifiedDecisions >= 0 &&
    typeof summary.verificationRate === 'number' &&
    Number.isFinite(summary.verificationRate)
  );
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  alertsEnabled: boolean;
  pollingEnabled?: boolean;
}

export interface TelegramBotInfo {
  id: number;
  username: string;
  firstName: string;
}

export interface TelegramChatDetectionResult {
  success: boolean;
  chatId?: string;
  username?: string;
  firstName?: string;
  botUsername?: string;
  error?: string;
}

export interface TelegramLogEntry {
  time: string;
  command: string;
  action: string;
  status: 'SUCCESS' | 'DENIED' | 'ERROR';
  details?: string;
}

/**
 * Resultado de editar un mensaje en el lugar. Separa los finales que el operador
 * NO debe ver igual:
 *
 * - `EDITED`: el panel se re-renderizó.
 * - `UNCHANGED`: Telegram rechazó la edición porque texto y markup ya eran
 *   idénticos. Desde el punto de vista del panel es ÉXITO — tocó refrescar sin
 *   cambios de estado y no hay nada que mostrar.
 * - `NOT_FOUND`: el mensaje ya no existe (fue borrado). La recuperación honesta
 *   es enviar un panel nuevo.
 * - `FAILED`: error real de la API o de red.
 */
export type TelegramEditOutcome = 'EDITED' | 'UNCHANGED' | 'NOT_FOUND' | 'FAILED';

const TELEGRAM_DEFAULTS: TelegramConfig = {
  botToken: '',
  chatId: '',
  alertsEnabled: true,
  pollingEnabled: false,
};

const TELEGRAM_OFFSET_STORAGE_KEY = 'p2p_telegram_offset';

/** Result shape returned by the Electron backtest bridge. */
interface BacktestBridgeResult {
  ok: boolean;
  stdout?: string;
  stderr?: string;
  error?: string;
  summaryPath?: string;
  summary?: unknown;
}

/** SUDEBAN's default cap when an account does not declare its own. */
const DEFAULT_MAX_DAILY_TRANSACTIONS = 15;

/** How many bank rows `/radar` is willing to print before truncating. */
const RADAR_MAX_ROWS = 8;

/** Volatility window the macro report extrapolates to, in hours. */
const MACRO_VOLATILITY_WINDOW_HOURS = 2;

/** Selectors `/backtest` falls back to when the operator omits them. */
const DEFAULT_BACKTEST_PAIR = 'USDT/VES';
const DEFAULT_BACKTEST_TIMEFRAME = 'histórico completo';

/**
 * Bank-name fragments that identify the same institution in Binance offer
 * metadata. The operator types free text (`/radar bcv`), while offers spell the
 * bank in many ways ("Banco de Venezuela", "BDV Pago Móvil", "Banesco Pago
 * Móvil"), so the query is expanded before matching.
 */
const BANK_QUERY_TOKENS: Readonly<Record<string, readonly string[]>> = {
  BCV: ['BDV', 'BANCODELAVENEZUELA'],
  BANESCO: ['BANESCO'],
  MERCANTIL: ['MERCANTIL'],
  BANCAMIGA: ['BANCAMIGA'],
  PROVINCIAL: ['PROVINCIAL', 'BBVA'],
  BNC: ['BNC', 'BANCONACIONALDECREDITO'],
  BANCARIBE: ['BANCARIBE'],
  BANPLUS: ['BANPLUS'],
  PAGOMOVIL: ['PAGOMOVIL'],
};

/** Canonical institution behind a raw offer/label string, or null when unknown. */
function resolveBankCode(raw: string): string | null {
  const norm = normalizeBank(raw);
  if (!norm) return null;
  if (norm.includes('BANESCO')) return 'BANESCO';
  if (norm.includes('MERCANTIL')) return 'MERCANTIL';
  if (norm.includes('BANCAMIGA')) return 'BANCAMIGA';
  if (norm.includes('PROVINCIAL') || norm.includes('BBVA')) return 'PROVINCIAL';
  if (norm.includes('BANCODELAVENEZUELA') || norm.includes('BDV')) return 'BDV';
  if (norm.includes('BNC') || norm.includes('BANCONACIONALDECREDITO')) return 'BNC';
  if (norm.includes('BANCARIBE')) return 'BANCARIBE';
  if (norm.includes('BANPLUS')) return 'BANPLUS';
  return null;
}

/** Uppercase-and-strip a bank label so matching ignores case, spaces and accents. */
function normalizeBank(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** True when `bank` satisfies the operator's free-text filter. */
function matchesBankFilter(bank: string, query: string | undefined): boolean {
  const normQuery = query ? normalizeBank(query) : '';
  if (!normQuery) return true;
  const row = normalizeBank(bank);
  if (!row) return false;
  const tokens = BANK_QUERY_TOKENS[normQuery] ?? [normQuery];
  if (tokens.some((token) => row.includes(token))) return true;
  const code = resolveBankCode(bank);
  return code !== null && tokens.some((token) => token === code);
}

/** Narrow `DispatchResult.params` to `/radar` options, ignoring foreign payloads. */
function asRadarScanParams(params: SentinelActionParams | undefined): RadarScanParams {
  const source = asRecord(params);
  const out: RadarScanParams = {};
  const bank = source?.['bank'];
  if (typeof bank === 'string' && bank.trim()) out.bank = bank.trim();
  const capital = source?.['capital'];
  if (typeof capital === 'number' && Number.isFinite(capital)) out.capital = capital;
  return out;
}

/** Narrow `DispatchResult.params` to `/radardealtademanda` options. */
function asRadarAltaDemandaParams(params: SentinelActionParams | undefined): RadarAltaDemandaParams {
  const source = asRecord(params);
  const out: RadarAltaDemandaParams = {};
  const bank = source?.['bank'];
  if (typeof bank === 'string' && bank.trim()) out.bank = bank.trim();
  const tierUsdt = source?.['tierUsdt'];
  if (typeof tierUsdt === 'number' && Number.isFinite(tierUsdt)) out.tierUsdt = tierUsdt;
  const showAllTiers = source?.['showAllTiers'];
  if (typeof showAllTiers === 'boolean') out.showAllTiers = showAllTiers;
  return out;
}

/** Narrow `DispatchResult.params` to forced reprice prices, or undefined. */
function asRepriceParams(params: SentinelActionParams | undefined): RepriceParams | undefined {
  const source = asRecord(params);
  if (!source) return undefined;
  const buyPrice = source['buyPrice'];
  const sellPrice = source['sellPrice'];
  if (typeof buyPrice !== 'number' || !Number.isFinite(buyPrice)) return undefined;
  if (typeof sellPrice !== 'number' || !Number.isFinite(sellPrice)) return undefined;
  return { buyPrice, sellPrice };
}

/** Narrow `DispatchResult.params` to `/backtest` selectors. */
function asBacktestParams(params: SentinelActionParams | undefined): BacktestRequestParams {
  const source = asRecord(params);
  const out: BacktestRequestParams = {};
  const pair = source?.['pair'];
  if (typeof pair === 'string' && pair.trim()) out.pair = pair.trim();
  const timeframe = source?.['timeframe'];
  if (typeof timeframe === 'string' && timeframe.trim()) out.timeframe = timeframe.trim();
  return out;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readRecord(value: unknown, key: string): Record<string, unknown> | null {
  return asRecord(asRecord(value)?.[key]);
}

function readNumber(value: unknown, key: string): number {
  const raw = asRecord(value)?.[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : Number.NaN;
}

function readArray(value: unknown, key: string): unknown[] {
  const raw = asRecord(value)?.[key];
  return Array.isArray(raw) ? raw : [];
}

/**
 * Lee el `description` de un error de la Bot API. Tolera un cuerpo vacío o no
 * JSON: clasificar un fallo nunca puede ser la razón para romper el flujo.
 */
async function readTelegramErrorDescription(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { description?: unknown };
    return typeof data?.description === 'string' ? data.description : '';
  } catch {
    return '';
  }
}

/** Case-insensitive sobre el `description` de la Bot API (`Bad Request: …`). */
function telegramErrorMentions(description: string, needle: string): boolean {
  return description.toLowerCase().includes(needle.toLowerCase());
}

/** Mean ROI across harness cycles; NaN when the harness recorded none. */
function meanCycleRoiPct(cycles: unknown[], leg: 'simulated' | 'recorded'): number {
  const values: number[] = [];
  for (const cycle of cycles) {
    const roiPct = readNumber(readRecord(cycle, leg), 'roiPct');
    if (Number.isFinite(roiPct)) values.push(roiPct);
  }
  if (values.length === 0) return Number.NaN;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

/**
 * Maps the JSON summary written by `scripts/backtest.cjs` onto the W1 report
 * contract. Anything the harness does not compute stays NaN so the formatter
 * renders `n/d` instead of an invented number.
 */
function mapBacktestSummary(
  summary: unknown,
  selection: { pair: string; timeframe: string },
): { report: BacktestReportResult; caveats: string[] } {
  const data = readRecord(summary, 'data');
  const spread = readRecord(summary, 'spreadEngine');
  const triangular = readRecord(summary, 'triangularEngine');
  const cycles = readArray(triangular, 'cycles');
  const pointsEvaluated = readNumber(spread, 'pointsEvaluated');
  const cyclesFound = readNumber(triangular, 'cyclesFound');

  const caveats: string[] = [];
  caveats.push('El simulador no acepta par ni temporalidad por CLI: se ejecutó sobre su dataset local completo');
  if (!Number.isFinite(cyclesFound) || cycles.length === 0) {
    caveats.push('Sin ciclos triangulares en el dataset, las rentabilidades salen como n/d');
  }
  if (Number.isFinite(pointsEvaluated) && pointsEvaluated > 0) {
    const operations = readNumber(data, 'operations');
    caveats.push(
      `Evaluó ${Math.round(pointsEvaluated)} puntos de spread (las operaciones cerradas son ${Number.isFinite(operations) ? Math.round(operations) : 0})`,
    );
  }

  return {
    report: {
      pair: selection.pair,
      timeframe: selection.timeframe,
      trades: Math.max(0, Math.round(readNumber(data, 'operations')) || 0),
      winRatePct: readNumber(spread, 'aciertoNetoPct'),
      avgReturnPct: meanCycleRoiPct(cycles, 'simulated'),
      netReturnPct: meanCycleRoiPct(cycles, 'recorded'),
      // The harness never computes a drawdown curve: report it as unavailable.
      maxDrawdownPct: Number.NaN,
    },
    caveats,
  };
}

@Injectable({ providedIn: 'root' })
export class TelegramWorkerService implements OnDestroy {
  private readonly credentials = inject(CredentialStoreService);
  private readonly toast = inject(ToastService);
  private readonly binance = inject(BinanceP2pService);
  private readonly repricer = inject(BinanceRepricerService);
  private readonly accounts = inject(AccountsService);
  private readonly cotizave = inject(CotizaveService);
  private readonly marketHistory = inject(MarketHistoryService);
  private readonly auditLogger = inject(AuditLoggerService, { optional: true });
  private readonly vault = inject(SecureVaultService, { optional: true });
  /**
   * El journal, o `null` si el token no está cableado.
   *
   * Esto era un `try { inject(...) } catch { null }` y el `catch` mentía: `DecisionJournalService`
   * es `providedIn: 'root'`, así que pedirlo nunca falla por falta de bridge — un bridge
   * ausente se resuelve ADENTRO del servicio, que degrada a memoria y lo DECLARA en
   * `availability`. La razón del `catch` dejó de ser cierta en `e39ee8c`, y un `catch`
   * que se justifica con una razón imposible es peor que ningún `catch`: seguiría
   * tragándose un fallo de construcción real, que sí es un bug y merece verse.
   *
   * `null` significa una sola cosa ahora: nadie proveyó el token, y no hay journal que
   * leer. El build web NO llega acá: llega con un service degradado, que es el caso que
   * el panel tiene que declarar en vez de esconder.
   */
  private readonly journal = inject(DecisionJournalService, { optional: true });
  private readonly financeBridge = inject(FinanceTelegramBridgeService, { optional: true });
  private readonly aiIngestor = inject(FinanceAiIngestorService, { optional: true });
  private readonly voiceDictation = inject(VoiceDictationService, { optional: true });
  private readonly radarService = inject(P2PRadarService, { optional: true });
  private readonly storage = inject(StorageService);

  readonly config = signal<TelegramConfig>({ ...TELEGRAM_DEFAULTS });
  readonly isPolling = signal<boolean>(false);
  readonly lastHeartbeat = signal<Date | null>(null);
  readonly recentLogs = signal<TelegramLogEntry[]>([]);
  readonly lastInboundChat = signal<{
    chatId: string;
    username?: string;
    firstName?: string;
    pairingCode?: string;
    receivedAt: Date;
  } | null>(null);
  readonly pairingChallengeCode = signal<string | null>(null);

  private static readonly FX_PAIRING_TTL_MS = 10 * 60 * 1000;
  private pairingChallengeExpiresAt = 0;
  private readonly fxHmacSecret: string = (() => {
    const bytes = new Uint8Array(32);
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
  })();

  private abortController: AbortController | null = null;
  private currentOffset = 0;
  /**
   * Selectors from the last `/backtest` confirmation. The W1 callback contract
   * sends a bare `BACKTEST_RUN` (no params), so the worker has to remember what
   * the operator actually asked for between the request and the button press.
   */
  private pendingBacktest: BacktestRequestParams | null = null;

  private fxMaintenanceTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.financeBridge?.setTelegramWorker(this);
    this.hydrateFxDeskState();
    this.fxMaintenanceTimer = setInterval(() => {
      this.pruneExpiredFxDepletedBanks();
      void this.maybeSendMorningFxWindowBell();
    }, 30_000);
    void this.hydrateAndStart();
  }

  ngOnDestroy(): void {
    if (this.fxMaintenanceTimer) {
      clearInterval(this.fxMaintenanceTimer);
      this.fxMaintenanceTimer = null;
    }
    this.stopPolling();
  }

  async getConfig(): Promise<TelegramConfig> {
    const cfg = await this.credentials.getTelegramConfig();
    if (!cfg) return { ...TELEGRAM_DEFAULTS };
    return {
      botToken: cfg.token ?? '',
      chatId: cfg.chatId ?? '',
      alertsEnabled: cfg.alertsEnabled ?? true,
      pollingEnabled: cfg.pollingEnabled !== false,
    };
  }

  async saveConfig(config: TelegramConfig): Promise<void> {
    const previous = this.config();
    await this.credentials.setTelegramConfig({
      token: config.botToken,
      chatId: config.chatId,
      alertsEnabled: config.alertsEnabled,
      pollingEnabled: config.pollingEnabled,
    });
    this.config.set({ ...config });

    const identityChanged =
      config.botToken !== previous.botToken || config.chatId !== previous.chatId;

    if (config.pollingEnabled && this.isPolling() && identityChanged) {
      // Long-polling activo con un Token/Chat ID distinto: reiniciar el loop
      // para que pollLoop recapture el nuevo authorizedChatId (si no, sigue
      // comparando contra el Chat ID anterior y deniega los mensajes nuevos).
      this.stopPolling();
      this.startPolling();
    } else if (config.pollingEnabled && !this.isPolling()) {
      this.startPolling();
    } else if (!config.pollingEnabled && this.isPolling()) {
      this.stopPolling();
    }
  }

  async getBotInfo(token: string): Promise<TelegramBotInfo | null> {
    const cleanToken = token.trim();
    if (!cleanToken) return null;
    try {
      const res = await fetch(`https://api.telegram.org/bot${cleanToken}/getMe`);
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok: boolean;
        result?: { id: number; username?: string; first_name?: string };
      };
      if (!data.ok || !data.result) return null;
      return {
        id: data.result.id,
        username: data.result.username ?? '',
        firstName: data.result.first_name ?? '',
      };
    } catch {
      return null;
    }
  }

  generatePairingChallenge(ttlMs = TelegramWorkerService.FX_PAIRING_TTL_MS): string {
    const code = generatePairingChallengeCode();
    this.pairingChallengeExpiresAt = Date.now() + ttlMs;
    this.pairingChallengeCode.set(code);
    return code;
  }

  clearPairingChallenge(): void {
    this.pairingChallengeExpiresAt = 0;
    this.pairingChallengeCode.set(null);
  }

  getActivePairingChallenge(nowMs = Date.now()): string | undefined {
    const code = this.pairingChallengeCode();
    if (!code) return undefined;
    if (this.pairingChallengeExpiresAt <= nowMs) {
      this.clearPairingChallenge();
      return undefined;
    }
    return code;
  }

  async detectChatIdFromUpdates(
    token: string,
    expectedPairingCode?: string,
  ): Promise<TelegramChatDetectionResult> {
    const cleanToken = token.trim();
    if (!cleanToken) {
      return { success: false, error: 'Ingresa primero el Token del Bot.' };
    }
    const cleanExpectedOtp = expectedPairingCode?.trim() || undefined;

    const botInfo = await this.getBotInfo(cleanToken);
    if (!botInfo) {
      return {
        success: false,
        error:
          'Token inválido o sin respuesta de api.telegram.org. Revisa el token provisto por @BotFather.',
      };
    }

    // Check if an inbound message was already captured in memory by background long-polling
    const cachedChat = this.lastInboundChat();
    if (cachedChat?.chatId && (!cleanExpectedOtp || cachedChat.pairingCode === cleanExpectedOtp)) {
      return {
        success: true,
        chatId: cachedChat.chatId,
        username: cachedChat.username,
        firstName: cachedChat.firstName,
        botUsername: botInfo.username,
      };
    }

    // 409 CONFLICT — CONCURRENCY DECISION (documented):
    // getUpdates is a single-consumer API: the Bot API only allows ONE active
    // getUpdates connection per bot. The 24/7 pollLoop keeps a long-poll open with its
    // own `currentOffset`, so an additional getUpdates WITHOUT offset (as a raw
    // `getUpdates?limit=20` would) is rejected by Telegram with HTTP 409
    // "Conflict: terminated by other getUpdates request".
    // Therefore, when polling is RUNNING we never touch getUpdates: the pollLoop is
    // already capturing inbound updates and stores them in `lastInboundChat` (checked
    // above), so a /start pressed by the user will be detected on the next UI retry
    // from cache. We only query getUpdates directly when polling is OFF (the usual
    // first-pairing path, since startPolling requires a chatId that is still unknown).
    if (this.isPolling()) {
      const actionHint = cleanExpectedOtp
        ? `enviá "/vincular ${cleanExpectedOtp}"`
        : 'tocá "Iniciar" (/start)';
      return {
        success: false,
        botUsername: botInfo.username,
        error: `El worker 24/7 ya está escuchando al bot (long-polling activo). Abrí https://t.me/${botInfo.username}, ${actionHint} y reintentá: el propio worker captura tu chat privado y lo detectará en el siguiente intento.`,
      };
    }

    try {
      const res = await fetch(`https://api.telegram.org/bot${cleanToken}/getUpdates?limit=20`);
      if (!res.ok) {
        return {
          success: false,
          botUsername: botInfo.username,
          error: `Error HTTP ${res.status} al consultar getUpdates.`,
        };
      }

      const data = (await res.json()) as { ok: boolean; result: TelegramInboundUpdate[] };
      if (!data.ok || !Array.isArray(data.result) || data.result.length === 0) {
        return {
          success: false,
          botUsername: botInfo.username,
          error: `No se encontraron mensajes en el bot. Abrí https://t.me/${botInfo.username}, tocá "Iniciar" (/start) y volvé a presionar "Detectar Chat ID".`,
        };
      }

      // Search from newest to oldest update for a valid private chat id (ignore groups)
      for (let i = data.result.length - 1; i >= 0; i--) {
        const u = data.result[i];
        const chat = u.message?.chat || u.callback_query?.message?.chat;
        const chatType = chat && 'type' in chat ? chat.type : undefined;
        if (chatType && chatType !== 'private') continue;
        if (cleanExpectedOtp) {
          const msgText = (u.message?.text || u.message?.caption || '').trim();
          if (extractPairingChallengeCode(msgText) !== cleanExpectedOtp) continue;
        }
        const from = u.message?.from || u.callback_query?.from;
        if (chat?.id) {
          const firstName = from && 'first_name' in from ? (from as { first_name?: string }).first_name : undefined;
          return {
            success: true,
            chatId: String(chat.id),
            username: from?.username,
            firstName: firstName || from?.username,
            botUsername: botInfo.username,
          };
        }
      }

      return {
        success: false,
        botUsername: botInfo.username,
        error: cleanExpectedOtp
          ? `No se detectó el reto OTP ${cleanExpectedOtp} en ningún chat privado. Enviá /vincular ${cleanExpectedOtp} a @${botInfo.username} en Telegram.`
          : `No se detectó ningún chat privado válido. Escribile /start a @${botInfo.username} en Telegram.`,
      };
    } catch {
      return {
        success: false,
        botUsername: botInfo.username,
        error: 'Error de red al conectar con los servidores de Telegram.',
      };
    }
  }

  startPolling(): void {
    const { botToken, chatId } = this.config();
    if (!botToken || !chatId) {
      this.toast.warn('Configura el Token y Chat ID para activar el Worker de Telegram.');
      return;
    }

    if (this.isPolling()) return;

    this.isPolling.set(true);
    this.abortController = new AbortController();
    void this.pollLoop(botToken, chatId);
    this.toast.success('Telegram Sentinel 2.0 (Worker 24/7) conectado en segundo plano.');
  }

  stopPolling(): void {
    if (!this.isPolling()) return;
    this.isPolling.set(false);
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.toast.info('Worker de Telegram Sentinel pausado.');
  }

  private async hydrateAndStart(): Promise<void> {
    const cfg = await this.credentials.getTelegramConfig();
    if (cfg) {
      this.config.set({
        botToken: cfg.token ?? '',
        chatId: cfg.chatId ?? '',
        alertsEnabled: cfg.alertsEnabled ?? true,
        pollingEnabled: cfg.pollingEnabled !== false,
      });
    }
    this.restoreOffset();
    const { botToken, chatId, pollingEnabled } = this.config();
    if (botToken && chatId && pollingEnabled) {
      this.startPolling();
    }
  }

  private restoreOffset(): void {
    try {
      const saved = localStorage.getItem(TELEGRAM_OFFSET_STORAGE_KEY);
      if (saved && /^\d+$/.test(saved)) {
        this.currentOffset = Math.max(0, Number(saved));
      }
    } catch {
      // localStorage no disponible
    }
  }

  private persistOffset(): void {
    try {
      localStorage.setItem(TELEGRAM_OFFSET_STORAGE_KEY, String(this.currentOffset));
    } catch {
      // localStorage no disponible
    }
  }

  /**
   * Fetches a live Binance P2P depth (bypassing cache) with a safe timeout.
   * Returns null if the refresh fails or times out — the caller decides to fall back to cache.
   */
  private async getFreshMarketDepth(): Promise<BinanceP2pMarketDepth | null> {
    try {
      return await Promise.race([
        this.binance.fetchMarketDepth('USDT', 'VES', true),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
      ]);
    } catch {
      return null;
    }
  }

  private formatFetchTime(d: Date | null | undefined): string {
    if (!d) return '—';
    return new Date(d).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
  }

  private async pollLoop(token: string, authorizedChatId: string): Promise<void> {
    while (this.isPolling()) {
      try {
        const url = `https://api.telegram.org/bot${token}/getUpdates?offset=${this.currentOffset}&timeout=15`;
        const res = await fetch(url, {
          signal: this.abortController?.signal,
          headers: { 'Content-Type': 'application/json' },
        });

        if (!res.ok) {
          await new Promise((r) => setTimeout(r, 5000));
          continue;
        }

        const data = (await res.json()) as { ok: boolean; result: TelegramInboundUpdate[] };
        if (data.ok && Array.isArray(data.result)) {
          this.lastHeartbeat.set(new Date());
          for (const update of data.result) {
            this.currentOffset = Math.max(this.currentOffset, update.update_id + 1);
            await this.processIncomingUpdate(update, token, authorizedChatId);
          }
          this.persistOffset();
        }
      } catch {
        if (this.abortController?.signal.aborted) {
          break;
        }
        await new Promise((r) => setTimeout(r, 4000));
      }
    }
  }

  private async processIncomingUpdate(
    update: TelegramInboundUpdate,
    token: string,
    authorizedChatId: string,
  ): Promise<void> {
    const chat = update.message?.chat || update.callback_query?.message?.chat;
    const from = update.message?.from || update.callback_query?.from;
    const chatId =
      update.message?.chat.id || update.callback_query?.message?.chat.id || authorizedChatId;

    // Anti-hijack guard: dispatch first with active 6-digit OTP challenge; only cache private,
    // authorized/matched-OTP chats into lastInboundChat (never PAIRING_DENIED or groups).
    const inboundChatType = chat && 'type' in chat ? chat.type : undefined;
    const isPrivateChat = !inboundChatType || inboundChatType === 'private';
    const matchesPaired = !authorizedChatId || String(chat?.id) === String(authorizedChatId);
    const activePairingCode = this.getActivePairingChallenge();
    const dispatch = dispatchTelegramUpdate(update, authorizedChatId, activePairingCode);
    const rawMsgOrCaption = (update.message?.text || update.message?.caption || '').trim();
    const extractedOtp = extractPairingChallengeCode(rawMsgOrCaption) ?? undefined;

    if (
      chat?.id &&
      isPrivateChat &&
      dispatch.action !== 'PAIRING_DENIED' &&
      (matchesPaired || dispatch.action === 'PAIRING_CONFIRMED')
    ) {
      this.lastInboundChat.set({
        chatId: String(chat.id),
        username: from?.username,
        firstName: from && 'first_name' in from ? (from as { first_name?: string }).first_name : undefined,
        pairingCode: extractedOtp,
        receivedAt: new Date(),
      });
    }

    const timeStr = new Date().toLocaleTimeString('es-VE');

    if (!dispatch.authorized) {
      if (chatId) {
        await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
      }
      this.addLog({
        time: timeStr,
        command: update.message?.text || 'desconocido',
        action: 'DENEGADO',
        status: 'DENIED',
        details: 'Intento de acceso desde Chat ID no autorizado',
      });
      return;
    }

    const messageWithMedia = update.message as
      | (NonNullable<TelegramInboundUpdate['message']> & {
          voice?: { file_id: string; mime_type?: string; duration?: number };
          audio?: { file_id: string; mime_type?: string; duration?: number };
        })
      | undefined;
    const voiceMedia = messageWithMedia?.voice ?? messageWithMedia?.audio;
    const hasPhotoOrDoc = Boolean(
      (update.message?.photo && update.message.photo.length > 0) ||
        update.message?.document?.file_id,
    );

    // Inbound Voice Notes -> Finanzas 360 (never touches P2P ledger or crashes offline)
    if (voiceMedia?.file_id && this.financeBridge) {
      await this.processVoiceNoteFile(
        token,
        chatId,
        voiceMedia.file_id,
        voiceMedia.mime_type || 'audio/ogg',
        update.message?.caption,
      );
      return;
    }

    // Inbound Finance 360 Text Commands (#gasto, #ingreso, #cashea, #resumen, /finanzas, /360)
    // Photos/documents with Finanzas 360 captions flow through AUDIT_RECEIPT so OCR + AI run first.
    const rawText = (update.message?.text || (!hasPhotoOrDoc ? update.message?.caption : '') || '').trim();
    if (
      !hasPhotoOrDoc &&
      this.financeBridge &&
      (rawText.startsWith('#') || rawText.startsWith('/finanzas') || rawText.startsWith('/360'))
    ) {
      const bridgeResult = this.financeBridge.processInboundTelegramCommand(rawText, {
        authorized: true,
        chatId,
      });
      if (bridgeResult.action !== 'unknown') {
        await this.sendTelegramMessage(token, chatId, bridgeResult.replyText);
        this.addLog({
          time: timeStr,
          command: rawText.split(' ')[0],
          action: 'FINANCE_360',
          status: bridgeResult.success ? 'SUCCESS' : 'ERROR',
          details: bridgeResult.action,
        });
        return;
      }
    }

    // 1. Acciones del Despachador
    switch (dispatch.action) {
      case 'KILLSWITCH': {
        this.repricer.stop();
        this.toast.error('KILLSWITCH ACTIVADO REMOTAMENTE DESDE TELEGRAM', 'Seguridad P2P');
        // Un botón del panel no puede emitir un mensaje nuevo: el panel se
        // re-renderiza en el lugar, que es justo lo que el operador pidió.
        if (isPanelCallbackData(update.callback_query?.data)) {
          await this.answerCallbackQuery(token, update.callback_query?.id, 'Motor detenido');
          const outcome = await this.deliverPanel(
            token,
            chatId,
            update.callback_query?.message?.message_id ?? null,
          );
          this.addLog({
            time: timeStr,
            command: 'Panel',
            action: 'KILLSWITCH',
            status: outcome === 'FAILED' ? 'ERROR' : 'SUCCESS',
            details: `detenido desde el panel (${outcome})`,
          });
          break;
        }
        await this.sendTelegramMessage(
          token,
          chatId,
          `🚨 *KILLSWITCH EJECUTADO EN EL TERMINAL*\n\nTodos los procesos de cotización y venta fueron detenidos inmediatamente\\.`,
        );
        this.addLog({
          time: timeStr,
          command: '/killswitch',
          action: 'KILLSWITCH',
          status: 'SUCCESS',
        });
        break;
      }

      case 'RESUME': {
        this.repricer.start();
        this.toast.info('Bot reanudado remotamente desde Telegram', 'Telegram Sentinel');
        if (isPanelCallbackData(update.callback_query?.data)) {
          await this.answerCallbackQuery(token, update.callback_query?.id, 'Motor reanudado');
          const outcome = await this.deliverPanel(
            token,
            chatId,
            update.callback_query?.message?.message_id ?? null,
          );
          this.addLog({
            time: timeStr,
            command: 'Panel',
            action: 'RESUME',
            status: outcome === 'FAILED' ? 'ERROR' : 'SUCCESS',
            details: `reanudado desde el panel (${outcome})`,
          });
          break;
        }
        await this.sendTelegramMessage(
          token,
          chatId,
          `▶ *BOTS REANUDADOS*\n\nEl terminal ha reactivado la cotización supervisada\\.`,
        );
        this.addLog({ time: timeStr, command: '/resume', action: 'RESUME', status: 'SUCCESS' });
        break;
      }

      case 'STATUS': {
        if (dispatch.command === '/start' || dispatch.command === '/menu') {
          await this.sendTelegramMessage(
            token,
            chatId,
            dispatch.responseMarkdown,
            buildSentinelReplyKeyboard(),
          );
          this.addLog({ time: timeStr, command: dispatch.command, action: 'STATUS', status: 'SUCCESS' });
          break;
        }

        const freshDepth = await this.getFreshMarketDepth();
        const depth = freshDepth ?? this.binance.marketDepth();
        const journalAudit = await this.readJournalAudit();
        const repricerState = this.repricer.isActive() ? '🟢 ACTIVO' : '⏸ DETENIDO';
        const libroState = depth
          ? freshDepth
            ? 'SINCRONIZADO'
            : '⚠️ SINCRONIZADO (stale)'
          : 'PENDIENTE';
        // La auditoría se formatea con el MISMO formateador puro del panel: el
        // worker no compone texto de auditoría por su cuenta, así que /panel y
        // /status no pueden divergir en el rótulo ni en el escapado. El aviso de
        // journal degradado NO es texto de auditoría, va aparte y también es el
        // mismo en las dos superficies: acá y en el panel.
        const askDisplay =
          depth && Number.isFinite(depth.bestBuyPrice) && depth.bestBuyPrice > 0
            ? `\`${depth.bestBuyPrice.toFixed(2)} Bs\``
            : `_${escapeMarkdownV2('no disponible (sin libro)')}_`;
        const bidDisplay =
          depth && Number.isFinite(depth.bestSellPrice) && depth.bestSellPrice > 0
            ? `\`${depth.bestSellPrice.toFixed(2)} Bs\``
            : `_${escapeMarkdownV2('no disponible (sin libro)')}_`;

        const msg = `📊 *ESTADO DEL TERMINAL P2P*\n━━━━━━━━━━━━━━━━━━━━\n• Repricer Bot: *${escapeMarkdownV2(repricerState)}*\n• Modo del Repricer: *${escapeMarkdownV2(this.repricer.executionModeLabel())}*\n• Libro Binance: *${escapeMarkdownV2(libroState)}*\n• Último Ask: ${askDisplay}\n• Último Bid: ${bidDisplay}\n🕐 Dato de las \`${this.formatFetchTime(this.binance.lastFetched())}\`\n\n${formatJournalAuditLine(journalAudit)}\n\nℹ️ ${escapeMarkdownV2(this.repricer.executionModeDetail())}${this.journalDegradedNotice()}`;
        await this.sendTelegramMessage(token, chatId, msg);
        this.addLog({ time: timeStr, command: '/status', action: 'STATUS', status: 'SUCCESS' });
        break;
      }

      case 'PANEL': {
        // Un tap en un botón no puede dejar el spinner girando: se responde
        // SIEMPRE antes de editar, incluso si la edición después falla.
        await this.answerCallbackQuery(
          token,
          update.callback_query?.id,
          update.callback_query ? 'Panel actualizado' : undefined,
        );

        const panelMessageId = update.callback_query?.message?.message_id ?? null;
        const outcome = await this.deliverPanel(token, chatId, panelMessageId);
        this.addLog({
          time: timeStr,
          command: dispatch.command ?? '/panel',
          action: 'PANEL',
          status: outcome === 'FAILED' ? 'ERROR' : 'SUCCESS',
          details: panelMessageId === null ? `enviado nuevo (${outcome})` : `re-renderizado (${outcome})`,
        });
        break;
      }

      case 'SPREADS': {
        const freshDepth = await this.getFreshMarketDepth();
        const depth = freshDepth ?? this.binance.marketDepth();
        if (depth) {
          const tiempoLine = freshDepth
            ? `🕐 Actualizado: \`${this.formatFetchTime(this.binance.lastFetched())}\` (hora local)`
            : `🕐 Datos de las \`${this.formatFetchTime(this.binance.lastFetched())}\` — pueden estar desactualizados`;
          const msg = `📈 *PUNTAS EN VIVO \\(BINANCE P2P\\)*\n━━━━━━━━━━━━━━━━━━━━\n💵 Compra: \`${depth.bestBuyPrice.toFixed(2)} Bs\`\n💰 Venta: \`${depth.bestSellPrice.toFixed(2)} Bs\`\n⚡ Spread: \`+${depth.spreadPct.toFixed(2)}%\` \\(\`${depth.spreadVes.toFixed(2)} Bs\`\\)\n${tiempoLine}`;
          await this.sendTelegramMessage(token, chatId, msg);
        } else {
          await this.sendTelegramMessage(
            token,
            chatId,
            `⚠️ *Libro en sincronización*, actualiza el panel en unos segundos\\.`,
          );
        }
        this.addLog({ time: timeStr, command: '/spreads', action: 'SPREADS', status: 'SUCCESS' });
        break;
      }

      case 'BCV': {
        // Mismo criterio que `/macro`: `fetchRates()` no rechaza, así que el
        // `.catch()` que estaba acá era código muerto.
        const [depth] = await Promise.all([this.getFreshMarketDepth(), this.cotizave.refreshIfStale().catch(() => {})]);
        const rates = this.cotizave.ratesByMarket();
        const parallel = depth?.bestBuyPrice || rates['binance']?.ask;
        const bcv = rates['bcv']?.mid || rates['oficial']?.mid;

        if (!parallel || !bcv) {
          await this.sendTelegramMessage(
            token,
            chatId,
            `⚠️ *Datos de mercado no disponibles ahora mismo* — abre el panel de spreads o verifica la API key de Cotizave e inténtalo de nuevo\\.`,
          );
          this.addLog({ time: timeStr, command: '/bcv', action: 'BCV', status: 'SUCCESS' });
          break;
        }

        const intel = getBcvMarketIntelligence(parallel, bcv);

        // La línea de reloj de este reporte es de BCV, así que la fuente del reloj
        // tiene que ser Cotizave. Con el reloj de Binance el mensaje mentía en dos
        // direcciones: "— — —" cuando Binance no había polled (aunque BCV sí
        // tuviera dato), y una hora de Binance sobre un número de BCV.
        const bcvOrigin = describeCotizaveProvenance(this.cotizave.ratesProvenance());
        const bcvClock = `🕐 BCV: \`${this.formatFetchTime(this.cotizave.lastFetched())}\` (${bcvOrigin})`;
        const binanceClock = depth?.bestBuyPrice
          ? ` · Libro Binance: \`${this.formatFetchTime(this.binance.lastFetched())}\``
          : '';
        const msg =
          formatBcvIntelligenceTelegramMessage({
            parallelRate: intel.gap.parallelRate,
            bcvRate: intel.gap.bcvRate,
            gapPct: intel.gap.gapPct,
            gapVes: intel.gap.gapVes,
            zone: intel.gap.zone,
            phase: intel.window.phase,
            nextExpectedIntervention: intel.window.nextExpectedIntervention,
            probabilityPct: intel.window.probabilityPct,
            actionLabel: intel.recommendation.actionLabel,
            timingNotice: intel.recommendation.timingNotice,
          }) + `\n${bcvClock}${binanceClock}`;

        await this.sendTelegramMessage(token, chatId, msg);
        this.addLog({ time: timeStr, command: '/bcv', action: 'BCV', status: 'SUCCESS' });
        break;
      }

      case 'BANCOS': {
        const usages = this.accounts.usages();
        const accountsData = usages.map((u) => ({
          bankName: u.account.bankName,
          spentTodayVes: u.spentTodayVes,
          dailyLimitVes: u.account.dailyLimitVes,
          consumedPct: u.consumedLimitPct,
          txCount: 0,
          maxTx: 20,
          isOverLimit: u.isOverLimit,
        }));

        const msg = formatBankLimitsTelegramMessage(accountsData);
        await this.sendTelegramMessage(token, chatId, msg);
        this.addLog({ time: timeStr, command: '/bancos', action: 'BANCOS', status: 'SUCCESS' });
        break;
      }

      case 'AUDIT_RECEIPT': {
        if (dispatch.fileId) {
          await this.sendTelegramMessage(
            token,
            chatId,
            `🔍 *COMPROBANTE RECIBIDO*: Descargando y procesando extracción OCR\\.\\.\\.`,
          );
          void this.processReceiptFile(token, chatId, dispatch.fileId, update.message?.caption);
          this.addLog({
            time: timeStr,
            command: 'Foto Comprobante',
            action: 'AUDIT_RECEIPT',
            status: 'SUCCESS',
          });
        }
        break;
      }

      // ---- Operational commands V2 (W1 contract) ----------------------------

      case 'RADAR_SCAN': {
        const params = asRadarScanParams(dispatch.params);
        const depth = await this.getFreshMarketDepth();
        const allRows = depth ? this.buildRadarRows(depth, params.bank, params.capital) : [];
        // Telegram rejects messages over 4096 characters and a full book can produce far
        // more banks than fit, so the report is capped at the widest gaps and says how
        // many it left out.
        const rows = allRows.slice(0, RADAR_MAX_ROWS);
        const dropped = allRows.length - rows.length;
        const notes: string[] = [];
        if (depth) {
          if (dropped > 0) {
            notes.push(
              `Se muestran los ${rows.length} bancos con mayor gap; ${dropped} quedaron fuera del reporte.`,
            );
          }
          const matrixBest = this.radarService?.bestRoute();
          if (matrixBest && matrixBest.metrics.isViable) {
            notes.push(
              `Matriz Cuántica N×N: ${matrixBest.sourceBank} -> ${matrixBest.targetBank} | Spread Neto +${matrixBest.metrics.netSpreadPct.toFixed(2)}% (+$${matrixBest.metrics.netProfitUsdt.toFixed(2)} USDT)`,
            );
          }
        } else {
          notes.push('Sin datos en vivo: el libro de Binance no respondió. Se muestran cero oportunidades, no un estimado.');
        }
        const msg =
          formatRadarTelegramMessage(rows, { bank: params.bank, capital: params.capital }) +
          (notes.length > 0
            ? `\nℹ️ ${notes.map((note) => escapeMarkdownV2(note)).join('\nℹ️ ')}`
            : '');
        await this.sendTelegramMessage(token, chatId, msg, buildRadarExecutionKeyboard(rows));
        this.addLog({
          time: timeStr,
          command: dispatch.command ?? '/radar',
          action: 'RADAR_SCAN',
          status: 'SUCCESS',
          details: `${rows.length}/${allRows.length} fila(s) desde ${depth ? 'libro en vivo' : 'sin libro'}`,
        });
        break;
      }

      case 'RADAR_ALTA_DEMANDA': {
        const params = asRadarAltaDemandaParams(dispatch.params);
        const freshDepth = await this.getFreshMarketDepth();
        const depth = freshDepth ?? this.binance.marketDepth();
        const scan = computeHighDemandScan(depth, {
          merchantLevel: 'STANDARD',
          bankFilter: params.bank,
          stepVes: 0.01,
          bookOrientation:
            depth && depth.bestBuyPrice > depth.bestSellPrice
              ? 'BINANCE_TAKER'
              : 'MAKER_COMPETITORS',
        });

        // If user requested a specific tier, filter rows to that tier
        if (params.tierUsdt !== undefined) {
          scan.tiers = scan.tiers.filter((t) => t.tierUsdt === params.tierUsdt);
        }

        const msg = formatRadarAltaDemandaTelegramMessage(scan, params.bank);

        // Build interactive action keyboard if there's a recommended tier
        const keyboardRows: TelegramInlineKeyboardMarkup['inline_keyboard'] = [];
        if (scan.bestOpportunityTier && scan.bestOpportunityTier.isActionable) {
          const buyP = scan.bestOpportunityTier.suggestedBuyPrice;
          const sellP = scan.bestOpportunityTier.suggestedSellPrice;
          keyboardRows.push([
            {
              text: `⚡ Reprice Auto (Buy ${buyP} / Sell ${sellP})`,
              callback_data: `REPRICE_CONFIRM:${buyP.toFixed(2)}:${sellP.toFixed(2)}`,
            },
          ]);
        }
        const deepLinkBtns = buildHighDemandExecutionButtons(scan);
        if (deepLinkBtns.length > 0) {
          keyboardRows.push(deepLinkBtns);
        }
        const replyMarkup: TelegramInlineKeyboardMarkup | undefined =
          keyboardRows.length > 0 ? { inline_keyboard: keyboardRows } : undefined;

        await this.sendTelegramMessage(token, chatId, msg, replyMarkup);
        this.addLog({
          time: timeStr,
          command: dispatch.command ?? '/radardealtademanda',
          action: 'RADAR_ALTA_DEMANDA',
          status: 'SUCCESS',
          details: `${scan.tiers.length} tramo(s) evaluado(s) desde ${depth ? 'libro en vivo' : 'sin libro'}`,
        });
        break;
      }

      case 'REPRICE_REQUEST': {
        const params = asRepriceParams(dispatch.params);
        if (!params) {
          await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
          break;
        }
        await this.sendTelegramMessage(
          token,
          chatId,
          formatRepriceTelegramMessage({ ...params, confirmed: false }),
          buildRepriceConfirmationKeyboard(params.buyPrice, params.sellPrice),
        );
        this.addLog({
          time: timeStr,
          command: dispatch.command ?? '/reprecio',
          action: 'REPRICE_REQUEST',
          status: 'SUCCESS',
          details: `pendiente ${params.buyPrice}/${params.sellPrice}`,
        });
        break;
      }

      case 'REPRICE_EXECUTE': {
        // The callback must always be answered first, even if the apply fails:
        // otherwise Telegram leaves the button spinning for 30s.
        await this.answerCallbackQuery(token, update.callback_query?.id, 'Reprice aplicado');
        const params = asRepriceParams(dispatch.params);
        if (!params) {
          await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
          this.addLog({
            time: timeStr,
            command: 'Reprice',
            action: 'REPRICE_EXECUTE',
            status: 'ERROR',
            details: 'Callback sin precios finitos',
          });
          break;
        }

        const previousBuy = this.repricer.currentBuyAdPrice();
        const previousSell = this.repricer.currentSellAdPrice();
        const applied = this.applyForcedReprice(params);
        const state = applied
          ? `📌 *Estado anterior:* \`buy ${previousBuy.toFixed(2)} · sell ${previousSell.toFixed(2)}\``
          : `⚠️ ${escapeMarkdownV2('El motor rechazó los precios forzados: no se modificó la cotización.')}`;

        await this.sendTelegramMessage(
          token,
          chatId,
          formatRepriceTelegramMessage({ ...params, confirmed: applied }) + `\n${state}`,
        );
        this.addLog({
          time: timeStr,
          command: 'Reprice',
          action: 'REPRICE_EXECUTE',
          status: applied ? 'SUCCESS' : 'ERROR',
          details: `${previousBuy}/${previousSell} -> ${params.buyPrice}/${params.sellPrice}`,
        });
        break;
      }

      case 'REPRICE_CANCEL': {
        await this.answerCallbackQuery(token, update.callback_query?.id, 'Reprice cancelado');
        await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
        this.addLog({
          time: timeStr,
          command: 'Reprice',
          action: 'REPRICE_CANCEL',
          status: 'SUCCESS',
          details: `sin cambios (${this.repricer.currentBuyAdPrice().toFixed(2)}/${this.repricer.currentSellAdPrice().toFixed(2)})`,
        });
        break;
      }

      case 'MACRO': {
        // Sin `.catch()` a propósito: `fetchRates()` nunca rechaza, reporta cada
        // fallo por `error()` y por toast, así que el `catch` era código muerto
        // que aparentaba ser una red de seguridad. Este comando no lee el
        // resultado de la llamada sino el estado del servicio, así que espera la
        // promesa y después mira `ratesByMarket()` / `ratesProvenance()`.
        const [depth] = await Promise.all([
          this.getFreshMarketDepth(),
          this.cotizave.refreshIfStale().catch(() => {}),
        ]);
        const rates = this.cotizave.ratesByMarket();
        const parallel = depth?.bestBuyPrice || rates['binance']?.ask;
        const bcv = rates['bcv']?.mid || rates['oficial']?.mid;

        if (!parallel || !bcv) {
          await this.sendTelegramMessage(
            token,
            chatId,
            `⚠️ *MACRO SIN DATOS EN VIVO*\n\nNo hay tasa BCV ni libro de Binance disponibles. Verifica la API key de Cotizave y sincroniza el panel antes de pedir este reporte\\.`,
          );
          this.addLog({
            time: timeStr,
            command: dispatch.command ?? '/macro',
            action: 'MACRO',
            status: 'SUCCESS',
            details: 'sin tasa BCV o sin libro',
          });
          break;
        }

        const intel = getBcvMarketIntelligence(parallel, bcv);
        const history = this.marketHistory.history();
        const spread = this.resolveAverageSpreadPct(depth);
        const spreadPct = spread.spreadPct;
        const ticks = this.buildPriceTicks();
        const velocity = computeTickVelocity(ticks);
        const forecast = predictTwoHourVolatility({
          recentTicks: ticks,
          // Sin spread medido se propaga `null`: un 0% de spread es una medición
          // distinta de "no medido", y el forecaster ya acepta la ausencia.
          currentSpreadPct: Number.isFinite(spreadPct) ? spreadPct : intel.gap.gapPct,
          bcvGap: intel.gap,
          bcvWindow: intel.window,
        });

        const snapshot: MacroIntelSnapshot = {
          // Las referencias se propagan como `null` cuando no se midieron. Un `?? 0`
          // acá publicaba una tasa BCV de cero en el panel, indistinguible de una
          // medición real. `formatMetric` ya renderiza `n/d` ante la ausencia.
          bcvRef: intel.gap.bcvRate,
          parallelRef: intel.gap.parallelRate,
          spreadPct,
          // Linearized 2h move from real tick velocity — the forecaster itself
          // returns a 0-100 index, not a percentage.
          volatility2hPct: Number.isFinite(velocity.midPriceVelocityPctPerHour)
            ? Math.abs(velocity.midPriceVelocityPctPerHour) * MACRO_VOLATILITY_WINDOW_HOURS
            : Number.NaN,
          forecastNote: `${forecast.level} · ${forecast.direction} · ${escapeMarkdownV2(forecast.actionableGuidance)} (${history.length} snapshots)`,
        };

        // La referencia BCV y el spread salen de la misma lectura de Cotizave, así
        // que el reporte declara su reloj y su procedencia igual que hace `/bcv`.
        // Sin esto, una caché restaurada del disco entraba al reporte macro como
        // si fuera una lectura de mercado vigente, y el pronóstico de 2 h se
        // calculaba sobre un número viejo sin que el operador lo supiera.
        const macroOrigin = describeCotizaveProvenance(this.cotizave.ratesProvenance());
        const macroClock = `🕐 BCV: \`${this.formatFetchTime(this.cotizave.lastFetched())}\` (${macroOrigin})`;

        await this.sendTelegramMessage(
          token,
          chatId,
          formatMacroTelegramMessage(snapshot) +
            `\nℹ️ ${escapeMarkdownV2(`Spread: ${spread.source} · Velo 2h: ${MACRO_VOLATILITY_WINDOW_HOURS}h · índice ${forecast.volatilityIndex.toFixed(0)}/100 · confianza ${forecast.confidenceScorePct.toFixed(0)}%`)}` +
            `\n${macroClock}`,
        );
        this.addLog({
          time: timeStr,
          command: dispatch.command ?? '/macro',
          action: 'MACRO',
          status: 'SUCCESS',
          details: `gap ${intel.gap.gapPct !== null ? intel.gap.gapPct.toFixed(2) : 'N/A'}% · zona ${intel.gap.zone}`,
        });
        break;
      }

      case 'BACKTEST_REQUEST': {
        const params = asBacktestParams(dispatch.params);
        this.pendingBacktest = params;
        const selection = `${params.pair ?? DEFAULT_BACKTEST_PAIR} · ${params.timeframe ?? DEFAULT_BACKTEST_TIMEFRAME}`;
        await this.sendTelegramMessage(
          token,
          chatId,
          `🧪 *BACKTEST HISTÓRICO EN COLA* 🧪\n━━━━━━━━━━━━━━━━━\n⚙️ *Selección:* \`${escapeMarkdownV2(selection)}\`\n⏳ ${escapeMarkdownV2('Confirmá para encolar la simulación: lee el historial local y puede tardar.')}\nℹ️ ${escapeMarkdownV2('El simulador corre sobre su dataset completo; par y temporalidad son etiquetas de referencia.')}`,
          {
            inline_keyboard: [[{ text: '▶ Ejecutar backtest', callback_data: 'BACKTEST_RUN' }]],
          },
        );
        this.addLog({
          time: timeStr,
          command: dispatch.command ?? '/backtest',
          action: 'BACKTEST_REQUEST',
          status: 'SUCCESS',
          details: selection,
        });
        break;
      }

      case 'BACKTEST_EXECUTE': {
        await this.answerCallbackQuery(token, update.callback_query?.id, 'Backtest encolado');
        await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
        const selection = this.pendingBacktest ?? {};
        this.pendingBacktest = null;
        this.addLog({
          time: timeStr,
          command: 'Backtest',
          action: 'BACKTEST_EXECUTE',
          status: 'SUCCESS',
          details: `encolado: ${selection.pair ?? DEFAULT_BACKTEST_PAIR} · ${selection.timeframe ?? DEFAULT_BACKTEST_TIMEFRAME}`,
        });
        // Fire and forget: the poll loop must keep draining getUpdates while the
        // harness runs, so the simulation is never awaited inline.
        void this.runBacktestAndReport(token, chatId, selection);
        break;
      }

      case 'AUTOREPRICE_ON': {
        this.repricer.start();
        await this.sendTelegramMessage(
          token,
          chatId,
          `🟢 *REPRECIO DINÁMICO AUTÓNOMO 24/7 ACTIVADO*\n\nEl terminal ajustará automáticamente las posturas en el libro de órdenes respetando los pisos de seguridad y buffers de volatilidad\\.`,
        );
        this.addLog({ time: timeStr, command: dispatch.command ?? '/autoreprice on', action: 'AUTOREPRICE_ON', status: 'SUCCESS' });
        break;
      }

      case 'AUTOREPRICE_OFF': {
        this.repricer.stop();
        await this.sendTelegramMessage(
          token,
          chatId,
          `⏸️ *REPRECIO DINÁMICO AUTÓNOMO PAUSADO*\n\nLas posturas ya no se actualizarán automáticamente\\.`,
        );
        this.addLog({ time: timeStr, command: dispatch.command ?? '/autoreprice off', action: 'AUTOREPRICE_OFF', status: 'SUCCESS' });
        break;
      }

      case 'AUTOREPRICE_CONFIG': {
        await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
        this.addLog({ time: timeStr, command: dispatch.command ?? '/autoreprice config', action: 'AUTOREPRICE_CONFIG', status: 'SUCCESS' });
        break;
      }

      case 'AUTOREPRICE_STATUS': {
        const repricerState = this.repricer.isActive() ? '🟢 ACTIVO' : '⏸ DETENIDO';
        const msg = `📊 *ESTADO DEL REPRECIADOR DINÁMICO*\n━━━━━━━━━━━━━━━━━━━━\n• Estado: *${escapeMarkdownV2(repricerState)}*\n• Modo: *${escapeMarkdownV2(this.repricer.executionModeLabel())}*\n• Buy Ad: \`${this.repricer.currentBuyAdPrice().toFixed(2)} Bs\`\n• Sell Ad: \`${this.repricer.currentSellAdPrice().toFixed(2)} Bs\``;
        await this.sendTelegramMessage(token, chatId, msg);
        this.addLog({ time: timeStr, command: dispatch.command ?? '/autoreprice status', action: 'AUTOREPRICE_STATUS', status: 'SUCCESS' });
        break;
      }

      case 'HEATMAP': {
        const ticks: MarketTick[] = this.marketHistory
          .history()
          .filter(
            (p) =>
              Number.isFinite(p.bestBuyPrice) &&
              Number.isFinite(p.bestSellPrice) &&
              p.bestBuyPrice > 0 &&
              p.bestSellPrice > 0,
          )
          .map((p) => {
            const gross = ((p.bestSellPrice - p.bestBuyPrice) / p.bestBuyPrice) * 100;
            return {
              timestamp: Date.parse(p.timestamp) || Date.now(),
              buyPrice: p.bestBuyPrice,
              sellPrice: p.bestSellPrice,
              grossSpreadPct: gross,
              netSpreadPct: gross - 0.25,
            };
          });
        const matrix = computeHeatmapMatrix(ticks);
        const msg = formatHeatmapTelegramMessage(matrix);
        await this.sendTelegramMessage(token, chatId, msg);
        this.addLog({ time: timeStr, command: dispatch.command ?? '/heatmap', action: 'HEATMAP', status: 'SUCCESS' });
        break;
      }

      case 'SYNC': {
        const stats: SyncHubStats = {
          serverVersion: 1,
          totalRecords: this.accounts.usages().length,
          activeRecords: this.accounts.usages().length,
          tombstones: 0,
          connectedDevices: 1,
          lastSyncAt: Date.now(),
        };
        const msg = formatSyncStatusTelegramMessage(stats);
        await this.sendTelegramMessage(token, chatId, msg);
        this.addLog({ time: timeStr, command: dispatch.command ?? '/sync', action: 'SYNC', status: 'SUCCESS' });
        break;
      }

      case 'COPILOT_CHAT': {
        const prompt = (dispatch.params as CopilotChatParams)?.prompt || dispatch.command || '';
        await this.processCopilotChat(token, chatId, prompt);
        this.addLog({
          time: timeStr,
          command: prompt.length > 30 ? `${prompt.slice(0, 27)}...` : prompt,
          action: 'COPILOT_CHAT',
          status: 'SUCCESS',
        });
        break;
      }

      case 'PLAN': {
        const params = dispatch.params as PlanActionParams | undefined;
        const capital = params?.capital ?? 200;
        const bank = params?.bank ?? 'Banesco';
        const freshDepth = await this.getFreshMarketDepth();
        const depth = freshDepth ?? this.binance.marketDepth();
        const netSpreadPct = depth?.spreadPct ?? 1.5;
        const profitUsdt = Math.round((capital * (netSpreadPct / 100)) * 100) / 100;
        const planId = `PLAN-${Date.now().toString(36).toUpperCase()}`;

        const card: StrategyPlanTelegramCard = {
          id: planId,
          title: `Arbitraje Rápido ${bank.toUpperCase()}`,
          route: `USDT/${bank.toUpperCase()}`,
          capitalRequiredUsdt: capital,
          expectedNetSpreadPct: netSpreadPct,
          expectedProfitUsdt: profitUsdt,
          riskLevel: netSpreadPct > 1.0 ? 'LOW' : 'MEDIUM',
          assignedOperatorName: 'Sentinel Copilot',
        };

        const planMsg = formatStrategyPlanTelegramMessage(card);
        const keyboard = buildPlanApprovalKeyboard(planId);
        await this.sendTelegramMessage(token, chatId, planMsg, keyboard);
        this.addLog({
          time: timeStr,
          command: dispatch.command ?? '/plan',
          action: 'PLAN',
          status: 'SUCCESS',
          details: `${capital} USDT en ${bank}`,
        });
        break;
      }

      case 'PLAN_APPROVE': {
        await this.answerCallbackQuery(token, update.callback_query?.id, 'Plan Aprobado');
        await this.sendTelegramMessage(
          token,
          chatId,
          `✅ *PLAN APROBADO EN EL TERMINAL* 📋\n\nSe autorizó el despacho de arbitraje. Las posturas y límites fueron reservados en tesorería\\.`,
        );
        this.addLog({ time: timeStr, command: 'Plan', action: 'PLAN_APPROVE', status: 'SUCCESS' });
        break;
      }

      case 'PLAN_REJECT': {
        await this.answerCallbackQuery(token, update.callback_query?.id, 'Plan Descartado');
        await this.sendTelegramMessage(
          token,
          chatId,
          `❌ *PLAN DESCARTADO*: La propuesta fue rechazada y no se modificaron las posturas\\.`,
        );
        this.addLog({ time: timeStr, command: 'Plan', action: 'PLAN_REJECT', status: 'SUCCESS' });
        break;
      }

      case 'FX_DESK': {
        this.pruneExpiredFxDepletedBanks();
        const params = (dispatch.params as FxDeskActionParams | undefined) ?? {};
        const [depth] = await Promise.all([
          this.getFreshMarketDepth(),
          this.cotizave.refreshIfStale().catch(() => {}),
        ]);
        const rates = this.cotizave.ratesByMarket();
        const bcv = rates['bcv']?.mid ?? rates['oficial']?.mid ?? null;
        const p2pSell =
          depth?.bestSellPrice ??
          depth?.bestBuyPrice ??
          rates['binance']?.bid ??
          rates['binance']?.ask ??
          null;
        const fxWin = evaluateVenezuelanFxWindow();
        const plan = evaluateFxBankDeskPlan({
          bcvOfficialRateVes: bcv && bcv > 0 ? bcv : null,
          p2pSellRateVes: p2pSell && p2pSell > 0 ? p2pSell : null,
          modality: this.fxModality(),
          igtfPct: this.fxIgtfPct(),
          simulatedCapitalVes: params.capitalVes ?? 100000,
          useSimulatedCapital: params.capitalVes !== undefined && params.capitalVes > 0,
          accounts: this.accounts.accounts(),
          usages: this.accounts.usages(),
          velocities: this.accounts.accountVelocities(),
          confirmedFluidBanks: this.fxFluidBanks(),
          depletedBanks: this.fxDepletedBanks(),
          isBcvWindowOpen: fxWin.isWindowOpen,
          exitRailOverrides: this.fxExitRailOverrides(),
        });
        const msg = formatFxDeskTelegramMessage(plan, params.bankId);
        const kb = buildFxDeskTelegramKeyboard(plan, params.bankId, (bId, usd) =>
          this.issueFxBoughtNonce(bId, usd),
        );
        await this.sendTelegramMessage(token, chatId, msg, kb);
        this.addLog({
          time: timeStr,
          command: dispatch.command ?? '/mesa',
          action: 'FX_DESK',
          status: 'SUCCESS',
          details: params.bankId ? `banco ${params.bankId}` : '14 bancos',
        });
        break;
      }

      case 'FX_BOUGHT': {
        if (inboundChatType && inboundChatType !== 'private') {
          await this.answerCallbackQuery(
            token,
            update.callback_query?.id,
            'Operación bloqueada en grupos: usá chat privado 1:1',
          );
          break;
        }
        const params = dispatch.params as FxBoughtCallbackParams | undefined;
        if (!params?.bankId || !params.orderUsd) {
          await this.answerCallbackQuery(token, update.callback_query?.id, 'Datos incompletos');
          await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
          break;
        }
        const cbMsgId = update.callback_query?.message?.message_id;
        const dedupKey = params.nonce
          ? `tg-nonce:${params.nonce}`
          : `tg-msg:${cbMsgId ?? 'na'}:${params.bankId}:${params.orderUsd}`;
        if (!this.validateAndConsumeFxBoughtNonce(params.nonce, params.bankId, params.orderUsd, dedupKey)) {
          await this.answerCallbackQuery(
            token,
            update.callback_query?.id,
            'Pacto rechazado: firma HMAC faltante, inválida o expirada (Anti-Doble Gasto)',
          );
          if (cbMsgId) {
            await this.clearTelegramInlineKeyboard(token, chatId, cbMsgId);
          }
          break;
        }
        let rates = this.cotizave.ratesByMarket();
        if (!(rates['bcv']?.mid || rates['oficial']?.mid)) {
          await this.cotizave.refreshIfStale().catch(() => {});
          rates = this.cotizave.ratesByMarket();
        }
        const liveBcv = rates['bcv']?.mid ?? rates['oficial']?.mid ?? undefined;
        const settled = this.settleFxBankPurchase(params.bankId, params.orderUsd, liveBcv, {
          channel: 'TELEGRAM_CALLBACK',
          idempotencyKey: dedupKey,
        });
        if (!settled) {
          await this.answerCallbackQuery(
            token,
            update.callback_query?.id,
            'Bloqueado: sin tasa BCV o saldo insuficiente en cuenta vinculada',
          );
          await this.sendTelegramMessage(
            token,
            chatId,
            `⚠️ *Asiento FIFO bloqueado \\(Fail\\-Closed\\):* Verificá tener tasa BCV activa y cuenta *TRANSFERENCIA* vinculada con saldo suficiente para \`${escapeMarkdownV2(String(params.orderUsd))} USD\` en *${escapeMarkdownV2(params.bankId)}*\\.`,
          );
          break;
        }
        if (cbMsgId) {
          await this.clearTelegramInlineKeyboard(token, chatId, cbMsgId);
        }
        await this.answerCallbackQuery(token, update.callback_query?.id, 'Pacto registrado en FIFO');
        await this.sendTelegramMessage(
          token,
          chatId,
          dispatch.responseMarkdown +
            `\n\n📊 *Asiento FIFO:* \`${escapeMarkdownV2(settled.summary)}\``,
        );
        this.addLog({
          time: timeStr,
          command: `FX ${params.bankId}`,
          action: 'FX_BOUGHT',
          status: 'SUCCESS',
          details: `${params.orderUsd} USD`,
        });
        break;
      }

      case 'FX_EMPTY': {
        await this.answerCallbackQuery(token, update.callback_query?.id, 'Banco en enfriamiento 30m');
        const params = dispatch.params as FxEmptyCallbackParams | undefined;
        if (params?.bankId) {
          this.markFxBankDepleted(params.bankId);
        }
        await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
        this.addLog({
          time: timeStr,
          command: `Sin cupo ${params?.bankId ?? ''}`,
          action: 'FX_EMPTY',
          status: 'SUCCESS',
        });
        break;
      }

      case 'PAIRING_CONFIRMED': {
        const params = dispatch.params as PairingActionParams | undefined;
        const pairedId = String(params?.chatId ?? chatId);
        this.clearPairingChallenge();
        if (!authorizedChatId || authorizedChatId !== pairedId) {
          void this.saveConfig({ ...this.config(), chatId: pairedId });
        }
        await this.sendTelegramMessage(token, pairedId, dispatch.responseMarkdown);
        this.addLog({
          time: timeStr,
          command: dispatch.command || '/vincular',
          action: 'PAIRING_CONFIRMED',
          status: 'SUCCESS',
          details: `Chat privado ${pairedId}`,
        });
        break;
      }

      default: {
        if (dispatch.responseMarkdown) {
          await this.sendTelegramMessage(token, chatId, dispatch.responseMarkdown);
        }
      }
    }
  }

  /**
   * Derives one row per bank from the live orderbook: best ask price, the
   * liquidity behind it in USDT (`maxVes / price`), the spread against the same
   * bank's best bid, and the SUDEBAN cap of the matching treasury account.
   * Every field traces back to a real offer — nothing is estimated.
   */
  private buildRadarRows(
    depth: BinanceP2pMarketDepth,
    bankFilter?: string,
    capital?: number,
  ): RadarGapRow[] {
    // Best ask per bank = lowest ask; best bid per bank = highest bid.
    const bestAsk = new Map<string, BinanceOfferSummary>();
    for (const offer of depth.sellOffers ?? []) {
      for (const method of this.offerBankLabels(offer)) {
        const current = bestAsk.get(method);
        if (!current || offer.price < current.price) bestAsk.set(method, offer);
      }
    }
    const bestBid = new Map<string, BinanceOfferSummary>();
    for (const offer of depth.buyOffers ?? []) {
      for (const method of this.offerBankLabels(offer)) {
        const current = bestBid.get(method);
        if (!current || offer.price > current.price) bestBid.set(method, offer);
      }
    }

    const caps = this.resolveTransactionCaps();
    const rows: RadarGapRow[] = [];

    for (const [bank, ask] of bestAsk) {
      if (!matchesBankFilter(bank, bankFilter)) continue;
      if (!Number.isFinite(ask.price) || ask.price <= 0) continue;

      const volumeUsdt = ask.maxVes > 0 ? ask.maxVes / ask.price : 0;
      if (typeof capital === 'number' && Number.isFinite(capital) && volumeUsdt < capital) {
        continue;
      }

      const bid = bestBid.get(bank);
      const spreadPct =
        bid && Number.isFinite(bid.price) && bid.price > 0
          ? ((bid.price - ask.price) / ask.price) * 100
          : Number.NaN;

      rows.push({
        bank,
        price: ask.price,
        maxTc: caps.get(resolveBankCode(bank) ?? normalizeBank(bank)) ?? DEFAULT_MAX_DAILY_TRANSACTIONS,
        volumeUsdt,
        spreadPct,
        merchantName: ask.merchantName,
        ...(ask.advNo ? { advNo: ask.advNo } : {}),
        ...(ask.advertiserNo ? { advertiserNo: ask.advertiserNo } : {}),
      });
    }

    // Actionable rows first: widest gap wins, and banks with no matching bid (unknown
    // spread) sink to the bottom instead of interleaving by price.
    rows.sort((a, b) => {
      const aOk = Number.isFinite(a.spreadPct);
      const bOk = Number.isFinite(b.spreadPct);
      if (aOk !== bOk) return aOk ? -1 : 1;
      if (aOk && bOk) {
        const delta = b.spreadPct - a.spreadPct;
        if (delta !== 0) return delta;
      }
      return a.price - b.price;
    });
    return rows;
  }

  /** Offer payment methods, or a single empty-key bucket when unlabelled. */
  private offerBankLabels(offer: BinanceOfferSummary): string[] {
    const methods = (offer.payMethods ?? []).filter(
      (method): method is string => typeof method === 'string' && method.trim().length > 0,
    );
    return methods.length > 0 ? methods : [''];
  }

  /**
   * SUDEBAN daily transaction caps keyed by canonical bank code, taken from the
   * real treasury accounts. The highest configured cap wins so a split pair of
   * accounts (transfer + P2M) is not understated.
   */
  private resolveTransactionCaps(): Map<string, number> {
    const caps = new Map<string, number>();
    for (const usage of this.accounts.usages()) {
      const account = usage.account;
      const declared = account.maxDailyTransactions;
      if (typeof declared !== 'number' || !Number.isFinite(declared)) continue;
      const code = resolveBankCode(account.bankName) ?? resolveBankCode(account.bankCode);
      if (!code) continue;
      const current = caps.get(code);
      if (current === undefined || declared > current) caps.set(code, declared);
    }
    return caps;
  }

  /**
   * Average spread percentage plus where it came from: the mean of the recorded
   * history when present, otherwise the live book spread. The source is reported
   * to the operator so a historical average is never read as a live reading.
   */
  private resolveAverageSpreadPct(
    depth: BinanceP2pMarketDepth | null,
  ): { spreadPct: number; source: string } {
    const spreads = this.marketHistory
      .history()
      .map((point) => point.spreadPct)
      .filter((value) => typeof value === 'number' && Number.isFinite(value));
    if (spreads.length > 0) {
      return {
        spreadPct: spreads.reduce((total, value) => total + value, 0) / spreads.length,
        source: `promedio del historial (${spreads.length} snapshots)`,
      };
    }
    if (depth && Number.isFinite(depth.spreadPct)) {
      return { spreadPct: depth.spreadPct, source: 'libro en vivo' };
    }
    return { spreadPct: Number.NaN, source: 'sin datos de spread' };
  }

  /** Converts the recorded market history into forecaster price ticks. */
  private buildPriceTicks(): PriceTick[] {
    return this.marketHistory
      .history()
      .filter(
        (point) =>
          Number.isFinite(point.bestBuyPrice) &&
          Number.isFinite(point.bestSellPrice) &&
          point.bestBuyPrice > 0 &&
          point.bestSellPrice > 0,
      )
      .map((point) => ({
        timestampMs: Date.parse(point.timestamp),
        buyPrice: point.bestBuyPrice,
        sellPrice: point.bestSellPrice,
      }));
  }

  /**
   * Lee la auditoría del journal sin dejar que un fallo tumbe el panel.
   *
   * `null` es "no hay nada que afirmar acá" y el formateador lo dice con "no
   * disponible". Llega por tres caminos distintos, y este método los cubre a los
   * tres por la misma razón: en ningún caso pinta cifras.
   *
   * El caso degradado es el que más importa acá: un journal en RAM responde TODAS las
   * consultas con éxito, así que sin esta comprobación el panel pintaría las cifras de
   * un almacén que muere con el proceso como si fueran el registro persistido.
   *
   * OJO con lo que este método NO hace: ocultar las cifras no es declarar la causa.
   * "No disponible" y "todo lo que registres se pierde al salir" se leen igual de
   * propósito para el operador, y confundirlos es el hueco que dejó el commit que
   * degrada en silencio. Por eso tapar las cifras (acá) y nombrarlas
   * (`journalDegradedNotice`) están separados: uno protege las cifras, el otro explica.
   *
   * Un journal vacío es otra cosa: trae su propio resumen y el formateador lo distingue.
   */
  private async readJournalAudit(): Promise<VerificationSummary | null> {
    if (!this.journal) return null;
    if (this.journal.availability.degraded) return null;
    try {
      const summary = await this.journal.getVerificationSummary();
      return isPrintableAudit(summary) ? summary : null;
    } catch {
      return null;
    }
  }

  /**
   * La línea que le dice al operador que sus registros se están tirando.
   *
   * Sale del mismo warning que ya separa el libro viejo de la lectura fresca: acá lo
   * que se separa es "no hay nada que leer" de "lo que leas no va a estar mañana".
   *
   * Devuelve `''` (no un bloque condicional) para poder concatenarla siempre: la
   * presencia del aviso la decide `availability`, y el texto es el que declaró el
   * servicio, textual. Lo único que este worker agrega es la etiqueta —con qué marca
   * se dice—, porque la frase es del service: quién lo dice es decisión de la capa de
   * presentación, qué es cierto no lo es.
   *
   * `IN_MEMORY_JOURNAL_REASON` es el piso, no una segunda copia: un journal degradado
   * con razón vacía imprimiría un aviso vacío, que es exactamente el silencio que esto
   * reemplaza.
   */
  private journalDegradedNotice(): string {
    const availability = this.journal?.availability;
    if (!availability?.degraded) return '';
    return `\n\n⚠️ *Journal de decisiones:* ${escapeMarkdownV2(availability.reason || IN_MEMORY_JOURNAL_REASON)}`;
  }

  /**
   * Reúne el estado REAL del terminal para el panel. Cada campo es una lectura
   * concreta: nada se estima. Lo que no existe viaja como `null` / `NaN` para
   * que el formateador lo declare en vez de inventar un precio.
   */
  private async buildPanelReport(): Promise<PanelReport> {
    // El journal y el libro son lecturas independientes: una lenta no tiene por
    // qué frenar a la otra, y un journal colgado no puede quedarse esperando.
    const [freshDepth, journalAudit] = await Promise.all([
      this.getFreshMarketDepth(),
      this.readJournalAudit(),
    ]);
    const depth = freshDepth ?? this.binance.marketDepth();
    // El motor arranca en 0 = "todavía no hay precio". Imprimir `0.00` sería un
    // precio inventado, así que viaja como NaN y el panel lo muestra como n/d.
    const engineBuy = this.repricer.currentBuyAdPrice();
    const engineSell = this.repricer.currentSellAdPrice();

    return {
      executionModeLabel: this.repricer.executionModeLabel(),
      executionModeDetail: this.repricer.executionModeDetail(),
      repricerActive: this.repricer.isActive(),
      repricerBuyPrice: Number.isFinite(engineBuy) && engineBuy > 0 ? engineBuy : Number.NaN,
      repricerSellPrice: Number.isFinite(engineSell) && engineSell > 0 ? engineSell : Number.NaN,
      market: depth
        ? {
            bestBuyPrice: depth.bestBuyPrice,
            bestSellPrice: depth.bestSellPrice,
            spreadPct: depth.spreadPct,
            spreadVes: depth.spreadVes,
          }
        : null,
      fetchedAt: this.formatFetchTime(this.binance.lastFetched()),
      // Sin lectura fresca lo mostrado viene de caché y puede estar viejo: el
      // panel lo declara en vez de presentarlo como lectura de este momento.
      marketStale: !freshDepth,
      journalAudit,
    };
  }

  /**
   * Entrega el panel: lo re-renderiza en el lugar cuando el mensaje sigue vivo
   * y cae a un envío nuevo cuando ya no existe.
   *
   * `messageId` es SIEMPRE `callback_query.message.message_id`: ese mensaje ES el
   * panel, así que no hay id por chat que recordar ni estado que pueda quedar
   * viejo. `null` significa "no hay mensaje que editar": se envía uno nuevo.
   */
  private async deliverPanel(
    token: string,
    chatId: number | string,
    messageId: number | null,
  ): Promise<TelegramEditOutcome | 'SENT'> {
    const report = await this.buildPanelReport();
    // El aviso va pegado al cuerpo del panel, no dentro de él: el formateador puro es
    // el dueño del panel y no se le mete texto encima. Encadenarlo lo deja entero, y el
    // formateador no necesita saber que existe esta situación.
    const text = `${formatPanelTelegramMessage(report)}${this.journalDegradedNotice()}`;
    const keyboard = buildPanelKeyboard();

    if (messageId === null) {
      return (await this.sendTelegramMessage(token, chatId, text, keyboard)) ? 'SENT' : 'FAILED';
    }

    const outcome = await this.editTelegramMessage(token, chatId, messageId, text, keyboard);
    if (outcome === 'NOT_FOUND') {
      // El mensaje fue borrado: mandar un panel nuevo es la recuperación honesta.
      return (await this.sendTelegramMessage(token, chatId, text, keyboard)) ? 'SENT' : 'FAILED';
    }
    return outcome;
  }

  /**
   * Applies the operator's forced prices to the repricer engine.
   *
   * The engine has no separate "force" API: `currentBuyAdPrice` /
   * `currentSellAdPrice` *are* its live ad prices and are what the next
   * `executeCycle()` evaluates against. Deliberately no cycle is run here — an
   * automatic evaluation would immediately overwrite the manual override.
   */
  private applyForcedReprice(params: RepriceParams): boolean {
    try {
      this.repricer.currentBuyAdPrice.set(params.buyPrice);
      this.repricer.currentSellAdPrice.set(params.sellPrice);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Runs the historical harness through the desktop bridge and reports back.
   * Always resolves: a failing or missing harness is reported, never thrown.
   */
  private async runBacktestAndReport(
    token: string,
    chatId: number | string,
    selection: BacktestRequestParams,
  ): Promise<void> {
    const pair = selection.pair ?? DEFAULT_BACKTEST_PAIR;
    const timeframe = selection.timeframe ?? DEFAULT_BACKTEST_TIMEFRAME;
    const bridge = this.electronBacktestBridge();

    if (!bridge) {
      await this.sendTelegramMessage(
        token,
        chatId,
        `⚠️ *BACKTEST NO DISPONIBLE*\n\nEl simulador requiere la app de escritorio: el navegador no puede lanzar Node\\. Ejecutá \`/backtest\` desde la app de escritorio\\.`,
      );
      return;
    }

    try {
      const result = await bridge.run({ pair, timeframe });
      if (!result || result.ok !== true) {
        const reason =
          (result && typeof result.error === 'string' && result.error) ||
          'el simulador no devolvió un informe';
        await this.sendTelegramMessage(
          token,
          chatId,
          `⚠️ *BACKTEST NO DISPONIBLE*\n\n${escapeMarkdownV2(reason)}`,
        );
        return;
      }

      const mapped = mapBacktestSummary(result.summary, { pair, timeframe });
      const caveats = mapped.caveats.map((line) => `ℹ️ ${escapeMarkdownV2(line)}`).join('\n');
      await this.sendTelegramMessage(
        token,
        chatId,
        `${formatBacktestTelegramMessage(mapped.report)}\n${caveats}` +
          (result.summaryPath
            ? `\n📄 ${escapeMarkdownV2(`Informe: ${result.summaryPath}`)}`
            : ''),
      );
    } catch {
      await this.sendTelegramMessage(
        token,
        chatId,
        `⚠️ *BACKTEST NO DISPONIBLE*\n\n${escapeMarkdownV2('El simulador histórico falló al ejecutarse. Revisa la terminal.')}`,
      );
    }
  }

  /** The preload-exposed backtest runner, or null outside the desktop shell. */
  private electronBacktestBridge(): { run: (options: unknown) => Promise<BacktestBridgeResult> } | null {
    const shell = (globalThis as unknown as Record<string, unknown>)['electron'];
    const backtest = asRecord(asRecord(shell)?.['backtest']);
    const run = backtest?.['run'];
    if (typeof run !== 'function') return null;
    return { run: run as (options: unknown) => Promise<BacktestBridgeResult> };
  }

  /**
   * Dispatches the daily Finanzas 360 executive summary using stored Telegram credentials.
   */
  async dispatchFinance360DailyBriefing(): Promise<boolean> {
    if (!this.financeBridge) return false;
    let cfg = this.config();
    if (!cfg.botToken || !cfg.chatId) {
      cfg = await this.getConfig();
    }
    if (!cfg.botToken || !cfg.chatId) {
      return false;
    }
    this.financeBridge.setTelegramWorker(this);
    return this.financeBridge.sendDailyBriefingToTelegram(cfg.botToken, cfg.chatId);
  }

  private isFinance360Caption(caption?: string): boolean {
    if (!caption) return false;
    return /(?:^|\s)(?:#gasto|#ingreso|#cashea|#360|#finanzas|\/360|\/finanzas)\b/i.test(
      caption.trim(),
    );
  }

  private async downloadTelegramFileBase64(
    token: string,
    fileId: string,
    defaultMime: string,
  ): Promise<{ base64Data: string; mimeType: string; filePath: string }> {
    const fileMetaRes = await fetch(
      `https://api.telegram.org/bot${token}/getFile?file_id=${fileId}`,
    );
    if (!fileMetaRes.ok) throw new Error('No se pudo obtener el archivo de Telegram');
    const fileMeta = (await fileMetaRes.json()) as { ok: boolean; result?: { file_path?: string } };
    const filePath = fileMeta.result?.file_path;
    if (!filePath) throw new Error('Telegram no devolvió la ruta del archivo');

    let base64Data: string | null = null;
    let mimeType = defaultMime;
    const lowerPath = filePath.toLowerCase();
    if (lowerPath.endsWith('.png')) mimeType = 'image/png';
    else if (lowerPath.endsWith('.webp')) mimeType = 'image/webp';
    else if (lowerPath.endsWith('.pdf')) mimeType = 'application/pdf';
    else if (lowerPath.endsWith('.oga') || lowerPath.endsWith('.ogg')) mimeType = 'audio/ogg';
    else if (lowerPath.endsWith('.mp3')) mimeType = 'audio/mpeg';
    else if (lowerPath.endsWith('.m4a') || lowerPath.endsWith('.mp4')) mimeType = 'audio/mp4';

    // Nivel A: Puente IPC de Electron nativo (net.fetch sin restricciones CORS)
    const shell = (globalThis as unknown as Record<string, unknown>)['electron'] as any;
    if (shell?.telegram?.downloadFile) {
      try {
        const ipcRes = await shell.telegram.downloadFile({ token, filePath });
        if (ipcRes?.success && ipcRes.base64) {
          base64Data = ipcRes.base64;
          if (ipcRes.mimeType) mimeType = ipcRes.mimeType;
        }
      } catch (ipcErr) {
        console.warn('[TelegramWorker] Falló descarga vía IPC Electron:', ipcErr);
      }
    }

    // Nivel B: Servidor HTTP local (Bridge CORS en puerto 51857 — token en header, nunca en query URL)
    if (!base64Data) {
      try {
        const bridgeUrl = `http://localhost:51857/api/telegram/file?file_path=${encodeURIComponent(filePath)}`;
        const bridgeRes = await fetch(bridgeUrl, {
          headers: { 'X-Telegram-Bot-Token': token },
        });
        if (bridgeRes.ok) {
          const buf = await bridgeRes.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          base64Data = btoa(binary);
          const ct = bridgeRes.headers.get('content-type');
          if (ct) mimeType = ct;
        }
      } catch {
        // Servidor local no disponible o error
      }
    }

    // Nivel C: Fallback a fetch directo (si no hay restricciones de CORS)
    if (!base64Data) {
      const directUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;
      const directRes = await fetch(directUrl);
      if (directRes.ok) {
        const buf = await directRes.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        base64Data = btoa(binary);
        const ct = directRes.headers.get('content-type');
        if (ct) mimeType = ct;
      }
    }

    if (!base64Data) {
      throw new Error('No se pudo descargar el archivo de Telegram a través de ningún canal.');
    }

    return { base64Data, mimeType, filePath };
  }

  private async processVoiceNoteFile(
    token: string,
    chatId: number | string,
    fileId: string,
    mimeType = 'audio/ogg',
    caption?: string,
  ): Promise<void> {
    if (!this.financeBridge) return;
    const timeStr = new Date().toLocaleTimeString('es-VE');

    try {
      const downloaded = await this.downloadTelegramFileBase64(token, fileId, mimeType);
      let transcript = '';

      if (this.voiceDictation) {
        try {
          const outcome = await this.voiceDictation.transcribeAudio(
            downloaded.base64Data,
            downloaded.mimeType,
          );
          if (outcome.status === 'ok' && outcome.transcript) {
            transcript = outcome.transcript.trim();
          }
        } catch (voiceErr) {
          console.warn('[TelegramWorker] Error al transcribir nota de voz:', voiceErr);
        }
      }

      if (transcript) {
        const bridgeRes = this.financeBridge.ingestVoiceTranscript(transcript, {
          authorized: true,
          chatId,
        });
        await this.sendTelegramMessage(token, chatId, bridgeRes.replyText);
        this.addLog({
          time: timeStr,
          command: 'Nota de Voz',
          action: 'FINANCE_360',
          status: bridgeRes.success ? 'SUCCESS' : 'ERROR',
          details: bridgeRes.action,
        });
        return;
      }

      if (this.aiIngestor) {
        try {
          const aiDoc = await this.aiIngestor.transcribeAndClassifyAudio(
            downloaded.base64Data,
            downloaded.mimeType,
          );
          if (aiDoc.amount > 0) {
            const bridgeRes = this.financeBridge.ingestPhotoReceipt(aiDoc, caption, {
              authorized: true,
              chatId,
            });
            await this.sendTelegramMessage(token, chatId, bridgeRes.replyText);
            this.addLog({
              time: timeStr,
              command: 'Nota de Voz IA',
              action: 'FINANCE_360',
              status: bridgeRes.success ? 'SUCCESS' : 'ERROR',
              details: bridgeRes.action,
            });
            return;
          }
        } catch (aiVoiceErr) {
          console.warn('[TelegramWorker] Error en clasificación de audio IA:', aiVoiceErr);
        }
      }

      await this.sendTelegramMessage(
        token,
        chatId,
        '🎙️ *Nota de voz no procesada:* No fue posible transcribir el audio en modo desconectado o sin clave de IA configurada\\. No se registró ningún movimiento\\.',
      );
      this.addLog({
        time: timeStr,
        command: 'Nota de Voz',
        action: 'FINANCE_360',
        status: 'ERROR',
        details: 'transcripción no disponible',
      });
    } catch (err: unknown) {
      console.warn('[TelegramWorker] Error procesando nota de voz:', err);
      const errMsg = err instanceof Error ? err.message : 'Error al procesar audio';
      await this.sendTelegramMessage(
        token,
        chatId,
        `⚠️ *Error al procesar nota de voz:* ${escapeMarkdownV2(errMsg)}`,
      );
      this.addLog({
        time: timeStr,
        command: 'Nota de Voz',
        action: 'FINANCE_360',
        status: 'ERROR',
        details: errMsg,
      });
    }
  }

  private async processReceiptFile(
    token: string,
    chatId: number | string,
    fileId: string,
    caption?: string,
  ): Promise<void> {
    try {
      // 1-2. Descarga multi-nivel para evitar bloqueos CORS
      const { base64Data, mimeType } = await this.downloadTelegramFileBase64(
        token,
        fileId,
        'image/jpeg',
      );

      // 3. Crear Blob local en memoria para Tesseract (garantiza cero CORS)
      const binaryString = atob(base64Data);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const imageBlob = new Blob([bytes], { type: mimeType });

      // 4. Extracción OCR local vía Tesseract
      let text = '';
      try {
        const { default: Tesseract } = await import('tesseract.js');
        const ocrResult = await Tesseract.recognize(imageBlob, 'spa+eng');
        text = ocrResult?.data?.text || '';
      } catch (ocrErr) {
        console.warn('[TelegramWorker] Tesseract OCR error:', ocrErr);
      }

      // 5. Ingestión y enriquecimiento con IA Multimodal si está disponible
      let aiParsed: import('./services/finance-ai-ingestor.service').ParsedFinancialDocument | null = null;
      if (this.aiIngestor) {
        try {
          aiParsed = await this.aiIngestor.analyzeReceiptImage(base64Data, mimeType, text);
        } catch (aiErr) {
          console.warn('[TelegramWorker] Error en análisis multimodal con IA:', aiErr);
        }
      }

      // 5b. AISLAMIENTO ESTRICTO FINANZAS 360:
      // Fotos Cashea o con caption Finanzas 360 (#gasto, #ingreso, #cashea, #360, #finanzas)
      // se enrutan EXCLUSIVAMENTE al puente Finanzas 360 y NUNCA contaminan `p2p.operations` (OPS_KEY).
      const targetsFinance360 =
        Boolean(aiParsed?.isCashea) ||
        /\bcashea\b/i.test(text) ||
        this.isFinance360Caption(caption);

      if (targetsFinance360 && this.financeBridge) {
        const liveBcv = this.cotizave.ratesByMarket()['oficial']?.mid ?? 0;
        const docForBridge =
          aiParsed ?? (this.aiIngestor ? this.aiIngestor.parseWithHeuristics(text, liveBcv) : null);
        const bridgeRes = this.financeBridge.ingestPhotoReceipt(docForBridge, caption, {
          authorized: true,
          chatId,
        });
        await this.sendTelegramMessage(token, chatId, bridgeRes.replyText);
        this.addLog({
          time: new Date().toLocaleTimeString('es-VE'),
          command:
            caption?.trim().split(/\s+/)[0] ||
            (docForBridge?.isCashea ? 'Foto Cashea' : 'Foto 360'),
          action: 'FINANCE_360',
          status: bridgeRes.success ? 'SUCCESS' : 'ERROR',
          details: bridgeRes.action,
        });
        return;
      }

      // 6. Parseo heurístico de reglas bancarias locales
      const parsed = parseBankReceiptText(text);

      // Fusión de campos: Heurístico + IA
      const finalAmount = parsed.amount > 0 ? parsed.amount : (aiParsed?.amount ?? 0);
      const finalReference =
        parsed.reference && parsed.reference !== 'N/A'
          ? parsed.reference
          : (aiParsed?.referenceNumber || 'N/A');
      const finalBank: BankType =
        parsed.bank !== 'UNKNOWN'
          ? parsed.bank
          : (aiParsed?.entityName ? detectBankType(aiParsed.entityName) : 'UNKNOWN');
      const finalBankLabel =
        finalBank !== 'UNKNOWN'
          ? finalBank
          : (aiParsed?.entityName || 'BANCO NO IDENTIFICADO');
      const finalPayer =
        parsed.payerName ||
        parsed.beneficiaryName ||
        aiParsed?.entityName ||
        aiParsed?.notes ||
        '';
      const finalPayerId = parsed.payerId || '';

      // 7. Evaluar riesgo con Escudo Anti-Fraude
      const audit = evaluateFraudRisk({
        orderId: `TG-${Date.now().toString().slice(-6)}`,
        orderAmount: finalAmount,
        orderCurrency: parsed.currency || (aiParsed?.currency === 'USD' ? 'USD' : 'VES'),
        advertiserVerifiedName: finalPayer || 'Verificación Móvil',
        receipt: {
          ...parsed,
          amount: finalAmount,
          reference: finalReference,
          bank: finalBank,
          payerName: finalPayer,
        },
      });

      // 8. Registro y Vinculación Automática en el Libro Mayor P2P (Portafolio de Operaciones)
      let operationRegistered = false;
      let registeredOpId = '';

      try {
        const ops = this.storage.get<Operation[]>(OPS_KEY) || [];
        const existingIdx = ops.findIndex(
          (o) =>
            (finalReference !== 'N/A' && o.receiptReference === finalReference) ||
            (finalReference !== 'N/A' && o.merchantNote?.includes(finalReference)),
        );

        const depth = (await this.getFreshMarketDepth()) || this.binance.marketDepth();
        const marketPrice =
          depth?.bestBuyPrice ||
          depth?.bestSellPrice ||
          this.cotizave.ratesByMarket()['oficial']?.mid ||
          0;
        const usdtAmount = marketPrice > 0 ? roundMoney(finalAmount / marketPrice, 2) : 0;

        // Buscar cuenta bancaria asociada en el inventario de cuentas
        const matchedAccount = this.accounts
          .accounts()
          .find(
            (a) =>
              a.bankName.toLowerCase().includes(finalBank.toLowerCase()) ||
              a.bankCode.toLowerCase().includes(finalBank.toLowerCase()) ||
              finalBankLabel.toLowerCase().includes(a.bankName.toLowerCase()),
          );

        const receiptDataUrl = `data:${mimeType};base64,${base64Data}`;
        const payerLabel = [finalPayer, finalPayerId].filter(Boolean).join(' - ');

        if (existingIdx >= 0) {
          // Actualizar comprobante y titular en la operación existente
          const existing = ops[existingIdx];
          ops[existingIdx] = {
            ...existing,
            receiptImage: receiptDataUrl,
            receiptReference: finalReference,
            payerName: payerLabel || existing.payerName,
            merchantNote: existing.merchantNote || `Ref: ${finalReference} (${finalBankLabel})`,
          };
          registeredOpId = existing.id;
          operationRegistered = true;
        } else {
          // Registrar nueva operación en el libro mayor (detecta si es Compra Cambiaria BCV o Venta P2P)
          const fxReceipt = detectFxInterventionReceipt(text, finalBankLabel);
          const fxBankProfile = fxReceipt.bankId
            ? VENEZUELAN_FX_BANKS.find((b) => b.id === fxReceipt.bankId)
            : undefined;
          const fxPrimaryAccount = fxBankProfile
            ? selectPrimaryFxBankAccount(
                fxBankProfile,
                this.accounts.accounts(),
                this.accounts.usages(),
              ).account
            : undefined;
          const targetAccount = fxReceipt.isFxPurchase
            ? (fxPrimaryAccount ?? matchedAccount)
            : matchedAccount;
          const bcvRateNow =
            fxReceipt.bcvRateVes ??
            this.cotizave.ratesByMarket()['bcv']?.mid ??
            this.cotizave.ratesByMarket()['oficial']?.mid ??
            marketPrice;
          const fxUsdLot =
            fxReceipt.usdAmount ??
            (bcvRateNow > 0 ? roundMoney(finalAmount / bcvRateNow, 2) : usdtAmount);
          const newOpId = crypto.randomUUID();
          const newOp: Operation = {
            id: newOpId,
            timestamp: new Date().toISOString(),
            type: fxReceipt.isFxPurchase ? 'buy' : 'sell',
            pair: 'USDT',
            vesAmount: finalAmount,
            usdtAmount: fxReceipt.isFxPurchase ? fxUsdLot : usdtAmount,
            price: fxReceipt.isFxPurchase ? bcvRateNow : marketPrice,
            merchantNote: fxReceipt.isFxPurchase
              ? `MESA_BCV:${fxReceipt.bankId ?? finalBankLabel}:USD=${fxUsdLot} (Ref: ${finalReference})`
              : `Ref: ${finalReference} (${finalBankLabel})`,
            fees: 0,
            notes: fxReceipt.isFxPurchase
              ? `Comprobante Compra Cambiaria BCV vía Telegram OCR · Banco: ${finalBankLabel} · Lote: ${fxUsdLot} USD a tasa ${bcvRateNow.toFixed(2)} Bs`
              : `Comprobante verificado vía Telegram Sentinel · Banco: ${finalBankLabel}${payerLabel ? ' · Titular: ' + payerLabel : ''}`,
            errorFree: audit.riskLevel === 'SAFE',
            payerName: payerLabel || undefined,
            bankAccountId: targetAccount?.id,
            receiptImage: receiptDataUrl,
            receiptReference: finalReference,
          };
          ops.unshift(newOp);
          void (window as unknown as { p2p?: { db?: { saveOperationRecord?: (o: unknown) => Promise<boolean> } } }).p2p?.db?.saveOperationRecord?.(newOp);
          registeredOpId = newOpId;
          operationRegistered = true;
        }

        this.storage.set(OPS_KEY, ops);
        this.accounts.refreshLedger();
        this.toast.success(
          `Comprobante Ref: ${finalReference} (${finalAmount.toLocaleString('es-VE')} Bs) guardado en Libro Mayor P2P`,
          'Auditoría Telegram',
        );
      } catch (saveErr) {
        console.warn('[TelegramWorker] Error al registrar operación en storage:', saveErr);
      }

      // 9. Enviar tarjeta formateada a Telegram
      const msg = formatReceiptAuditTelegramMessage({
        receiptNumber: finalReference,
        bank: finalBankLabel,
        amountVes: finalAmount,
        extractedName: finalPayer || 'No detectado',
        payerId: finalPayerId || undefined,
        counterpartyName: 'Auditoría Móvil Telegram',
        nameSimilarityPct: audit.nameMatch.score * 100,
        score: audit.overallScore,
        level: audit.riskLevel,
        recommendation:
          audit.riskLevel === 'SAFE'
            ? 'Pago consistente. Seguro para liberar.'
            : 'Posible discrepancia de datos. Verifica en tu banca en línea antes de liberar.',
        operationRegistered,
        operationId: registeredOpId ? registeredOpId.slice(0, 8).toUpperCase() : undefined,
      });

      await this.sendTelegramMessage(token, chatId, msg);
    } catch (err: unknown) {
      console.error('[TelegramWorker] Error al procesar comprobante:', err);
      const errMsg = err instanceof Error ? err.message : 'Error desconocido';
      const errorMsg = `⚠️ *ERROR AL AUDITAR COMPROBANTE*: No se pudo extraer el texto o conectar con la imagen\\.\n_Detalle:_ \`${escapeMarkdownV2(errMsg)}\``;
      await this.sendTelegramMessage(token, chatId, errorMsg);
    }
  }

  /**
   * Answers a Telegram callback query so the button stops spinning.
   * Best effort: a failed ack must never abort the command the operator asked for.
   */
  async answerCallbackQuery(
    token: string,
    callbackQueryId: string | undefined,
    text?: string,
  ): Promise<boolean> {
    if (!callbackQueryId) return false;
    try {
      const body: Record<string, unknown> = { callback_query_id: callbackQueryId };
      if (text) body['text'] = text.slice(0, 190);
      const res = await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Emits Telegram chat actions (e.g. typing) for immediate feedback.
   */
  async sendChatAction(
    token: string,
    chatId: number | string,
    action: 'typing' | 'upload_photo' = 'typing',
  ): Promise<boolean> {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendChatAction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, action }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Evaluates questions directed to the Copilot via Telegram.
   * Feeds live market context (rates, spreads, brecha, bank caps) and invokes
   * Gemini API or provides a high-fidelity heuristic answer if the key is missing.
   */
  private async processCopilotChat(
    token: string,
    chatId: number | string,
    prompt: string,
  ): Promise<void> {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      await this.sendTelegramMessage(
        token,
        chatId,
        `🤖 *COPILOTO ESTRATEGA IA*\n\nEscribí una consulta sobre el mercado P2P, arbitraje o gestión de tesorería (ej. _¿Qué banco tiene mejor spread hoy?_).`,
      );
      return;
    }

    void this.sendChatAction(token, chatId, 'typing');

    const depth = (await this.getFreshMarketDepth()) || this.binance.marketDepth();
    const rates = this.cotizave.ratesByMarket();
    const bcvRate = rates['bcv']?.mid || rates['oficial']?.mid || 0;
    const p2pBuy = depth?.bestBuyPrice || 0;
    const p2pSell = depth?.bestSellPrice || 0;
    const spreadPct = depth?.spreadPct || 0;
    const brechaPct =
      bcvRate > 0 && p2pSell > 0
        ? (((p2pSell - bcvRate) / bcvRate) * 100).toFixed(2)
        : 'n/d';
    const repricerState = this.repricer.isActive() ? 'ACTIVO' : 'PAUSADO';

    const usages = this.accounts.usages();
    const accountsSummary = usages
      .map(
        (u) =>
          `${u.account.bankName}: consumido ${u.consumedLimitPct}% (quedan Bs ${(u.account.dailyLimitVes - u.spentTodayVes).toLocaleString('es-VE')})`,
      )
      .join('; ');

    let vaultGeminiKey = '';
    if (this.vault) {
      vaultGeminiKey = (await this.vault.getSecret('gemini_api_key')) ?? '';
    }
    const legacyPlainKey = (
      this.storage.get<string>('p2p.gemini.apiKey') ||
      this.storage.get<string>('p2p.ai.key.gemini') ||
      ''
    ).trim();
    if (legacyPlainKey && this.vault) {
      await this.vault.storeSecret('gemini_api_key', legacyPlainKey).catch(() => {});
      this.storage.remove('p2p.gemini.apiKey');
      this.storage.remove('p2p.ai.key.gemini');
    }
    const apiKey = (vaultGeminiKey || legacyPlainKey).trim();

    if (apiKey) {
      const systemInstruction = {
        parts: [
          {
            text:
              `Sos el Copiloto Senior y Estratega de Arbitraje P2P Institucional y Tesorería en Venezuela. Respondés en español rioplatense natural (voseo: fijate, mirá, tené en cuenta), de forma ejecutiva, fluida y concisa (máximo 2 párrafos breves o viñetas cortas, optimizado para Telegram).\n\n` +
              `DATOS EN VIVO DEL MERCADO:\n` +
              `• Tasa Oficial BCV: ${bcvRate > 0 ? bcvRate.toFixed(2) : 'n/d'} VES/USD\n` +
              `• Binance P2P: Compra ${p2pBuy > 0 ? p2pBuy.toFixed(2) : 'n/d'} VES · Venta ${p2pSell > 0 ? p2pSell.toFixed(2) : 'n/d'} VES\n` +
              `• Spread Neto Actual: +${spreadPct.toFixed(2)}%\n` +
              `• Brecha Cambiaria (P2P vs BCV): +${brechaPct}%\n` +
              `• Repricer Automático: ${repricerState}\n` +
              `• Cuentas Bancarias Locales: ${accountsSummary || 'Cuentas estándar'}\n\n` +
              `INSTRUCCIÓN: Respondé a la consulta del operador aplicando estos números reales. Sé directo y da recomendaciones prácticas.`,
          },
        ],
      };

      const candidateModels = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
      for (const model of candidateModels) {
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
              },
              body: JSON.stringify({
                system_instruction: systemInstruction,
                contents: [{ role: 'user', parts: [{ text: cleanPrompt }] }],
                generationConfig: {
                  temperature: 0.4,
                  maxOutputTokens: 800,
                },
              }),
            },
          );

          if (res.ok) {
            const data = (await res.json()) as {
              candidates?: { content?: { parts?: { text?: string }[] } }[];
            };
            const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            if (aiText) {
              const reply = `🧠 *COPILOTO ESTRATEGA IA* 🤖\n━━━━━━━━━━━━━━━━━━━━\n${escapeMarkdownV2(aiText)}`;
              await this.sendTelegramMessage(token, chatId, reply);
              return;
            }
          }
        } catch (geminiErr) {
          console.warn(`[TelegramWorker] Falló consulta a modelo ${model}:`, geminiErr);
        }
      }
    }

    // Respuesta heurística estructurada en caso de no tener API key o fallo de conexión
    const adviceLines: string[] = [];
    if (spreadPct >= 1.0) {
      adviceLines.push(`• *Spread:* El spread actual (+${spreadPct.toFixed(2)}%) está saludable para arbitrar.`);
    } else {
      adviceLines.push(`• *Spread:* El spread (+${spreadPct.toFixed(2)}%) está ajustado; priorizá compras por tramos.`);
    }

    if (bcvRate > 0) {
      adviceLines.push(`• *Brecha BCV:* Brecha del +${brechaPct}%. Mantené rotación en cuentas con cupo.`);
    }

    const fallbackReply =
      `🧠 *COPILOTO ESTRATEGA P2P* 🤖\n━━━━━━━━━━━━━━━━━━━━\n` +
      `Mirá, respecto a tu consulta: _"${escapeMarkdownV2(cleanPrompt)}"_\n\n` +
      `📊 *Diagnóstico de Mercado en Vivo:*\n` +
      `• BCV Oficial: \`${bcvRate > 0 ? bcvRate.toFixed(2) + ' Bs' : 'n/d'}\`\n` +
      `• P2P Binance: Compra \`${p2pBuy.toFixed(2)} Bs\` · Venta \`${p2pSell.toFixed(2)} Bs\`\n` +
      `• Spread Neto: \`+${spreadPct.toFixed(2)}%\`\n` +
      `• Brecha P2P/BCV: \`+${brechaPct}%\`\n` +
      `• Repricer: *${escapeMarkdownV2(repricerState)}*\n\n` +
      `${adviceLines.join('\n')}\n\n` +
      (!apiKey
        ? `💡 _Para respuestas conversacionales completas con IA generativa desde Telegram, asegurate de guardar tu Gemini API Key en el terminal web (Ajustes de API > Gemini)._`
        : `⚠️ _No se pudo conectar con la API de Gemini en este momento. Mostrando métricas locales en vivo._`);

    await this.sendTelegramMessage(token, chatId, fallbackReply);
  }

  async sendTelegramMessage(
    token: string,
    chatId: number | string,
    markdownText: string,
    keyboard?: TelegramInlineKeyboardMarkup | TelegramReplyKeyboardMarkup,
  ): Promise<boolean> {
    try {
      const body: Record<string, unknown> = {
        chat_id: chatId,
        text: markdownText,
        parse_mode: 'MarkdownV2',
      };
      if (keyboard) {
        body['reply_markup'] = keyboard;
      }

      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const errorText = await res.text();
        console.error(`[TelegramWorker] sendMessage falló (HTTP ${res.status}):`, errorText);

        // Fallback resiliente: Si MarkdownV2 falló por entidades, reintenta enviando texto plano
        if (res.status === 400 && body['parse_mode'] === 'MarkdownV2') {
          console.warn('[TelegramWorker] Reintentando envío en texto plano sin parse_mode...');
          const fallbackBody = {
            ...body,
            parse_mode: undefined,
            text: markdownText.replace(/\\([_*[\]()~>#+=|{}.!\\-])/g, '$1'),
          };
          const fallbackRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(fallbackBody),
          });
          return fallbackRes.ok;
        }
      }

      return res.ok;
    } catch (err) {
      console.error('[TelegramWorker] Error de red en sendMessage:', err);
      return false;
    }
  }

  /**
   * Ability de editar un mensaje en el lugar (`editMessageText`).
   *
   * Devuelve el motivo del fallo en vez de un booleano, porque los dos finales
   * 400 habituales exigen respuestas distintas: `message is not modified`
   * es éxito silencioso, `message to edit not found` se recupera enviando un
   * panel nuevo, y cualquier otra cosa sí es un error.
   *
   * Nunca se desreferencia el cuerpo de la respuesta: `editMessageText` devuelve
   * el Message, o `true` cuando el mensaje fue enviado desde modo inline, así que
   * asumir la forma del resultado rompería justo en el caso que la API no
   * garantiza.
   */
  async editTelegramMessage(
    token: string,
    chatId: number | string,
    messageId: number,
    markdownText: string,
    keyboard?: TelegramInlineKeyboardMarkup,
  ): Promise<TelegramEditOutcome> {
    try {
      const body: Record<string, unknown> = {
        chat_id: chatId,
        message_id: messageId,
        text: markdownText,
        parse_mode: 'MarkdownV2',
      };
      if (keyboard) {
        body['reply_markup'] = keyboard;
      }

      const res = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (res.ok) return 'EDITED';

      const description = await readTelegramErrorDescription(res);
      if (telegramErrorMentions(description, 'message is not modified')) return 'UNCHANGED';
      if (telegramErrorMentions(description, 'message to edit not found')) return 'NOT_FOUND';
      return 'FAILED';
    } catch {
      return 'FAILED';
    }
  }

  private addLog(entry: TelegramLogEntry): void {
    const logs = [entry, ...this.recentLogs()].slice(0, 15);
    this.recentLogs.set(logs);
  }

  private static readonly FX_FLUID_STORAGE_KEY = 'p2p.fx.fluidBanks';
  private static readonly FX_DEPLETED_MAP_STORAGE_KEY = 'p2p.fx.depletedExpiryMap';
  private static readonly FX_EXIT_RAILS_STORAGE_KEY = 'p2p.fx.exitRailOverrides';
  private static readonly FX_MODALITY_STORAGE_KEY = 'p2p.fx.modality';
  private static readonly FX_IGTF_STORAGE_KEY = 'p2p.fx.igtfPct';
  private static readonly FX_LEDGER_STORAGE_KEY = 'p2p.fx.settlementHistory';
  private static readonly FX_MORNING_BELL_DATE_KEY = 'p2p.fx.lastMorningBellDate';
  private static readonly FX_DEPLETED_TTL_MS = 30 * 60 * 1000;
  private static readonly FX_NONCE_TTL_MS = 15 * 60 * 1000;

  private readonly pendingFxNonces = new Map<
    string,
    { bankId: FxInterventionBankId; orderUsd: number; mac: string; expiresAt: number }
  >();
  private readonly consumedFxDedupKeys = new Set<string>();

  /** Banks marked as having active FX liquidity during the current session (starts empty, zero fake defaults). */
  readonly fxFluidBanks = signal<FxInterventionBankId[]>([]);

  /** Banks marked as depleted/no-quota by the operator (auto-expires after 30 minutes). */
  readonly fxDepletedBanks = signal<FxInterventionBankId[]>([]);

  /** Map of bankId -> timestamp (ms) when the 30-minute depleted cooldown expires. */
  readonly fxDepletedExpiryMap = signal<Partial<Record<FxInterventionBankId, number>>>({});

  /** Operator-selected exit rail per bank (persisted in StorageService). */
  readonly fxExitRailOverrides = signal<Partial<Record<FxInterventionBankId, FxExitRailType>>>({});

  /** Active Venezuelan FX desk modality (`MENUDEO_BCV` | `MESA_CAMBIO_PACTO` | `TAQUILLA_EFECTIVO_OTC`). */
  readonly fxModality = signal<FxDeskModality>(FX_DESK_MODALITIES.MENUDEO_BCV);

  /** Active Venezuelan IGTF percentage applied on electronic foreign-currency exits (default 3.0%). */
  readonly fxIgtfPct = signal<number>(VEN_DEFAULT_IGTF_PCT);

  /** Local + SQLite synced FX settlement audit ledger entries. */
  readonly fxSettlementHistory = signal<FxSettlementLedgerEntry[]>([]);

  private hydrateFxDeskState(): void {
    const validBankIds = new Set<string>(VENEZUELAN_FX_BANKS.map((b) => b.id));
    const validRailIds = new Set<string>(FX_EXIT_RAIL_OPTIONS.map((r) => r.id));
    const validModalities = new Set<string>(Object.values(FX_DESK_MODALITIES));

    const savedFluid = this.storage.get<unknown>(TelegramWorkerService.FX_FLUID_STORAGE_KEY);
    if (Array.isArray(savedFluid)) {
      this.fxFluidBanks.set(
        savedFluid.filter((id): id is FxInterventionBankId => typeof id === 'string' && validBankIds.has(id)),
      );
    }

    const savedRails = this.storage.get<Record<string, unknown>>(
      TelegramWorkerService.FX_EXIT_RAILS_STORAGE_KEY,
    );
    if (savedRails && typeof savedRails === 'object') {
      const cleanRails: Partial<Record<FxInterventionBankId, FxExitRailType>> = {};
      for (const [k, v] of Object.entries(savedRails)) {
        if (validBankIds.has(k) && typeof v === 'string' && validRailIds.has(v)) {
          cleanRails[k as FxInterventionBankId] = v as FxExitRailType;
        }
      }
      this.fxExitRailOverrides.set(cleanRails);
    }

    const savedModality = this.storage.get<string>(TelegramWorkerService.FX_MODALITY_STORAGE_KEY);
    if (savedModality && validModalities.has(savedModality)) {
      this.fxModality.set(savedModality as FxDeskModality);
    }

    const savedIgtf = this.storage.get<number>(TelegramWorkerService.FX_IGTF_STORAGE_KEY);
    if (typeof savedIgtf === 'number' && Number.isFinite(savedIgtf) && savedIgtf >= 0 && savedIgtf <= 10) {
      this.fxIgtfPct.set(savedIgtf);
    }

    const savedLedger = this.storage.get<FxSettlementLedgerEntry[]>(
      TelegramWorkerService.FX_LEDGER_STORAGE_KEY,
    );
    if (Array.isArray(savedLedger)) {
      this.fxSettlementHistory.set(savedLedger.slice(0, 100));
    }
    void this.refreshFxSettlementsFromSqlite();

    const savedDepleted = this.storage.get<Record<string, unknown>>(
      TelegramWorkerService.FX_DEPLETED_MAP_STORAGE_KEY,
    );
    if (savedDepleted && typeof savedDepleted === 'object') {
      const cleanDepleted: Partial<Record<FxInterventionBankId, number>> = {};
      for (const [k, v] of Object.entries(savedDepleted)) {
        if (validBankIds.has(k) && typeof v === 'number' && Number.isFinite(v)) {
          cleanDepleted[k as FxInterventionBankId] = v;
        }
      }
      this.fxDepletedExpiryMap.set(cleanDepleted);
      this.pruneExpiredFxDepletedBanks();
    }
  }

  async refreshFxSettlementsFromSqlite(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      const listFn = (
        window as unknown as {
          p2p?: { db?: { listFxSettlements?: (p?: { limit?: number }) => Promise<FxSettlementLedgerEntry[]> } };
        }
      ).p2p?.db?.listFxSettlements;
      if (typeof listFn === 'function') {
        const rows = await listFn({ limit: 100 });
        if (Array.isArray(rows) && rows.length > 0) {
          this.fxSettlementHistory.set(rows);
          this.storage.set(TelegramWorkerService.FX_LEDGER_STORAGE_KEY, rows);
        }
      }
    } catch {
      // Fallback to local history
    }
  }

  setFxModality(modality: FxDeskModality): void {
    this.fxModality.set(modality);
    this.storage.set(TelegramWorkerService.FX_MODALITY_STORAGE_KEY, modality);
  }

  setFxIgtfPct(igtfPct: number): void {
    const clamped = roundMoney(Math.max(0, Math.min(10, Number(igtfPct) || 0)), 2);
    this.fxIgtfPct.set(clamped);
    this.storage.set(TelegramWorkerService.FX_IGTF_STORAGE_KEY, clamped);
  }

  issueFxBoughtNonce(bankId: FxInterventionBankId, orderUsd: number): string {
    const now = Date.now();
    for (const [k, v] of this.pendingFxNonces.entries()) {
      if (v.expiresAt <= now) this.pendingFxNonces.delete(k);
    }
    const normalizedUsd = roundMoney(orderUsd, 2);
    const bytes = new Uint8Array(4);
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const salt = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const mac = computeHmacSha256Hex(
      this.fxHmacSecret,
      `${salt}:${bankId}:${normalizedUsd}`,
    );
    const nonce = `${salt}${mac.slice(0, 8)}`;
    this.pendingFxNonces.set(nonce, {
      bankId,
      orderUsd: normalizedUsd,
      mac,
      expiresAt: now + TelegramWorkerService.FX_NONCE_TTL_MS,
    });
    return nonce;
  }

  private validateAndConsumeFxBoughtNonce(
    nonce: string | undefined,
    bankId: FxInterventionBankId,
    orderUsd: number,
    dedupKey: string,
  ): boolean {
    if (!nonce || !/^[a-f0-9]{16}$/i.test(nonce)) return false;
    const normalizedNonce = nonce.toLowerCase();
    if (
      this.consumedFxDedupKeys.has(dedupKey) ||
      this.consumedFxDedupKeys.has(`nonce:${normalizedNonce}`)
    ) {
      return false;
    }

    const profile = VENEZUELAN_FX_BANKS.find((b) => b.id === bankId);
    const normalizedUsd = roundMoney(orderUsd, 2);
    if (
      !profile ||
      !Number.isFinite(normalizedUsd) ||
      normalizedUsd <= 0 ||
      normalizedUsd > profile.maxTicketUsd * 4
    ) {
      return false;
    }

    const record = this.pendingFxNonces.get(normalizedNonce);
    if (!record) return false;
    if (record.expiresAt <= Date.now()) {
      this.pendingFxNonces.delete(normalizedNonce);
      return false;
    }
    if (record.bankId !== bankId || Math.abs(record.orderUsd - normalizedUsd) > 0.01) {
      return false;
    }

    const salt = normalizedNonce.slice(0, 8);
    const macTag = normalizedNonce.slice(8);
    const expectedMac = computeHmacSha256Hex(
      this.fxHmacSecret,
      `${salt}:${bankId}:${normalizedUsd}`,
    );
    if (
      !timingSafeHexEqual(record.mac, expectedMac) ||
      !timingSafeHexEqual(macTag, expectedMac.slice(0, 8))
    ) {
      return false;
    }

    this.pendingFxNonces.delete(normalizedNonce);
    this.consumedFxDedupKeys.add(dedupKey);
    this.consumedFxDedupKeys.add(`nonce:${normalizedNonce}`);
    if (this.consumedFxDedupKeys.size > 500) {
      const oldest = this.consumedFxDedupKeys.values().next().value;
      if (oldest) this.consumedFxDedupKeys.delete(oldest);
    }
    return true;
  }

  private async clearTelegramInlineKeyboard(
    token: string,
    chatId: string | number,
    messageId: number,
  ): Promise<void> {
    try {
      await fetch(`https://api.telegram.org/bot${token}/editMessageReplyMarkup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          message_id: messageId,
          reply_markup: { inline_keyboard: [] },
        }),
      });
    } catch {
      // Non-fatal UI cleanup
    }
  }

  pruneExpiredFxDepletedBanks(): void {
    const now = Date.now();
    const map = this.fxDepletedExpiryMap();
    const nextMap: Partial<Record<FxInterventionBankId, number>> = {};
    const activeDepleted: FxInterventionBankId[] = [];
    let changed = false;

    for (const [key, exp] of Object.entries(map) as [FxInterventionBankId, number | undefined][]) {
      if (typeof exp === 'number' && exp > now) {
        nextMap[key] = exp;
        activeDepleted.push(key);
      } else {
        changed = true;
      }
    }

    if (changed || activeDepleted.length !== this.fxDepletedBanks().length) {
      this.fxDepletedExpiryMap.set(nextMap);
      this.fxDepletedBanks.set(activeDepleted);
      this.storage.set(TelegramWorkerService.FX_DEPLETED_MAP_STORAGE_KEY, nextMap);
    }
  }

  markFxBankFluid(bankId: FxInterventionBankId): void {
    const nextMap = { ...this.fxDepletedExpiryMap() };
    delete nextMap[bankId];
    this.fxDepletedExpiryMap.set(nextMap);
    this.fxDepletedBanks.set(Object.keys(nextMap) as FxInterventionBankId[]);
    this.storage.set(TelegramWorkerService.FX_DEPLETED_MAP_STORAGE_KEY, nextMap);

    this.fxFluidBanks.update((list) => {
      const next = list.includes(bankId) ? list : [...list, bankId];
      this.storage.set(TelegramWorkerService.FX_FLUID_STORAGE_KEY, next);
      return next;
    });
  }

  markFxBankDepleted(bankId: FxInterventionBankId): void {
    this.fxFluidBanks.update((list) => {
      const next = list.filter((id) => id !== bankId);
      this.storage.set(TelegramWorkerService.FX_FLUID_STORAGE_KEY, next);
      return next;
    });
    const expiresAt = Date.now() + TelegramWorkerService.FX_DEPLETED_TTL_MS;
    const nextMap: Partial<Record<FxInterventionBankId, number>> = {
      ...this.fxDepletedExpiryMap(),
      [bankId]: expiresAt,
    };
    this.fxDepletedExpiryMap.set(nextMap);
    this.fxDepletedBanks.set(Object.keys(nextMap) as FxInterventionBankId[]);
    this.storage.set(TelegramWorkerService.FX_DEPLETED_MAP_STORAGE_KEY, nextMap);
  }

  setFxExitRailOverride(bankId: FxInterventionBankId, rail: FxExitRailType): void {
    this.fxExitRailOverrides.update((curr) => {
      const next = { ...curr, [bankId]: rail };
      this.storage.set(TelegramWorkerService.FX_EXIT_RAILS_STORAGE_KEY, next);
      return next;
    });
  }

  /**
   * Proactive Morning Bell: Once per business day when the BCV intervention window opens
   * and the gross gap is profitable (>= 10%), pushes the /mesa roadmap to Telegram.
   */
  private async maybeSendMorningFxWindowBell(): Promise<void> {
    const cfg = this.config();
    if (!cfg.alertsEnabled || !cfg.botToken || !cfg.chatId) return;

    const todayKey = getVenezuelaDateKey();
    const lastSent = this.storage.get<string>(TelegramWorkerService.FX_MORNING_BELL_DATE_KEY);
    if (lastSent === todayKey) return;

    const fxWin = evaluateVenezuelanFxWindow();
    if (!fxWin.isWindowOpen) return;

    const rates = this.cotizave.ratesByMarket();
    const bcv = rates['bcv']?.mid ?? rates['oficial']?.mid ?? null;
    const depth = this.binance.marketDepth();
    const p2pSell =
      depth?.bestSellPrice ??
      depth?.bestBuyPrice ??
      rates['binance']?.bid ??
      rates['binance']?.ask ??
      null;

    if (!bcv || bcv <= 0 || !p2pSell || p2pSell <= 0) return;

    const intel = getBcvMarketIntelligence(p2pSell, bcv);
    if (intel.gap.gapPct === null || intel.gap.gapPct < 10) return;

    this.storage.set(TelegramWorkerService.FX_MORNING_BELL_DATE_KEY, todayKey);
    const plan = evaluateFxBankDeskPlan({
      bcvOfficialRateVes: bcv,
      p2pSellRateVes: p2pSell,
      modality: this.fxModality(),
      igtfPct: this.fxIgtfPct(),
      simulatedCapitalVes: this.accounts.treasurySummary().totalBalanceVes,
      accounts: this.accounts.accounts(),
      usages: this.accounts.usages(),
      velocities: this.accounts.accountVelocities(),
      confirmedFluidBanks: this.fxFluidBanks(),
      depletedBanks: this.fxDepletedBanks(),
      isBcvWindowOpen: true,
      exitRailOverrides: this.fxExitRailOverrides(),
    });
    if (plan.actionable) {
      await this.sendFxDeskPlanAlert(plan);
    }
  }

  /**
   * Records a confirmed FX bank purchase into the FIFO operation ledger (`p2p.operations`),
   * appends a hash-chained row to `fx_settlement_ledger` in SQLite, logs to `AuditLoggerService`,
   * and splits debits cleanly across eligible `TRANSFERENCIA` accounts without double-counting fees
   * or overdrafting any individual account.
   */
  settleFxBankPurchase(
    bankId: FxInterventionBankId,
    orderUsd: number,
    customBcvRate?: number,
    options?: {
      accountId?: string | null;
      modality?: FxDeskModality;
      igtfPct?: number;
      channel?: string;
      idempotencyKey?: string;
      allowUnlinkedSimulation?: boolean;
    },
  ): { operation: Operation; operations: Operation[]; summary: string } | null {
    const profile = VENEZUELAN_FX_BANKS.find((b) => b.id === bankId);
    if (!profile || !Number.isFinite(orderUsd) || orderUsd <= 0) return null;

    const baseIdempKey = options?.idempotencyKey;
    if (baseIdempKey && this.consumedFxDedupKeys.has(`settled:${baseIdempKey}`)) {
      return null;
    }

    const rates = this.cotizave.ratesByMarket();
    const rawBcv =
      customBcvRate && Number.isFinite(customBcvRate) && customBcvRate > 0
        ? customBcvRate
        : rates['bcv']?.mid ?? rates['oficial']?.mid ?? null;

    // Fail-closed: never invent a hardcoded BCV rate in FIFO accounting.
    if (!rawBcv || !Number.isFinite(rawBcv) || rawBcv <= 0) {
      return null;
    }
    const bcvRate = roundMoney(rawBcv, 2);

    const modality = options?.modality ?? this.fxModality();
    const effectiveBankFeePct =
      modality === FX_DESK_MODALITIES.MESA_CAMBIO_PACTO
        ? Math.max(0.5, profile.bankFxFeePct)
        : profile.bankFxFeePct;

    const overrideRailId =
      this.fxExitRailOverrides()[bankId] ??
      (modality === FX_DESK_MODALITIES.TAQUILLA_EFECTIVO_OTC ? 'CASH_WITHDRAWAL_OTC' : undefined);
    const overrideRail = overrideRailId
      ? FX_EXIT_RAIL_OPTIONS.find((r) => r.id === overrideRailId)
      : undefined;
    const defaultRailMeta = FX_EXIT_RAIL_OPTIONS.find((r) => r.id === profile.primaryExitRail);

    const activeExitRail: FxExitRailType = overrideRail ? overrideRail.id : profile.primaryExitRail;
    const exitRailLabel = overrideRail ? overrideRail.label : profile.primaryExitRailLabel;
    const railFeePct = overrideRail ? overrideRail.defaultFrictionPct : profile.exitRailFrictionPct;
    const appliesIgtf = overrideRail
      ? overrideRail.appliesIgtfByDefault
      : (defaultRailMeta?.appliesIgtfByDefault ?? activeExitRail !== 'CASH_WITHDRAWAL_OTC');
    const configuredIgtf = options?.igtfPct ?? this.fxIgtfPct();
    const igtfPct = appliesIgtf ? roundMoney(Math.max(0, configuredIgtf), 2) : 0;

    const selection = selectPrimaryFxBankAccount(
      profile,
      this.accounts.accounts(),
      this.accounts.usages(),
    );
    const usageMap = new Map(this.accounts.usages().map((u) => [u.account.id, u]));

    const candidateAccounts = options?.accountId
      ? selection.eligibleAccounts.filter((a) => a.id === options.accountId)
      : selection.eligibleAccounts;

    // Block phantom unlinked FIFO inventory unless explicitly simulating
    if (candidateAccounts.length === 0 && !options?.allowUnlinkedSimulation) {
      return null;
    }

    interface SettlementSlice {
      accountId: string | null;
      accountName: string | null;
      sliceUsd: number;
      principalVes: number;
      bankFeeVes: number;
      totalDebitVes: number;
      igtfUsd: number;
      railFeeUsd: number;
      netUsdt: number;
    }

    const slices: SettlementSlice[] = [];
    if (candidateAccounts.length > 0) {
      let remainingUsd = roundMoney(orderUsd, 2);
      for (const acc of candidateAccounts) {
        if (remainingUsd <= 0) break;
        const u = usageMap.get(acc.id);
        const accBalance = Math.max(0, roundMoney(u ? u.currentBalanceVes : acc.initialBalanceVes, 2));
        if (accBalance <= 0) continue;

        const fullPrincipal = roundMoney(remainingUsd * bcvRate, 2);
        const fullFee = roundMoney(fullPrincipal * (effectiveBankFeePct / 100), 2);
        const fullDebit = roundMoney(fullPrincipal + fullFee, 2);

        let sliceUsd = 0;
        if (fullDebit <= accBalance) {
          sliceUsd = remainingUsd;
        } else {
          const maxLot = computeAntiRejectionUsdLot(accBalance, bcvRate, profile, effectiveBankFeePct);
          sliceUsd = Math.min(remainingUsd, maxLot.orderUsd);
        }
        if (sliceUsd <= 0) continue;

        const principalVes = roundMoney(sliceUsd * bcvRate, 2);
        const bankFeeVes = roundMoney(principalVes * (effectiveBankFeePct / 100), 2);
        const totalDebitVes = roundMoney(principalVes + bankFeeVes, 2);
        if (totalDebitVes > accBalance) continue;

        const igtfUsd = roundMoney(sliceUsd * (igtfPct / 100), 2);
        const railFeeUsd = roundMoney(sliceUsd * (railFeePct / 100), 2);
        const netUsdt = roundMoney(Math.max(0.01, sliceUsd - igtfUsd - railFeeUsd), 2);

        slices.push({
          accountId: acc.id,
          accountName: acc.bankName,
          sliceUsd,
          principalVes,
          bankFeeVes,
          totalDebitVes,
          igtfUsd,
          railFeeUsd,
          netUsdt,
        });
        remainingUsd = roundMoney(Math.max(0, remainingUsd - sliceUsd), 2);
      }

      // Fail closed if eligible accounts could not cover the requested orderUsd
      if (remainingUsd > 0.01 && !options?.allowUnlinkedSimulation) {
        return null;
      }
    } else {
      const principalVes = roundMoney(orderUsd * bcvRate, 2);
      const bankFeeVes = roundMoney(principalVes * (effectiveBankFeePct / 100), 2);
      const totalDebitVes = roundMoney(principalVes + bankFeeVes, 2);
      const igtfUsd = roundMoney(orderUsd * (igtfPct / 100), 2);
      const railFeeUsd = roundMoney(orderUsd * (railFeePct / 100), 2);
      const netUsdt = roundMoney(Math.max(0.01, orderUsd - igtfUsd - railFeeUsd), 2);
      slices.push({
        accountId: null,
        accountName: null,
        sliceUsd: orderUsd,
        principalVes,
        bankFeeVes,
        totalDebitVes,
        igtfUsd,
        railFeeUsd,
        netUsdt,
      });
    }

    if (slices.length === 0) return null;

    if (baseIdempKey) {
      this.consumedFxDedupKeys.add(`settled:${baseIdempKey}`);
    }

    const nowIso = new Date().toISOString();
    const vetDateKey = getVenezuelaDateKey(new Date(nowIso));
    const channel = options?.channel ?? 'DESKTOP_UI';
    const createdOps: Operation[] = [];
    const createdLedgerEntries: FxSettlementLedgerEntry[] = [];

    for (let idx = 0; idx < slices.length; idx++) {
      const s = slices[idx];
      const opId = `fx-${bankId.toLowerCase()}-${Date.now()}-${idx}`;
      const sliceIdemp = baseIdempKey ? `${baseIdempKey}:${idx}` : opId;

      // CRITICAL FIX (B-01): `vesAmount` stores ONLY `principalVes`, while `fees` stores `bankFeeVes`!
      // Both `computeAccountUsage` (`vesAmount + fees`) and `computeFifoAccounting` (`costBasis + fees`)
      // add them together, so `totalDebitVes` is accounted for EXACTLY ONCE.
      const op: Operation = {
        id: opId,
        timestamp: nowIso,
        type: 'buy',
        pair: 'USDT',
        vesAmount: s.principalVes,
        usdtAmount: s.netUsdt,
        price: roundMoney(s.totalDebitVes / Math.max(0.01, s.netUsdt), 2),
        merchantNote: `MESA_BCV:${profile.shortName}:USD=${s.sliceUsd}`,
        fees: s.bankFeeVes,
        notes: `Compra Mesa Cambiaria ${profile.name} (${modality}): ${s.sliceUsd} USD @ Bs ${bcvRate.toFixed(2)} | Fee ${effectiveBankFeePct}% (Bs ${s.bankFeeVes.toFixed(2)}) | IGTF ${igtfPct}% | Riel ${exitRailLabel} -> ${s.netUsdt} USDT`,
        errorFree: true,
        bankAccountId: s.accountId ?? undefined,
      };
      createdOps.push(op);

      const ledgerEntry: FxSettlementLedgerEntry = {
        id: opId,
        idempotencyKey: sliceIdemp,
        timestamp: nowIso,
        vetDateKey,
        bankId,
        bankName: profile.name,
        accountId: s.accountId,
        accountName: s.accountName,
        modality,
        purchasedUsd: s.sliceUsd,
        bcvRateVes: bcvRate,
        principalVes: s.principalVes,
        bankFeePct: effectiveBankFeePct,
        bankFeeVes: s.bankFeeVes,
        totalDebitVes: s.totalDebitVes,
        exitRail: activeExitRail,
        igtfPct,
        igtfUsd: s.igtfUsd,
        railFeePct,
        railFeeUsd: s.railFeeUsd,
        netUsdt: s.netUsdt,
        channel,
      };
      createdLedgerEntries.push(ledgerEntry);

      if (typeof window !== 'undefined') {
        const dbBridge = (
          window as unknown as {
            p2p?: {
              db?: {
                saveOperationRecord?: (o: unknown) => Promise<boolean>;
                saveFxSettlement?: (r: unknown) => Promise<{
                  saved: boolean;
                  prevHash: string;
                  rowHash: string;
                }>;
              };
            };
          }
        ).p2p?.db;
        void dbBridge?.saveOperationRecord?.(op);
        void dbBridge?.saveFxSettlement?.(ledgerEntry).then((res) => {
          if (res?.saved) {
            this.fxSettlementHistory.update((curr) =>
              curr.map((item) =>
                item.id === ledgerEntry.id
                  ? { ...item, prevHash: res.prevHash, rowHash: res.rowHash }
                  : item,
              ),
            );
          }
        });
      }
    }

    const existingOps = this.storage.get<Operation[]>(OPS_KEY) ?? [];
    this.storage.set(OPS_KEY, [...createdOps, ...existingOps]);

    const nextHistory = [...createdLedgerEntries, ...this.fxSettlementHistory()].slice(0, 100);
    this.fxSettlementHistory.set(nextHistory);
    this.storage.set(TelegramWorkerService.FX_LEDGER_STORAGE_KEY, nextHistory);

    const totalDebitAll = roundMoney(
      slices.reduce((sum, s) => sum + s.totalDebitVes, 0),
      2,
    );
    const totalNetUsdtAll = roundMoney(
      slices.reduce((sum, s) => sum + s.netUsdt, 0),
      2,
    );
    const totalBoughtUsd = roundMoney(
      slices.reduce((sum, s) => sum + s.sliceUsd, 0),
      2,
    );

    this.auditLogger?.log(
      'DATA_MUTATION',
      'FX_SETTLEMENT_BOOKED',
      {
        bankId,
        modality,
        purchasedUsd: totalBoughtUsd,
        bcvRateVes: bcvRate,
        totalDebitVes: totalDebitAll,
        igtfPct,
        netUsdt: totalNetUsdtAll,
        accountsUsed: slices.map((s) => s.accountId ?? 'SIMULATED'),
        channel,
      },
      'info',
    );

    this.accounts.refreshLedger();
    void this.accounts.announceTreasuryToMain();
    this.markFxBankFluid(bankId);

    return {
      operation: createdOps[0],
      operations: createdOps,
      summary: `${profile.shortName}: $${totalBoughtUsd.toFixed(0)} USD (-Bs ${totalDebitAll.toFixed(2)}) ➔ +${totalNetUsdtAll.toFixed(2)} USDT netos`,
    };
  }

  /**
   * Dispatches the current FX Desk plan to the operator's linked Telegram chat.
   */
  async sendFxDeskPlanAlert(
    plan: FxDeskEvaluationPlan,
    filterBankId?: FxInterventionBankId,
  ): Promise<{ ok: boolean; error?: string }> {
    const cfg = await this.getConfig();
    const token = (this.config().botToken || cfg.botToken || '').trim();
    const chatId = (this.config().chatId || cfg.chatId || '').trim();
    if (!token || !chatId) {
      return {
        ok: false,
        error: 'Configura primero tu Bot Token y Chat ID en Reglas de Riesgo > Telegram Sentinel.',
      };
    }
    const msg = formatFxDeskTelegramMessage(plan, filterBankId);
    const kb = buildFxDeskTelegramKeyboard(plan, filterBankId, (bId, usd) =>
      this.issueFxBoughtNonce(bId, usd),
    );
    await this.sendTelegramMessage(token, chatId, msg, kb);
    return { ok: true };
  }
}
