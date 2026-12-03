import { z } from 'zod';

/**
 * Zod schemas for MCP Tool inputs and outputs.
 * Strict validation with descriptive error boundaries.
 */

export const CalculateSpreadInputSchema = z.object({
  buyPrice: z.number().positive('El precio de compra debe ser mayor a 0'),
  sellPrice: z.number().positive('El precio de venta debe ser mayor a 0'),
  makerFeePct: z.number().min(0).default(0),
  takerFeePct: z.number().min(0).default(0),
});
export type CalculateSpreadInput = z.infer<typeof CalculateSpreadInputSchema>;

// No measurement defaults here either.
//
// These four fields were `.default(5000)`, `.default(100)`, `.default(0)` and
// `.default(2000)`. Three of them are measurements of the caller's real situation —
// capital held, exposure carried, counterparty quality — and the fourth is a risk
// limit the user never chose. `simulate_trade_impact` then answered
// `verdict: 'SAFE_TO_EXECUTE'` from them, which is not a wrong number but a
// licence to move money.
//
// `consecutiveLosses: 0` stays as a default: it is an event count the caller is
// expected to track, and "no losses reported" is a defensible reading of silence in
// a way "you hold no exposure" is not.
//
// Optional in the schema, absent at the call site → the handler declares
// `UNAVAILABLE` with `missing_evidence:*`. See the handlers.
export const EvaluateTradeRiskInputSchema = z.object({
  tradeAmountUsdt: z.number().positive('El monto a operar debe ser mayor a 0 USDT'),
  fiatCurrency: z.enum(['VES', 'COP', 'USD']).default('VES'),
  counterpartyScore: z.number().min(0).max(100).optional(),
  currentCapitalUsdt: z.number().positive().optional(),

  // Engine state, measured by the caller. No defaults here on purpose.
  //
  // `evaluate()` runs five rules. Only rule 1 (`tradeRiskPct`) was ever fed a real
  // number from this tool; the other four read hardcoded constants:
  // `dailyLossPct: 0` vs a cap of 10, `consecutiveErrors` capped at 2 vs a limit of
  // 3, `currentSpread: 1.25` vs a floor of 0.5, `openOps: 1` vs a cap of 3. Every one
  // of those constants sits on the safe side of its threshold, so rules 2-5 could
  // not fire at all and the tool answered ALLOW while asserting a clean day nobody
  // measured. `dailyLossPct: 0` on a day that lost 40% was the exact mirror of
  // `currentExposureUsdt: 0` in `SimulateTradeImpact`.
  //
  // These four are therefore caller-reported state. Without them the tool says it
  // cannot run the engine, instead of running it on invented numbers.
  //
  // Unit note: `currentSpreadPct` is compared against the desk's `minSpread` floor
  // with no conversion, so it must already be in that unit (VES per USDT). A pct
  // versus an absolute rate is a pre-existing ambiguity in this codebase, not
  // something this schema resolves by guessing.
  currentSpreadPct: z.number().min(0).optional(),
  openOps: z.number().int().min(0).optional(),
  dailyLossPct: z.number().min(0).optional(),
  consecutiveErrors: z.number().int().min(0).optional(),
});
export type EvaluateTradeRiskInput = z.infer<typeof EvaluateTradeRiskInputSchema>;

export const SimulateTradeImpactInputSchema = z.object({
  proposedTradeAmountUsdt: z.number().positive('El monto propuesto debe ser mayor a 0'),
  currentExposureUsdt: z.number().min(0).optional(),
  maxDailyExposureLimitUsdt: z.number().positive().optional(),
  consecutiveLosses: z.number().min(0).default(0),
});
export type SimulateTradeImpactInput = z.infer<typeof SimulateTradeImpactInputSchema>;

export const ConsultZkMarketMeshInputSchema = z.object({
  rawIdentifier: z.string().min(3, 'Identificador demasiado corto'),
  saltDomain: z.string().optional(),
});
export type ConsultZkMarketMeshInput = z.infer<typeof ConsultZkMarketMeshInputSchema>;

export const ForecastVolatilityWindowInputSchema = z.object({
  parallelRate: z.number().positive(),
  bcvRate: z.number().positive(),
  // No defaults here on purpose.
  //
  // `currentSpreadPct` was `z.number().default(1.2)` and it was ALSO dead: the
  // handler never read it. So the default did not merely invent a measurement, it
  // advertised to the agent a parameter it could fill with a real spread and have
  // it discarded silently. The spread this tool reasons about is derived from
  // `parallelRate` vs `bcvRate`, which are both required.
  //
  // `askDepthUsdt`/`bidDepthUsdt` were `default(5000)`/`default(4500)` and those
  // ARE read, to build the depth ratio. A fabricated book makes a thin market look
  // deep, which is fail-silent in the dangerous direction.
  //
  // Depth is optional in the schema but required for a directional forecast: see
  // the `missing_evidence:bookDepth` branch in the handler. That is deliberate —
  // an agent must be able to call this tool and be told "I can't forecast that"
  // instead of being handed a verdict on a book it never measured.
  askDepthUsdt: z.number().min(0).optional(),
  bidDepthUsdt: z.number().min(0).optional(),
});
export type ForecastVolatilityWindowInput = z.infer<typeof ForecastVolatilityWindowInputSchema>;

export const CalculateDeltaNeutralHedgeInputSchema = z.object({
  vesBalance: z.number().positive(),
  usdtReferencePrice: z.number().positive(),
  targetHedgePct: z.number().min(10).max(100).default(100),
});
export type CalculateDeltaNeutralHedgeInput = z.infer<typeof CalculateDeltaNeutralHedgeInputSchema>;

