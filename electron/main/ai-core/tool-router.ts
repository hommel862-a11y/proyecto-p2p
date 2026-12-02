/**
 * Dynamic Domain Tool Router (`ai-core/tool-router.ts`).
 * Replaces the stale 38-tool hardcoded allowlist in `gemini-orchestrator.ts` with
 * dynamic category routing over all 71+ MCP tools, local skills, `ext.*` federated
 * tools, and `search_google_live`, with zero ghost tools and MCP-first precedence
 * for the 5 previously shadowed tools.
 */

/**
 * Tools where `packages/mcp-server` (connected to real SQLite/IMAP/OFAC/OCR bridges)
 * MUST take precedence over legacy local skills in `electron/main/skills/`.
 */
export const MCP_PREFERRED_OVER_LOCAL_SKILL: ReadonlySet<string> = new Set([
  'check_counterparty_blacklist',
  'simulate_trade_impact',
  'audit_payment_proof_ocr',
  'check_bank_operational_status',
  'audit_and_risk_analytics',
]);

const ALWAYS_AVAILABLE_CORE_TOOLS: readonly string[] = [
  'calculate_spread',
  'evaluate_trade_risk',
  'simulate_trade_impact',
  'get_binance_p2p_orderbook',
  'get_bcv_rates',
  'get_parallel_rates',
  'calculate_rate_gap',
  'detect_usdt_depeg',
  'search_google_live',
  'sqlite_query_ledger',
  'sqlite_audit_summary',
];

const DOMAIN_TOOL_GROUPS: Record<string, { pattern: RegExp; tools: readonly string[] }> = {
  bcv_fx: {
    pattern:
      /\b(bcv|mesa|cambiaria|intervenci[oó]n|igtf|tasa|brecha|paralelo|d[oó]lar|euro|banco|banesco|mercantil|bdv|bancamiga|provincial|bnc|failover|cotizave)\b/i,
    tools: [
      'evaluate_fx_desk_plan',
      'fetch_bcv_official_failover',
      'check_bcv_intervention_window',
      'predict_bcv_macro_regime',
      'probe_ve_bank_portal_live',
      'check_bank_operational_status',
      'autofill_trade_reference',
      'calculate_delta_neutral_hedge',
    ],
  },
  p2p_trading: {
    pattern:
      /\b(spread|p2p|binance|orderbook|libro|anuncio|ad|repricing|maker|taker|sapi|arbitraje|triangulaci[oó]n|liquidez|otc|bybit|dorado|precio|publicar|pausar|volatilidad)\b/i,
    tools: [
      'recommend_competitive_pricing',
      'analyze_orderbook_pressure',
      'fetch_cross_exchange_spread',
      'forecast_volatility_window',
      'evaluate_ad_repricing',
      'audit_ad_competitiveness',
      'publish_ad_price',
      'toggle_ad_status',
      'list_binance_merchant_ads',
      'execute_binance_merchant_sapi',
      'scan_synthetic_stable_arbitrage',
      'audit_distressed_liquidity_sniper',
      'query_otc_darkpool_spread',
      'scan_triangular_arbitrage',
      'calculate_optimal_spread_avellaneda',
      'compute_optimal_order_slicing_twap_vwap',
    ],
  },
  security_aml_blockchain: {
    pattern:
      /\b(ofac|aml|fraude|blacklist|lista negra|wallet|billetera|tron|trc20|trc-20|bep20|bsc|polygon|arbitrum|evm|hash|tx|transacci[oó]n|taint|disputa|dossier|evidencia|recibo|ocr|comprobante|transferencia|pago m[oó]vil|imap|sudeban|saturaci[oó]n|killswitch)\b/i,
    tools: [
      'screen_wallet_address',
      'inspect_tx_taint',
      'verify_trc20_usdt_tx',
      'inspect_tron_wallet_live',
      'verify_evm_stablecoin_tx',
      'check_counterparty_blacklist',
      'register_blacklisted_entity',
      'verify_inbound_transfer',
      'audit_payment_proof_ocr',
      'audit_and_risk_analytics',
      'compile_dispute_dossier',
      'export_evidence_dossier',
      'list_evidence_vault',
      'evaluate_account_saturation',
      'consult_zk_market_mesh',
      'lookup_counterparty_reputation',
      'trigger_killswitch',
    ],
  },
  finance_360_crm: {
    pattern:
      /\b(finanzas|360|cashea|pyme|tesorer[ií]a|runway|gastos|stock|inventario|cotizaci[oó]n|margen|gaveta|cartera|portafolio|stress|rebalance|earn|yield|agencia|crm|supabase|lead|cliente|factura|n[oó]mina|remesa|sheets|drive|respaldo)\b/i,
    tools: [
      'f360_get_treasury_summary',
      'f360_analyze_cashea_capacity',
      'f360_simulate_cashea_ally_margin',
      'f360_check_pyme_drawers_and_stock',
      'f360_generate_quote_estimate',
      'f360_audit_overdue_and_runway',
      'supabase_crm_query',
      'stress_test_portfolio',
      'rebalance_capital_allocation',
      'audit_counterparty_exposure',
      'project_compound_runway',
      'optimize_treasury_idle_yield',
      'route_fintech_payroll_settlement',
      'recommend_counterparty_yield_price',
      'gdrive_backup_receipt',
      'gsheets_sync_trade',
      'gdrive_sync_db_backup',
    ],
  },
  omnichannel_ops: {
    pattern:
      /\b(telegram|whatsapp|alerta|sentinel|inbox|mensaje|concierge|operaci[oó]n|registrar|ledger|asentar|instrucciones)\b/i,
    tools: [
      'send_multichannel_alert',
      'omnichannel_inbox_status',
      'process_remote_sentinel_command',
      'process_concierge_inquiry',
      'dispatch_order_instructions',
      'add_operation_entry',
      'execute_browser_operator_task',
    ],
  },
};

