import { calculateSpreadTool } from './calculate_spread.js';
import { evaluateTradeRiskTool } from './evaluate_trade_risk.js';
import { simulateTradeImpactTool } from './simulate_trade_impact.js';
import { consultZkMarketMeshTool } from './consult_zk_market_mesh.js';
import { forecastVolatilityWindowTool } from './forecast_volatility_window.js';
import { calculateDeltaNeutralHedgeTool } from './calculate_delta_neutral_hedge.js';
import { triggerKillswitchTool } from './trigger_killswitch.js';
import { addOperationEntryTool } from './add_operation_entry.js';
// Phase 2: Venezuelan Rates & BCV Monitoring
import { getBcvRatesTool } from './get_bcv_rates.js';
import { getParallelRatesTool } from './get_parallel_rates.js';
import { calculateRateGapTool } from './calculate_rate_gap.js';
import { checkBcvInterventionWindowTool } from './check_bcv_intervention_window.js';
import { autofillTradeReferenceTool } from './autofill_trade_reference.js';
import { evaluateFxDeskPlanTool } from './evaluate_fx_desk_plan.js';
// Phase 3: Crypto Market Data & Microstructure
import { getBinanceP2POrderbookTool } from './get_binance_p2p_orderbook.js';
import { detectUsdtDepegTool } from './detect_usdt_depeg.js';
import { recommendCompetitivePricingTool } from './recommend_competitive_pricing.js';
import { analyzeOrderbookPressureTool } from './analyze_orderbook_pressure.js';
// Phase 4: Portfolio Management & Risk Stress Testing
import { stressTestPortfolioTool } from './stress_test_portfolio.js';
import { rebalanceCapitalAllocationTool } from './rebalance_capital_allocation.js';
import { auditCounterpartyExposureTool } from './audit_counterparty_exposure.js';
import { projectCompoundRunwayTool } from './project_compound_runway.js';
// Phase 5: Google Workspace Integration (p2p-google-workspace)
import { gdriveBackupReceiptTool } from './gdrive_backup_receipt.js';
import { gsheetsSyncTradeTool } from './gsheets_sync_trade.js';
import { gdriveSyncDbBackupTool } from './gdrive_sync_db_backup.js';
// Institutional 10 MCP Servers: New High-Impact Tools
import { screenWalletAddressTool } from './screen_wallet_address.js';
import { inspectTxTaintTool } from './inspect_tx_taint.js';
import { fetchCrossExchangeSpreadTool } from './fetch_cross_exchange_spread.js';
import { verifyInboundTransferTool } from './verify_inbound_transfer.js';
import { compileDisputeDossierTool } from './compile_dispute_dossier.js';
import { evaluateAccountSaturationTool } from './evaluate_account_saturation.js';
import { dispatchOrderInstructionsTool } from './dispatch_order_instructions.js';
import { lookupCounterpartyReputationTool } from './lookup_counterparty_reputation.js';
// Compliance, Multichannel & Proof Reader Tools
import { checkBankOperationalStatusTool } from './check_bank_operational_status.js';
import { checkCounterpartyBlacklistTool } from './check_counterparty_blacklist.js';
import { registerBlacklistedEntityTool } from './register_blacklisted_entity.js';
import { sendMultichannelAlertTool } from './send_multichannel_alert.js';
import { processRemoteSentinelCommandTool } from './process_remote_sentinel_command.js';
import { auditPaymentProofOcrTool } from './audit_payment_proof_ocr.js';
import { auditAndRiskAnalyticsTool } from './audit_and_risk_analytics.js';
// p2p-ad-automaker: Repricer & Ad Management Tools
import { evaluateAdRepricingTool } from './evaluate_ad_repricing.js';
import { publishAdPriceTool } from './publish_ad_price.js';
import { toggleAdStatusTool } from './toggle_ad_status.js';
import { auditAdCompetitivenessTool } from './audit_ad_competitiveness.js';
// 9 High-Impact Strategic Quantitative & Operational MCP Tools
import { scanSyntheticStableArbitrageTool } from './scan_synthetic_stable_arbitrage.js';
import { auditDistressedLiquiditySniperTool } from './audit_distressed_liquidity_sniper.js';
import { queryOtcDarkpoolSpreadTool } from './query_otc_darkpool_spread.js';
import { routeFintechPayrollSettlementTool } from './route_fintech_payroll_settlement.js';
import { recommendCounterpartyYieldPriceTool } from './recommend_counterparty_yield_price.js';
import { processConciergeInquiryTool } from './process_concierge_inquiry.js';
import { predictBcvMacroRegimeTool } from './predict_bcv_macro_regime.js';
import { optimizeTreasuryIdleYieldTool } from './optimize_treasury_idle_yield.js';
import { executeBrowserOperatorTaskTool } from './execute_browser_operator_task.js';
// Finanzas 360 (HOMEL 360) Institutional Tools
import {
  f360GetTreasurySummaryTool,
  f360AnalyzeCasheaCapacityTool,
  f360SimulateCasheaAllyMarginTool,
  f360CheckPymeDrawersAndStockTool,
  f360GenerateQuoteEstimateTool,
  f360AuditOverdueAndRunwayTool,
} from './f360_tools.js';
// High-Value External & Native Bridge Connectors (P0 SQLite/Omnichannel + P1 TronGrid/VE Bank Probe)
import {
  sqliteQueryLedgerTool,
  sqliteAuditSummaryTool,
  omnichannelInboxStatusTool,
  verifyTrc20UsdtTxTool,
  inspectTronWalletLiveTool,
  probeVeBankPortalLiveTool,
} from './external_connectors_tools.js';
// Enterprise Connectors (Binance SAPI, EVM Multi-Chain, BCV Fail-Over, Evidence Vault, Supabase CRM)
import {
  listBinanceMerchantAdsTool,
  executeBinanceMerchantSapiTool,
  verifyEvmStablecoinTxTool,
  fetchBcvOfficialFailoverTool,
  exportEvidenceDossierTool,
  listEvidenceVaultTool,
  supabaseCrmQueryTool,
} from './enterprise_mcp_tools.js';