export const TriggerKillswitchInputSchema = z.object({
  reason: z.string().min(3, 'Se requiere un motivo detallado'),
  source: z.string().default('MCP_CLIENT'),
  humanConfirm: z.boolean({ message: 'humanConfirm es requerido (Human-in-the-loop)' }),
  confirmToken: z.string().optional(),
});
export type TriggerKillswitchInput = z.infer<typeof TriggerKillswitchInputSchema>;

export const AddOperationEntryInputSchema = z.object({
  side: z.enum(['buy', 'sell']),
  vesAmount: z.number().min(0),
  usdtAmount: z.number().min(0),
  price: z.number().positive(),
  notes: z.string().optional(),
  counterpartyName: z.string().optional(),
  humanConfirm: z.boolean({ message: 'humanConfirm es requerido (Human-in-the-loop)' }),
  confirmToken: z.string().optional(),
});
export type AddOperationEntryInput = z.infer<typeof AddOperationEntryInputSchema>;

// --- Phase 2: Venezuelan Rates & BCV Monitoring ---

export const GetBcvRatesInputSchema = z.object({
  cacheFallback: z.boolean().default(true),
});
export type GetBcvRatesInput = z.infer<typeof GetBcvRatesInputSchema>;

export const GetParallelRatesInputSchema = z.object({
  includeSources: z.array(z.string()).optional(),
});
export type GetParallelRatesInput = z.infer<typeof GetParallelRatesInputSchema>;

export const CalculateRateGapInputSchema = z.object({
  parallelRate: z.number().positive('La tasa paralela debe ser mayor a 0'),
  bcvRate: z.number().positive('La tasa BCV debe ser mayor a 0'),
});
export type CalculateRateGapInput = z.infer<typeof CalculateRateGapInputSchema>;

export const CheckBcvInterventionWindowInputSchema = z.object({
  testTimestamp: z.string().optional(),
});
export type CheckBcvInterventionWindowInput = z.infer<typeof CheckBcvInterventionWindowInputSchema>;

export const AutofillTradeReferenceInputSchema = z.object({
  side: z.enum(['BUY', 'SELL']),
  targetMarginPct: z.number().min(0).max(50).default(1.0),
  fallbackRate: z.number().positive().optional(),
});
export type AutofillTradeReferenceInput = z.infer<typeof AutofillTradeReferenceInputSchema>;

// --- Phase 3: Crypto Market Data & Microstructure (p2p-crypto-market) ---

export const GetBinanceP2POrderbookInputSchema = z.object({
  fiat: z.string().default('VES'),
  asset: z.string().default('USDT'),
  rows: z.number().int().min(1).max(50).default(10),
});
export type GetBinanceP2POrderbookInput = z.infer<typeof GetBinanceP2POrderbookInputSchema>;

export const DetectUsdtDepegInputSchema = z.object({
  spotUsdtPrice: z.number().positive().optional(),
  thresholdPct: z.number().positive().max(5.0).default(0.2),
});
export type DetectUsdtDepegInput = z.infer<typeof DetectUsdtDepegInputSchema>;

export const RecommendCompetitivePricingInputSchema = z.object({
  side: z.enum(['BUY', 'SELL']),
  strategy: z.enum(['TOP_1', 'TOP_2', 'TOP_3', 'MATCH']).default('TOP_1'),
  stepVes: z.number().min(0.001).default(0.01),
  targetMarginPct: z.number().min(0.1).max(20.0).default(1.0),
  breakEvenPrice: z.number().positive().optional(),
  currentMarketMid: z.number().positive().optional(),
});
export type RecommendCompetitivePricingInput = z.infer<
  typeof RecommendCompetitivePricingInputSchema
>;

export const AnalyzeOrderbookPressureInputSchema = z.object({
  fiat: z.string().default('VES'),
  asset: z.string().default('USDT'),
  rows: z.number().int().min(1).max(20).default(20),
  bidDepthUsdt: z.number().min(0).optional(),
  askDepthUsdt: z.number().min(0).optional(),
  includeSpoofCheck: z.boolean().default(true),
});
export type AnalyzeOrderbookPressureInput = z.infer<typeof AnalyzeOrderbookPressureInputSchema>;

// --- Phase 4: Portfolio Management & Risk Stress Testing (p2p-portfolio-risk) ---

export const StressTestPortfolioInputSchema = z.object({
  usdtCapital: z.number().min(0).default(5000),
  vesCapital: z.number().min(0).default(150000),
  referenceRate: z.number().positive().default(79.5),
  devaluationScenariosPct: z.array(z.number().positive()).optional().default([5, 10, 20]),
  hedgedPct: z.number().min(0).max(100).default(0),
});
export type StressTestPortfolioInput = z.infer<typeof StressTestPortfolioInputSchema>;

export const RebalanceCapitalAllocationInputSchema = z.object({
  totalCapitalUsdt: z.number().positive().default(10000),
  referenceRate: z.number().positive().default(79.5),
  riskMode: z.enum(['CONSERVATIVE', 'AGGRESSIVE', 'BALANCED']).default('BALANCED'),
  hourOfDay: z.number().int().min(0).max(23).optional(),
});
export type RebalanceCapitalAllocationInput = z.infer<typeof RebalanceCapitalAllocationInputSchema>;