export interface DynamicToolRoutingOptions {
  contextScope?: {
    orderbook?: boolean;
    treasury?: boolean;
    orders?: boolean;
    finance360?: boolean;
  };
  hasAttachments?: boolean;
}

const FEDERATED_PREFIX_PATTERNS: Record<string, RegExp> = {
  'ext.ccxt.':
    /\b(ccxt|spot|perp|perpetuo|futuro|funding|okx|kraken|bybit|cobertura|hedge|delta|orderbook|libro|arbitraje|exchange|p2p)\b/i,
  'ext.coingecko.':
    /\b(coingecko|depeg|macro|liquidez|dex|pool|mercado|cripto|crypto|usdt|usdc|fdusd|btc|eth|precio|tasa|bcv)\b/i,
  'ext.fred.':
    /\b(fred|fed|reserva federal|dxy|cpi|pce|inflaci[oó]n|tesoro|treasury|macro|tasa|bcv|d[oó]lar|usd)\b/i,
  'ext.docling.':
    /\b(docling|pdf|estado de cuenta|extracto|documento|tabla|seniat|igtf|factura|contrato|ocr|comprobante|recibo)\b/i,
  'ext.duckdb.':
    /\b(duckdb|motherduck|olap|csv|parquet|hist[oó]rico|fifo|anal[ií]tica|sql|cohorte|backtest|rentabilidad|ledger|finanzas|360)\b/i,
  'ext.run_python.':
    /\b(python|script|simulaci[oó]n|monte carlo|cashea|amortizaci[oó]n|c[aá]lculo|estad[ií]stica|sensibilidad|backtest|modelo|f[oó]rmula)\b/i,
};

/**
 * Resolves the active tool allowlist for a turn without blocking newly added MCP tools.
 * - If `strictAllowedSkills` is provided (e.g., from a READ-ONLY daemon agent),
 *   strictly returns ONLY that allowlist (intersected with `availableToolNames` when supplied)
 *   so security guardrails can never be widened.
 * - Otherwise selects core tools + all matched domain groups + domain-matched `ext.*` tools.
 */
export function resolveDynamicToolAllowlist(
  prompt: string,
  availableToolNames?: readonly string[],
  strictAllowedSkills?: readonly string[],
  options?: DynamicToolRoutingOptions,
): Set<string> {
  const availableSet =
    availableToolNames && availableToolNames.length > 0 ? new Set(availableToolNames) : null;
  const allowIfAvailable = (target: Set<string>, name: string): void => {
    if (!availableSet || availableSet.has(name)) {
      target.add(name);
    }
  };

  if (strictAllowedSkills !== undefined) {
    const strict = new Set<string>();
    for (const name of strictAllowedSkills) {
      allowIfAvailable(strict, name);
    }
    return strict;
  }

  const selected = new Set<string>();

  for (const core of ALWAYS_AVAILABLE_CORE_TOOLS) {
    allowIfAvailable(selected, core);
  }
  // Keep core local financial skills accessible for quick spread/macro prompts
  allowIfAvailable(selected, 'evaluate_golden_spread');
  allowIfAvailable(selected, 'predict_bcv_market_intelligence');
  allowIfAvailable(selected, 'evaluate_account_saturation');

  let matchedAnyDomain = false;
  for (const [groupKey, group] of Object.entries(DOMAIN_TOOL_GROUPS)) {
    const scopeForced =
      (groupKey === 'p2p_trading' && Boolean(options?.contextScope?.orderbook)) ||
      (groupKey === 'finance_360_crm' && Boolean(options?.contextScope?.finance360)) ||
      (groupKey === 'security_aml_blockchain' && Boolean(options?.hasAttachments));

    if (scopeForced || group.pattern.test(prompt)) {
      matchedAnyDomain = true;
      for (const t of group.tools) {
        allowIfAvailable(selected, t);
      }
    }
  }

  // Domain-aware federated `ext.*` routing: known institutional servers match by domain
  // (or open up on general queries / attachments), while Engram & custom servers stay ready.
  if (availableToolNames) {
    for (const name of availableToolNames) {
      if (!name.startsWith('ext.')) continue;
      const knownPrefix = Object.keys(FEDERATED_PREFIX_PATTERNS).find((p) => name.startsWith(p));
      if (!knownPrefix) {
        selected.add(name);
        continue;
      }
      const doclingAttachment = knownPrefix === 'ext.docling.' && Boolean(options?.hasAttachments);
      if (doclingAttachment || !matchedAnyDomain || FEDERATED_PREFIX_PATTERNS[knownPrefix].test(prompt)) {
        selected.add(name);
      }
    }
  }

  // General/multi-domain query: expose core + high-impact trading/FX/F360/security overview
  if (!matchedAnyDomain) {
    for (const group of [
      DOMAIN_TOOL_GROUPS['bcv_fx'],
      DOMAIN_TOOL_GROUPS['p2p_trading'],
      DOMAIN_TOOL_GROUPS['finance_360_crm'],
      DOMAIN_TOOL_GROUPS['security_aml_blockchain'],
    ]) {
      for (const t of group.tools) {
        allowIfAvailable(selected, t);
      }
    }
  }

  return selected;
}