export const ALL_MCP_TOOLS = [
  calculateSpreadTool,
  evaluateTradeRiskTool,
  simulateTradeImpactTool,
  consultZkMarketMeshTool,
  forecastVolatilityWindowTool,
  calculateDeltaNeutralHedgeTool,
  triggerKillswitchTool,
  addOperationEntryTool,
  // Phase 2
  getBcvRatesTool,
  getParallelRatesTool,
  calculateRateGapTool,
  checkBcvInterventionWindowTool,
  autofillTradeReferenceTool,
  evaluateFxDeskPlanTool,
  // Phase 3
  getBinanceP2POrderbookTool,
  detectUsdtDepegTool,
  recommendCompetitivePricingTool,
  analyzeOrderbookPressureTool,
  // Phase 4
  stressTestPortfolioTool,
  rebalanceCapitalAllocationTool,
  auditCounterpartyExposureTool,
  projectCompoundRunwayTool,
  // Phase 5: Google Workspace
  gdriveBackupReceiptTool,
  gsheetsSyncTradeTool,
  gdriveSyncDbBackupTool,
  // Institutional 10 MCP Servers
  screenWalletAddressTool,
  inspectTxTaintTool,
  fetchCrossExchangeSpreadTool,
  verifyInboundTransferTool,
  compileDisputeDossierTool,
  evaluateAccountSaturationTool,
  dispatchOrderInstructionsTool,
  lookupCounterpartyReputationTool,
  // Compliance, Multichannel & Proof Reader
  checkBankOperationalStatusTool,
  checkCounterpartyBlacklistTool,
  registerBlacklistedEntityTool,
  sendMultichannelAlertTool,
  processRemoteSentinelCommandTool,
  auditPaymentProofOcrTool,
  auditAndRiskAnalyticsTool,
  // p2p-ad-automaker
  evaluateAdRepricingTool,
  publishAdPriceTool,
  toggleAdStatusTool,
  auditAdCompetitivenessTool,
  // 9 High-Impact Strategic Tools
  scanSyntheticStableArbitrageTool,
  auditDistressedLiquiditySniperTool,
  queryOtcDarkpoolSpreadTool,
  routeFintechPayrollSettlementTool,
  recommendCounterpartyYieldPriceTool,
  processConciergeInquiryTool,
  predictBcvMacroRegimeTool,
  optimizeTreasuryIdleYieldTool,
  executeBrowserOperatorTaskTool,
  // Finanzas 360 (HOMEL 360) Institutional Tools
  f360GetTreasurySummaryTool,
  f360AnalyzeCasheaCapacityTool,
  f360SimulateCasheaAllyMarginTool,
  f360CheckPymeDrawersAndStockTool,
  f360GenerateQuoteEstimateTool,
  f360AuditOverdueAndRunwayTool,
  // External & Native Bridge Connectors
  sqliteQueryLedgerTool,
  sqliteAuditSummaryTool,
  omnichannelInboxStatusTool,
  verifyTrc20UsdtTxTool,
  inspectTronWalletLiveTool,
  probeVeBankPortalLiveTool,
  // Enterprise Connectors
  listBinanceMerchantAdsTool,
  executeBinanceMerchantSapiTool,
  verifyEvmStablecoinTxTool,
  fetchBcvOfficialFailoverTool,
  exportEvidenceDossierTool,
  listEvidenceVaultTool,
  supabaseCrmQueryTool,
];