export const AuditCounterpartyExposureInputSchema = z.object({
  counterpartyAlias: z.string().optional(),
  historicalTradesCount: z.number().int().min(0).max(5000).default(25),
  disputeThresholdPct: z.number().min(1).max(50).default(5.0),
  maxConcentrationPct: z.number().min(5).max(100).default(20.0),
  operations: z
    .array(
      z.object({
        counterparty: z.string(),
        usdtAmount: z.number().nonnegative(),
        disputed: z.boolean().optional(),
        titularMismatch: z.boolean().optional(),
      }),
    )
    .optional(),
});
export type AuditCounterpartyExposureInput = z.infer<typeof AuditCounterpartyExposureInputSchema>;

export const ProjectCompoundRunwayInputSchema = z.object({
  initialCapitalUsdt: z.number().positive().default(5000),
  netMarginPctPerCycle: z.number().positive().max(10).default(0.8),
  cyclesPerDay: z.number().positive().max(10).default(1.5),
  operationalDays: z.number().int().min(7).max(365).default(60),
  reinvestmentRatePct: z.number().min(0).max(100).default(100),
  monthlyFixedExpensesUsdt: z.number().min(0).default(300),
  dailyBankLimitVes: z.number().positive().optional().default(1500000),
});
export type ProjectCompoundRunwayInput = z.infer<typeof ProjectCompoundRunwayInputSchema>;

// --- Phase 5: Google Workspace Integration (p2p-google-workspace) ---