export const MCP_TOOLS_BY_SERVER: Record<string, typeof ALL_MCP_TOOLS> = {
  'p2p-decisor': [
    calculateSpreadTool,
    evaluateTradeRiskTool,
    simulateTradeImpactTool,
    forecastVolatilityWindowTool,
    triggerKillswitchTool,
    addOperationEntryTool,
    scanSyntheticStableArbitrageTool,
    auditDistressedLiquiditySniperTool,
    queryOtcDarkpoolSpreadTool,
    routeFintechPayrollSettlementTool,
    recommendCounterpartyYieldPriceTool,
    processConciergeInquiryTool,
    predictBcvMacroRegimeTool,
    optimizeTreasuryIdleYieldTool,
    executeBrowserOperatorTaskTool,
    evaluateFxDeskPlanTool,
    f360GetTreasurySummaryTool,
    f360AnalyzeCasheaCapacityTool,
    f360SimulateCasheaAllyMarginTool,
    f360CheckPymeDrawersAndStockTool,
    f360GenerateQuoteEstimateTool,
    f360AuditOverdueAndRunwayTool,
    sqliteQueryLedgerTool,
    sqliteAuditSummaryTool,
    omnichannelInboxStatusTool,
    verifyTrc20UsdtTxTool,
    inspectTronWalletLiveTool,
    probeVeBankPortalLiveTool,
    listBinanceMerchantAdsTool,
    executeBinanceMerchantSapiTool,
    verifyEvmStablecoinTxTool,
    fetchBcvOfficialFailoverTool,
    exportEvidenceDossierTool,
    listEvidenceVaultTool,
    supabaseCrmQueryTool,
  ],
  'p2p-finance-360': [
    f360GetTreasurySummaryTool,
    f360AnalyzeCasheaCapacityTool,
    f360SimulateCasheaAllyMarginTool,
    f360CheckPymeDrawersAndStockTool,
    f360GenerateQuoteEstimateTool,
    f360AuditOverdueAndRunwayTool,
  ],
  'p2p-aml-forensics': [
    screenWalletAddressTool,
    inspectTxTaintTool,
    verifyTrc20UsdtTxTool,
    inspectTronWalletLiveTool,
    verifyEvmStablecoinTxTool,
    checkCounterpartyBlacklistTool,
    registerBlacklistedEntityTool,
    auditAndRiskAnalyticsTool,
  ],
  'p2p-multi-exchange': [
    getBinanceP2POrderbookTool,
    fetchCrossExchangeSpreadTool,
    detectUsdtDepegTool,
    recommendCompetitivePricingTool,
    analyzeOrderbookPressureTool,
    scanSyntheticStableArbitrageTool,
    auditDistressedLiquiditySniperTool,
    queryOtcDarkpoolSpreadTool,
  ],
  'p2p-bank-sentinel': [
    verifyInboundTransferTool,
    checkBankOperationalStatusTool,
    probeVeBankPortalLiveTool,
    auditPaymentProofOcrTool,
    executeBrowserOperatorTaskTool,
    evaluateFxDeskPlanTool,
  ],
  'p2p-dispute-dossier': [
    compileDisputeDossierTool,
    exportEvidenceDossierTool,
    listEvidenceVaultTool,
  ],
  'p2p-sudeban-radar': [evaluateAccountSaturationTool],
  'p2p-portfolio-risk': [
    calculateDeltaNeutralHedgeTool,
    stressTestPortfolioTool,
    rebalanceCapitalAllocationTool,
    auditCounterpartyExposureTool,
    projectCompoundRunwayTool,
    optimizeTreasuryIdleYieldTool,
  ],
  'p2p-omnichannel': [
    dispatchOrderInstructionsTool,
    sendMultichannelAlertTool,
    omnichannelInboxStatusTool,
    processRemoteSentinelCommandTool,
    processConciergeInquiryTool,
    routeFintechPayrollSettlementTool,
  ],
  'p2p-macro-predictor': [
    getBcvRatesTool,
    fetchBcvOfficialFailoverTool,
    getParallelRatesTool,
    calculateRateGapTool,
    checkBcvInterventionWindowTool,
    autofillTradeReferenceTool,
    predictBcvMacroRegimeTool,
    evaluateFxDeskPlanTool,
  ],
  'p2p-google-workspace': [
    gdriveBackupReceiptTool,
    gsheetsSyncTradeTool,
    gdriveSyncDbBackupTool,
    supabaseCrmQueryTool,
  ],
  'p2p-counterparty-mesh': [
    consultZkMarketMeshTool,
    lookupCounterpartyReputationTool,
    recommendCounterpartyYieldPriceTool,
  ],
  'p2p-ad-automaker': [
    evaluateAdRepricingTool,
    publishAdPriceTool,
    toggleAdStatusTool,
    auditAdCompetitivenessTool,
    listBinanceMerchantAdsTool,
    executeBinanceMerchantSapiTool,
  ],
  'p2p-arbitrage-engine': [
    calculateSpreadTool,
    evaluateTradeRiskTool,
    simulateTradeImpactTool,
    getBinanceP2POrderbookTool,
    fetchCrossExchangeSpreadTool,
    detectUsdtDepegTool,
    scanSyntheticStableArbitrageTool,
    auditDistressedLiquiditySniperTool,
    queryOtcDarkpoolSpreadTool,
  ],
};