export const GdriveBackupReceiptInputSchema = z.object({
  tradeId: z.string().min(1, 'tradeId es requerido'),
  counterparty: z.string().default('Contraparte Desconocida'),
  imageData: z.string().min(4, 'imageData (base64 o contenido) es requerido'),
  fileName: z.string().optional(),
  mimeType: z
    .enum(['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
    .default('image/png'),
  folderId: z.string().optional(),
  amountVes: z.number().optional(),
  amountUsdt: z.number().optional(),
  bank: z.string().optional(),
  timestamp: z.string().optional(),
});
export type GdriveBackupReceiptInput = z.infer<typeof GdriveBackupReceiptInputSchema>;

export const GsheetsSyncTradeInputSchema = z.object({
  spreadsheetId: z.string().optional().default('1p2p_Ledger_Master_Spreadsheet'),
  sheetName: z.string().default('Operaciones P2P'),
  trade: z.object({
    id: z.string().min(1),
    timestamp: z.string().optional(),
    side: z.enum(['BUY', 'SELL']),
    bank: z.string().default('Pago Móvil'),
    rate: z.number().positive(),
    vesAmount: z.number().positive(),
    usdtAmount: z.number().positive(),
    grossSpreadPct: z.number().optional().default(0),
    netProfitUsdt: z.number().optional().default(0),
    counterparty: z.string().default('Anónimo'),
    referenceNumber: z.string().optional().default('N/A'),
    status: z.enum(['COMPLETED', 'DISPUTED', 'CANCELLED']).default('COMPLETED'),
  }),
});
export type GsheetsSyncTradeInput = z.infer<typeof GsheetsSyncTradeInputSchema>;

export const GdriveSyncDbBackupInputSchema = z.object({
  backupType: z.enum(['ledger_json', 'sqlite_dump', 'audit_snapshot']).default('ledger_json'),
  dataPayload: z.string().min(2, 'dataPayload no puede estar vacío'),
  folderId: z.string().optional(),
  folderPath: z.string().optional(),
  encrypt: z.boolean().default(false),
});
export type GdriveSyncDbBackupInput = z.infer<typeof GdriveSyncDbBackupInputSchema>;

// ─── Institutional 10 MCP Servers: New High-Impact Schemas ───

export const ScreenWalletAddressInputSchema = z.object({
  address: z.string().min(10, 'Dirección de billetera inválida'),
  network: z.enum(['TRC20', 'ERC20', 'BEP20', 'POLYGON', 'SOL']).default('TRC20'),
  expectedAmountUsdt: z.number().positive().optional(),
});
export type ScreenWalletAddressInput = z.infer<typeof ScreenWalletAddressInputSchema>;

export const InspectTxTaintInputSchema = z.object({
  txHash: z.string().min(16, 'Hash de transacción inválido'),
  chain: z.enum(['TRON', 'ETHEREUM', 'BSC', 'POLYGON']).default('TRON'),
});
export type InspectTxTaintInput = z.infer<typeof InspectTxTaintInputSchema>;

export const FetchCrossExchangeSpreadInputSchema = z.object({
  fiat: z.enum(['VES', 'COP', 'USD']).default('VES'),
  asset: z.enum(['USDT', 'BTC']).default('USDT'),
  paymentMethod: z.string().default('Pago Movil'),
  minMerchantTrades: z.number().min(0).default(50),
});
export type FetchCrossExchangeSpreadInput = z.infer<typeof FetchCrossExchangeSpreadInputSchema>;

export const VerifyInboundTransferInputSchema = z.object({
  referenceNumber: z.string().min(4, 'Número de referencia bancaria requerido'),
  amountVes: z.number().positive('El monto en VES debe ser positivo'),
  bankCode: z.string().default('0102'),
  senderPhone: z.string().optional(),
  senderCedula: z.string().optional(),
});
export type VerifyInboundTransferInput = z.infer<typeof VerifyInboundTransferInputSchema>;

export const CompileDisputeDossierInputSchema = z.object({
  orderId: z.string().min(3, 'Order ID requerido'),
  disputeReason: z.enum([
    'THIRD_PARTY_PAYMENT',
    'UNRELEASED_CRYPTO',
    'FAKE_RECEIPT',
    'INCORRECT_AMOUNT',
  ]),
  bankReference: z.string().optional(),
  amountUsdt: z.number().positive(),
  amountVes: z.number().positive(),
  counterpartyNick: z.string(),
  chatLogSummary: z.string().optional(),
});
export type CompileDisputeDossierInput = z.infer<typeof CompileDisputeDossierInputSchema>;

export const EvaluateAccountSaturationInputSchema = z.object({
  bankId: z.string().min(1, 'bankId requerido'),
  currentDailyVes: z.number().min(0),
  dailyLimitVes: z.number().positive(),
  hourlyTransactionCount: z.number().min(0).default(0),
  incomingAmountVes: z.number().min(0).optional(),
});
export type EvaluateAccountSaturationInput = z.infer<typeof EvaluateAccountSaturationInputSchema>;

export const DispatchOrderInstructionsInputSchema = z.object({
  orderId: z.string().min(3),
  channel: z.enum(['TELEGRAM', 'WHATSAPP', 'BINANCE_CHAT']).default('TELEGRAM'),
  recipientContact: z.string().min(5),
  bankName: z.string(),
  accountHolder: z.string(),
  accountNumberOrPhone: z.string(),
  amountVes: z.number().positive(),
  termsNote: z.string().optional(),
});
export type DispatchOrderInstructionsInput = z.infer<typeof DispatchOrderInstructionsInputSchema>;

export const LookupCounterpartyReputationInputSchema = z.object({
  documentId: z.string().min(4, 'Cédula o RIF requerido'),
  phoneNumber: z.string().optional(),
  bankAccountNumber: z.string().optional(),
});
export type LookupCounterpartyReputationInput = z.infer<
  typeof LookupCounterpartyReputationInputSchema
>;

// ─── Compliance, Multichannel & Proof Reader Schemas ───

export const CheckBankOperationalStatusInputSchema = z.object({
  bankCodes: z.array(z.string()).optional(),
  includePaymentNetworks: z.boolean().default(true),
});
export type CheckBankOperationalStatusInput = z.infer<typeof CheckBankOperationalStatusInputSchema>;

export const CheckCounterpartyBlacklistInputSchema = z.object({
  cedula: z.string().optional(),
  phone: z.string().optional(),
  accountNumber: z.string().optional(),
  alias: z.string().optional(),
});
export type CheckCounterpartyBlacklistInput = z.infer<typeof CheckCounterpartyBlacklistInputSchema>;

export const RegisterBlacklistedEntityInputSchema = z.object({
  identifierType: z.enum(['CEDULA', 'PHONE', 'ACCOUNT_NUMBER', 'BINANCE_ALIAS']),
  identifierValue: z.string().min(3, 'El valor del identificador debe tener al menos 3 caracteres'),
  counterpartyName: z.string().optional(),
  fraudCategory: z.enum([
    'TRIANGULATION_SCAM',
    'THIRD_PARTY_PAYER',
    'CHARGEBACK_ATTEMPT',
    'IDENTITY_THEFT',
    'OTHER',
  ]),
  incidentNotes: z.string().optional(),
  riskLevel: z.enum(['CRITICAL', 'HIGH', 'MEDIUM']).default('CRITICAL'),
  humanConfirm: z.boolean({ message: 'humanConfirm es requerido (Human-in-the-loop)' }),
  confirmToken: z.string().optional(),
});
export type RegisterBlacklistedEntityInput = z.infer<typeof RegisterBlacklistedEntityInputSchema>;

export const SendMultichannelAlertInputSchema = z.object({
  channel: z.enum(['TELEGRAM', 'WHATSAPP', 'PUSH', 'ALL']).default('TELEGRAM'),
  priority: z.enum(['INFO', 'ALERT', 'CRITICAL_ACTION']).default('ALERT'),
  title: z.string().min(3),
  messageMarkdown: z.string().min(5),
  actionButtons: z
    .array(
      z.object({
        label: z.string(),
        callbackAction: z.string(),
      }),
    )
    .optional(),
  orderId: z.string().optional(),
});
export type SendMultichannelAlertInput = z.infer<typeof SendMultichannelAlertInputSchema>;

export const ProcessRemoteSentinelCommandInputSchema = z.object({
  rawText: z.string().min(3, 'Comando de texto no puede estar vacío'),
  senderId: z.string().default('ADMIN'),
  channel: z.enum(['TELEGRAM', 'WHATSAPP', 'VOICE_TRANSCRIPTION']).default('TELEGRAM'),
  humanConfirm: z.boolean().default(true),
});
export type ProcessRemoteSentinelCommandInput = z.infer<
  typeof ProcessRemoteSentinelCommandInputSchema
>;

export const AuditPaymentProofOcrInputSchema = z.object({
  ocrRawText: z.string().min(5, 'Texto OCR requerido'),
  expectedAmountVes: z.number().positive('Monto esperado debe ser positivo'),
  expectedBank: z.string().optional(),
  expectedPayerName: z.string().optional(),
  expectedPayerIdDoc: z.string().optional(),
  orderId: z.string().min(2),
});
export type AuditPaymentProofOcrInput = z.infer<typeof AuditPaymentProofOcrInputSchema>;

export const AuditAndRiskAnalyticsInputSchema = z.object({
  timeframeDays: z.number().positive().default(7),
  minSpreadThresholdPct: z.number().positive().default(0.5),
  focusArea: z.enum(['ALL', 'RISK_HOURS', 'SPREAD_COMPLIANCE']).default('ALL'),
  sampleEvents: z
    .array(
      z.object({
        timestamp: z.union([z.string(), z.number()]),
        severity: z.string().optional(),
        action: z.string().optional(),
        category: z.string().optional(),
        createdAt: z.number().optional(),
      }),
    )
    .optional(),
  sampleOperations: z
    .array(
      z.object({
        id: z.string().optional(),
        timestamp: z.union([z.string(), z.number()]),
        side: z.string().optional(),
        fiatAmount: z.number().optional(),
        cryptoAmount: z.number().optional(),
        price: z.number().optional(),
        bank: z.string().optional(),
        netSpreadPct: z.number().optional(),
        rawJson: z.string().optional(),
        createdAt: z.number().optional(),
      }),
    )
    .optional(),
});
export type AuditAndRiskAnalyticsInput = z.infer<typeof AuditAndRiskAnalyticsInputSchema>;

// ===========================================================================
// p2p-ad-automaker Schemas (Institutional Repricer & Ad Management)
// ===========================================================================

export const EvaluateAdRepricingInputSchema = z.object({
  side: z.enum(['BUY', 'SELL']),
  fiat: z.string().default('VES'),
  asset: z.string().default('USDT'),
  targetRank: z.enum(['TOP_1', 'TOP_2', 'TOP_3']).default('TOP_2'),
  stepVes: z.number().positive().default(0.05),
  minSpreadPct: z.number().min(0).default(0.5), // Golden Rule floor
  breakEvenFloorPrice: z.number().min(0).default(0),
  minCompetitorOrderLimitUsdt: z.number().min(0).default(200), // Anti-spoofing limit
  minCompetitorFinishRatePct: z.number().min(0).max(100).default(90), // Anti-spoofing finish rate
  bcvInterventionActive: z.boolean().default(false),
  accountSaturationPct: z.number().min(0).max(100).default(0),
  competitorOrders: z
    .array(
      z.object({
        advNo: z.string().optional(),
        price: z.number().positive(),
        surplusAmount: z.number().optional(),
        minSingleTransAmount: z.number().optional(),
        maxSingleTransAmount: z.number().optional(),
        finishRate: z.number().optional(),
        advertiserName: z.string().optional(),
      }),
    )
    .optional(),
});
export type EvaluateAdRepricingInput = z.infer<typeof EvaluateAdRepricingInputSchema>;

export const PublishAdPriceInputSchema = z.object({
  adId: z.string().min(1, 'Se requiere adId'),
  exchange: z.enum(['BINANCE', 'BYBIT']).default('BINANCE'),
  side: z.enum(['BUY', 'SELL']),
  newPrice: z.number().positive('Precio debe ser mayor a 0'),
  expectedPreviousPrice: z.number().positive().optional(),
  maxPriceDeviationPct: z.number().min(0.1).max(10).default(3.0), // Circuit breaker for fat-finger prices
  dryRun: z.boolean().default(false),
  rationale: z.string().optional(),
});
export type PublishAdPriceInput = z.infer<typeof PublishAdPriceInputSchema>;

export const ToggleAdStatusInputSchema = z.object({
  adId: z.string().min(1, 'Se requiere adId'),
  exchange: z.enum(['BINANCE', 'BYBIT']).default('BINANCE'),
  action: z.enum(['PAUSE', 'RESUME', 'CLOSE']),
  reason: z.enum([
    'ACCOUNT_SATURATION',
    'BCV_INTERVENTION',
    'KILLSWITCH_TRIGGERED',
    'SPREAD_UNVIABLE',
    'OPERATOR_MANUAL',
    'SCHEDULED_MAINTENANCE',
  ]),
  notes: z.string().optional(),
  humanConfirm: z.boolean().default(true),
});
export type ToggleAdStatusInput = z.infer<typeof ToggleAdStatusInputSchema>;

export const AuditAdCompetitivenessInputSchema = z.object({
  adId: z.string().min(1),
  myCurrentPrice: z.number().positive(),
  side: z.enum(['BUY', 'SELL']),
  competitors: z.array(
    z.object({
      price: z.number().positive(),
      merchantName: z.string().optional(),
      minLimitVes: z.number().optional(),
      maxLimitVes: z.number().optional(),
      finishRatePct: z.number().optional(),
    }),
  ),
  desiredRank: z.enum(['TOP_1', 'TOP_2', 'TOP_3']).default('TOP_2'),
});
export type AuditAdCompetitivenessInput = z.infer<typeof AuditAdCompetitivenessInputSchema>;

// ==========================================
// 9 HIGH-VALUE QUANTITATIVE & OPERATIONAL TOOLS
// ==========================================

/**
 * A synthetic-stable curve: spot leg plus P2P leg, both measured.
 *
 * This schema previously described an FX currency-pair engine (`sourceAsset` /
 * `reverseExchangeRate` / `reverseFeePct`) — a shape nothing in this repo sends
 * and that `scanSyntheticStableCurves` cannot consume. Because it was optional,
 * a phantom quote passed the boundary and then read `spotRate` /
 * `p2pUsdtRateFiat` as `undefined`, yielding `NaN` cost and a zero-spread
 * "no opportunity" verdict on a route that was never measured.
 *
 * Every leg the engine reads is required here. A missing leg is not a zero
 * spread: the curve has to be rejected so the caller learns it, instead of
 * being priced with invented numbers.
 */
export const ScanSyntheticStableArbitrageInputSchema = z.object({
  pairs: z
    .array(
      z.object({
        targetAsset: z.enum(['USDT', 'USDC', 'FDUSD', 'EURC', 'PYUSD']),
        spotPair: z.string().min(1),
        spotRate: z.number().positive(),
        spotFeePct: z.number().min(0).optional(),
        p2pMakerFeePct: z.number().min(0).optional(),
        transferOrCashFrictionPct: z.number().min(0).optional(),
        p2pUsdtRateFiat: z.number().positive(),
        p2pTargetRateFiat: z.number().positive(),
        fiatCurrency: z.string().min(1).optional(),
        tradingCapitalUsd: z.number().positive().optional(),
      }),
    )
    .optional(),
  minNetSpreadPct: z.number().default(0.15),
});
export type ScanSyntheticStableArbitrageInput = z.infer<typeof ScanSyntheticStableArbitrageInputSchema>;

export const AuditDistressedLiquiditySniperInputSchema = z.object({
  ads: z.array(
    z.object({
      advId: z.string(),
      advertiserNo: z.string().optional(),
      merchantName: z.string(),
      orderType: z.enum(['BUY', 'SELL']),
      price: z.number().positive(),
      availableAmountCrypto: z.number().positive(),
      minLimitFiat: z.number().min(0),
      maxLimitFiat: z.number().positive(),
      paymentMethods: z.array(z.string()),
      fiatCurrency: z.string().optional(),
    }),
  ),
  fairMarketRate: z.number().positive(),
  minDislocationPct: z.number().default(0.8),
  maxTakerFeePct: z.number().default(0.1),
});
export type AuditDistressedLiquiditySniperInput = z.infer<typeof AuditDistressedLiquiditySniperInputSchema>;

export const QueryOtcDarkpoolSpreadInputSchema = z.object({
  quotes: z
    .array(
      z.object({
        venueId: z.string(),
        venueName: z.string(),
        venueType: z.enum(['BINANCE_P2P', 'BYBIT_P2P', 'ELDORADO_P2P', 'SYLO_P2P', 'PHYSICAL_CASH_DESK']),
        currencyPair: z.string(),
        buyRate: z.number().positive(),
        sellRate: z.number().positive(),
        makerFeePct: z.number().optional(),
        takerFeePct: z.number().optional(),
        transferOrCashFrictionPct: z.number().optional(),
        minTradeVolumeUsd: z.number().optional(),
        maxTradeVolumeUsd: z.number().optional(),
        locationCity: z.string().optional(),
      }),
    )
    .optional(),
  volumeUsd: z.number().positive().default(10000),
  minNetSpreadPct: z.number().default(1.2),
});
export type QueryOtcDarkpoolSpreadInput = z.infer<typeof QueryOtcDarkpoolSpreadInputSchema>;

export const RouteFintechPayrollSettlementInputSchema = z.object({
  platform: z.enum(['DEEL', 'WISE', 'PAYONEER', 'STRIPE', 'PAYPAL']).default('DEEL'),
  grossAmountUsd: z.number().positive(),
  payoutRail: z.enum(['USDT_TRC20', 'VES_PAGO_MOVIL', 'VES_TRANSFERENCIA', 'USD_CASH_DELIVERY']).default('VES_PAGO_MOVIL'),
  vesRatePerUsd: z.number().positive().optional(),
  clientTier: z.enum(['STANDARD', 'RECURRENT_REMOTE', 'CORPORATE_AGENCY']).default('STANDARD'),
  isVerifiedContractor: z.boolean().default(false),
});
export type RouteFintechPayrollSettlementInput = z.infer<typeof RouteFintechPayrollSettlementInputSchema>;

export const RecommendCounterpartyYieldPriceInputSchema = z.object({
  counterpartyId: z.string().min(1),
  baseMarketRate: z.number().positive(),
  orderType: z.enum(['BUY', 'SELL']),
  averageReleaseMinutes: z.number().min(0).default(15),
  completedTradesCount: z.number().min(0).default(50),
  disputeCount: z.number().min(0).default(0),
  monthlyVolumeUsd: z.number().min(0).default(5000),
  frictionScore: z.number().min(0).max(100).optional(),
  requestedAmountUsd: z.number().positive().default(1000),
});
export type RecommendCounterpartyYieldPriceInput = z.infer<typeof RecommendCounterpartyYieldPriceInputSchema>;

export const ProcessConciergeInquiryInputSchema = z.object({
  customerMessage: z.string().min(1, 'El mensaje del cliente no puede estar vacío'),
  deskRatePerUsd: z.number().positive().default(86.5),
  bankName: z.string().default('Banesco'),
  bankAccountDetails: z.string().default('0134-XXXX-XXXX-XXXX a nombre de Inversiones P2P'),
  quoteValidityMinutes: z.number().min(1).max(60).default(15),
});
export type ProcessConciergeInquiryInput = z.infer<typeof ProcessConciergeInquiryInputSchema>;

export const PredictBcvMacroRegimeInputSchema = z.object({
  bcvOfficialRate: z.number().positive(),
  parallelMarketRate: z.number().positive(),
  daysSinceLastIntervention: z.number().min(0).default(3),
  currentHourOfDayUtcMinus4: z.number().min(0).max(23).default(10),
  currentDayOfWeek: z.number().min(1).max(7).default(1),
  /**
   * No default on purpose.
   *
   * This was `z.number().positive().default(50000000)`. The caller omitted it and
   * the schema silently asserted that the BCV injects $50M per week, which the
   * tactical directive then rendered as "Inyección inminente estimada en $50M
   * USD". A made-up macro figure must never arrive by omission.
   */
  estimatedWeeklyBcvInjectionUsd: z.number().positive().optional(),
});
export type PredictBcvMacroRegimeInput = z.infer<typeof PredictBcvMacroRegimeInputSchema>;

export const OptimizeTreasuryIdleYieldInputSchema = z.object({
  totalUsdtInventory: z.number().min(0),
  currentlyCommittedUsdt: z.number().min(0).default(0),
  marketVelocity: z.enum(['LOW_OFFPEAK', 'NORMAL_FLOW', 'HIGH_SURGE']).default('LOW_OFFPEAK'),
  flexibleApyPct: z.number().positive().default(10.5),
  minimumSafetyBufferUsd: z.number().min(0).default(2500),
});
export type OptimizeTreasuryIdleYieldInput = z.infer<typeof OptimizeTreasuryIdleYieldInputSchema>;

export const ExecuteBrowserOperatorTaskInputSchema = z.object({
  targetSite: z.enum(['BANESCO_PANAMA', 'FACEBANK', 'SIMLY', 'MERCANTIL_PANAMA', 'BINANCE_P2P']),
  action: z.enum(['FETCH_RECENT_TRANSACTIONS', 'DOWNLOAD_ACCOUNT_STATEMENT', 'VERIFY_TRANSFER_REFERENCE', 'CHECK_BALANCE']),
  referenceToVerify: z.string().optional(),
  expectedAmount: z.number().positive().optional(),
  headless: z.boolean().default(true),
});
export type ExecuteBrowserOperatorTaskInput = z.infer<typeof ExecuteBrowserOperatorTaskInputSchema>;

// ==========================================
// FINANZAS 360 (HOMEL 360) INSTITUTIONAL TOOLS
// ==========================================

export const F360GetTreasurySummaryInputSchema = z.object({
  vaults: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        currency: z.enum(['USD', 'USDT', 'VES', 'EUR']),
        balance: z.number(),
        scope: z.enum(['all', 'personal', 'business']).optional(),
        isFixedAsset: z.boolean().optional(),
        channel: z.string().optional(),
      }),
    )
    .default([]),
  liabilities: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        remainingAmountUsd: z.number().min(0),
        dueDate: z.string().min(10),
        status: z.enum(['pending', 'partially_paid', 'paid', 'overdue']).optional(),
        scope: z.enum(['all', 'personal', 'business']).optional(),
      }),
    )
    .default([]),
  bcvRate: z.number().optional(),
  parallelRate: z.number().optional(),
  eurUsdRate: z.number().optional(),
  scope: z.enum(['all', 'personal', 'business']).default('all'),
  referenceDateIso: z.string().optional(),
});
export type F360GetTreasurySummaryInput = z.infer<typeof F360GetTreasurySummaryInputSchema>;

export const F360AnalyzeCasheaCapacityInputSchema = z.object({
  productPriceUsd: z.number().positive('El precio del producto debe ser mayor a 0'),
  level: z.number().int().min(1).max(6).default(1),
  creditLine: z.enum(['principal', 'cotidiana', 'vehicular']).default('principal'),
  installmentsCount: z.number().int().min(1).max(24).default(3),
  customInitialPercent: z.number().min(0).max(95).optional(),
  zeroInitialCampaign: z.boolean().default(false),
  biweeklySavingsCapacityUsd: z.number().min(0).default(0),
  expectedBiweeklyInflationPct: z.number().min(0).max(50).default(0),
  existingDueDatesUsd: z
    .array(
      z.object({
        dueDate: z.string().min(10),
        amountUsd: z.number().min(0),
        label: z.string().optional(),
      }),
    )
    .default([]),
  collisionWindowDays: z.number().int().min(0).max(7).default(2),
  creditLimitUsd: z.number().min(0).optional(),
  usedCreditUsd: z.number().min(0).optional(),
  bcvRate: z.number().optional(),
  startDateIso: z.string().optional(),
  firstDueDateIso: z.string().optional(),
});
export type F360AnalyzeCasheaCapacityInput = z.infer<typeof F360AnalyzeCasheaCapacityInputSchema>;