export {
  calculateSpreadTool,
  evaluateTradeRiskTool,
  simulateTradeImpactTool,
  consultZkMarketMeshTool,
  forecastVolatilityWindowTool,
  calculateDeltaNeutralHedgeTool,
  triggerKillswitchTool,
  addOperationEntryTool,
  // Phase 2
  getBcvRatesTool,
  getParallelRatesTool,
  calculateRateGapTool,
  checkBcvInterventionWindowTool,
  autofillTradeReferenceTool,
  evaluateFxDeskPlanTool,
  // Phase 3
  getBinanceP2POrderbookTool,
  detectUsdtDepegTool,
  recommendCompetitivePricingTool,
  analyzeOrderbookPressureTool,
  // Phase 4
  stressTestPortfolioTool,
  rebalanceCapitalAllocationTool,
  auditCounterpartyExposureTool,
  projectCompoundRunwayTool,
  // Phase 5: Google Workspace
  gdriveBackupReceiptTool,
  gsheetsSyncTradeTool,
  gdriveSyncDbBackupTool,
  // Institutional 10 MCP Servers
  screenWalletAddressTool,
  inspectTxTaintTool,
  fetchCrossExchangeSpreadTool,
  verifyInboundTransferTool,
  compileDisputeDossierTool,
  evaluateAccountSaturationTool,
  dispatchOrderInstructionsTool,
  lookupCounterpartyReputationTool,
  // Compliance, Multichannel & Proof Reader
  checkBankOperationalStatusTool,
  checkCounterpartyBlacklistTool,
  registerBlacklistedEntityTool,
  sendMultichannelAlertTool,
  processRemoteSentinelCommandTool,
  auditPaymentProofOcrTool,
  auditAndRiskAnalyticsTool,
  // p2p-ad-automaker
  evaluateAdRepricingTool,
  publishAdPriceTool,
  toggleAdStatusTool,
  auditAdCompetitivenessTool,
  // 9 High-Impact Strategic Tools
  scanSyntheticStableArbitrageTool,
  auditDistressedLiquiditySniperTool,
  queryOtcDarkpoolSpreadTool,
  routeFintechPayrollSettlementTool,
  recommendCounterpartyYieldPriceTool,
  processConciergeInquiryTool,
  predictBcvMacroRegimeTool,
  optimizeTreasuryIdleYieldTool,
  executeBrowserOperatorTaskTool,
  // Finanzas 360 (HOMEL 360) Institutional Tools
  f360GetTreasurySummaryTool,
  f360AnalyzeCasheaCapacityTool,
  f360SimulateCasheaAllyMarginTool,
  f360CheckPymeDrawersAndStockTool,
  f360GenerateQuoteEstimateTool,
  f360AuditOverdueAndRunwayTool,
  // External & Native Bridge Connectors
  sqliteQueryLedgerTool,
  sqliteAuditSummaryTool,
  omnichannelInboxStatusTool,
  verifyTrc20UsdtTxTool,
  inspectTronWalletLiveTool,
  probeVeBankPortalLiveTool,
  // Enterprise Connectors
  listBinanceMerchantAdsTool,
  executeBinanceMerchantSapiTool,
  verifyEvmStablecoinTxTool,
  fetchBcvOfficialFailoverTool,
  exportEvidenceDossierTool,
  listEvidenceVaultTool,
  supabaseCrmQueryTool,
};