export const F360SimulateCasheaAllyMarginInputSchema = z.object({
  salePriceUsd: z.number().positive('El precio de venta debe ser mayor a 0'),
  costOfGoodsUsd: z.number().min(0),
  mdrPercent: z.number().min(2).max(6).default(4),
  useWeeklyAdvance: z.boolean().default(false),
  weeklyAdvanceFeePercent: z.number().min(2).max(4).default(3),
  bcvRate: z.number().optional(),
  parallelRate: z.number().optional(),
  monthlyVolumeUsd: z.number().min(0).optional(),
  monthlyMinimumFeeUsd: z.number().min(0).default(100),
  activationFeeUsd: z.number().min(0).default(0),
});
export type F360SimulateCasheaAllyMarginInput = z.infer<
  typeof F360SimulateCasheaAllyMarginInputSchema
>;

export const F360CheckPymeDrawersAndStockInputSchema = z.object({
  openingCapitalUsd: z.number().min(0).default(0),
  drawerPercentages: z
    .object({
      drawer1_replenishment: z.number().min(0).default(50),
      drawer2_operations: z.number().min(0).default(30),
      drawer3_profit: z.number().min(0).default(20),
    })
    .default({
      drawer1_replenishment: 50,
      drawer2_operations: 30,
      drawer3_profit: 20,
    }),
  businessIncomes: z
    .array(
      z.object({
        amountUsd: z.number().min(0),
        drawerAllocations: z
          .object({
            drawer1Usd: z.number(),
            drawer2Usd: z.number(),
            drawer3Usd: z.number(),
          })
          .optional(),
      }),
    )
    .default([]),
  businessExpenses: z
    .array(
      z.object({
        amountUsd: z.number().min(0),
        category: z.string().default('other'),
        drawer: z
          .enum(['drawer1_replenishment', 'drawer2_operations', 'drawer3_profit'])
          .optional(),
      }),
    )
    .default([]),
  inventory: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        currentStock: z.number(),
        minimumStock: z.number().min(0),
        unitCostUsd: z.number().min(0),
        sellingPriceUsd: z.number().min(0).optional(),
        lastSoldAt: z.string().optional(),
        daysSinceLastSale: z.number().min(0).optional(),
      }),
    )
    .default([]),
  providers: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        outstandingDebtUsd: z.number().min(0),
        dueDate: z.string().optional(),
      }),
    )
    .default([]),
  referenceDateIso: z.string().optional(),
  coldStockThresholdDays: z.number().int().min(1).default(45),
});
export type F360CheckPymeDrawersAndStockInput = z.infer<
  typeof F360CheckPymeDrawersAndStockInputSchema
>;

export const F360GenerateQuoteEstimateInputSchema = z.object({
  industry: z.enum(['workshop', 'construction', 'services']).default('workshop'),
  lineItems: z
    .array(
      z.object({
        id: z.string().optional(),
        category: z.enum(['material', 'labor', 'logistics']).default('material'),
        name: z.string().min(1),
        quantity: z.number().positive(),
        unit: z.string().default('und'),
        unitCostUsd: z.number().min(0),
      }),
    )
    .min(1, 'Se requiere al menos una partida en el presupuesto'),
  laborMode: z.enum(['percentage', 'per_m2', 'daily_rate', 'fixed']).default('percentage'),
  laborPercentage: z.number().min(0).max(300).default(0),
  laborUnits: z.number().min(0).default(0),
  laborUnitRateUsd: z.number().min(0).default(0),
  includeTechnicalWaste: z.boolean().default(false),
  technicalWastePercent: z.number().min(0).max(50).optional(),
  profitMarginPercent: z.number().min(0).max(500).default(25),
  discountPercent: z.number().min(0).max(100).default(0),
  applyIva: z.boolean().default(false),
  ivaPercent: z.number().min(0).max(50).default(16),
  applyIgtf: z.boolean().default(false),
  igtfPercent: z.number().min(0).max(20).default(3),
  advancePercent: z.number().min(0).max(100).default(50),
  bcvRate: z.number().optional(),
});
export type F360GenerateQuoteEstimateInput = z.infer<typeof F360GenerateQuoteEstimateInputSchema>;

export const F360AuditOverdueAndRunwayInputSchema = z.object({
  liquidAssetsUsd: z.number().min(0),
  liabilities: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        remainingAmountUsd: z.number().min(0),
        dueDate: z.string().min(10),
        status: z.enum(['pending', 'partially_paid', 'paid', 'overdue']).optional(),
      }),
    )
    .default([]),
  casheaInstallments: z
    .array(
      z.object({
        planId: z.string().optional(),
        productName: z.string().optional(),
        installmentNumber: z.number().int().positive(),
        dueDate: z.string().min(10),
        amountUsd: z.number().min(0),
        status: z.enum(['pending', 'paid', 'overdue']).default('pending'),
      }),
    )
    .default([]),
  expenses: z
    .array(
      z.object({
        date: z.string().min(10),
        amountUsd: z.number().min(0),
        category: z.string().optional(),
      }),
    )
    .default([]),
  burnWindowDays: z.number().int().min(1).max(365).default(30),
  referenceDateIso: z.string().optional(),
});
export type F360AuditOverdueAndRunwayInput = z.infer<typeof F360AuditOverdueAndRunwayInputSchema>;

// ==========================================
// MESA CAMBIARIA BCV v2.0 INSTITUTIONAL TOOL
// ==========================================

export const EvaluateFxDeskPlanInputSchema = z.object({
  // Fail-closed: never invent BCV rate, P2P sell rate, or treasury capital
  bcvOfficialRateVes: z.number().positive().optional(),
  p2pSellRateVes: z.number().positive().optional(),
  capitalVes: z.number().positive().optional(),
  modality: z
    .enum(['MENUDEO_BCV', 'MESA_CAMBIO_PACTO', 'TAQUILLA_EFECTIVO_OTC'])
    .default('MENUDEO_BCV'),
  igtfPct: z.number().min(0).max(20).default(3),
  allocationMode: z.enum(['PER_BANK', 'DISTRIBUTE_TOTAL']).default('DISTRIBUTE_TOTAL'),
  bankFilter: z.string().optional(),
  confirmedFluidBanks: z.array(z.string()).default([]),
  depletedBanks: z.array(z.string()).default([]),
  p2pExitFeePct: z.number().min(0).max(10).default(0.25),
  evaluationTimestampIso: z.string().optional(),
  accounts: z
    .array(
      z.object({
        id: z.string().min(1),
        bankCode: z.string().min(1),
        bankName: z.string().min(1),
        accountNumberMasked: z.string().optional(),
        availableBalanceVes: z.number().min(0),
        remainingDailyLimitVes: z.number().min(0).optional(),
        isOverMonthlyLimit: z.boolean().default(false),
        paymentRail: z.enum(['TRANSFERENCIA', 'PAGO_MOVIL', 'AMBOS']).default('TRANSFERENCIA'),
      }),
    )
    .optional(),
});
export type EvaluateFxDeskPlanInput = z.infer<typeof EvaluateFxDeskPlanInputSchema>;



